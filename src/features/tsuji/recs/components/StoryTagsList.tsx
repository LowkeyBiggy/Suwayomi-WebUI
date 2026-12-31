/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import type { StoryTag } from '@/features/tsuji/recs/storyTags.ts';
import { useRecFilters } from '@/features/tsuji/recs/useRecsData.ts';
import { useStoryTags } from '@/features/tsuji/recs/useStoryTags.ts';
import { normalizeTagKey } from '@/features/tsuji/tags/tagKeys.ts';
import { MangaBakaCredit } from '@/features/tsuji/similar/v2/MangaBakaCredit.tsx';

/** Most titles have fewer; One Piece has close to 400. */
const COLLAPSED_COUNT = 40;
const SKELETON_WIDTHS = [84, 112, 72, 96, 128, 80, 104, 88];

/**
 * What the story is about, strongest tag first. The ones in `highlighted` (shared with the series the list is for, or
 * picked in Discover) stand out. A click finds more titles with that tag.
 */
export const StoryTagsList = ({
    media,
    highlighted,
    onTag,
}: {
    media: RecMedia;
    highlighted: readonly string[];
    onTag: (tag: StoryTag) => void;
}) => {
    const { t } = useLingui();
    const [{ showAdult }] = useRecFilters();
    const { tags, isLoading, isFailed } = useStoryTags(media, showAdult);
    const [isExpanded, setIsExpanded] = useState(false);
    const [areSpoilersShown, setAreSpoilersShown] = useState(false);
    const groupRef = useRef<HTMLDivElement>(null);
    // The clicked button goes away: without this the focus leaves the dialog, and Escape no longer closes it.
    const open = (setOpen: (isOpen: boolean) => void) => {
        setOpen(true);
        groupRef.current?.focus();
    };

    useEffect(() => {
        setIsExpanded(false);
        setAreSpoilersShown(false);
    }, [media.id]);

    if (isLoading) {
        return (
            <Stack direction="row" aria-busy sx={{ gap: 0.5, flexWrap: 'wrap' }}>
                {SKELETON_WIDTHS.map((width) => (
                    <Skeleton key={width} variant="rounded" width={width} height={24} sx={{ borderRadius: 4 }} />
                ))}
            </Stack>
        );
    }
    if (!tags) {
        return isFailed ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Couldn't load the tags.`}
            </Typography>
        ) : null;
    }

    const highlightedKeys = new Set(highlighted.map(normalizeTagKey));
    const isCut = !isExpanded && tags.tags.length > COLLAPSED_COUNT;
    const total = tags.tags.length;
    const renderTag = (tag: StoryTag) => {
        const isHighlighted = highlightedKeys.has(normalizeTagKey(tag.name));
        return (
            <Chip
                key={tag.baka?.id ?? tag.name}
                label={tag.name}
                size="small"
                clickable
                color={isHighlighted ? 'primary' : 'default'}
                variant={isHighlighted ? 'filled' : 'outlined'}
                title={tag.baka?.path ?? undefined}
                onClick={() => onTag(tag)}
            />
        );
    };

    return (
        <Stack sx={{ gap: 0.5, alignItems: 'flex-start' }}>
            <Stack
                ref={groupRef}
                direction="row"
                role="group"
                tabIndex={-1}
                aria-label={t`Tags`}
                sx={{ gap: 0.5, flexWrap: 'wrap', alignItems: 'center', outline: 'none' }}
            >
                {(isCut ? tags.tags.slice(0, COLLAPSED_COUNT) : tags.tags).map(renderTag)}
                {isCut && (
                    <Button size="small" sx={{ py: 0 }} onClick={() => open(setIsExpanded)}>
                        {t`Show all ${total}`}
                    </Button>
                )}
                {areSpoilersShown && tags.spoilers.map(renderTag)}
                {!areSpoilersShown && !!tags.spoilers.length && (
                    <Button size="small" sx={{ py: 0 }} onClick={() => open(setAreSpoilersShown)}>
                        {plural(tags.spoilers.length, { one: 'Show # spoiler tag', other: 'Show # spoiler tags' })}
                    </Button>
                )}
            </Stack>
            {tags.source === 'mangabaka' && <MangaBakaCredit />}
        </Stack>
    );
};
