/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useEffect, useMemo, useState } from 'react';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import { toBakaMedia } from '@/features/tsuji/tags/baka.ts';
import { fetchAniListDetails } from '@/features/tsuji/tags/bakaService.ts';
import { AniListHealth } from '@/features/tsuji/services/aniListHealth.ts';
import type { SimilarAnswer, SimilarItem } from '@/features/tsuji/similar/v2/similarApi.ts';
import { toBakaSeries } from '@/features/tsuji/similar/v2/similarApi.ts';

const EMPTY_DETAILS = new Map<number, RecMedia | null>();

/** A service item as a card: AniList's card (by AniList id: list state, hiding, freshness) when it has one, else MangaBaka's. */
export const toServiceCard = (item: SimilarItem, details: RecMedia | null | undefined): RecMedia => {
    const card = toBakaMedia(toBakaSeries(item), details);
    return {
        ...card,
        siteUrl: item.anilist !== null && details ? card.siteUrl : (item.url ?? card.siteUrl),
        description: card.description ?? item.desc,
        reason: { why: item.why, readers: item.via.includes('readers') },
    };
};

/**
 * The answer's cards in the service's order. The AniList ones get AniList's details (status, list state, tags) from
 * batched `id_in` requests (50 ids each, so two at most per answer), kept for the tab; the cards show at once and fill
 * in when they land.
 */
export const useServiceCards = (answer: SimilarAnswer | null): RecMedia[] => {
    const ids = useMemo(
        () => [...new Set((answer?.items ?? []).flatMap(({ anilist }) => (anilist ? [anilist] : [])))],
        [answer],
    );
    const idsKey = ids.join(',');
    const [details, setDetails] = useState<{ key: string; map: Map<number, RecMedia | null> }>({
        key: '',
        map: EMPTY_DETAILS,
    });

    useEffect(() => {
        if (!ids.length || AniListHealth.isDown()) {
            return undefined;
        }
        const controller = new AbortController();
        fetchAniListDetails(ids, controller.signal)
            .then((map) => !controller.signal.aborted && setDetails({ key: idsKey, map }))
            .catch(() => {
                // No AniList details: the MangaBaka cards stay as they are.
            });
        return () => controller.abort();
    }, [idsKey]);

    const map = details.key === idsKey ? details.map : EMPTY_DETAILS;
    return useMemo(
        () => (answer?.items ?? []).map((item) => toServiceCard(item, item.anilist ? map.get(item.anilist) : null)),
        [answer, map],
    );
};
