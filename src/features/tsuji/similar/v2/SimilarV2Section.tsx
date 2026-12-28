/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useMemo } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import type { RecFilters, RecSort } from '@/features/tsuji/recs/filters.ts';
import { getTagOptions, passesFilters, REC_SORTS } from '@/features/tsuji/recs/filters.ts';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import { REC_SORT_LABELS } from '@/features/tsuji/recs/Recs.constants.ts';
import { RecCard, RecCardSkeleton } from '@/features/tsuji/recs/components/RecCard.tsx';
import { RecFilterBar } from '@/features/tsuji/recs/components/RecFilterBar.tsx';
import { RecPreviewDialog, useRecPreview } from '@/features/tsuji/recs/components/RecPreviewDialog.tsx';
import { useFindToRead, useLibraryIndex, useRecFilters } from '@/features/tsuji/recs/useRecsData.ts';
import { ScrollRow } from '@/features/tsuji/recs/components/ScrollRow.tsx';
import { CappedCardGrid } from '@/features/tsuji/recs/components/CardGrid.tsx';
import { sortByMergedScore } from '@/features/tsuji/recs/mergedScore.ts';
import { useSeen, useSeenActions } from '@/features/tsuji/seen/useSeen.tsx';
import { MyListNotice } from '@/features/tsuji/seen/components/MyListNotice.tsx';
import { CommentsPill, SeriesCommentsHost } from '@/features/tsuji/comments/components/CommentsButton.tsx';
import type { SimilarManga } from '@/features/tsuji/similar/useSimilarRecs.ts';
import {
    LegacySimilarSection,
    SKELETON_KEYS,
    SkeletonRow,
    useSimilarLayout,
} from '@/features/tsuji/similar/SimilarSection.tsx';
import type { SimilarChip } from '@/features/tsuji/similar/v2/similarApi.ts';
import { CHIP_RAIL_SIZE, RAIL_SIZE, takeRail } from '@/features/tsuji/similar/v2/similarApi.ts';
import { useSimilarService } from '@/features/tsuji/similar/v2/useSimilarService.ts';
import { useServiceCards } from '@/features/tsuji/similar/v2/useServiceCards.ts';
import { MangaBakaCredit } from '@/features/tsuji/similar/v2/MangaBakaCredit.tsx';

const startYear = ({ startDate }: Pick<RecMedia, 'startDate'>) => startDate?.year ?? 0;

/** "Best match" is the service's order; the other sorts work on the same cards (the rail, not all 60 asked for). */
const sortServiceCards = (cards: RecMedia[], sort: RecSort): RecMedia[] => {
    switch (sort) {
        case 'BEST':
            return cards;
        case 'SCORE':
            return sortByMergedScore(cards);
        case 'POPULARITY':
            return [...cards].sort((a, b) => (b.popularity ?? -1) - (a.popularity ?? -1));
        case 'NEWEST':
            return [...cards].sort((a, b) => startYear(b) - startYear(a));
        default:
            throw new Error(`sortServiceCards: unexpected sort "${sort satisfies never}"`);
    }
};

/** Theme chips (up to 8): one taps the rail down to that theme, again back to all. */
const ThemeChips = ({
    chips,
    activeId,
    onToggle,
}: {
    chips: SimilarChip[];
    activeId: number | null;
    onToggle: (chipId: number) => void;
}) => {
    const { t } = useLingui();
    if (!chips.length) {
        return null;
    }
    return (
        <Stack direction="row" role="group" aria-label={t`Themes`} sx={{ gap: 0.75, flexWrap: 'wrap' }}>
            {chips.map(({ id, name }) => (
                <Chip
                    key={id}
                    label={name}
                    size="small"
                    clickable
                    color={activeId === id ? 'primary' : 'default'}
                    variant={activeId === id ? 'filled' : 'outlined'}
                    aria-pressed={activeId === id}
                    onClick={() => onToggle(id)}
                />
            ))}
        </Stack>
    );
};

const isVisible =
    (
        filters: RecFilters,
        libraryIndex: NonNullable<ReturnType<typeof useLibraryIndex>>,
        seen: ReturnType<typeof useSeen>,
    ) =>
    (card: RecMedia) =>
        // Library titles never show: by AniList / MAL id, or by title for cards without one.
        passesFilters(card, filters, libraryIndex, { applyTagFilters: false, getSeenState: seen.getSeenState });

/**
 * Similar from the Similar service (Similar v2): stories like this one, each card saying why ("Doctors · Surgery",
 * "readers" when AniList readers recommend it), theme chips to narrow it, MangaBaka's credit in the header.
 */
const ServiceSimilarSection = ({
    manga,
    service,
}: {
    manga: SimilarManga;
    service: ReturnType<typeof useSimilarService>;
}) => {
    const { t } = useLingui();
    const { state, toggleChip, refresh, chips } = service;
    const [layout, setLayout] = useSimilarLayout();
    const [filters, setFilters] = useRecFilters();
    const libraryIndex = useLibraryIndex();
    const findToRead = useFindToRead();
    const preview = useRecPreview();
    const seen = useSeen();
    const markSeen = useSeenActions();

    const answer = state.status === 'ready' ? state.answer : null;
    const cards = useServiceCards(answer);
    const railSize = state.status === 'ready' && state.chipId !== null ? CHIP_RAIL_SIZE : RAIL_SIZE;
    const shown = useMemo(
        () =>
            libraryIndex
                ? sortServiceCards(takeRail(cards, isVisible(filters, libraryIndex, seen), railSize), filters.sort)
                : [],
        [cards, filters, libraryIndex, seen, railSize],
    );
    const tagOptions = useMemo(() => getTagOptions(cards, filters.showAdult), [cards, filters.showAdult]);
    const sortOptions = REC_SORTS.map((value) => ({ value, label: t(REC_SORT_LABELS[value]) }));
    const isLoading = state.status !== 'ready' || state.isChipLoading || !libraryIndex || !seen.isSettled;

    const renderCard = (item: RecMedia) => (
        <RecCard
            key={item.id}
            media={item}
            onOpen={findToRead}
            onPreview={preview.show}
            seenState={seen.getSeenState(item.id)}
            onMark={markSeen}
        />
    );

    const body = (() => {
        if (isLoading) {
            return (
                <SkeletonRow aria-busy>
                    {SKELETON_KEYS.map((key) => (
                        <RecCardSkeleton key={key} />
                    ))}
                </SkeletonRow>
            );
        }
        if (!shown.length) {
            return (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`Nothing left after filters.`}
                </Typography>
            );
        }
        return layout === 'grid' ? (
            <CappedCardGrid items={shown} renderItem={renderCard} />
        ) : (
            <ScrollRow label={t`Similar titles`}>{shown.map(renderCard)}</ScrollRow>
        );
    })();

    return (
        <Stack component="section" sx={{ gap: 1 }} aria-label={t`Similar`} data-similar-source="service">
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                <Typography variant="h6" component="h3">
                    {t`Similar`}
                </Typography>
                <CommentsPill manga={manga} />
                <MangaBakaCredit url={answer?.attributionUrl} />
                <Button size="small" onClick={() => setLayout(layout === 'grid' ? 'row' : 'grid')} sx={{ ml: 'auto' }}>
                    {layout === 'grid' ? t`Show as row` : t`Show all`}
                </Button>
                <CustomTooltip title={t`Refresh`}>
                    <span>
                        <IconButton size="small" onClick={refresh} disabled={state.status !== 'ready'}>
                            <RefreshIcon fontSize="small" />
                        </IconButton>
                    </span>
                </CustomTooltip>
            </Stack>
            {answer && (
                <RecFilterBar
                    filters={filters}
                    onFiltersChange={setFilters}
                    sort={filters.sort}
                    sortOptions={sortOptions}
                    onSortChange={(sort) => setFilters({ ...filters, sort: sort as RecSort })}
                    tagOptions={tagOptions}
                    showHiddenGems
                />
            )}
            <ThemeChips chips={chips} activeId={state.status === 'ready' ? state.chipId : null} onToggle={toggleChip} />
            {answer && <MyListNotice myList={seen.myList} />}
            {body}
            <SeriesCommentsHost manga={manga} />
            <RecPreviewDialog
                media={preview.media}
                isOpen={preview.isOpen}
                onClose={preview.close}
                onFind={findToRead}
                getSeenState={seen.getSeenState}
                onMark={markSeen}
            />
        </Stack>
    );
};

/**
 * Similar (brief Similar v2): the Similar service first; when it doesn't answer (any non-200, 4 s timeout, network
 * error), the old pipeline, silently, and none of its AniList calls are made while the service answers.
 */
export const SimilarSection = ({ manga }: { manga: SimilarManga }) => {
    const service = useSimilarService(manga);
    if (service.state.status === 'failed') {
        return <LegacySimilarSection manga={manga} />;
    }
    return <ServiceSimilarSection manga={manga} service={service} />;
};
