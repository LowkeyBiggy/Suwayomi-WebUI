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
import type { SimilarAnswer, SimilarSeed } from '@/features/tsuji/similar/v2/similarApi.ts';
import { buildSimilarPath, getSeedType } from '@/features/tsuji/similar/v2/similarApi.ts';
import { fetchSimilar } from '@/features/tsuji/similar/v2/similarClient.ts';

/**
 * `loading`: the first answer is on its way (the rail shows its skeleton); `ready`: the service answered;
 * `failed`: no answer (down, away from home, unknown series): Similar runs the old pipeline instead, silently.
 */
export type SimilarServiceState =
    | { status: 'loading' }
    | { status: 'failed' }
    | { status: 'ready'; answer: SimilarAnswer; chipId: number | null; isChipLoading: boolean };

/**
 * The series' Similar from the service: by AniList id (`tsuji_anilistId`, the AniList track record, or the id the old
 * pipeline matched by title this session) when it has one, else by title (and its type when the genres say it). A
 * lookup that got no answer is not asked again while the page stays open. A theme chip asks again for that theme
 * only; tapping it again goes back. A failed chip call keeps the rail as it was.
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

    const [base, setBase] = useState<{ key: string; state: SimilarServiceState }>({
        key: '',
        state: { status: 'loading' },
    });
    const [chip, setChip] = useState<{ key: string; chipId: number; answer: SimilarAnswer | null } | null>(null);
    const [reloadCount, setReloadCount] = useState(0);
    const shouldForceRef = useRef(false);
    // Each lookup falls back once: whatever moves the seed back and forth, a failed one costs no second request.
    const failedLookupsRef = useRef(new Set<string>());

    useEffect(() => {
        if (!seed) {
            return undefined;
        }
        const controller = new AbortController();
        const force = shouldForceRef.current;
        shouldForceRef.current = false;
        const lookup = `${relay}\n${seedKey}`;
        setChip(null);
        if (!force && failedLookupsRef.current.has(lookup)) {
            setBase({ key: seedKey, state: { status: 'failed' } });
            return undefined;
        }
        setBase({ key: seedKey, state: { status: 'loading' } });
        fetchSimilar(relay, buildSimilarPath(seed, null), force).then((answer) => {
            if (!answer) {
                failedLookupsRef.current.add(lookup);
            }
            if (controller.signal.aborted) {
                return;
            }
            setBase({
                key: seedKey,
                state: answer ? { status: 'ready', answer, chipId: null, isChipLoading: false } : { status: 'failed' },
            });
        });
        return () => controller.abort();
    }, [seedKey, relay, reloadCount]);

    /** Asks the service again (the Refresh button), skipping the session's cached answer. */
    const refresh = useCallback(() => {
        shouldForceRef.current = true;
        setReloadCount((count) => count + 1);
    }, []);

    const toggleChip = useCallback(
        (chipId: number) => {
            if (!seed || (chip?.key === seedKey && chip.chipId === chipId)) {
                setChip(null);
                return;
            }
            setChip({ key: seedKey, chipId, answer: null });
            fetchSimilar(relay, buildSimilarPath(seed, chipId)).then((answer) =>
                setChip((current) => {
                    if (current?.key !== seedKey || current.chipId !== chipId) {
                        return current;
                    }
                    // No answer for the theme: back to the whole rail.
                    return answer ? { ...current, answer } : null;
                }),
            );
        },
        [seed, seedKey, relay, chip],
    );

    const state = ((): SimilarServiceState => {
        if (!seed || base.key !== seedKey) {
            return { status: 'loading' };
        }
        if (base.state.status !== 'ready') {
            return base.state;
        }
        const activeChip = chip?.key === seedKey ? chip : null;
        return {
            status: 'ready',
            answer: activeChip?.answer ?? base.state.answer,
            chipId: activeChip?.chipId ?? null,
            isChipLoading: !!activeChip && !activeChip.answer,
        };
    })();

    return { state, toggleChip, refresh, chips: base.state.status === 'ready' ? base.state.answer.chips : [] };
};
