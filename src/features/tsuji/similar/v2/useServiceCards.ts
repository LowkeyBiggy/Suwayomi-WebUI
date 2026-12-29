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
import type { SimilarChip, SimilarItem } from '@/features/tsuji/similar/v2/similarApi.ts';
import { toBakaSeries } from '@/features/tsuji/similar/v2/similarApi.ts';
import { withoutChosenThemes } from '@/features/tsuji/similar/v2/similarPaging.ts';

/** A card of the service's list: `matched` is how many of the chosen themes it really has (theme lists only). */
export type ServiceCard = RecMedia & { matched: number | null };

const NO_THEMES: SimilarChip[] = [];

/**
 * A service item as a card: AniList's card (by AniList id: list state, hiding, freshness) when it has one, else
 * MangaBaka's. In a theme list the reason line leaves the chosen themes out (`chosen`).
 */
export const toServiceCard = (
    item: SimilarItem,
    details: RecMedia | null | undefined,
    chosen: readonly SimilarChip[] = NO_THEMES,
): ServiceCard => {
    const card = toBakaMedia(toBakaSeries(item), details);
    return {
        ...card,
        siteUrl: item.anilist !== null && details ? card.siteUrl : (item.url ?? card.siteUrl),
        description: card.description ?? item.desc,
        reason: { why: withoutChosenThemes(item.why, chosen), readers: item.via.includes('readers') },
        matched: item.matched,
    };
};

type Details = {
    map: Map<number, RecMedia | null>;
    /** Ids whose lookup is over, with details or without (AniList down, a failed request). */
    asked: Set<number>;
};

/**
 * The list's cards in the service's order. The AniList ones get AniList's details (status, list state, chapters, tags)
 * from batched `id_in` requests (50 ids each, so two at most per page), kept for the tab. The first page's cards
 * (`firstPageSize`) show at once and fill in when the details land; a later page's cards wait for theirs, so cards the
 * filters hide by chapter count do not show up at the end of the list and vanish again. The details of earlier pages
 * stay while a new page's are on their way. `isSettled`: every loaded card has been looked up, so what the filters
 * hide is final.
 */
export const useServiceCards = (
    items: SimilarItem[],
    firstPageSize: number,
    chosen: readonly SimilarChip[] = NO_THEMES,
): { cards: ServiceCard[]; isSettled: boolean } => {
    const [details, setDetails] = useState<Details>({ map: new Map(), asked: new Set() });
    const missing = useMemo(
        () => [...new Set(items.flatMap(({ anilist }) => (anilist && !details.asked.has(anilist) ? [anilist] : [])))],
        [items, details],
    );
    const missingKey = missing.join(',');

    useEffect(() => {
        if (!missing.length) {
            return undefined;
        }
        const settle = (found: Map<number, RecMedia | null>) =>
            setDetails((current) => ({
                map: new Map([...current.map, ...found]),
                asked: new Set([...current.asked, ...missing]),
            }));
        if (AniListHealth.isDown()) {
            settle(new Map());
            return undefined;
        }
        const controller = new AbortController();
        fetchAniListDetails(missing, controller.signal)
            .then((found) => !controller.signal.aborted && settle(found))
            // No AniList details: the MangaBaka cards stay as they are.
            .catch(() => !controller.signal.aborted && settle(new Map()));
        return () => controller.abort();
    }, [missingKey]);

    const cards = useMemo(
        () =>
            items
                .filter(({ anilist }, index) => index < firstPageSize || !anilist || details.asked.has(anilist))
                .map((item) => toServiceCard(item, item.anilist ? details.map.get(item.anilist) : null, chosen)),
        [items, firstPageSize, details, chosen],
    );
    return { cards, isSettled: !missing.length };
};
