/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { BakaSeries } from '@/features/tsuji/tags/baka.ts';

/*
 * Similar v2: the private Similar service (Cowork-run, on the relay at `/similar/v1/`), pure parts. It ranks MangaBaka's
 * 310k series by shared tags and AniList reader recommendations, answers in 60-200 ms, and says why each title is there.
 * Keyed by AniList id when the series has one, else by title (exact, alternate, native-script and close-typo titles).
 */

export type SimilarSeedType = 'manga' | 'manhwa' | 'manhua' | 'oel';

export type SimilarChip = { id: number; name: string };

export type SimilarItem = {
    baka: number;
    title: string;
    type: string | null;
    year: number | null;
    /** MangaBaka's rating, 0-100. */
    rating: number | null;
    contentRating: string | null;
    anilist: number | null;
    mal: number | null;
    /** The shared themes ("Doctors", "Surgery"). */
    why: string[];
    /** `readers`: AniList readers recommend it; `tags`: shared tags. */
    via: string[];
    url: string | null;
    cover: string | null;
    desc: string | null;
};

export type SimilarAnswer = {
    seed: { baka: number | null; title: string | null; anilist: number | null };
    chips: SimilarChip[];
    chip: number | null;
    items: SimilarItem[];
    /** AniList reader recommendations were not available: tags only (not cached). */
    partial: boolean;
    attribution: string | null;
    attributionUrl: string | null;
};

export type SimilarSeed = { anilistId: number } | { title: string; type: SimilarSeedType | null };

/** Theme chips shown above the rail. */
export const MAX_CHIPS = 8;
/** Cards shown: a rail, and a rail narrowed to one theme. */
export const RAIL_SIZE = 24;
export const CHIP_RAIL_SIZE = 48;
/** Cards asked for on every call (the most the service gives): the rail refills from them past the hidden ones. */
export const SERVICE_ITEMS = 60;

/** Licence credit, shown on the About page (MangaBaka's data is CC BY-NC-SA 4.0). */
export const MANGABAKA_ATTRIBUTION =
    'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0, with its upstream providers. Reader recommendations: AniList.';
export const MANGABAKA_URL = 'https://mangabaka.org';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

const toNumber = (value: unknown): number | null => {
    const number = typeof value === 'string' && value.trim() ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

const toId = (value: unknown): number | null => {
    const id = toNumber(value);
    return id !== null && Number.isInteger(id) && id > 0 ? id : null;
};

const toText = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

const toTexts = (value: unknown): string[] =>
    Array.isArray(value) ? value.flatMap((entry) => (toText(entry) ? [toText(entry)!] : [])) : [];

/** `/similar/v1/...` for a seed, with a theme chip when one is active. */
export const buildSimilarPath = (seed: SimilarSeed, chipId: number | null): string => {
    const params = new URLSearchParams();
    let path: string;
    if ('anilistId' in seed) {
        path = `/similar/v1/by-anilist/${seed.anilistId}`;
    } else {
        path = '/similar/v1/by-title';
        params.set('q', seed.title);
        if (seed.type) {
            params.set('type', seed.type);
        }
    }
    params.set('n', String(SERVICE_ITEMS));
    if (chipId !== null) {
        params.set('chip', String(chipId));
    }
    return `${path}?${params.toString()}`;
};

const parseItem = (value: unknown): SimilarItem | null => {
    if (!isRecord(value)) {
        return null;
    }
    const baka = toId(value.baka);
    const title = toText(value.title);
    if (baka === null || !title) {
        return null;
    }
    const ids = isRecord(value.ids) ? value.ids : {};
    return {
        baka,
        title,
        type: toText(value.type),
        year: toNumber(value.year),
        rating: toNumber(value.rating),
        contentRating: toText(value.content_rating),
        anilist: toId(value.anilist) ?? toId(ids.anilist),
        mal: toId(value.mal) ?? toId(ids.my_anime_list),
        why: toTexts(value.why),
        via: toTexts(value.via),
        url: toText(value.url),
        cover: toText(value.cover),
        desc: toText(value.desc),
    };
};

/** One service answer, or null when it isn't one. Items keep the service's order (the default "Best match"). */
export const parseSimilarAnswer = (json: unknown): SimilarAnswer | null => {
    if (!isRecord(json) || !Array.isArray(json.items)) {
        return null;
    }
    const seed = isRecord(json.seed) ? json.seed : {};
    const seen = new Set<number>();
    const items = json.items.flatMap((entry) => {
        const item = parseItem(entry);
        if (!item || seen.has(item.baka)) {
            return [];
        }
        seen.add(item.baka);
        return [item];
    });
    const chips = (Array.isArray(json.chips) ? json.chips : []).flatMap((entry) => {
        const id = isRecord(entry) ? toId(entry.id) : null;
        const name = isRecord(entry) ? toText(entry.name) : null;
        return id !== null && name ? [{ id, name }] : [];
    });
    return {
        seed: { baka: toId(seed.baka), title: toText(seed.title), anilist: toId(seed.anilist) },
        chips: chips.slice(0, MAX_CHIPS),
        chip: toId(json.chip),
        items,
        partial: json.partial === true,
        attribution: toText(json.attribution),
        attributionUrl: toText(json.attribution_url),
    };
};

/**
 * The rail: the first `size` cards the reader's filters leave, in the service's order. Hidden cards (library, the
 * reader's list, type, minimum chapters) make room for the next ones instead of leaving the rail short.
 */
export const takeRail = <Card>(cards: Card[], isVisible: (card: Card) => boolean, size: number): Card[] =>
    cards.filter(isVisible).slice(0, size);

/** The series' type for a title lookup, from its genres when they say it (Suwayomi has no type field). */
export const getSeedType = (genres: readonly string[] | null | undefined): SimilarSeedType | null => {
    const names = (genres ?? []).map((genre) => genre.toLowerCase());
    if (names.some((genre) => genre === 'manhwa' || genre === 'webtoon' || genre === 'webtoons')) {
        return 'manhwa';
    }
    if (names.includes('manhua')) {
        return 'manhua';
    }
    if (names.some((genre) => genre === 'oel' || genre === 'western' || genre === 'global manga')) {
        return 'oel';
    }
    return names.includes('manga') ? 'manga' : null;
};

const ADULT_RATINGS = new Set(['erotica', 'pornographic']);

/** A service item as a MangaBaka series, for the shared MangaBaka card path (`toBakaMedia`). */
export const toBakaSeries = (item: SimilarItem): BakaSeries => ({
    id: item.baka,
    anilistId: item.anilist,
    malId: item.mal,
    title: item.title,
    english: item.title,
    romaji: null,
    cover: item.cover,
    type: item.type,
    status: null,
    rating: item.rating,
    popularity: null,
    totalChapters: null,
    isAdult: ADULT_RATINGS.has(item.contentRating ?? ''),
    year: item.year,
});
