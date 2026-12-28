/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import type { BakaSeries } from '@/features/tsuji/tags/baka.ts';
import { parseBakaSeries, toBakaMedia } from '@/features/tsuji/tags/baka.ts';
import type { TasteWeights } from '@/features/tsuji/forYou/distinctive.ts';

/*
 * For You's "English originals" row: AniList has no English originals, MangaBaka does (`type=oel`). The row asks
 * MangaBaka for the ones that carry any of the strongest taste tags, or the top two genres together, and scores them
 * here: the weight of every taste tag a series has, the genres, its rating. Same contract as Makimono's row
 * (`discover/ForYouEnglishOriginals.kt`). Only the tags' names and the type go to MangaBaka.
 */

/** Taste tags and genres the row looks up on MangaBaka. */
export const ENGLISH_TASTE_TAGS = 12;
export const ENGLISH_TASTE_GENRES = 2;
/** Search pages (50 series each, most popular first): any taste tag, then both genres. */
export const ENGLISH_TAG_PAGES = 3;
export const ENGLISH_GENRE_PAGES = 2;
export const ENGLISH_PAGE_SIZE = 50;
/** Picks kept for the week (the hide rules run when the row is drawn). */
export const ENGLISH_STORED = 150;
export const ENGLISH_ROW_LENGTH = 30;
/** "Matches X, Y". */
export const ENGLISH_REASONS = 2;
/** Fewer tracked titles than this is no taste to match (Makimono's cold start). */
export const ENGLISH_MIN_TITLES = 5;

/**
 * Having both top genres is worth half the strongest taste tag: at full weight, over half the row had no taste tag
 * at all. The stored picks carry their score, so the cache version moves with this number.
 */
const GENRES_WEIGHT = 0.5;
/** Full Color, Long Strip and the like: on a third of all English originals, and they say nothing about taste. */
const FORMAT_TAGS_PATH = 'Work Info';
/** MangaBaka's title for a series it has no title for. */
const UNTITLED = 'unknown title';
const SAFE_TAG_RATINGS = ['safe', 'suggestive'];
const ENGLISH = 'en';
/** ": " or " - " (any dash): where a franchise's name ends and one comic's own title starts. */
const FRANCHISE_END = /: | [-\u2013\u2014] /;
/** Shorter leads ("Re: ...") are not a franchise's name. */
const FRANCHISE_MIN_LENGTH = 4;

export type TasteNames = { tags: { name: string; weight: number }[]; genres: string[] };

/** The strongest taste tags (with their weights) and the top genres: the names the row asks MangaBaka about. */
export const getTasteNames = (weights: TasteWeights, genres: string[] = []): TasteNames => ({
    tags: Object.entries(weights)
        .filter(([, weight]) => weight > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, ENGLISH_TASTE_TAGS)
        .map(([name, weight]) => ({ name, weight })),
    genres: genres.slice(0, ENGLISH_TASTE_GENRES),
});

/** The names as one list (the cache is for exactly these). */
export const listTasteNames = ({ tags, genres }: TasteNames): string[] => [
    ...tags.map(({ name }) => name).sort((a, b) => a.localeCompare(b)),
    ...genres,
];

/** A MangaBaka tag found by name. */
export type NamedBakaTag = { id: number; path: string | null; isSafe: boolean };

const rowsOf = (json: unknown): Record<string, unknown>[] => {
    const data = json && typeof json === 'object' ? (json as { data?: unknown }).data : null;
    return Array.isArray(data)
        ? data.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
        : [];
};

const normalizeTagName = (name: string) => name.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

/**
 * The tag of a `/v1/tags?q=` answer whose name is `name` (letters and digits compared, so "Sci-Fi" finds "Sci Fi");
 * the search itself matches substrings. Tags merged into another one are skipped.
 */
export const findTagNamed = (json: unknown, name: string): NamedBakaTag | null => {
    const wanted = normalizeTagName(name);
    const row = rowsOf(json).find(
        (tag) =>
            typeof tag.id === 'number' &&
            typeof tag.name === 'string' &&
            (tag.merged_with ?? null) === null &&
            normalizeTagName(tag.name) === wanted,
    );
    return row
        ? {
              id: row.id as number,
              path: typeof row.name_path === 'string' ? row.name_path : null,
              isSafe: SAFE_TAG_RATINGS.includes(String(row.content_rating)),
          }
        : null;
};

/** A taste tag or genre MangaBaka has: the profile's name for it, MangaBaka's tag, its weight (0 to 1). */
export type TasteTag = { name: string; id: number; path: string | null; weight: number };

/** What the row looks for: any of `tags`, or all of `genres`. */
export type EnglishWanted = { tags: TasteTag[]; genres: TasteTag[] };

/**
 * The taste tags MangaBaka has (`found`, by the profile's name), strongest first and weighed against the strongest
 * one left, and the top genres when it has both (one alone is a third of all English originals). Format tags are
 * left out, and so are adult tags, whose names must not show while adult titles are hidden.
 */
export const getEnglishWanted = (names: TasteNames, found: ReadonlyMap<string, NamedBakaTag | null>): EnglishWanted => {
    const tags = names.tags.flatMap(({ name, weight }) => {
        const tag = found.get(name);
        return tag && tag.isSafe && !tag.path?.startsWith(FORMAT_TAGS_PATH)
            ? [{ name, id: tag.id, path: tag.path, weight }]
            : [];
    });
    const strongest = tags[0]?.weight || 1;
    const genres = names.genres.flatMap((name) => {
        const tag = found.get(name);
        return tag ? [{ name, id: tag.id, path: tag.path, weight: GENRES_WEIGHT }] : [];
    });
    return {
        tags: tags.map((tag) => ({ ...tag, weight: tag.weight / strongest })),
        genres: genres.length === ENGLISH_TASTE_GENRES ? genres : [],
    };
};

/** A series of a search page with what the score reads: its own tags (`tags_v2`, genres included). */
export type EnglishSeries = {
    series: BakaSeries;
    description: string | null;
    isTitled: boolean;
    tags: { id: number; path: string | null }[];
};

/**
 * MangaBaka files some comics first published in French or Russian under English originals. Its language alone
 * can't tell them apart: it also says Japanese or Indonesian for English webtoons. The wrong ones have a native
 * title in that language and none in English.
 */
const isFromAnotherLanguage = (row: Record<string, unknown>): boolean => {
    const language = row.original_language;
    if (typeof language !== 'string' || language === ENGLISH) {
        return false;
    }
    const nativeLanguages = (Array.isArray(row.titles) ? row.titles : []).flatMap((title) =>
        Array.isArray(title?.traits) && title.traits.includes('native') && typeof title.language === 'string'
            ? [title.language as string]
            : [],
    );
    return nativeLanguages.includes(language) && !nativeLanguages.includes(ENGLISH);
};

/**
 * One `/v1/series/search` page with each series' tags; merged entries and comics first published in another
 * language are skipped.
 */
export const parseEnglishSearch = (json: unknown): { series: EnglishSeries[]; hasNextPage: boolean } => {
    const pagination =
        json && typeof json === 'object' ? (json as { pagination?: { next?: unknown } }).pagination : null;
    const series = rowsOf(json).flatMap((row) => {
        const parsed = (row.merged_with ?? null) === null && !isFromAnotherLanguage(row) ? parseBakaSeries(row) : null;
        if (!parsed) {
            return [];
        }
        const title = typeof row.title === 'string' ? row.title.trim().toLowerCase() : '';
        // `tags_v2` is null on series nobody tagged.
        const tags = (Array.isArray(row.tags_v2) ? row.tags_v2 : []).flatMap((tag) =>
            tag && typeof tag.id === 'number'
                ? [{ id: tag.id as number, path: typeof tag.name_path === 'string' ? (tag.name_path as string) : null }]
                : [],
        );
        return [
            {
                series: parsed,
                description: typeof row.description === 'string' && row.description ? row.description : null,
                isTitled: title !== '' && !title.startsWith(UNTITLED),
                tags,
            },
        ];
    });
    return { series, hasNextPage: !!pagination?.next };
};

/** Like MangaBaka's search: a series has a tag when it carries that tag or one below it in the tree. */
const hasTag = ({ tags }: EnglishSeries, wanted: TasteTag) =>
    tags.some(({ id, path }) => id === wanted.id || (wanted.path !== null && !!path?.startsWith(`${wanted.path} > `)));

/** One pick: the card, its score, and the taste tags and genres it matched, strongest first. */
export type EnglishOriginal = { media: RecMedia; score: number; matched: string[] };

/**
 * Each titled series once, scored by the taste tags it has, the genres if it has them all, and its rating (0 to 1),
 * strongest first (ties keep the searches' order: most popular first).
 */
export const scoreEnglishOriginals = (found: EnglishSeries[], wanted: EnglishWanted): EnglishOriginal[] => {
    const seriesIds = new Set<number>();
    // Two MangaBaka entries can point at one AniList id; the row is keyed by the card's id.
    const cardIds = new Set<number>();
    return found
        .flatMap((each) => {
            if (!each.isTitled || seriesIds.has(each.series.id)) {
                return [];
            }
            seriesIds.add(each.series.id);
            const media = { ...toBakaMedia(each.series), description: each.description };
            if (cardIds.has(media.id)) {
                return [];
            }
            cardIds.add(media.id);
            const tags = wanted.tags.filter((tag) => hasTag(each, tag));
            const genres =
                wanted.genres.length && wanted.genres.every((genre) => hasTag(each, genre)) ? wanted.genres : [];
            const score =
                tags.reduce((sum, { weight }) => sum + weight, 0) +
                (genres.length ? GENRES_WEIGHT : 0) +
                (each.series.rating ?? 0) / 100;
            return [
                {
                    media,
                    score: Math.round(score * 1000) / 1000,
                    matched: [...tags, ...genres].map(({ name }) => name),
                },
            ];
        })
        .sort((a, b) => b.score - a.score);
};

/** "Avatar: The Last Airbender - The Rift" is "avatar"; a title with no such lead is its own franchise. */
const franchiseOf = (title: string): string => {
    const name = title.trim().toLowerCase();
    const [lead] = name.split(FRANCHISE_END, 1);
    return lead.length >= FRANCHISE_MIN_LENGTH ? lead : name;
};

/**
 * The first (so the best) pick of each franchise: MangaBaka lists every Avatar comic as a series of its own, and
 * they would take a third of the row. Runs after the hide rules, so a hidden comic does not hide its franchise.
 */
export const onePerFranchise = (picks: EnglishOriginal[]): EnglishOriginal[] => {
    const franchises = new Set<string>();
    return picks.filter(({ media }) => {
        const franchise = franchiseOf(media.title?.userPreferred ?? '');
        if (franchises.has(franchise)) {
            return false;
        }
        franchises.add(franchise);
        return true;
    });
};

/**
 * The chapter minimum on a MangaBaka card. Unlike AniList, MangaBaka counts chapters for ongoing series too, so a
 * card without a count (mostly print volumes from 2006 to 2012) fails a minimum instead of passing it.
 */
export const passesChapterMinimum = ({ chapters }: Pick<RecMedia, 'chapters'>, minChapters: number): boolean =>
    minChapters <= 0 || (chapters ?? 0) >= minChapters;
