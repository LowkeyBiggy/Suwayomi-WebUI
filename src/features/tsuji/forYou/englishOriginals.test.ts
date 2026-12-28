/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it } from 'vitest';
import type { NamedBakaTag } from '@/features/tsuji/forYou/englishOriginals.ts';
import {
    ENGLISH_TASTE_TAGS,
    findTagNamed,
    getEnglishWanted,
    getTasteNames,
    listTasteNames,
    onePerFranchise,
    parseEnglishSearch,
    passesChapterMinimum,
    scoreEnglishOriginals,
} from '@/features/tsuji/forYou/englishOriginals.ts';

// Rows as api.mangabaka.org answers them (2026-12-28).
const tagRow = (id: number, name: string, namePath: string, extra: Record<string, unknown> = {}) => ({
    id,
    parent_id: 1,
    merged_with: null,
    name,
    name_path: namePath,
    is_spoiler: false,
    is_genre: false,
    content_rating: 'safe',
    series_count: 100,
    ...extra,
});

const seriesTag = (id: number, namePath: string) => ({
    id,
    is_spoiler: false,
    parent_id: 1,
    name: namePath.split(' > ').pop(),
    name_path: namePath,
    content_rating: 'safe',
    weight: 'defining',
});

const seriesRow = (id: number, title: string | null, tags: unknown[] | null, extra: Record<string, unknown> = {}) => ({
    id,
    state: 'active',
    merged_with: null,
    title,
    description: `About ${title}`,
    status: 'releasing',
    content_rating: 'safe',
    type: 'oel',
    rating: 80,
    popularity: { global: { current: id } },
    total_chapters: '120',
    source: { anilist: { id: null } },
    tags_v2: tags,
    ...extra,
});

const MAGIC = seriesTag(121, 'World Building > Magic');
const MANA = seriesTag(4408, 'World Building > Magic > Mana');
const ACTION = seriesTag(39, 'Themes > Action');
const FANTASY = seriesTag(36, 'Settings > Fantasy');
const ISEKAI = seriesTag(94, 'Settings > Fantasy > Isekai');

const FOUND = new Map<string, NamedBakaTag | null>([
    ['Magic', { id: 121, path: 'World Building > Magic', isSafe: true }],
    ['Isekai', { id: 94, path: 'Settings > Fantasy > Isekai', isSafe: true }],
    ['Full Color', { id: 57, path: 'Work Info > Publication Medium > Full Color', isSafe: true }],
    ['Nudity', { id: 900, path: 'Sexual Content > Nudity', isSafe: false }],
    ['Cultivation', null],
    ['Action', { id: 39, path: 'Themes > Action', isSafe: true }],
    ['Fantasy', { id: 36, path: 'Settings > Fantasy', isSafe: true }],
]);

describe('English originals: what the row asks MangaBaka about', () => {
    it('the 12 strongest taste tags and the top two genres; the name list is the cache identity', () => {
        const weights = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`Tag ${index}`, 1 - index / 20]));
        const names = getTasteNames({ ...weights, Unliked: 0 }, ['Action', 'Fantasy', 'Drama']);

        expect(names.tags).toHaveLength(ENGLISH_TASTE_TAGS);
        expect(names.tags[0]).toEqual({ name: 'Tag 0', weight: 1 });
        expect(names.tags.at(-1)!.name).toBe('Tag 11');
        expect(names.genres).toEqual(['Action', 'Fantasy']);
        expect(listTasteNames(getTasteNames({ Magic: 0.5, Isekai: 1 }, ['Fantasy', 'Action']))).toEqual([
            'Isekai',
            'Magic',
            'Fantasy',
            'Action',
        ]);
        // A week stored before genres were kept has none.
        expect(getTasteNames({ Magic: 1 }, undefined).genres).toEqual([]);
    });

    it('finds the tag with exactly that name among the substring matches, skipping merged ones', () => {
        const answer = {
            status: 200,
            data: [
                tagRow(2001, 'Magic', 'Old > Magic', { merged_with: 121 }),
                tagRow(611, 'Magic School', 'Locations > School > Magic School'),
                tagRow(121, 'Magic', 'World Building > Magic'),
            ],
        };
        expect(findTagNamed(answer, 'Magic')).toEqual({ id: 121, path: 'World Building > Magic', isSafe: true });
        // AniList's spelling and MangaBaka's differ in punctuation only.
        expect(findTagNamed({ data: [tagRow(1, 'Sci Fi', 'Settings > Sci Fi')] }, 'Sci-Fi')?.id).toBe(1);
        expect(findTagNamed(answer, 'Mag')).toBeNull();
        expect(
            findTagNamed({ data: [tagRow(10, 'Hentai', 'X', { content_rating: 'pornographic' })] }, 'Hentai'),
        ).toEqual({ id: 10, path: 'X', isSafe: false });
        expect(findTagNamed({ data: null }, 'Magic')).toBeNull();
    });

    it('leaves out format tags, adult tags and names MangaBaka lacks; weighs against the strongest one left', () => {
        const names = getTasteNames({ 'Full Color': 1, Nudity: 0.9, Isekai: 0.8, Cultivation: 0.6, Magic: 0.4 }, [
            'Action',
            'Fantasy',
        ]);
        const wanted = getEnglishWanted(names, FOUND);

        expect(wanted.tags).toEqual([
            { name: 'Isekai', id: 94, path: 'Settings > Fantasy > Isekai', weight: 1 },
            { name: 'Magic', id: 121, path: 'World Building > Magic', weight: 0.5 },
        ]);
        expect(wanted.genres.map(({ name, id, weight }) => [name, id, weight])).toEqual([
            ['Action', 39, 0.5],
            ['Fantasy', 36, 0.5],
        ]);
    });

    it('a genre MangaBaka lacks: no genre search (one genre alone is a third of all English originals)', () => {
        const wanted = getEnglishWanted(getTasteNames({ Magic: 1 }, ['Action', 'Slice of Life']), FOUND);
        expect(wanted.genres).toEqual([]);
        expect(wanted.tags).toHaveLength(1);
    });
});

const wanted = getEnglishWanted(getTasteNames({ Isekai: 1, Magic: 0.5 }, ['Action', 'Fantasy']), FOUND);
const score = (rows: unknown[]) => scoreEnglishOriginals(parseEnglishSearch({ data: rows }).series, wanted);

describe('English originals: reading and scoring the searches', () => {
    it('reads a search page: series with their tags, merged entries skipped, the last page known by its `next`', () => {
        const page = parseEnglishSearch({
            pagination: { count: 3, next: null, page: 1, limit: 50 },
            data: [
                seriesRow(1238, 'The Beginning After the End', [ACTION, MAGIC, MANA], { rating: 85.2733 }),
                seriesRow(7, 'Merged Away', [ACTION], { merged_with: 1238 }),
                seriesRow(8, 'Untagged', null),
            ],
        });

        expect(page.hasNextPage).toBe(false);
        expect(page.series.map(({ series }) => series.id)).toEqual([1238, 8]);
        expect(page.series[0]).toMatchObject({
            series: { title: 'The Beginning After the End', type: 'oel', totalChapters: 120 },
            description: 'About The Beginning After the End',
            isTitled: true,
        });
        expect(page.series[0].tags).toEqual([
            { id: 39, path: 'Themes > Action' },
            { id: 121, path: 'World Building > Magic' },
            { id: 4408, path: 'World Building > Magic > Mana' },
        ]);
        expect(page.series[1].tags).toEqual([]);
        expect(parseEnglishSearch({ pagination: { next: 'https://x/?page=2' }, data: [] }).hasNextPage).toBe(true);
    });

    it('scores the taste tags a series has, both genres together, and its rating; strongest first', () => {
        const picks = score([
            // Popular, but only one genre and no taste tag: rating alone.
            seriesRow(1, 'Only Action', [ACTION], { rating: 90 }),
            // Both genres (Isekai sits under Fantasy), Isekai and a tag under Magic.
            seriesRow(2, 'Everything', [ACTION, ISEKAI, MANA], { rating: 70 }),
            seriesRow(3, 'Just Magic', [MAGIC], { rating: null }),
            seriesRow(4, 'Both Genres', [ACTION, FANTASY], { rating: 60 }),
        ]);

        expect(picks.map(({ media, score: value, matched }) => [media.title?.userPreferred, value, matched])).toEqual([
            ['Everything', 2.7, ['Isekai', 'Magic', 'Action', 'Fantasy']],
            // Half a taste tag for the genres: just above a rating alone, below any card with a strong tag.
            ['Both Genres', 1.1, ['Action', 'Fantasy']],
            ['Only Action', 0.9, []],
            ['Just Magic', 0.5, ['Magic']],
        ]);
    });

    it('a card per series: an English original, MangaBaka page, its own synopsis, no AniList id', () => {
        const [pick] = score([seriesRow(128, 'Hand Jumper', [ACTION], { rating: 83.345, total_chapters: '134' })]);
        expect(pick.media).toMatchObject({
            id: -128,
            siteUrl: 'https://mangabaka.org/128',
            countryOfOrigin: 'US',
            averageScore: 83,
            chapters: 134,
            description: 'About Hand Jumper',
            isAdult: false,
        });
    });

    it('drops untitled series and repeats (the two searches overlap; two entries can share an AniList id)', () => {
        const picks = score([
            seriesRow(1, 'Kept', [MAGIC]),
            seriesRow(1, 'Kept', [MAGIC]),
            seriesRow(2, '  ', [MAGIC]),
            seriesRow(3, 'Unknown Title 3', [MAGIC]),
            seriesRow(4, null, [MAGIC]),
            seriesRow(5, 'Linked', [MAGIC], { source: { anilist: { id: 777 } } }),
            seriesRow(6, 'Linked Again', [MAGIC], { source: { anilist: { id: 777 } } }),
        ]);
        expect(picks.map(({ media }) => media.id)).toEqual([-1, 777]);
    });

    it('equal scores keep the order of the searches (most popular first)', () => {
        const picks = score([seriesRow(30, 'First', [MAGIC]), seriesRow(10, 'Second', [MAGIC])]);
        expect(picks.map(({ media }) => media.id)).toEqual([-30, -10]);
    });
});

const titled = (language: string, traits: string[]) => ({
    language,
    traits,
    title: 'x',
    note: null,
    is_primary: true,
});
const titlesRead = (rows: unknown[]) => parseEnglishSearch({ data: rows }).series.map(({ series }) => series.title);

describe('English originals: comics first published in another language', () => {
    it('skips a series whose language is not English and whose only native title is in that language', () => {
        expect(
            titlesRead([
                seriesRow(1, 'Radiant', [MAGIC], {
                    original_language: 'fr',
                    titles: [titled('en', ['official']), titled('fr', ['native']), titled('ru', [])],
                }),
                seriesRow(2, 'Hero With Another Opinion', [MAGIC], {
                    original_language: 'ru',
                    titles: [titled('en', []), titled('ru', ['native'])],
                }),
                seriesRow(3, 'Kept', [MAGIC], { original_language: 'en', titles: [titled('en', ['native'])] }),
            ]),
        ).toEqual(['Kept']);
    });

    it("keeps English webtoons MangaBaka's language is wrong about: no native title in that language", () => {
        expect(
            titlesRead([
                // As MangaBaka has them (2026-12-28): "ja" and "id" on comics written in English.
                seriesRow(1, 'The Primal Hunter', [MAGIC], {
                    original_language: 'ja',
                    titles: [titled('en', ['official'])],
                }),
                seriesRow(2, 'The Beginning After the End', [MAGIC], {
                    original_language: 'id',
                    titles: [titled('ko', []), titled('es', ['official'])],
                }),
                seriesRow(3, 'Both Native', [MAGIC], {
                    original_language: 'fr',
                    titles: [titled('fr', ['native']), titled('en', ['native'])],
                }),
                seriesRow(4, 'Native Elsewhere', [MAGIC], {
                    original_language: 'fr',
                    titles: [titled('de', ['native'])],
                }),
                seriesRow(5, 'No Language', [MAGIC], { original_language: null, titles: [titled('fr', ['native'])] }),
                seriesRow(6, 'No Titles', [MAGIC], { original_language: 'fr' }),
            ]),
        ).toEqual([
            'The Primal Hunter',
            'The Beginning After the End',
            'Both Native',
            'Native Elsewhere',
            'No Language',
            'No Titles',
        ]);
    });
});

describe('English originals: one card per franchise', () => {
    const kept = (...titles: string[]) =>
        onePerFranchise(score(titles.map((title, index) => seriesRow(index + 1, title, [MAGIC])))).map(
            ({ media }) => media.title?.userPreferred,
        );

    it('keeps the first pick of a franchise: the title up to ": " or a spaced dash', () => {
        expect(
            kept(
                'Avatar: The Last Airbender - The Search',
                'Avatar: The Last Airbender',
                'AVATAR: The Last Airbender - The Rift',
                'The Legend of Korra: Turf Wars',
                'The Legend of Korra \u2013 Ruins of the Empire',
                'The Legend of Korra \u2014 Patterns in Time',
                'The Last Airbender',
                'unOrdinary',
            ),
        ).toEqual([
            'Avatar: The Last Airbender - The Search',
            'The Legend of Korra: Turf Wars',
            'The Last Airbender',
            'unOrdinary',
        ]);
    });

    it('a lead under 4 characters is no franchise, and a dash inside a word is no break', () => {
        expect(kept('Re: Life', 'Re: Monster', 'Spider-Man', 'Spider-Gwen', 'Saga: One', 'Saga: Two')).toEqual([
            'Re: Life',
            'Re: Monster',
            'Spider-Man',
            'Spider-Gwen',
            'Saga: One',
        ]);
    });
});

describe('English originals: the chapter minimum', () => {
    it('a card without a chapter count fails any minimum, and passes when there is none', () => {
        expect(passesChapterMinimum({ chapters: null }, 0)).toBe(true);
        expect(passesChapterMinimum({ chapters: null }, 20)).toBe(false);
        expect(passesChapterMinimum({ chapters: 19 }, 20)).toBe(false);
        expect(passesChapterMinimum({ chapters: 50 }, 50)).toBe(true);
    });
});
