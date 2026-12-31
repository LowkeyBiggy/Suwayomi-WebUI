/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { DiscoverSelection } from '@/features/tsuji/discover/discoverQuery.ts';
import { EMPTY_SELECTION } from '@/features/tsuji/discover/discoverQuery.ts';
import { getVisibleTags, isMangaBakaUrl, isSpoilerTag, isTechnicalTag } from '@/features/tsuji/recs/media.ts';
import type { RecMedia, RecTag } from '@/features/tsuji/recs/Recs.types.ts';
import { BAKA_FAMILIES, getChipTags, SAFE_RATINGS } from '@/features/tsuji/tags/baka.ts';
import { normalizeTagKey } from '@/features/tsuji/tags/tagKeys.ts';

/*
 * The preview's tag list: what a story is about, from MangaBaka's tags (30 to 400 a title, AniList has about 10 to 20).
 * Same rules as Makimono's `StoryTags.kt`.
 */

/** A tag in the preview's list; without `baka` it is one of AniList's. */
export type StoryTag = { name: string; baka?: { id: number; path: string | null } };

export type StoryTags = { tags: StoryTag[]; spoilers: StoryTag[]; source: 'mangabaka' | 'anilist' };

/** A row of a series' `tags_v2`, with what the list needs. */
export type BakaStoryTag = {
    id: number;
    name: string;
    path: string | null;
    count: number;
    weight: string | null;
    isSpoiler: boolean;
    isAdult: boolean;
};

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** The tags of a `/v1/series/{id}` answer, or of the first series in a `/v1/source/anilist/{id}` one. */
export const parseStoryTags = (json: unknown): BakaStoryTag[] => {
    const data = asRecord(asRecord(json).data);
    const { tags_v2: rows } = asRecord(Array.isArray(data.series) ? data.series[0] : data);
    return (Array.isArray(rows) ? rows : []).flatMap((row) => {
        const { id, name, name_path: path, series_count: count, weight, content_rating: rating } = asRecord(row);
        if (typeof id !== 'number' || typeof name !== 'string' || !name) {
            return [];
        }
        return [
            {
                id,
                name,
                path: typeof path === 'string' ? path : null,
                count: typeof count === 'number' ? count : 0,
                weight: typeof weight === 'string' ? weight : null,
                isSpoiler: asRecord(row).is_spoiler === true,
                isAdult: typeof rating === 'string' && !SAFE_RATINGS.includes(rating),
            },
        ];
    });
};

/** Format and adaptations (Full Color, Longstrip, Based on a Novel): nothing about the story. */
const NOT_STORY = new Set(['Work Info', 'Derivative Work']);

/**
 * How much of the story a tag is. Most tags of a less read title are "unweighted" (nobody rated them), so they rank
 * above the ones known to be in passing.
 */
const WEIGHT_ORDER: Record<string, number> = { core: 0, defining: 1, recurrent: 2, unweighted: 3, incidental: 4 };
const weightOrder = ({ weight }: BakaStoryTag) => WEIGHT_ORDER[weight ?? 'unweighted'] ?? WEIGHT_ORDER.unweighted;

/** By weight, then rarest first: "Necromancer" says more than "Fantasy". Null when there is nothing to show. */
export const toStoryTags = (all: BakaStoryTag[], showAdult: boolean): StoryTags | null => {
    const shown = all
        .filter(({ path, isAdult }) => !NOT_STORY.has((path ?? '').split(' > ')[0]) && (showAdult || !isAdult))
        .sort((a, b) => weightOrder(a) - weightOrder(b) || a.count - b.count);
    if (!shown.length) {
        return null;
    }
    const pick = (isSpoiler: boolean): StoryTag[] =>
        shown.filter((tag) => tag.isSpoiler === isSpoiler).map(({ id, name, path }) => ({ name, baka: { id, path } }));
    return { tags: pick(false), spoilers: pick(true), source: 'mangabaka' };
};

const toNames = (list: RecTag[]): StoryTag[] => list.map(({ name }) => ({ name }));

/** AniList's own tags, for a title MangaBaka has none for (or while it doesn't answer). */
export const toAniListStoryTags = (media: Pick<RecMedia, 'tags'>, showAdult: boolean): StoryTags | null => {
    const isShown = (tag: RecTag) => !isTechnicalTag(tag) && (showAdult || !tag.isAdult);
    const tags = getVisibleTags(media).filter(isShown);
    const spoilers = (media.tags ?? []).filter((tag) => isSpoilerTag(tag) && isShown(tag));
    if (!tags.length && !spoilers.length) {
        return null;
    }
    return { tags: toNames(tags), spoilers: toNames(spoilers), source: 'anilist' };
};

/** Where a card's MangaBaka tags are: by its AniList id, or by MangaBaka's own for a MangaBaka-only card. */
export const getStoryTagsPath = (media: Pick<RecMedia, 'id' | 'siteUrl'>): string | null => {
    if (media.id > 0) {
        return `/v1/source/anilist/${media.id}`;
    }
    return isMangaBakaUrl(media.siteUrl) ? `/v1/series/${-media.id}` : null;
};

/** The Discover selection with a tapped tag added to it (on its own by default). */
export const withStoryTag = (tag: StoryTag, selection: DiscoverSelection = EMPTY_SELECTION): DiscoverSelection => {
    if (!tag.baka) {
        return { ...selection, tags: { ...selection.tags, [tag.name]: 'include' } };
    }
    const name = normalizeTagKey(tag.name);
    // "System" alone is not the System family's chip (as in the tag search).
    const key = BAKA_FAMILIES.some((family) => family.key === name) ? `${name}:tag-${tag.baka.id}` : name;
    return {
        ...selection,
        baka: {
            ...selection.baka,
            [key]: {
                state: 'include',
                label: tag.name,
                bakaTags: [{ id: tag.baka.id, name: tag.name }],
                path: tag.baka.path,
            },
        },
    };
};

/** The labels of the chips Discover searches for. */
export const getIncludedLabels = ({ genres, tags, baka }: DiscoverSelection): string[] => [
    ...[genres, tags].flatMap((states) => Object.keys(states).filter((name) => states[name] === 'include')),
    ...Object.values(baka ?? {})
        .filter(({ state }) => state === 'include')
        .flatMap((chip) => [chip.label, ...getChipTags(chip).map(({ name }) => name)]),
];
