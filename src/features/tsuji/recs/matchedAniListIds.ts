/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useSyncExternalStore } from 'react';

/*
 * AniList ids matched by title or MAL lookup, per manga, for the tab. The match also goes to the manga's meta
 * (`tsuji_anilistId`), but nothing may depend on that save landing: it is written optimistically and rolled back when
 * it fails, which flipped Similar between "by title" and "by id" without end (r3473). So the match is read from here
 * as well, and a failed save is tried again on the next visit, not in a loop.
 */
const ids = new Map<number, number>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const MatchedAniListIds = {
    get: (mangaId: number): number | null => ids.get(mangaId) ?? null,

    set: (mangaId: number, anilistId: number): void => {
        if (ids.get(mangaId) === anilistId) {
            return;
        }
        ids.set(mangaId, anilistId);
        listeners.forEach((listener) => listener());
    },

    /** Tests only. */
    reset: (): void => ids.clear(),
};

export const useMatchedAniListId = (mangaId: number): number | null =>
    useSyncExternalStore(subscribe, () => MatchedAniListIds.get(mangaId));
