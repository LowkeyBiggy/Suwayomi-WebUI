/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { ReactNode } from 'react';
import { Fragment, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { useLingui } from '@lingui/react/macro';
import { REC_CARD_WIDTH, RecCardSkeleton } from '@/features/tsuji/recs/components/RecCard.tsx';
import { CARD_GRID_GAP, CardGrid } from '@/features/tsuji/recs/components/CardGrid.tsx';
import { ScrollRow } from '@/features/tsuji/recs/components/ScrollRow.tsx';
import type { SimilarLayout } from '@/features/tsuji/recs/scrollRow.ts';
import { getGridCap } from '@/features/tsuji/recs/scrollRow.ts';
import { SKELETON_KEYS, SkeletonRow } from '@/features/tsuji/similar/SimilarSection.tsx';
import type { SimilarList, ThemeGroup } from '@/features/tsuji/similar/v2/similarPaging.ts';
import { getPagingStep } from '@/features/tsuji/similar/v2/similarPaging.ts';

/** How far before the end of the shown cards the next page is asked for: three cards in a row, two rows in a grid. */
const NEAR_END_ROW_PX = REC_CARD_WIDTH * 3;
const NEAR_END_GRID_PX = 600;

/**
 * Whether the end of the shown cards is on screen (or near it), from an invisible zone laid over the last cards.
 * Observed afresh whenever the cards change (`version`), so the answer is never one for an older list; `isKnown` is
 * false until the answer for this version is in.
 */
const useEndInView = (version: string) => {
    const [zone, setZone] = useState<HTMLElement | null>(null);
    const [seen, setSeen] = useState<{ version: string; isInView: boolean } | null>(null);

    useEffect(() => {
        if (!zone) {
            return undefined;
        }
        const observer = new IntersectionObserver((entries) => {
            const entry = entries.at(-1);
            if (entry) {
                setSeen({ version, isInView: entry.isIntersecting });
            }
        });
        observer.observe(zone);
        return () => observer.disconnect();
    }, [zone, version]);

    const isKnown = !zone || seen?.version === version;
    return { setZone, isKnown, isInView: !!zone && seen?.version === version && seen.isInView };
};

const renderLabel = (label: string, matched: number | null) => (
    <Typography variant="subtitle2" component="h4" data-theme-group={matched} sx={{ color: 'text.secondary' }}>
        {label}
    </Typography>
);

/**
 * The cards of the service's list, as a row or a wrapped grid, under their group labels when two or more themes are
 * chosen. The list has no fixed end: the next page is asked for while fewer cards than one screen of the section pass
 * the filters, and when the reader nears the end of the shown cards. After three pages in a row without new scrolling
 * a "Keep looking" button takes over (filters that hide nearly everything would otherwise load forever).
 */
export const SimilarCardList = <Card,>({
    groups,
    chosenCount,
    layout,
    renderCard,
    listKey,
    list,
    isSettled,
    onLoadMore,
}: {
    /** The cards the filters leave, sorted, grouped by how many of the chosen themes they have. */
    groups: ThemeGroup<Card>[];
    chosenCount: number;
    layout: SimilarLayout;
    renderCard: (card: Card) => ReactNode;
    listKey: string;
    list: Pick<SimilarList, 'nextOffset' | 'status'>;
    /** The loaded cards have their details: what the filters hide is final. */
    isSettled: boolean;
    onLoadMore: () => void;
}) => {
    const { t } = useLingui();
    const theme = useTheme();
    const gap = Number.parseFloat(theme.spacing(CARD_GRID_GAP));
    const containerRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState<number | null>(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [streak, setStreak] = useState({ key: listKey, pages: 0 });
    const pagesInARow = streak.key === listKey ? streak.pages : 0;

    useEffect(() => {
        const container = containerRef.current;
        if (!container) {
            return undefined;
        }
        const measure = () => setWidth(container.clientWidth || null);
        const observer = new ResizeObserver(measure);
        observer.observe(container);
        measure();
        return () => observer.disconnect();
    }, []);

    const shownCount = groups.reduce((count, group) => count + group.cards.length, 0);
    const hasMore = list.nextOffset !== null;
    const isGrid = layout === 'grid';
    const gridCap = width === null ? 0 : getGridCap(width, REC_CARD_WIDTH, gap);
    // One screen of the section: a row's width in cards, or the grid before "More".
    const screenful = isGrid ? gridCap : Math.ceil((width ?? 0) / (REC_CARD_WIDTH + gap));
    const isCapped = isGrid && !isExpanded && shownCount > gridCap;

    const end = useEndInView(`${listKey}|${shownCount}|${layout}|${isExpanded}|${width}`);
    const isMeasured = width !== null && end.isKnown;
    const wantsMore = hasMore && isMeasured && (shownCount < screenful || (!isCapped && end.isInView));
    const step = getPagingStep({ list, isSettled: isSettled && isMeasured, wantsMore, pagesInARow });

    useEffect(() => {
        if (step === 'load') {
            setStreak({ key: listKey, pages: pagesInARow + 1 });
            onLoadMore();
        }
    }, [step, listKey, pagesInARow, onLoadMore]);

    // Enough cards and the end out of sight: the next page waits for new scrolling, which starts a new run of pages.
    const isAtRest = isSettled && isMeasured && list.status !== 'loading' && !wantsMore;
    useEffect(() => {
        if (isAtRest && pagesInARow > 0) {
            setStreak({ key: listKey, pages: 0 });
        }
    }, [isAtRest, pagesInARow, listKey]);

    const keepLooking = () => setStreak({ key: listKey, pages: 0 });
    const keepLookingButton = (
        <Button size="small" variant="outlined" onClick={keepLooking}>
            {t`Keep looking`}
        </Button>
    );

    const getGroupLabel = (matched: number | null): string | null => {
        if (matched === null) {
            return null;
        }
        if (matched === 0) {
            return t`Mentions these themes`;
        }
        return matched === chosenCount ? t`All ${chosenCount} themes` : t`${matched} of ${chosenCount} themes`;
    };
    const body = (() => {
        if (!shownCount) {
            // Nothing to show yet and more to ask for: the placeholder stays until a page brings a card or the run ends
            // (and while cards still wait for what decides on them).
            if (!isSettled || (hasMore && step !== 'paused')) {
                return (
                    <SkeletonRow aria-busy>
                        {SKELETON_KEYS.map((key) => (
                            <RecCardSkeleton key={key} />
                        ))}
                    </SkeletonRow>
                );
            }
            return (
                <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {t`Nothing left after filters.`}
                    </Typography>
                    {step === 'paused' && keepLookingButton}
                </Stack>
            );
        }

        if (!isGrid) {
            // The last row has no fixed end: its last cell is the next page on its way, or "Keep looking".
            const endCell = hasMore && (
                <Box
                    key="end"
                    data-similar-end
                    sx={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                    <Box
                        ref={end.setZone}
                        aria-hidden
                        sx={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            right: 0,
                            width: NEAR_END_ROW_PX,
                            pointerEvents: 'none',
                        }}
                    />
                    {step === 'paused' ? (
                        keepLookingButton
                    ) : (
                        <Box aria-busy sx={{ width: '100%' }}>
                            <RecCardSkeleton />
                        </Box>
                    )}
                </Box>
            );
            return (
                <Stack sx={{ gap: 1 }}>
                    {groups.map((group, index) => {
                        const label = getGroupLabel(group.matched);
                        return (
                            <Fragment key={group.matched ?? 'all'}>
                                {label && renderLabel(label, group.matched)}
                                <ScrollRow label={label ?? t`Similar titles`}>
                                    {group.cards.map(renderCard)}
                                    {index === groups.length - 1 && endCell}
                                </ScrollRow>
                            </Fragment>
                        );
                    })}
                </Stack>
            );
        }

        // A wrapped grid: 24 cards (4 rows at most) with "More" for the rest; opened, it goes on like the row.
        let room = isCapped ? gridCap : Number.POSITIVE_INFINITY;
        const visibleGroups = groups.flatMap((group) => {
            const cards = group.cards.slice(0, room);
            room -= cards.length;
            return cards.length ? [{ ...group, cards }] : [];
        });
        const cappedCount = shownCount - gridCap;
        return (
            <Stack sx={{ gap: 1 }}>
                <CardGrid>
                    {visibleGroups.map((group) => {
                        const label = getGroupLabel(group.matched);
                        return (
                            <Fragment key={group.matched ?? 'all'}>
                                {label && <Box sx={{ gridColumn: '1 / -1' }}>{renderLabel(label, group.matched)}</Box>}
                                {group.cards.map(renderCard)}
                            </Fragment>
                        );
                    })}
                </CardGrid>
                {isCapped && (
                    <Button size="small" onClick={() => setIsExpanded(true)} sx={{ alignSelf: 'flex-start' }}>
                        {hasMore ? t`More` : t`More (${cappedCount})`}
                    </Button>
                )}
                {!isCapped && hasMore && (
                    <Box
                        data-similar-end
                        sx={{ position: 'relative', display: 'flex', alignItems: 'center', minHeight: 32 }}
                    >
                        <Box
                            ref={end.setZone}
                            aria-hidden
                            sx={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                bottom: 0,
                                height: NEAR_END_GRID_PX,
                                pointerEvents: 'none',
                            }}
                        />
                        {step === 'paused' ? keepLookingButton : <CircularProgress size={20} aria-busy />}
                    </Box>
                )}
            </Stack>
        );
    })();

    return (
        <Box ref={containerRef} data-similar-list>
            {body}
        </Box>
    );
};
