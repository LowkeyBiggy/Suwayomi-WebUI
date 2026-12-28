/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { DAY_MS } from '@/features/tsuji/Tsuji.constants.ts';
import { TsujiCache } from '@/features/tsuji/services/TsujiCache.ts';
import { buildBakaSearch } from '@/features/tsuji/tags/baka.ts';
import { fetchBaka } from '@/features/tsuji/tags/bakaService.ts';
import type {
    EnglishOriginal,
    EnglishSeries,
    NamedBakaTag,
    TasteNames,
} from '@/features/tsuji/forYou/englishOriginals.ts';
import {
    ENGLISH_GENRE_PAGES,
    ENGLISH_PAGE_SIZE,
    ENGLISH_STORED,
    ENGLISH_TAG_PAGES,
    findTagNamed,
    getEnglishWanted,
    listTasteNames,
    parseEnglishSearch,
    scoreEnglishOriginals,
} from '@/features/tsuji/forYou/englishOriginals.ts';
import { getWeekBounds } from '@/features/tsuji/forYou/weeklyRotation.ts';
import { compactMedia } from '@/features/tsuji/forYou/weekStore.ts';

export type EnglishOriginalsRequest = {
    userName: string;
    weekKey: string;
    /** Local midnight of the week's Monday (ms). */
    weekStart: number;
    names: TasteNames;
    showAdult: boolean;
};

type StoredPicks = { names: string[]; picks: EnglishOriginal[] };

/** A tag's id rarely changes. */
const TAG_TTL_MS = 7 * DAY_MS;
const MIN_TTL_MS = 60 * 60 * 1000;

const tagKeyOf = (name: string) => `baka:tag-named:v1:${name.toLowerCase()}`;

/** One entry per AniList user, ISO week and adult setting; it also holds the taste names it was built for. */
const picksKeyOf = ({
    userName,
    weekKey,
    showAdult,
}: Pick<EnglishOriginalsRequest, 'userName' | 'weekKey' | 'showAdult'>) =>
    `foryou:english:v1:${userName.toLowerCase()}:${weekKey}:${showAdult ? 'adult' : 'safe'}`;

const isSameNames = (a: string[], b: string[]) => a.length === b.length && a.every((name, index) => name === b[index]);

/** MangaBaka's tag for an AniList tag or genre name (null = it has none), cached a week. */
const lookUpTag = async (name: string): Promise<NamedBakaTag | null> => {
    const key = tagKeyOf(name);
    const cached = TsujiCache.get<{ tag: NamedBakaTag | null }>(key);
    if (cached) {
        return cached.tag;
    }
    const tag = findTagNamed(await fetchBaka('other', `/v1/tags?q=${encodeURIComponent(name)}&limit=30`), name);
    TsujiCache.set(key, { tag }, TAG_TTL_MS);
    return tag;
};

/** English originals with these tags (any of them, or all), most popular first, until MangaBaka has no next page. */
const searchPages = async (
    tagIds: number[],
    tagMode: 'and' | 'or',
    pages: number,
    showAdult: boolean,
): Promise<EnglishSeries[]> => {
    const series: EnglishSeries[] = [];
    if (!tagIds.length) {
        return series;
    }
    for (let page = 1; page <= pages; page += 1) {
        const query = buildBakaSearch({
            tagIds,
            excludeIds: [],
            types: ['OEL'],
            sort: 'POPULARITY',
            minScore: 0,
            showAdult,
            page,
            limit: ENGLISH_PAGE_SIZE,
            tagMode,
        });
        // oxlint-disable-next-line no-await-in-loop
        const result = parseEnglishSearch(await fetchBaka('search', `/v1/series/search?${query}`));
        series.push(...result.series);
        if (!result.hasNextPage) {
            break;
        }
    }
    return series;
};

const build = async (request: EnglishOriginalsRequest, now: Date): Promise<EnglishOriginal[]> => {
    const { names, showAdult } = request;
    const found = new Map<string, NamedBakaTag | null>();
    // One request at a time: MangaBaka allows 30 searches a minute, shared with Discover's and the family row's.
    for (const name of [...names.tags.map((tag) => tag.name), ...names.genres]) {
        // oxlint-disable-next-line no-await-in-loop
        found.set(name, await lookUpTag(name));
    }
    const wanted = getEnglishWanted(names, found);
    const anyTag = await searchPages(
        wanted.tags.map(({ id }) => id),
        'or',
        ENGLISH_TAG_PAGES,
        showAdult,
    );
    const bothGenres = await searchPages(
        wanted.genres.map(({ id }) => id),
        'and',
        ENGLISH_GENRE_PAGES,
        showAdult,
    );
    const picks = scoreEnglishOriginals([...anyTag, ...bothGenres], wanted)
        .slice(0, ENGLISH_STORED)
        .map((pick) => ({ ...pick, media: compactMedia(pick.media) }));

    const untilNextWeek = getWeekBounds(new Date(request.weekStart)).end.getTime() - now.getTime();
    TsujiCache.set(
        picksKeyOf(request),
        { names: listTasteNames(names), picks } satisfies StoredPicks,
        Math.max(MIN_TTL_MS, untilNextWeek),
    );
    return picks;
};

/** This week's stored picks for exactly these taste names, without asking MangaBaka. */
export const peekEnglishOriginals = (request: EnglishOriginalsRequest): EnglishOriginal[] | null => {
    const stored = TsujiCache.get<StoredPicks>(picksKeyOf(request));
    return stored && isSameNames(stored.names, listTasteNames(request.names)) ? stored.picks : null;
};

/** Picks being built, by cache key and names: leaving For You and coming back joins the same build. */
const building = new Map<string, Promise<EnglishOriginal[]>>();

/**
 * This week's English originals for the taste names: one tag lookup per name (cached a week), then up to 3 pages of
 * any taste tag and 2 of both genres, one request at a time (at most 14 lookups and 5 searches). Stored until next
 * Monday for the user, the adult setting and these names; a failure is not stored, so the next visit tries again.
 * Not cancelled by leaving the tab.
 */
export const loadEnglishOriginals = (
    request: EnglishOriginalsRequest,
    now: Date = new Date(),
): Promise<EnglishOriginal[]> => {
    const stored = peekEnglishOriginals(request);
    if (stored) {
        return Promise.resolve(stored);
    }
    if (!request.names.tags.length && !request.names.genres.length) {
        return Promise.resolve([]);
    }
    const key = `${picksKeyOf(request)}:${listTasteNames(request.names).join('|')}`;
    let picks = building.get(key);
    if (!picks) {
        picks = build(request, now).finally(() => building.delete(key));
        building.set(key, picks);
    }
    return picks;
};
