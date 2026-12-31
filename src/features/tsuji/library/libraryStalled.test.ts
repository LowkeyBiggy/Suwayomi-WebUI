/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it } from 'vitest';
import { MangaStatus } from '@/lib/graphql/generated/graphql-base.types.ts';
import type { LibraryOptions } from '@/features/library/Library.types.ts';
import type { DropIndex } from '@/features/tsuji/drops/drops.ts';
import type { StalledSource } from '@/features/tsuji/library/libraryStalled.ts';
import { isLibraryStalled, passesLibraryStatus } from '@/features/tsuji/library/libraryStalled.ts';

const NOW = Date.UTC(2026, 11, 31);
const DAY = 24 * 60 * 60 * 1000;

const manga = (days: number | null, overrides: Partial<StalledSource> = {}): StalledSource => ({
    status: MangaStatus.Ongoing,
    // The server sends the date as a string of milliseconds, 0 when the source gave none.
    latestUploadedChapter: { uploadDate: days === null ? '0' : String(NOW - days * DAY) },
    ...overrides,
});

const passes = (
    item: StalledSource,
    tsujiStalledMonths: number,
    hasStatus: Partial<LibraryOptions['hasStatus']> = {},
) => passesLibraryStatus(item, { hasStatus: hasStatus as LibraryOptions['hasStatus'], tsujiStalledMonths }, null, NOW);

describe('isLibraryStalled', () => {
    it('is a title not marked completed or cancelled whose newest chapter is 3 / 6 months old', () => {
        expect(isLibraryStalled(manga(80), 3, null, NOW)).toBe(false);
        expect(isLibraryStalled(manga(100), 3, null, NOW)).toBe(true);
        expect(isLibraryStalled(manga(100), 6, null, NOW)).toBe(false);
        expect(isLibraryStalled(manga(200, { status: MangaStatus.Unknown }), 6, null, NOW)).toBe(true);
        expect(isLibraryStalled(manga(200, { status: MangaStatus.OnHiatus }), 6, null, NOW)).toBe(true);
        expect(isLibraryStalled(manga(200, { status: MangaStatus.Completed }), 6, null, NOW)).toBe(false);
        expect(isLibraryStalled(manga(200, { status: MangaStatus.Cancelled }), 6, null, NOW)).toBe(false);
    });

    it('never is one without a date, or with the filter off', () => {
        expect(isLibraryStalled(manga(null), 3, null, NOW)).toBe(false);
        expect(isLibraryStalled(manga(0, { latestUploadedChapter: null }), 3, null, NOW)).toBe(false);
        expect(isLibraryStalled(manga(900), 0, null, NOW)).toBe(false);
    });

    it("trusts the relay's newer release over a source that stopped updating", () => {
        const index = {
            items: new Map([
                [7, { lastRelease: NOW - 5 * DAY }],
                [8, { lastRelease: null }],
            ]),
        } as unknown as DropIndex;
        const linked = (id: number) => manga(400, { meta: [{ key: 'tsuji_anilistId', value: String(id) }] });
        expect(isLibraryStalled(linked(7), 6, index, NOW)).toBe(false);
        expect(isLibraryStalled(linked(8), 6, index, NOW)).toBe(true);
        expect(isLibraryStalled(linked(9), 6, index, NOW)).toBe(true);
    });
});

describe('passesLibraryStatus', () => {
    it('shows only stalled titles while no status is ticked', () => {
        expect(passes(manga(200), 6)).toBe(true);
        expect(passes(manga(20), 6)).toBe(false);
        expect(passes(manga(200, { status: MangaStatus.Completed }), 6)).toBe(false);
    });

    it('adds them to the ticked statuses', () => {
        const completed = { [MangaStatus.Completed]: true };
        expect(passes(manga(20, { status: MangaStatus.Completed }), 6, completed)).toBe(true);
        expect(passes(manga(200), 6, completed)).toBe(true);
        expect(passes(manga(20), 6, completed)).toBe(false);
    });

    it('keeps an excluded status out', () => {
        expect(passes(manga(200, { status: MangaStatus.OnHiatus }), 6, { [MangaStatus.OnHiatus]: false })).toBe(false);
        expect(passes(manga(200), 6, { [MangaStatus.OnHiatus]: false })).toBe(true);
    });
});
