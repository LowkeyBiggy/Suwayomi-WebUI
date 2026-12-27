/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it, vi } from 'vitest';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';

vi.mock('@/features/tsuji/services/TsujiCache.ts', () => ({
    TsujiCache: { get: () => null, set: () => {}, remove: () => {} },
}));

const { buildSimilarPath, getSeedType, parseSimilarAnswer, toBakaSeries } =
    await import('@/features/tsuji/similar/v2/similarApi.ts');
const { toServiceCard } = await import('@/features/tsuji/similar/v2/useServiceCards.ts');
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

    it('calls: by AniList id, else by title (and type when known); a chip asks for 48', () => {
        expect(buildSimilarPath({ anilistId: 143956 }, null)).toBe('/similar/v1/by-anilist/143956?n=24');
        expect(buildSimilarPath({ anilistId: 143956 }, 311)).toBe('/similar/v1/by-anilist/143956?n=48&chip=311');
        expect(buildSimilarPath({ title: 'Hand Jumper', type: 'oel' }, null)).toBe(
            '/similar/v1/by-title?q=Hand+Jumper&type=oel&n=24',
        );
        expect(buildSimilarPath({ title: 'A & B', type: null }, null)).toBe('/similar/v1/by-title?q=A+%26+B&n=24');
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
