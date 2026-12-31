/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import { loadChapterDate } from '@/features/tsuji/comick/ComickService.ts';

/**
 * Comick's latest chapter date for each of `cards` (the ongoing ones the stalled filter has to decide on; memoize the
 * list). `withDate` puts a found date on its card, so the card's own freshness tag needs no second lookup. `isSettled`:
 * every card has its answer (a card Comick doesn't know, or without an AniList id, stays undated and so hidden).
 * `isUnavailable`: Comick could not be reached.
 */
export const useChapterDates = (cards: RecMedia[]) => {
    const [dates, setDates] = useState<ReadonlyMap<number, number | null>>(() => new Map());
    const [isUnavailable, setIsUnavailable] = useState(false);
    const lookups = useRef(new Map<number, AbortController>());

    const missing = useMemo(
        () => cards.filter(({ id, lastChapterAt }) => id > 0 && !lastChapterAt && !dates.has(id)),
        [cards, dates],
    );

    useEffect(() => {
        const wantedIds = new Set(missing.map(({ id }) => id));
        lookups.current.forEach((controller, id) => {
            if (!wantedIds.has(id)) {
                controller.abort();
                lookups.current.delete(id);
            }
        });
        missing.forEach((card) => {
            const { id } = card;
            if (lookups.current.has(id)) {
                return;
            }
            const controller = new AbortController();
            lookups.current.set(id, controller);
            const settle = (date: number | null, isReached: boolean) => {
                if (!controller.signal.aborted) {
                    setDates((current) => new Map(current).set(id, date));
                    setIsUnavailable(!isReached);
                }
            };
            loadChapterDate(card, controller.signal).then(
                (date) => settle(date, true),
                () => settle(null, false),
            );
        });
    }, [missing]);

    useEffect(
        () => () => {
            lookups.current.forEach((controller) => controller.abort());
            lookups.current.clear();
        },
        [],
    );

    const withDate = useCallback(
        <Card extends RecMedia>(card: Card): Card => {
            const date = card.lastChapterAt ? null : dates.get(card.id);
            return date ? { ...card, lastChapterAt: date } : card;
        },
        [dates],
    );

    return { withDate, isSettled: !missing.length, isUnavailable: isUnavailable && !!cards.length };
};
