/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it } from 'vitest';
import {
    getIncludedLabels,
    getStoryTagsPath,
    parseStoryTags,
    toAniListStoryTags,
    toStoryTags,
    withStoryTag,
} from '@/features/tsuji/recs/storyTags.ts';

// Rows of https://api.mangabaka.org/v1/series/128 (Hand Jumper, 2026-12-31), cut down, plus an adult one.
const row = (id: number, name: string, path: string, weight: string, count: number, extra = {}) => ({
    id,
    name,
    name_path: path,
    weight,
    series_count: count,
    is_spoiler: false,
    content_rating: 'safe',
    ...extra,
});
const ROWS = [
    row(1, 'Full Color', 'Work Info > Format > Full Color', 'core', 90000),
    row(2, 'Based on a Novel', 'Derivative Work > Based on a Novel', 'core', 9000),
    row(3, 'Orphans', 'Characters > Orphans', 'incidental', 800),
    row(4, 'Dystopian', 'Setting > Dystopian', 'unweighted', 1500),
    row(5, 'Super Powers', 'Themes > Super Powers', 'core', 12000),
    row(6, 'Time Rewind', 'Themes > Time Manipulation > Time Rewind', 'core', 700),
    row(7, 'Military', 'Themes > Military', 'recurrent', 5000),
    row(8, 'Female Lead', 'Characters > Female Lead', 'defining', 40000),
    row(9, 'Blood as a Weapon', 'Themes > Blood as a Weapon', 'defining', 60, { is_spoiler: true }),
    row(10, 'Nudity', 'Content > Nudity', 'core', 3000, { content_rating: 'erotica' }),
];
const names = (tags: { name: string }[] | undefined) => tags?.map(({ name }) => name);

describe('toStoryTags', () => {
    it('puts the strongest and rarest first, without format, adaptation and adult tags, spoilers apart', () => {
        const result = toStoryTags(parseStoryTags({ data: { id: 128, tags_v2: ROWS } }), false);
        expect(names(result?.tags)).toEqual([
            'Time Rewind',
            'Super Powers',
            'Female Lead',
            'Military',
            'Dystopian',
            'Orphans',
        ]);
        expect(names(result?.spoilers)).toEqual(['Blood as a Weapon']);
    });

    it('shows adult tags with "Show adult titles"', () => {
        expect(names(toStoryTags(parseStoryTags({ data: { tags_v2: ROWS } }), true)?.tags)).toContain('Nudity');
    });

    it('reads the AniList lookup, and has nothing for a title without tags or without a match', () => {
        const lookup = {
            data: {
                series: [
                    { id: 128, tags_v2: ROWS },
                    { id: 9, tags_v2: [] },
                ],
            },
        };
        expect(parseStoryTags(lookup)).toHaveLength(ROWS.length);
        expect(parseStoryTags({ data: { series: [] } })).toEqual([]);
        expect(toStoryTags(parseStoryTags({ data: { id: 1, tags_v2: null } }), true)).toBeNull();
        expect(toStoryTags(parseStoryTags({ data: { tags_v2: ROWS.slice(0, 2) } }), true)).toBeNull();
    });
});

const tag = (name: string, rank: number, extra = {}) => ({
    name,
    rank,
    category: 'Theme-Fantasy',
    isAdult: false,
    isGeneralSpoiler: false,
    isMediaSpoiler: false,
    ...extra,
});

describe('toAniListStoryTags', () => {
    it('stands in with the story tags of the card', () => {
        const tags = [
            tag('Magic', 90),
            tag('Full Color', 95, { category: 'Technical' }),
            tag('Betrayal', 80, { isMediaSpoiler: true }),
            tag('Nudity', 70, { isAdult: true }),
        ];
        expect(toAniListStoryTags({ tags }, false)).toEqual({
            tags: [{ name: 'Magic' }],
            spoilers: [{ name: 'Betrayal' }],
            source: 'anilist',
        });
        expect(toAniListStoryTags({ tags: null }, false)).toBeNull();
    });
});

describe('getStoryTagsPath', () => {
    it('asks by AniList id, or by MangaBaka id for its own cards; Comick cards have neither', () => {
        expect(getStoryTagsPath({ id: 105398, siteUrl: 'https://anilist.co/manga/105398' })).toBe(
            '/v1/source/anilist/105398',
        );
        expect(getStoryTagsPath({ id: -128, siteUrl: 'https://mangabaka.org/128' })).toBe('/v1/series/128');
        expect(getStoryTagsPath({ id: -1000000128, siteUrl: 'https://comick.dev/comic/x' })).toBeNull();
    });
});

describe('withStoryTag', () => {
    const rewind = { name: 'Time Rewind', baka: { id: 6, path: 'Themes > Time Rewind' } };

    it('opens Discover on the tag alone, or adds it to the picks', () => {
        const alone = withStoryTag(rewind);
        expect(getIncludedLabels(alone)).toContain('Time Rewind');
        expect(Object.values(alone.baka ?? {})).toEqual([
            {
                state: 'include',
                label: 'Time Rewind',
                bakaTags: [{ id: 6, name: 'Time Rewind' }],
                path: rewind.baka.path,
            },
        ]);
        const added = withStoryTag({ name: 'Magic' }, { ...alone, genres: { Romance: 'exclude' } });
        expect(added.genres).toEqual({ Romance: 'exclude' });
        expect(added.tags).toEqual({ Magic: 'include' });
        expect(added.baka).toEqual(alone.baka);
        expect(getIncludedLabels(added)).not.toContain('Romance');
    });

    it("does not take a family chip's place", () => {
        const { baka } = withStoryTag({ name: 'System', baka: { id: 77, path: null } });
        expect(Object.keys(baka ?? {})).toEqual(['system:tag-77']);
    });
});
