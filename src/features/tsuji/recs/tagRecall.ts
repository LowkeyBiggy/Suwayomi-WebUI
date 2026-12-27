/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';

/** One tag's recall page: the seed tag, its rank on the seed, and the titles AniList returned for it. */
export type TagRecallPage = { tag: string; rank: number; media: RecMedia[] };

/**
 * Tag recall merged from one page per seed tag (Similar v2): each title once, the seed left out, scored by the summed
 * rank of the seed tags it came back for (two shared tags beat one), ties by popularity.
 */
export const mergeTagRecall = (pages: TagRecallPage[], seedId: number): RecMedia[] => {
    const scored = new Map<number, { media: RecMedia; score: number }>();
    pages.forEach(({ rank, media }) =>
        media.forEach((each) => {
            if (each.id === seedId) {
                return;
            }
            const entry = scored.get(each.id);
            scored.set(each.id, { media: entry?.media ?? each, score: (entry?.score ?? 0) + rank });
        }),
    );
    return [...scored.values()]
        .sort((a, b) => b.score - a.score || (b.media.popularity ?? 0) - (a.media.popularity ?? 0))
        .map(({ media }) => media);
};
