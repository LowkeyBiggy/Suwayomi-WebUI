/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicType, RecMedia } from '@/features/tsuji/recs/Recs.types.ts';

vi.mock('@/features/tsuji/services/TsujiCache.ts', () => ({
    TsujiCache: { get: () => null, set: () => {}, remove: () => {} },
}));

const {
    buildSimilarPath,
    CHIP_RAIL_SIZE,
    getSeedType,
    parseSimilarAnswer,
    RAIL_SIZE,
    SERVICE_ITEMS,
    takeRail,
    toBakaSeries,
} = await import('@/features/tsuji/similar/v2/similarApi.ts');
const { fetchSimilar, resetSimilarCache } = await import('@/features/tsuji/similar/v2/similarClient.ts');
const { getComicType } = await import('@/features/tsuji/recs/media.ts');
const { DEFAULT_REC_FILTERS, EMPTY_LIBRARY_INDEX, passesFilters } = await import('@/features/tsuji/recs/filters.ts');
const { MatchedAniListIds } = await import('@/features/tsuji/recs/matchedAniListIds.ts');
const { toServiceCard } = await import('@/features/tsuji/similar/v2/useServiceCards.ts');
const {
    appendPage,
    canPage,
    getPagingStep,
    getThemeKey,
    groupByMatched,
    isHiddenNoteShown,
    markFailed,
    markLoading,
    MAX_PAGES_IN_A_ROW,
    startList,
    toggleTheme,
    withoutChosenThemes,
} = await import('@/features/tsuji/similar/v2/similarPaging.ts');
const { mergeTagRecall } = await import('@/features/tsuji/recs/tagRecall.ts');
const { buildHydrateQuery } = await import('@/features/tsuji/recs/aniListQueries.ts');

// The Eternal Club answer as the service sent it (2026-12-27), trimmed to two items.
const ETERNAL_CLUB = {
    v: 1,
    seed: {
        baka: 8202,
        title: 'Eternal Club',
        type: 'manhua',
        anilist: 143956,
        mal: null,
        source: 'index',
        match: 'id',
    },
    chips: [{ id: 311, name: 'Time Manipulation' }, { id: 12, name: 'Murim' }, { name: 'no id' }],
    hooks: [],
    chip: null,
    items: [
        {
            baka: 125,
            title: 'The Legendary Return',
            type: 'manhwa',
            year: 2021,
            rating: 65.3,
            ratings: 2033,
            content_rating: 'safe',
            anilist: 142936,
            mal: 148619,
            ids: { anilist: 142936, my_anime_list: 148619 },
            why: ['Trading', 'Economics'],
            via: ['tags', 'readers'],
            score: 0.3741,
            url: 'https://mangabaka.org/manhwa/125/The-Legendary-Return',
            cover: 'https://cdn.mangabaka.org/plain/w360/a.jpg',
            desc: 'A trader returns.',
        },
        {
            baka: 128,
            title: 'Hand Jumper',
            type: 'oel',
            year: 2020,
            rating: 70,
            content_rating: 'safe',
            anilist: null,
            mal: null,
            ids: {},
            why: ['Time Manipulation'],
            via: ['tags'],
            url: 'https://mangabaka.org/oel/128/Hand-Jumper',
            cover: null,
            desc: null,
        },
        { baka: 128, title: 'Hand Jumper (repeat)' },
        { title: 'no id' },
    ],
    partial: false,
    attribution: 'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0.',
    attribution_url: 'https://mangabaka.org',
};

describe('Similar service answers (Similar v2)', () => {
    it("reads items in the service's order (each once), chips (up to 8), partial and the credit", () => {
        const answer = parseSimilarAnswer(ETERNAL_CLUB)!;
        expect(answer.items.map(({ baka }) => baka)).toEqual([125, 128]);
        expect(answer.items[0]).toMatchObject({
            anilist: 142936,
            mal: 148619,
            why: ['Trading', 'Economics'],
            via: ['tags', 'readers'],
            rating: 65.3,
        });
        expect(answer.items[1]).toMatchObject({ anilist: null, type: 'oel', why: ['Time Manipulation'] });
        expect(answer.chips).toEqual([
            { id: 311, name: 'Time Manipulation' },
            { id: 12, name: 'Murim' },
        ]);
        expect(answer).toMatchObject({ partial: false, attributionUrl: 'https://mangabaka.org', chip: null });
        expect(
            parseSimilarAnswer({
                ...ETERNAL_CLUB,
                chips: Array.from({ length: 12 }, (_, id) => ({ id: id + 1, name: `c${id}` })),
            })!.chips,
        ).toHaveLength(8);
        expect(parseSimilarAnswer({ ...ETERNAL_CLUB, partial: true })!.partial).toBe(true);
        expect(parseSimilarAnswer({ error: 'no_match' })).toBeNull();
    });

    it('calls: by AniList id, else by title (and type when known), one page of 60 from an offset', () => {
        expect(buildSimilarPath({ anilistId: 143956 }, [], 0)).toBe('/similar/v1/by-anilist/143956?n=60&offset=0');
        expect(buildSimilarPath({ anilistId: 143956 }, [], 120)).toBe('/similar/v1/by-anilist/143956?n=60&offset=120');
        expect(buildSimilarPath({ title: 'Hand Jumper', type: 'oel' }, [], 0)).toBe(
            '/similar/v1/by-title?q=Hand+Jumper&type=oel&n=60&offset=0',
        );
        expect(buildSimilarPath({ title: 'A & B', type: null }, [], 60)).toBe(
            '/similar/v1/by-title?q=A+%26+B&n=60&offset=60',
        );
    });

    it('themes: `chip=` for one (a service without several themes reads it too), `chips=` for two or more', () => {
        expect(buildSimilarPath({ anilistId: 143956 }, [311], 0)).toBe(
            '/similar/v1/by-anilist/143956?n=60&offset=0&chip=311',
        );
        expect(buildSimilarPath({ anilistId: 143956 }, [311, 3084], 0)).toBe(
            '/similar/v1/by-anilist/143956?n=60&offset=0&chips=311,3084',
        );
        // The order of the taps does not matter: one call, one list, per set.
        expect(buildSimilarPath({ anilistId: 143956 }, [5005, 311, 3084, 311], 60)).toBe(
            '/similar/v1/by-anilist/143956?n=60&offset=60&chips=311,3084,5005',
        );
        expect(buildSimilarPath({ title: 'Eternal Club', type: 'manhua' }, [3084, 311], 0)).toBe(
            '/similar/v1/by-title?q=Eternal+Club&type=manhua&n=60&offset=0&chips=311,3084',
        );
    });

    it('the rail refills past hidden cards: the first 24 the filters leave, in order; fewer when the answer runs out', () => {
        // Shadow System on the owner's filters (r3473): 10 of the first 24 hidden left 14 cards and no refill.
        const cards = Array.from({ length: SERVICE_ITEMS }, (_, index) => index);
        const isHidden = (card: number) => card < RAIL_SIZE && card % 5 < 2;
        const rail = takeRail(cards, (card) => !isHidden(card), RAIL_SIZE);
        expect(cards.slice(0, RAIL_SIZE).filter(isHidden)).toHaveLength(10);
        expect(rail).toHaveLength(RAIL_SIZE);
        expect(rail).toEqual(cards.filter((card) => !isHidden(card)).slice(0, RAIL_SIZE));
        expect(rail.at(-1)).toBe(33);
        expect(takeRail(cards.slice(0, 30), (card) => card % 3 === 0, RAIL_SIZE)).toHaveLength(10);
        expect(takeRail(cards, () => true, CHIP_RAIL_SIZE)).toHaveLength(CHIP_RAIL_SIZE);
    });

    it('the seed type from the genres when they say it', () => {
        expect(getSeedType(['Action', 'Manhwa'])).toBe('manhwa');
        expect(getSeedType(['Webtoons'])).toBe('manhwa');
        expect(getSeedType(['Manhua'])).toBe('manhua');
        expect(getSeedType(['Manga', 'Shounen'])).toBe('manga');
        expect(getSeedType(['Action'])).toBeNull();
        expect(getSeedType(null)).toBeNull();
    });

    it('cards: the AniList card when it has an id (AniList details win), else a MangaBaka card opening its page', () => {
        const [legendary, handJumper] = parseSimilarAnswer(ETERNAL_CLUB)!.items;
        const bare = toServiceCard(legendary, null);
        expect(bare).toMatchObject({
            id: 142936,
            idMal: 148619,
            averageScore: 65,
            countryOfOrigin: 'KR',
            startDate: { year: 2021 },
            description: 'A trader returns.',
            reason: { why: ['Trading', 'Economics'], readers: true },
        });
        const details = { ...bare, siteUrl: 'https://anilist.co/manga/142936', status: 'RELEASING', popularity: 9000 };
        expect(toServiceCard(legendary, details as RecMedia)).toMatchObject({
            id: 142936,
            siteUrl: 'https://anilist.co/manga/142936',
            status: 'RELEASING',
            popularity: 9000,
        });
        const card = toServiceCard(handJumper, null);
        expect(card).toMatchObject({
            id: -128,
            siteUrl: 'https://mangabaka.org/oel/128/Hand-Jumper',
            title: { english: 'Hand Jumper' },
            reason: { why: ['Time Manipulation'], readers: false },
        });
        expect(toBakaSeries({ ...handJumper, contentRating: 'erotica' }).isAdult).toBe(true);
    });

    it('an English original (oel) has a type: hidden by Manhwa + Manhua alone, shown once English original is on', () => {
        const [legendary, handJumper] = parseSimilarAnswer(ETERNAL_CLUB)!.items;
        const card = toServiceCard(handJumper, null);
        const passes = (media: RecMedia, types: ComicType[]) =>
            passesFilters(media, { ...DEFAULT_REC_FILTERS, types }, EMPTY_LIBRARY_INDEX);
        expect(getComicType(card.countryOfOrigin)).toBe('OEL');
        expect(passes(card, [])).toBe(true);
        expect(passes(card, ['MANHWA', 'MANHUA'])).toBe(false);
        expect(passes(card, ['MANHWA', 'MANHUA', 'OEL'])).toBe(true);
        expect(passes(toServiceCard(legendary, null), ['OEL'])).toBe(false);
    });
});

/** A page as a service with paging sends it: `count` cards from `offset` of a list of `total`. */
const pageOf = (
    offset: number,
    count: number,
    total: number,
    {
        selected = [] as { id: number; name: string }[],
        matched = (_position: number): number | undefined => undefined,
    } = {},
) => ({
    ...ETERNAL_CLUB,
    chip: selected.length === 1 ? selected[0].id : null,
    selected,
    offset,
    total,
    next_offset: offset + count < total ? offset + count : null,
    build: { rank: 2 },
    items: Array.from({ length: count }, (_, index) => ({
        ...ETERNAL_CLUB.items[0],
        baka: 1000 + offset + index,
        title: `Card ${offset + index + 1}`,
        anilist: 50_000 + offset + index,
        ids: { anilist: 50_000 + offset + index },
        matched: matched(offset + index),
    })),
});

const card = (id: number, matched: number | null) => ({ id, matched });

describe('Similar: several themes and a list that keeps going', () => {
    const TIME = { id: 311, name: 'Time Manipulation' };
    const MONEY = { id: 3084, name: 'Money' };
    const TRADING = { id: 5005, name: 'Trading' };

    it('reads total, next_offset, selected, matched and build.rank from a page', () => {
        const page = parseSimilarAnswer(
            pageOf(60, 60, 3537, { selected: [TIME, MONEY], matched: (position) => (position < 84 ? 2 : 1) }),
        )!;
        expect(page).toMatchObject({ total: 3537, nextOffset: 120, rank: 2, selected: [TIME, MONEY], chip: null });
        expect(page.items).toHaveLength(60);
        expect(page.items[0].matched).toBe(2);
        expect(page.items[24].matched).toBe(1);
        // The last page: next_offset null.
        expect(parseSimilarAnswer(pageOf(3480, 57, 3537))!.nextOffset).toBeNull();
        // The default list: no themes, no matched.
        const first = parseSimilarAnswer(pageOf(0, 60, 7199))!;
        expect(first).toMatchObject({ selected: [], total: 7199, nextOffset: 60 });
        expect(first.items[0].matched).toBeNull();
    });

    it('paging: pages go on the end in order, the list ends at next_offset null', () => {
        let list = startList(parseSimilarAnswer(pageOf(0, 60, 150))!);
        expect(list).toMatchObject({ nextOffset: 60, status: 'idle' });
        expect(list.items).toHaveLength(60);

        list = markLoading(list);
        expect(list.status).toBe('loading');
        list = appendPage(list, parseSimilarAnswer(pageOf(60, 60, 150))!, 60);
        expect(list).toMatchObject({ nextOffset: 120, status: 'idle' });
        expect(list.items.map(({ title }) => title)).toEqual(Array.from({ length: 120 }, (_, i) => `Card ${i + 1}`));

        list = appendPage(markLoading(list), parseSimilarAnswer(pageOf(120, 30, 150))!, 120);
        expect(list.nextOffset).toBeNull();
        expect(list.items).toHaveLength(150);
        // The first page's answer stays the list's own (chips, credit).
        expect(list.first.chips).toEqual([
            { id: 311, name: 'Time Manipulation' },
            { id: 12, name: 'Murim' },
        ]);
    });

    it('paging: a card already in the list is dropped (the index was rebuilt between two pages)', () => {
        const list = startList(parseSimilarAnswer(pageOf(0, 60, 200))!);
        // The rebuild moved everything down by three: the page starts with three cards of the first page.
        const shifted = parseSimilarAnswer(pageOf(57, 60, 200))!;
        const next = appendPage(list, shifted, 60);
        expect(next.items).toHaveLength(117);
        expect(new Set(next.items.map(({ baka }) => baka)).size).toBe(117);
        // Two MangaBaka entries of one AniList series are one card.
        const twin = { ...shifted.items[10], baka: 999_999 };
        expect(appendPage(list, { ...shifted, items: [twin, ...shifted.items] }, 60).items).toHaveLength(117);
        // A page of nothing but repeats adds nothing and still moves on.
        const repeat = appendPage(list, parseSimilarAnswer(pageOf(0, 60, 200))!, 60);
        expect(repeat.items).toHaveLength(60);
        expect(repeat.nextOffset).toBeNull();
    });

    it('paging: a failed page keeps the list and can be asked for again; an offset that does not move ends it', () => {
        const list = startList(parseSimilarAnswer(pageOf(0, 60, 200))!);
        const failed = markFailed(markLoading(list));
        expect(failed).toMatchObject({ status: 'failed', nextOffset: 60 });
        expect(failed.items).toBe(list.items);
        const retried = appendPage(markLoading(failed), parseSimilarAnswer(pageOf(60, 60, 200))!, 60);
        expect(retried).toMatchObject({ status: 'idle', nextOffset: 120 });
        expect(retried.items).toHaveLength(120);
        // A page that says "next: where you just asked" would loop.
        const stuck = { ...parseSimilarAnswer(pageOf(60, 60, 200))!, nextOffset: 60 };
        expect(appendPage(list, stuck, 60).nextOffset).toBeNull();
    });

    it('when to ask for the next page: a screen not full or the end near, three pages in a row at most', () => {
        const more = { nextOffset: 60, status: 'idle' } as const;
        const step = (overrides: Partial<Parameters<typeof getPagingStep>[0]>) =>
            getPagingStep({ list: more, isSettled: true, wantsMore: true, pagesInARow: 0, ...overrides });
        expect(MAX_PAGES_IN_A_ROW).toBe(3);
        expect(step({})).toBe('load');
        expect(step({ pagesInARow: 2 })).toBe('load');
        // Three pages in a row brought too little: "Keep looking" takes over.
        expect(step({ pagesInARow: 3 })).toBe('paused');
        // Enough on screen and the end out of sight.
        expect(step({ wantsMore: false })).toBe('wait');
        expect(step({ wantsMore: false, pagesInARow: 3 })).toBe('wait');
        // A page on its way, or its cards still without chapter counts: wait for it.
        expect(step({ list: { nextOffset: 60, status: 'loading' } })).toBe('wait');
        expect(step({ isSettled: false })).toBe('wait');
        // The list has ended.
        expect(step({ list: { nextOffset: null, status: 'idle' } })).toBe('wait');
        // A failed page waits for the reader ("Keep looking", or scrolling to the end again).
        expect(step({ list: { nextOffset: 60, status: 'failed' }, pagesInARow: 1 })).toBe('paused');
        expect(step({ list: { nextOffset: 60, status: 'failed' }, pagesInARow: 0 })).toBe('load');
    });

    it('theme chips add up; each set has one key whatever the order of the taps', () => {
        expect(toggleTheme([], 311, true)).toEqual([311]);
        expect(toggleTheme([311], 3084, true)).toEqual([311, 3084]);
        expect(toggleTheme([311, 3084], 5005, true)).toEqual([311, 3084, 5005]);
        expect(toggleTheme([311, 3084, 5005], 5005, true)).toEqual([311, 3084]);
        expect(toggleTheme([311, 3084], 311, true)).toEqual([3084]);
        expect(getThemeKey([5005, 311, 3084])).toBe(getThemeKey([311, 3084, 5005]));
        expect(getThemeKey([311, 3084])).toBe('311,3084');
        expect(getThemeKey([])).toBe('');
    });

    it('group labels: all of the chosen themes first, then one fewer, down to "mentions"; none for one theme', () => {
        const three = [card(1, 3), card(2, 3), card(3, 3), card(4, 2), card(5, 2), card(6, 1), card(7, 0)];
        expect(groupByMatched(three, 3).map(({ matched, cards }) => [matched, cards.map(({ id }) => id)])).toEqual([
            [3, [1, 2, 3]],
            [2, [4, 5]],
            [1, [6]],
            [0, [7]],
        ]);
        // A group the filters emptied is left out; a card without a count only mentions the themes.
        expect(groupByMatched([card(1, 2), card(2, 0), card(3, null)], 2).map(({ matched }) => matched)).toEqual([
            2, 0,
        ]);
        // One theme or none: one list, no label.
        expect(groupByMatched([card(1, 1), card(2, 0)], 1)).toEqual([
            { matched: null, cards: [card(1, 1), card(2, 0)] },
        ]);
        expect(groupByMatched([card(1, null)], 0)).toEqual([{ matched: null, cards: [card(1, null)] }]);
        expect(groupByMatched([], 2)).toEqual([]);
    });

    it('reason lines in a theme list leave the chosen themes out', () => {
        expect(withoutChosenThemes(['Time Manipulation', 'Money', 'Regression'], [TIME, MONEY])).toEqual([
            'Regression',
        ]);
        expect(withoutChosenThemes(['time manipulation ', 'Trading'], [TIME])).toEqual(['Trading']);
        expect(withoutChosenThemes(['Trading'], [])).toEqual(['Trading']);
        const item = { ...parseSimilarAnswer(ETERNAL_CLUB)!.items[0], why: ['Trading', 'Economics'], matched: 2 };
        expect(toServiceCard(item, null, [TRADING])).toMatchObject({
            reason: { why: ['Economics'], readers: true },
            matched: 2,
        });
    });

    it('"hidden by your filters" shows when the filters hide half or more of what is loaded', () => {
        expect(isHiddenNoteShown(42, 60)).toBe(true);
        expect(isHiddenNoteShown(30, 60)).toBe(true);
        expect(isHiddenNoteShown(12, 60)).toBe(false);
        expect(isHiddenNoteShown(0, 0)).toBe(false);
    });

    it("a service without paging (today's recorded answer, no `total`): one theme at a time, one call, no paging", () => {
        const answer = parseSimilarAnswer(ETERNAL_CLUB)!;
        expect(answer).toMatchObject({ total: null, nextOffset: null, selected: [], rank: null });
        expect(canPage(answer)).toBe(false);
        expect(canPage(parseSimilarAnswer(pageOf(0, 60, 150))!)).toBe(true);
        // Even with a next_offset in it, an answer without `total` is the whole list.
        expect(parseSimilarAnswer({ ...ETERNAL_CLUB, next_offset: 60 })!.nextOffset).toBeNull();

        // The same cards as before, and nothing more to ask for.
        const list = startList(answer);
        expect(list.items.map(({ baka }) => baka)).toEqual([125, 128]);
        expect(list.nextOffset).toBeNull();
        expect(getPagingStep({ list, isSettled: true, wantsMore: true, pagesInARow: 0 })).toBe('wait');

        // Single-select: another chip replaces the active one, the same chip again goes back to all.
        expect(toggleTheme([], 311, false)).toEqual([311]);
        expect(toggleTheme([311], 12, false)).toEqual([12]);
        expect(toggleTheme([12], 12, false)).toEqual([]);
        // The one theme goes out as `chip=`, which that service reads.
        expect(buildSimilarPath({ anilistId: 143956 }, toggleTheme([311], 12, false), 0)).toBe(
            '/similar/v1/by-anilist/143956?n=60&offset=0&chip=12',
        );
        // No group label and the reason line as it was (the chosen theme is not taken out).
        expect(groupByMatched(list.items, 1)).toHaveLength(1);
        expect(toServiceCard(list.items[1], null).reason).toEqual({ why: ['Time Manipulation'], readers: false });
    });
});

describe("the relay's rate limit (503 with an HTML body)", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        resetSimilarCache();
    });

    it('is no answer: the body is never read, nothing is cached, the same page can be asked for again', async () => {
        const readBody = vi.fn(() => Promise.reject(new SyntaxError('Unexpected token <')));
        const limited = { status: 503, json: readBody, text: readBody };
        const page = { status: 200, json: () => Promise.resolve(pageOf(60, 60, 200)) };
        const fetchMock = vi.fn().mockResolvedValueOnce(limited).mockResolvedValueOnce(page);
        vi.stubGlobal('fetch', fetchMock);

        const list = startList(parseSimilarAnswer(pageOf(0, 60, 200))!);
        const path = buildSimilarPath({ anilistId: 143956 }, [], list.nextOffset!);
        expect(await fetchSimilar('http://relay.test', path, { cache: false })).toBeNull();
        expect(readBody).not.toHaveBeenCalled();
        const failed = markFailed(markLoading(list));
        expect(failed.items).toBe(list.items);

        const retried = await fetchSimilar('http://relay.test', path, { cache: false });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(appendPage(markLoading(failed), retried!, 60).items).toHaveLength(120);
    });
});

describe('AniList ids matched this session (the id save may fail)', () => {
    it('keeps the match per manga', () => {
        MatchedAniListIds.reset();
        expect(MatchedAniListIds.get(50)).toBeNull();
        MatchedAniListIds.set(50, 205175);
        MatchedAniListIds.set(51, 7);
        expect(MatchedAniListIds.get(50)).toBe(205175);
        expect(MatchedAniListIds.get(51)).toBe(7);
    });
});

const recallMedia = (id: number, popularity = 0) => ({ id, popularity }) as RecMedia;

describe('fallback tag recall (Similar v2)', () => {
    it('one page per tag, merged: summed seed-tag rank first, then popularity, the seed left out', () => {
        const merged = mergeTagRecall(
            [
                { tag: 'Medicine', rank: 90, media: [recallMedia(1), recallMedia(2, 50), recallMedia(99)] },
                { tag: 'Doctors', rank: 80, media: [recallMedia(2, 50), recallMedia(3, 500)] },
                { tag: 'Reincarnation', rank: 60, media: [recallMedia(4, 10), recallMedia(5, 20)] },
            ],
            99,
        );
        expect(merged.map(({ id }) => id)).toEqual([2, 1, 3, 5, 4]);
    });

    it('the query asks one aliased page per tag (tag, not tag_in) and the MAL page', () => {
        const query = buildHydrateQuery(4);
        expect(query.match(/t\d: Page\(perPage: 25\)/g)).toHaveLength(4);
        expect(query).toContain('media(tag: $t3, type: MANGA, sort: [POPULARITY_DESC], minimumTagRank: 60)');
        expect(query).not.toContain('tag_in');
        expect(query).toContain('mal: Page(perPage: 25) @include(if: $withMal)');
        expect(buildHydrateQuery(0)).not.toContain('t0:');
    });
});
