/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { SimilarAnswer } from '@/features/tsuji/similar/v2/similarApi.ts';
import { parseSimilarAnswer } from '@/features/tsuji/similar/v2/similarApi.ts';

/** Past this, Similar goes on without the service (the old pipeline, silently). */
export const SIMILAR_SERVICE_TIMEOUT_MS = 4000;

/**
 * Good first pages for the session, per call; a `partial` one (no AniList readers) is asked again next time. Later
 * pages are kept by the list they belong to, while its page is open.
 */
const answers = new Map<string, SimilarAnswer>();
const inFlight = new Map<string, Promise<SimilarAnswer | null>>();

// Not tied to a caller's signal: a shared request outlives a remount (callers drop answers they no longer want).
const request = async (url: string, shouldCache: boolean): Promise<SimilarAnswer | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('similar service timeout')), SIMILAR_SERVICE_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            signal: controller.signal,
            credentials: 'omit',
            headers: { Accept: 'application/json' },
        });
        if (response.status !== 200) {
            return null;
        }
        const answer = parseSimilarAnswer(await response.json().catch(() => null));
        if (answer && !answer.partial && shouldCache) {
            answers.set(url, answer);
        }
        return answer;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * One call to the Similar service (`base` = the relay, as the drop map uses it): the answer, or null on any non-200,
 * timeout or network error (the caller then falls back, or keeps the list it has). One request at a time per call;
 * `force` skips the cache; `cache: false` (a later page) leaves the answer out of it.
 */
export const fetchSimilar = (
    base: string,
    path: string,
    { force = false, cache = true }: { force?: boolean; cache?: boolean } = {},
): Promise<SimilarAnswer | null> => {
    const url = `${base.replace(/\/+$/, '')}${path}`;
    if (force) {
        answers.delete(url);
    }
    const cached = answers.get(url);
    if (cached) {
        return Promise.resolve(cached);
    }
    const pending = inFlight.get(url);
    if (pending) {
        return pending;
    }
    const answer = request(url, cache).finally(() => inFlight.delete(url));
    inFlight.set(url, answer);
    return answer;
};

/** Tests only. */
export const resetSimilarCache = () => {
    answers.clear();
    inFlight.clear();
};
