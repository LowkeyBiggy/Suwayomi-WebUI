/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it } from 'vitest';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import {
    buildLibraryIndex,
    countActiveFilters,
    DEFAULT_REC_FILTERS,
    EMPTY_LIBRARY_INDEX,
    getQueryStatuses,
    getTagOptions,
    isInLibrary,
    needsChapterDate,
    parseRecFilters,
    passesFilters,
    sortRecs,
    withoutEnglishOriginal,
} from '@/features/tsuji/recs/filters.ts';
import type { ScoredCandidate } from '@/features/tsuji/recs/rank.ts';
import { OEL_COUNTRY } from '@/features/tsuji/recs/media.ts';

const media = (overrides: Partial<RecMedia> = {}): RecMedia => ({
    id: 1,
    idMal: 11,
    siteUrl: 'https://anilist.co/manga/1',
    title: { userPreferred: 'Jaebeoljip', english: 'Reborn Rich', romaji: 'Jaebeoljip Mangnaeadeul' },
    coverImage: null,
    description: null,
    averageScore: 80,
    meanScore: null,
    popularity: 1000,
    favourites: 10,
    countryOfOrigin: 'KR',
    format: 'MANGA',
    status: 'RELEASING',
    chapters: null,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: [
        { name: 'Revenge', rank: 90 },
        { name: 'Twist', rank: 80, isMediaSpoiler: true },
    ],
    ...overrides,
});

const completedWhenOne = (id: number) =>
    id === 1 ? ({ source: 'list', status: 'COMPLETED', progress: 10 } as const) : null;

const passes = (item: RecMedia, filters = {}) =>
    passesFilters(item, { ...DEFAULT_REC_FILTERS, ...filters }, EMPTY_LIBRARY_INDEX);

const libraryManga = (
    title: string,
    trackRecords: { trackerId: number; remoteId: string }[],
    { read = 1, total = 10 }: { read?: number; total?: number } = {},
) => ({ title, unreadCount: total - read, chapters: { totalCount: total }, trackRecords: { nodes: trackRecords } });

const needs = (item: RecMedia, overrides: Partial<typeof DEFAULT_REC_FILTERS>) =>
    needsChapterDate(item, { ...DEFAULT_REC_FILTERS, ...overrides }, EMPTY_LIBRARY_INDEX);

describe('library index', () => {
    const index = buildLibraryIndex([
        libraryManga('Solo Leveling', [{ trackerId: 2, remoteId: '105398' }]),
        libraryManga('Something Else', [{ trackerId: 1, remoteId: '121496' }]),
        libraryManga('Reborn Rich (Official)', []),
    ]);

    it('matches by AniList tracker id', () =>
        expect(isInLibrary(media({ id: 105398, title: null }), index)).toBe(true));
    it('matches by MAL tracker id', () =>
        expect(isInLibrary(media({ id: 9, idMal: 121496, title: null }), index)).toBe(true));
    it('matches a library series by its tsuji_anilistId meta (no track record, brief #21)', () =>
        expect(
            isInLibrary(
                media({ id: 163_824, idMal: null, title: { userPreferred: 'x', english: null, romaji: null } }),
                buildLibraryIndex([
                    {
                        ...libraryManga('Unrelated Name', []),
                        meta: [{ key: 'tsuji_anilistId', value: '163824' }],
                    },
                ]),
            ),
        ).toBe(true));
    it('matches by any normalized title', () => expect(isInLibrary(media({ id: 9, idMal: null }), index)).toBe(true));
    it('does not match unrelated titles', () =>
        expect(
            isInLibrary(
                media({ id: 9, idMal: null, title: { english: 'Other', romaji: null, userPreferred: null } }),
                index,
            ),
        ).toBe(false));
    it('hides library titles by default', () =>
        expect(passesFilters(media({ id: 9, idMal: null }), DEFAULT_REC_FILTERS, index)).toBe(false));
});

describe('"Hide what\'s in my library" (brief #14: every library title)', () => {
    const index = buildLibraryIndex([
        libraryManga('Started Title', [{ trackerId: 2, remoteId: '100' }], { read: 3, total: 50 }),
        libraryManga(
            'Unread Title',
            [
                { trackerId: 2, remoteId: '200' },
                { trackerId: 1, remoteId: '201' },
            ],
            { read: 0, total: 80 },
        ),
        libraryManga('No Chapters Yet', [{ trackerId: 2, remoteId: '300' }], { read: 0, total: 0 }),
    ]);
    const titled = (id: number, idMal: number | null, english: string) =>
        media({ id, idMal, title: { english, romaji: null, userPreferred: null } });

    it('hides started and unread library titles alike (by AniList id, MAL id and title)', () => {
        expect(isInLibrary(titled(100, null, 'x'), index)).toBe(true);
        expect(isInLibrary(titled(9, null, 'Started Title'), index)).toBe(true);
        expect(isInLibrary(titled(200, null, 'x'), index)).toBe(true);
        expect(isInLibrary(titled(9, 201, 'x'), index)).toBe(true);
        expect(isInLibrary(titled(9, null, 'Unread Title'), index)).toBe(true);
        expect(isInLibrary(titled(300, null, 'No Chapters Yet'), index)).toBe(true);
        expect(passesFilters(titled(200, null, 'Unread Title'), DEFAULT_REC_FILTERS, index)).toBe(false);
        expect(passesFilters(titled(300, null, 'x'), DEFAULT_REC_FILTERS, index)).toBe(false);
    });

    it('shows library titles again when the filter is off', () =>
        expect(passesFilters(titled(200, null, 'x'), { ...DEFAULT_REC_FILTERS, hideInLibrary: false }, index)).toBe(
            true,
        ));
});

describe('passesFilters', () => {
    it('hides novels and one-shots by default', () => {
        expect(passes(media({ format: 'NOVEL' }))).toBe(false);
        expect(passes(media({ format: 'ONE_SHOT' }))).toBe(false);
        expect(passes(media({ format: 'NOVEL' }), { hideNovelOneShot: false })).toBe(true);
    });

    it('filters by type from countryOfOrigin', () => {
        expect(passes(media({ countryOfOrigin: 'TW' }), { types: ['MANHUA'] })).toBe(true);
        expect(passes(media({ countryOfOrigin: 'JP' }), { types: ['MANHWA'] })).toBe(false);
        expect(passes(media({ countryOfOrigin: OEL_COUNTRY }), { types: ['MANHWA', 'MANHUA'] })).toBe(false);
        expect(passes(media({ countryOfOrigin: OEL_COUNTRY }), { types: ['MANHWA', 'OEL'] })).toBe(true);
    });

    it('rows without English originals skip that type: ticked alone it no longer empties them', () => {
        const only = { ...DEFAULT_REC_FILTERS, types: ['OEL' as const] };
        expect(passes(media({ countryOfOrigin: 'KR' }), only)).toBe(false);
        expect(withoutEnglishOriginal(only).types).toEqual([]);
        expect(passes(media({ countryOfOrigin: 'KR' }), withoutEnglishOriginal(only))).toBe(true);

        const withManhwa = withoutEnglishOriginal({ ...DEFAULT_REC_FILTERS, types: ['MANHWA', 'OEL'] });
        expect(withManhwa.types).toEqual(['MANHWA']);
        expect(passes(media({ countryOfOrigin: 'KR' }), withManhwa)).toBe(true);
        expect(passes(media({ countryOfOrigin: 'JP' }), withManhwa)).toBe(false);

        // Nothing to skip: the same object, so nothing downstream recomputes.
        const manga = { ...DEFAULT_REC_FILTERS, types: ['MANGA' as const] };
        expect(withoutEnglishOriginal(manga)).toBe(manga);
        expect(withoutEnglishOriginal(DEFAULT_REC_FILTERS)).toBe(DEFAULT_REC_FILTERS);
    });

    it('filters by status', () =>
        expect(passes(media({ status: 'FINISHED' }), { statuses: ['RELEASING'] })).toBe(false));

    describe('stalled (no new chapter in 3+ / 6+ months)', () => {
        const DAY = 24 * 60 * 60 * 1000;
        const quiet = (days: number, overrides: Partial<RecMedia> = {}) =>
            media({ lastChapterAt: Date.now() - days * DAY, ...overrides });

        it('shows ongoing and paused titles gone quiet, at the months of the card tags', () => {
            expect(passes(quiet(80), { stalledMonths: 3 })).toBe(false);
            expect(passes(quiet(100), { stalledMonths: 3 })).toBe(true);
            expect(passes(quiet(100), { stalledMonths: 6 })).toBe(false);
            expect(passes(quiet(200), { stalledMonths: 6 })).toBe(true);
            expect(passes(quiet(200, { status: 'HIATUS' }), { stalledMonths: 6 })).toBe(true);
        });

        it('hides titles without a date, and finished ones unless their status is picked', () => {
            expect(passes(media(), { stalledMonths: 3 })).toBe(false);
            expect(passes(quiet(900, { status: 'FINISHED' }), { stalledMonths: 3 })).toBe(false);
            expect(passes(quiet(900, { status: 'CANCELLED' }), { stalledMonths: 3 })).toBe(false);
        });

        it('adds to the picked statuses: completed or stalled', () => {
            const filters = { statuses: ['FINISHED' as const], stalledMonths: 6 };
            expect(passes(media({ status: 'FINISHED' }), filters)).toBe(true);
            expect(passes(quiet(200), filters)).toBe(true);
            expect(passes(quiet(20), filters)).toBe(false);
            // The other filters still apply.
            expect(passes(quiet(200, { averageScore: 40 }), { ...filters, minScore: 60 })).toBe(false);
        });

        it('asks catalogs for the ongoing titles too', () => {
            expect(getQueryStatuses({ ...DEFAULT_REC_FILTERS, statuses: ['FINISHED'] })).toEqual(['FINISHED']);
            expect(
                getQueryStatuses({ ...DEFAULT_REC_FILTERS, statuses: ['FINISHED', 'HIATUS'], stalledMonths: 3 }),
            ).toEqual(['FINISHED', 'HIATUS', 'RELEASING']);
        });

        it('looks up only the titles whose date decides', () => {
            expect(needs(media(), {})).toBe(false);
            expect(needs(media(), { stalledMonths: 6 })).toBe(true);
            expect(needs(media(), { stalledMonths: 6, statuses: ['RELEASING'] })).toBe(false);
            expect(needs(media({ status: 'FINISHED' }), { stalledMonths: 6 })).toBe(false);
            expect(needs(media({ averageScore: 40 }), { stalledMonths: 6, minScore: 60 })).toBe(false);
        });

        it('is off by default, stored only as 3 or 6, and counted', () => {
            expect(parseRecFilters('{}').stalledMonths).toBe(0);
            expect(parseRecFilters('{"stalledMonths":6}').stalledMonths).toBe(6);
            expect(parseRecFilters('{"stalledMonths":5}').stalledMonths).toBe(0);
            expect(countActiveFilters({ ...DEFAULT_REC_FILTERS, stalledMonths: 3 })).toBe(
                countActiveFilters(DEFAULT_REC_FILTERS) + 1,
            );
        });
    });

    it('lets unknown chapter counts pass the minimum', () => {
        expect(passes(media({ chapters: null }), { minChapters: 100 })).toBe(true);
        expect(passes(media({ chapters: 40 }), { minChapters: 50 })).toBe(false);
    });

    it('treats a missing score as 0', () => {
        expect(passes(media({ averageScore: null }), { minScore: 60 })).toBe(false);
        expect(passes(media({ averageScore: null }))).toBe(true);
    });

    it('gates adult titles', () => {
        expect(passes(media({ isAdult: true }))).toBe(false);
        expect(passes(media({ isAdult: true }), { showAdult: true })).toBe(true);
    });

    it('applies the hidden-gems popularity floor of 50', () => {
        expect(passes(media({ popularity: 49 }), { hiddenGems: true })).toBe(false);
        expect(passes(media({ popularity: 50 }), { hiddenGems: true })).toBe(true);
    });

    it("hides what's on my AniList unless the filter is off", () => {
        const seen = (filters = {}) =>
            passesFilters(media(), { ...DEFAULT_REC_FILTERS, ...filters }, EMPTY_LIBRARY_INDEX, {
                getSeenState: completedWhenOne,
            });

        expect(seen()).toBe(false);
        expect(seen({ hideOnMyList: false })).toBe(true);
        expect(passes(media())).toBe(true);
    });

    it('requires include tags (non-spoiler) and rejects exclude tags (any)', () => {
        expect(passes(media(), { tags: { Revenge: 'include' } })).toBe(true);
        expect(passes(media(), { tags: { Twist: 'include' } })).toBe(false);
        expect(passes(media(), { tags: { Twist: 'exclude' } })).toBe(false);
        expect(passes(media(), { tags: { Romance: 'exclude' } })).toBe(true);
        expect(
            passesFilters(media(), { ...DEFAULT_REC_FILTERS, tags: { Romance: 'include' } }, EMPTY_LIBRARY_INDEX, {
                applyTagFilters: false,
            }),
        ).toBe(true);
    });
});

const ids = (list: ScoredCandidate[]) => list.map(({ id }) => id);

describe('sortRecs', () => {
    const scored = (id: number, overrides: Partial<ScoredCandidate>) =>
        ({
            ...media({ id }),
            edgeRating: 0,
            sources: ['anilist'],
            vector: new Map(),
            bestMatch: 0,
            gem: 0,
            agreement: false,
            ...overrides,
        }) as ScoredCandidate;
    const items = [
        scored(1, {
            bestMatch: 0.2,
            gem: 0.9,
            averageScore: 90,
            popularity: 10,
            startDate: { year: 2010, month: 1, day: 1 },
        }),
        scored(2, { bestMatch: 0.9, gem: 0.1, averageScore: null, popularity: 500, startDate: null }),
        scored(3, {
            bestMatch: 0.5,
            gem: 0.5,
            averageScore: 70,
            popularity: 100,
            startDate: { year: 2024, month: 5, day: 2 },
        }),
    ];

    it('best match orders by bestMatch', () =>
        expect(ids(sortRecs(items, { sort: 'BEST', hiddenGems: false }))).toEqual([2, 3, 1]));
    it('hidden gems orders by gem score', () =>
        expect(ids(sortRecs(items, { sort: 'BEST', hiddenGems: true }))).toEqual([1, 3, 2]));
    it('top rated puts missing scores last', () =>
        expect(ids(sortRecs(items, { sort: 'SCORE', hiddenGems: false }))).toEqual([1, 3, 2]));
    it('most popular', () =>
        expect(ids(sortRecs(items, { sort: 'POPULARITY', hiddenGems: false }))).toEqual([2, 3, 1]));
    it('newest puts missing dates last', () =>
        expect(ids(sortRecs(items, { sort: 'NEWEST', hiddenGems: false }))).toEqual([3, 1, 2]));
});

describe('parseRecFilters / countActiveFilters', () => {
    it('returns defaults for missing or broken JSON', () => {
        expect(parseRecFilters(undefined)).toEqual(DEFAULT_REC_FILTERS);
        expect(parseRecFilters('{not json')).toEqual(DEFAULT_REC_FILTERS);
    });

    it('keeps valid values and drops unknown ones', () =>
        expect(
            parseRecFilters(
                JSON.stringify({
                    minScore: 70,
                    minChapters: 33,
                    types: ['MANHWA', 'NOPE', 'OEL'],
                    tags: { Revenge: 'include', X: 'maybe' },
                    sort: 'NEWEST',
                }),
            ),
        ).toEqual({
            ...DEFAULT_REC_FILTERS,
            minScore: 70,
            types: ['MANHWA', 'OEL'],
            tags: { Revenge: 'include' },
            sort: 'NEWEST',
        }));

    it('counts filters that differ from the defaults', () =>
        expect(
            countActiveFilters({
                ...DEFAULT_REC_FILTERS,
                minScore: 70,
                tags: { A: 'include', B: 'exclude' },
                sort: 'NEWEST',
            }),
        ).toBe(3));

    it('counts the AniList-list filter and its Planned sub-toggle', () => {
        expect(countActiveFilters({ ...DEFAULT_REC_FILTERS, hideOnMyList: false })).toBe(1);
        expect(countActiveFilters({ ...DEFAULT_REC_FILTERS, hidePlanned: true })).toBe(1);
        expect(countActiveFilters({ ...DEFAULT_REC_FILTERS, hideOnMyList: false, hidePlanned: true })).toBe(1);
    });

    it('defaults the new AniList-list filters for values saved before they existed', () =>
        expect(parseRecFilters(JSON.stringify({ minScore: 60 }))).toMatchObject({
            hideOnMyList: true,
            hidePlanned: false,
        }));
});

describe('getTagOptions', () => {
    it('lists non-spoiler tags, most common first, adult tags only when allowed', () => {
        const list = [
            media({
                tags: [
                    { name: 'Revenge', rank: 90 },
                    { name: 'Smut', rank: 50, isAdult: true },
                ],
            }),
            media({
                tags: [
                    { name: 'Revenge', rank: 60 },
                    { name: 'Action', rank: 70 },
                    { name: 'Twist', rank: 70, isGeneralSpoiler: true },
                ],
            }),
        ];

        expect(getTagOptions(list, false)).toEqual(['Revenge', 'Action']);
        expect(getTagOptions(list, true)).toEqual(['Revenge', 'Action', 'Smut']);
    });
});
