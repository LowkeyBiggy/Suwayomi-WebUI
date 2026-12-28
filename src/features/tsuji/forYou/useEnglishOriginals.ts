/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useEffect, useMemo, useState } from 'react';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import type { ForYouData } from '@/features/tsuji/forYou/ForYouService.ts';
import type { EnglishOriginalsRequest } from '@/features/tsuji/forYou/EnglishOriginalsService.ts';
import { loadEnglishOriginals, peekEnglishOriginals } from '@/features/tsuji/forYou/EnglishOriginalsService.ts';
import type { EnglishOriginal } from '@/features/tsuji/forYou/englishOriginals.ts';
import { ENGLISH_MIN_TITLES, getTasteNames } from '@/features/tsuji/forYou/englishOriginals.ts';

const NO_PICKS: EnglishOriginal[] = [];

/**
 * This week's English originals for the taste behind `data`: the stored ones at once, else asked from MangaBaka
 * beside the week (it needs only the taste, so it also loads while AniList's picks are still coming in).
 * `isLoading` while that runs. No picks for a cold start, a taste MangaBaka knows no tag of, or a failed request.
 */
export const useEnglishOriginals = (
    userName: string,
    data: ForYouData | null,
    showAdult: boolean,
): { picks: EnglishOriginal[]; isLoading: boolean } => {
    const weekKey = data?.weekKey ?? null;
    const weekStart = data?.weekStart ?? 0;
    const hasTaste = !!data && data.entryCount >= ENGLISH_MIN_TITLES;
    // The week's data is a new object for every batch of Best matches: key the request on what it reads.
    const namesJson = useMemo(
        () => JSON.stringify(hasTaste ? getTasteNames(data.tasteWeights, data.tasteGenres) : null),
        [hasTaste, data?.tasteWeights, data?.tasteGenres],
    );
    const request = useMemo<EnglishOriginalsRequest | null>(() => {
        const names: EnglishOriginalsRequest['names'] | null = JSON.parse(namesJson);
        return weekKey && names && (names.tags.length || names.genres.length)
            ? { userName, weekKey, weekStart, names, showAdult }
            : null;
    }, [userName, weekKey, weekStart, namesJson, showAdult]);

    const stored = useMemo(() => (request ? peekEnglishOriginals(request) : null), [request]);
    const [result, setResult] = useState<{ request: EnglishOriginalsRequest; picks: EnglishOriginal[] } | null>(null);

    const canBuild = !!request && !stored;
    useEffect(() => {
        if (!canBuild || !request) {
            return undefined;
        }
        let isCurrent = true;
        loadEnglishOriginals(request)
            .then((picks) => isCurrent && setResult({ request, picks }))
            .catch((error) => {
                if (isCurrent) {
                    setResult({ request, picks: NO_PICKS });
                    defaultPromiseErrorHandler('useEnglishOriginals')(error);
                }
            });
        return () => {
            isCurrent = false;
        };
    }, [request, canBuild]);

    const built = result && result.request === request ? result : null;
    return { picks: stored ?? built?.picks ?? NO_PICKS, isLoading: canBuild && !built };
};
