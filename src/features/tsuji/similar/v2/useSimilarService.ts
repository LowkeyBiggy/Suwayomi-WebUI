/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_MANGA_TRACK_RECORDS } from '@/lib/graphql/manga/MangaQuery.ts';
import type { GetMangaTrackRecordsQuery } from '@/lib/graphql/generated/graphql.ts';
import { TSUJI_META_KEYS } from '@/features/tsuji/Tsuji.constants.ts';
import { useTsujiGlobalMeta } from '@/features/tsuji/services/TsujiMetadata.ts';
import { resolveRelayUrl } from '@/features/tsuji/comments/relayUrl.ts';
import { getMangaAniListId } from '@/features/tsuji/drops/drops.ts';
import { useMatchedAniListId } from '@/features/tsuji/recs/matchedAniListIds.ts';
import type { SimilarManga } from '@/features/tsuji/similar/useSimilarRecs.ts';
import type { SimilarSeed } from '@/features/tsuji/similar/v2/similarApi.ts';
import { buildSimilarPath, getSeedType } from '@/features/tsuji/similar/v2/similarApi.ts';
import { fetchSimilar } from '@/features/tsuji/similar/v2/similarClient.ts';
import type { SimilarList } from '@/features/tsuji/similar/v2/similarPaging.ts';
import {
    appendPage,
    canPage,
    getThemeKey,
    markFailed,
    markLoading,
    startList,
    toggleTheme as toggleThemeIds,
} from '@/features/tsuji/similar/v2/similarPaging.ts';

/**
 * `loading`: the first answer is on its way (the rail shows its skeleton); `ready`: the service answered;
 * `failed`: no answer (down, away from home, unknown series): Similar runs the old pipeline instead, silently.
 */
export type SimilarServiceState =
    | { status: 'loading' }
    | { status: 'failed' }
    | {
          status: 'ready';
          /** The list on screen: the default one, or the one for the chosen themes. */
          list: SimilarList;
          /** '' for the default list. */
          listKey: string;
          /** The themes of the list on screen. */
          listThemeIds: number[];
          /** The chosen themes: the tapped set while its first page is on its way, else the list's. */
          themeIds: number[];
          /** The first page for a newly chosen set of themes is on its way (the rail shows its skeleton). */
          isThemeLoading: boolean;
          /** The service has several themes and paging (its answers carry `total`). */
          isPaged: boolean;
      };

const DEFAULT_KEY = getThemeKey([]);

type Session = {
    /** Relay, seed and reload count: answers for another session are dropped. */
    key: string;
    /** `ready` once the default list has its first page. */
    status: 'loading' | 'failed' | 'ready';
    /** Every list loaded while the page is open, per set of themes: going back to one makes no call. */
    lists: Map<string, SimilarList>;
    /** The themes of the list on screen. */
    themeIds: number[];
    /** A tapped set whose first page has not arrived yet. */
    pendingThemeIds: number[] | null;
};

const newSession = (key: string, status: Session['status']): Session => ({
    key,
    status,
    lists: new Map(),
    themeIds: [],
    pendingThemeIds: null,
});

const withList = (session: Session, listKey: string, list: SimilarList): Session => ({
    ...session,
    lists: new Map(session.lists).set(listKey, list),
});

/**
 * The series' Similar from the service: by AniList id (`tsuji_anilistId`, the AniList track record, or the id the old
 * pipeline matched by title this session) when it has one, else by title (and its type when the genres say it). A
 * lookup that got no answer is not asked again while the page stays open.
 *
 * Theme chips add up: each tap adds or removes a theme and shows the list for that set from its first page. Lists
 * stay in memory per set while the page is open, so unpicking a chip makes no call. A failed call for a new set keeps
 * the list as it was. `loadMore` asks for the next page of the list on screen. A service without paging (no `total`
 * in its answer) keeps one theme at a time and one call per list.
 */
export const useSimilarService = (manga: SimilarManga) => {
    const relay = resolveRelayUrl(useTsujiGlobalMeta()[TSUJI_META_KEYS.commentsRelay]);
    const trackRecords = requestManager.useGetManga<GetMangaTrackRecordsQuery>(GET_MANGA_TRACK_RECORDS, manga.id);
    const isSettled = !!trackRecords.data || !!trackRecords.error;
    const matchedId = useMatchedAniListId(manga.id);
    const anilistId =
        getMangaAniListId({ meta: manga.meta, trackRecords: trackRecords.data?.manga.trackRecords }) ?? matchedId;
    const genres = (manga as { genre?: string[] | null }).genre;
    const seed = useMemo<SimilarSeed | null>(() => {
        if (!isSettled) {
            return null;
        }
        return anilistId ? { anilistId } : { title: manga.title, type: getSeedType(genres) };
    }, [isSettled, anilistId, manga.title, genres?.join('\n')]);
    const seedKey = seed ? JSON.stringify(seed) : '';

    const [reloadCount, setReloadCount] = useState(0);
    const sessionKey = `${relay}\n${seedKey}\n${reloadCount}`;
    const [session, setSession] = useState<Session>(() => newSession('', 'loading'));
    // The callbacks read the session as it is now, not as it was when they were made.
    const sessionRef = useRef(session);
    sessionRef.current = session;
    const shouldForceRef = useRef(false);
    // Each lookup falls back once: whatever moves the seed back and forth, a failed one costs no second request.
    const failedLookupsRef = useRef(new Set<string>());

    /** Applies `update` unless the session moved on (another series, a refresh) while a call was out. */
    const updateSession = useCallback(
        (key: string, update: (current: Session) => Session) =>
            setSession((current) => (current.key === key ? update(current) : current)),
        [],
    );

    useEffect(() => {
        if (!seed) {
            return;
        }
        const force = shouldForceRef.current;
        shouldForceRef.current = false;
        const lookup = `${relay}\n${seedKey}`;
        if (!force && failedLookupsRef.current.has(lookup)) {
            setSession(newSession(sessionKey, 'failed'));
            return;
        }
        setSession(newSession(sessionKey, 'loading'));
        fetchSimilar(relay, buildSimilarPath(seed, [], 0), { force }).then((answer) => {
            if (!answer) {
                failedLookupsRef.current.add(lookup);
            }
            updateSession(sessionKey, (current) =>
                answer
                    ? { ...withList(current, DEFAULT_KEY, startList(answer)), status: 'ready' }
                    : { ...current, status: 'failed' },
            );
        });
    }, [sessionKey]);

    /** Asks the service again (the Refresh button), skipping the session's cached answer. */
    const refresh = useCallback(() => {
        shouldForceRef.current = true;
        setReloadCount((count) => count + 1);
    }, []);

    const toggleTheme = useCallback(
        (themeId: number) => {
            const { current } = sessionRef;
            const defaultList = current.lists.get(DEFAULT_KEY);
            if (!seed || current.key !== sessionKey || !defaultList) {
                return;
            }
            const themeIds = toggleThemeIds(
                current.pendingThemeIds ?? current.themeIds,
                themeId,
                canPage(defaultList.first),
            );
            const listKey = getThemeKey(themeIds);
            if (current.lists.has(listKey)) {
                updateSession(sessionKey, (each) => ({ ...each, themeIds, pendingThemeIds: null }));
                return;
            }
            updateSession(sessionKey, (each) => ({ ...each, pendingThemeIds: themeIds }));
            fetchSimilar(relay, buildSimilarPath(seed, themeIds, 0)).then((answer) =>
                updateSession(sessionKey, (each) => {
                    const isStillWanted = !!each.pendingThemeIds && getThemeKey(each.pendingThemeIds) === listKey;
                    if (!answer) {
                        // No answer for the set: the list stays as it was.
                        return isStillWanted ? { ...each, pendingThemeIds: null } : each;
                    }
                    const loaded = withList(each, listKey, startList(answer));
                    return isStillWanted ? { ...loaded, themeIds, pendingThemeIds: null } : loaded;
                }),
            );
        },
        [seed, sessionKey, relay, updateSession],
    );

    /** The next page of the list on screen; a page that failed is asked for again. */
    const loadMore = useCallback(() => {
        const { current } = sessionRef;
        const listKey = getThemeKey(current.themeIds);
        const list = current.lists.get(listKey);
        if (!seed || current.key !== sessionKey || !list || list.nextOffset === null || list.status === 'loading') {
            return;
        }
        const offset = list.nextOffset;
        const themeIds = [...current.themeIds];
        // Marked here, not only in the state update: a second call before the next render must not ask again.
        sessionRef.current = withList(current, listKey, markLoading(list));
        updateSession(sessionKey, (each) => {
            const known = each.lists.get(listKey);
            return known ? withList(each, listKey, markLoading(known)) : each;
        });
        fetchSimilar(relay, buildSimilarPath(seed, themeIds, offset), { cache: false }).then((page) =>
            updateSession(sessionKey, (each) => {
                const known = each.lists.get(listKey);
                if (!known || known.nextOffset !== offset) {
                    return each;
                }
                return withList(each, listKey, page ? appendPage(known, page, offset) : markFailed(known));
            }),
        );
    }, [seed, sessionKey, relay, updateSession]);

    const state = ((): SimilarServiceState => {
        if (!seed || session.key !== sessionKey || session.status === 'loading') {
            return { status: 'loading' };
        }
        const defaultList = session.lists.get(DEFAULT_KEY);
        if (session.status === 'failed' || !defaultList) {
            return { status: 'failed' };
        }
        const listKey = getThemeKey(session.themeIds);
        return {
            status: 'ready',
            list: session.lists.get(listKey) ?? defaultList,
            listKey,
            listThemeIds: session.themeIds,
            themeIds: session.pendingThemeIds ?? session.themeIds,
            isThemeLoading: !!session.pendingThemeIds,
            isPaged: canPage(defaultList.first),
        };
    })();

    return {
        state,
        toggleTheme,
        refresh,
        loadMore,
        // The default list's themes, whatever set is chosen: the chips do not move under the reader's finger.
        chips: state.status === 'ready' ? (session.lists.get(DEFAULT_KEY)?.first.chips ?? []) : [],
    };
};
