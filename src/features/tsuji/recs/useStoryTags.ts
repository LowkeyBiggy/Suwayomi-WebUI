/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useEffect, useMemo, useState } from 'react';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import type { BakaStoryTag, StoryTags } from '@/features/tsuji/recs/storyTags.ts';
import { getStoryTagsPath, parseStoryTags, toAniListStoryTags, toStoryTags } from '@/features/tsuji/recs/storyTags.ts';
import { BakaError, fetchBaka } from '@/features/tsuji/tags/bakaService.ts';

/** Kept for the tab, also while in flight; a failure is asked again the next time. */
const memo = new Map<string, Promise<BakaStoryTag[]>>();

const loadBakaTags = (path: string): Promise<BakaStoryTag[]> => {
    const known = memo.get(path);
    if (known) {
        return known;
    }
    const result = fetchBaka('other', path)
        .then(parseStoryTags)
        .catch((error) => {
            if (error instanceof BakaError && error.message.endsWith(' 404')) {
                return [];
            }
            memo.delete(path);
            throw error;
        });
    memo.set(path, result);
    return result;
};

type Loaded = { path: string | null; tags: BakaStoryTag[]; isFailed: boolean };

/**
 * A card's tags for the preview: MangaBaka's (one request when it opens), else AniList's from the card. `tags` is null
 * while they load and when there are none; `isFailed` when MangaBaka didn't answer and AniList has none either.
 */
export const useStoryTags = (
    media: RecMedia,
    showAdult: boolean,
): { tags: StoryTags | null; isLoading: boolean; isFailed: boolean } => {
    const path = getStoryTagsPath(media);
    const [loaded, setLoaded] = useState<Loaded | null>(null);

    useEffect(() => {
        let isCurrent = true;
        const finish = (tags: BakaStoryTag[], isFailed: boolean) => isCurrent && setLoaded({ path, tags, isFailed });
        if (path) {
            loadBakaTags(path).then(
                (tags) => finish(tags, false),
                () => finish([], true),
            );
        } else {
            finish([], false);
        }
        return () => {
            isCurrent = false;
        };
    }, [path]);

    const current = loaded?.path === path ? loaded : null;
    const tags = useMemo(
        () => current && (toStoryTags(current.tags, showAdult) ?? toAniListStoryTags(media, showAdult)),
        [current, media, showAdult],
    );
    return { tags, isLoading: !current, isFailed: !tags && !!current?.isFailed };
};
