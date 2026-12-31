/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { MangaStatus } from '@/lib/graphql/generated/graphql-base.types.ts';
import type { AniListIdSource, DropIndex } from '@/features/tsuji/drops/drops.ts';
import { getMangaAniListId } from '@/features/tsuji/drops/drops.ts';
import type { LibraryOptions } from '@/features/library/Library.types.ts';
import { isQuietFor } from '@/features/tsuji/recs/stalled.ts';

export type StalledSource = AniListIdSource & {
    status: MangaStatus;
    latestUploadedChapter?: { uploadDate: string | number } | null;
};

const ENDED: MangaStatus[] = [MangaStatus.Completed, MangaStatus.Cancelled];

/**
 * Not marked as completed or cancelled, and no new chapter for `months`: neither in the source nor, when the relay knows the series, in
 * its last release (a source that stopped updating is not a series that did). Without any date: not stalled.
 */
export const isLibraryStalled = (
    manga: StalledSource,
    months: number,
    index: DropIndex | null,
    now?: number,
): boolean => {
    if (!months || ENDED.includes(manga.status)) {
        return false;
    }
    const id = getMangaAniListId(manga);
    const release = (id && index?.items.get(id)?.lastRelease) || 0;
    return isQuietFor(Math.max(Number(manga.latestUploadedChapter?.uploadDate ?? 0), release), months, now);
};

/**
 * The library's status filter with "No new chapter in" on: an excluded status still hides a title; the others show
 * when they are stalled or have one of the included statuses.
 */
export const passesLibraryStatus = (
    manga: StalledSource,
    { hasStatus, tsujiStalledMonths }: Pick<LibraryOptions, 'hasStatus' | 'tsujiStalledMonths'>,
    index: DropIndex | null,
    now?: number,
): boolean =>
    hasStatus[manga.status] !== false &&
    (hasStatus[manga.status] === true || isLibraryStalled(manga, tsujiStalledMonths ?? 0, index, now));
