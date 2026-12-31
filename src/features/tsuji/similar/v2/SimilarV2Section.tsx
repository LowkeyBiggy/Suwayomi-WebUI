/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useMemo, useRef } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import type { RecFilters, RecSort } from '@/features/tsuji/recs/filters.ts';
import { getTagOptions, needsChapterDate, passesFilters, REC_SORTS } from '@/features/tsuji/recs/filters.ts';
import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import { REC_SORT_LABELS } from '@/features/tsuji/recs/Recs.constants.ts';
import { RecCard, RecCardSkeleton } from '@/features/tsuji/recs/components/RecCard.tsx';
import { RecFilterBar } from '@/features/tsuji/recs/components/RecFilterBar.tsx';
import { RecPreviewDialog, useRecPreview } from '@/features/tsuji/recs/components/RecPreviewDialog.tsx';
import { useFindToRead, useLibraryIndex, useRecFilters } from '@/features/tsuji/recs/useRecsData.ts';
import { sortByMergedScore } from '@/features/tsuji/recs/mergedScore.ts';
import { useSeen, useSeenActions } from '@/features/tsuji/seen/useSeen.tsx';
import { useChapterDates } from '@/features/tsuji/recs/useChapterDates.ts';
import { ChapterDatesNote } from '@/features/tsuji/recs/components/ChapterDatesNote.tsx';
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
import { groupByMatched, isHiddenNoteShown } from '@/features/tsuji/similar/v2/similarPaging.ts';
import { useSimilarService } from '@/features/tsuji/similar/v2/useSimilarService.ts';
import type { ServiceCard } from '@/features/tsuji/similar/v2/useServiceCards.ts';
import { useServiceCards } from '@/features/tsuji/similar/v2/useServiceCards.ts';
import { SimilarCardList } from '@/features/tsuji/similar/v2/SimilarCardList.tsx';
import { MangaBakaCredit } from '@/features/tsuji/similar/v2/MangaBakaCredit.tsx';

const startYear = ({ startDate }: Pick<RecMedia, 'startDate'>) => startDate?.year ?? 0;

/**
 * "Best match" is the service's order; the other sorts order the cards loaded so far (the list has no fixed end, so
 * there is no whole list to sort).
 */
const sortServiceCards = <Card extends RecMedia>(cards: Card[], sort: RecSort): Card[] => {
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

/**
 * Theme chips (up to 8). Each tap adds or removes a theme: two or more narrow the list to the titles that have them
 * all, then the ones that miss one, and so on.
 */
const ThemeChips = ({
    chips,
    activeIds,
    onToggle,
}: {
    chips: SimilarChip[];
    activeIds: readonly number[];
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
                    color={activeIds.includes(id) ? 'primary' : 'default'}
                    variant={activeIds.includes(id) ? 'filled' : 'outlined'}
                    aria-pressed={activeIds.includes(id)}
                    onClick={() => onToggle(id)}
                />
            ))}
        </Stack>
    );
};

const NO_THEME_IDS: number[] = [];
const NO_ITEMS: never[] = [];

const needsDate =
    (
        filters: RecFilters,
        libraryIndex: NonNullable<ReturnType<typeof useLibraryIndex>>,
        seen: ReturnType<typeof useSeen>,
    ) =>
    (card: RecMedia) =>
        needsChapterDate(card, filters, libraryIndex, { applyTagFilters: false, getSeenState: seen.getSeenState });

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
 * "readers" when AniList readers recommend it), theme chips to narrow it (any number at once), MangaBaka's credit in
 * the header. The list has no fixed end: it keeps loading as the reader goes on and gets less similar.
 */
const ServiceSimilarSection = ({
    manga,
    service,
}: {
    manga: SimilarManga;
    service: ReturnType<typeof useSimilarService>;
}) => {
    const { t } = useLingui();
    const { state, toggleTheme, refresh, loadMore, chips } = service;
    const [layout, setLayout] = useSimilarLayout();
    const [filters, setFilters] = useRecFilters();
    const libraryIndex = useLibraryIndex();
    const findToRead = useFindToRead();
    const preview = useRecPreview();
    const seen = useSeen();
    const markSeen = useSeenActions();
    const filtersButtonRef = useRef<HTMLButtonElement>(null);

    const list = state.status === 'ready' ? state.list : null;
    const isPaged = state.status === 'ready' && state.isPaged;
    const listThemeIds = state.status === 'ready' ? state.listThemeIds : NO_THEME_IDS;
    // A service without paging names the chosen theme in the reason lines, as before.
    const chosen = useMemo(
        () => (isPaged ? chips.filter(({ id }) => listThemeIds.includes(id)) : []),
        [isPaged, chips, listThemeIds],
    );
    const serviceCards = useServiceCards(list?.items ?? NO_ITEMS, list?.first.items.length ?? 0, chosen);
    // The stalled filter: Comick's date for each ongoing card that only its last chapter can let in.
    const chapterDates = useChapterDates(
        useMemo(
            () =>
                libraryIndex && filters.stalledMonths
                    ? serviceCards.cards.filter(needsDate(filters, libraryIndex, seen))
                    : NO_ITEMS,
            [serviceCards.cards, filters, libraryIndex, seen],
        ),
    );
    const cards = useMemo(
        () => serviceCards.cards.map(chapterDates.withDate),
        [serviceCards.cards, chapterDates.withDate],
    );
    const isSettled = serviceCards.isSettled && chapterDates.isSettled;
    const visible = useMemo(
        () => (libraryIndex ? cards.filter(isVisible(filters, libraryIndex, seen)) : []),
        [cards, filters, libraryIndex, seen],
    );
    const groups = useMemo(() => {
        if (!isPaged) {
            // One call is the whole list: the first 24 (48 for a theme) the filters leave.
            const rail = sortServiceCards(
                takeRail(visible, () => true, listThemeIds.length ? CHIP_RAIL_SIZE : RAIL_SIZE),
                filters.sort,
            );
            return groupByMatched(rail, 0);
        }
        // Sorted inside each group: the titles with every chosen theme stay first under any sort.
        return groupByMatched(visible, listThemeIds.length).map((group) => ({
            ...group,
            cards: sortServiceCards(group.cards, filters.sort),
        }));
    }, [visible, isPaged, listThemeIds, filters.sort]);
    const tagOptions = useMemo(() => getTagOptions(cards, filters.showAdult), [cards, filters.showAdult]);
    const sortOptions = REC_SORTS.map((value) => ({ value, label: t(REC_SORT_LABELS[value]) }));
    const isLoading = state.status !== 'ready' || state.isThemeLoading || !libraryIndex || !seen.isSettled;
    const loadedCount = cards.length;
    const hiddenCount = loadedCount - visible.length;
    const hasMore = !!list && list.nextOffset !== null;

    const renderCard = (item: ServiceCard) => (
        <RecCard
            key={item.id}
            media={item}
            onOpen={findToRead}
            onPreview={preview.show}
            seenState={seen.getSeenState(item.id)}
            onMark={markSeen}
        />
    );

    const body =
        isLoading || !list || state.status !== 'ready' ? (
            <SkeletonRow aria-busy>
                {SKELETON_KEYS.map((key) => (
                    <RecCardSkeleton key={key} />
                ))}
            </SkeletonRow>
        ) : (
            <SimilarCardList
                groups={groups}
                chosenCount={listThemeIds.length}
                layout={layout}
                renderCard={renderCard}
                listKey={state.listKey}
                list={list}
                isSettled={isSettled}
                onLoadMore={loadMore}
            />
        );

    return (
        <Stack component="section" sx={{ gap: 1 }} aria-label={t`Similar`} data-similar-source="service">
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                <Typography variant="h6" component="h3">
                    {t`Similar`}
                </Typography>
                <CommentsPill manga={manga} />
                <MangaBakaCredit url={list?.first.attributionUrl} />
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
            {list && (
                <RecFilterBar
                    filters={filters}
                    onFiltersChange={setFilters}
                    sort={filters.sort}
                    sortOptions={sortOptions}
                    onSortChange={(sort) => setFilters({ ...filters, sort: sort as RecSort })}
                    tagOptions={tagOptions}
                    showHiddenGems
                    showStalled
                    sortNote={hasMore && filters.sort !== 'BEST' ? t`Sorts the cards loaded so far` : undefined}
                    filtersButtonRef={filtersButtonRef}
                />
            )}
            <ThemeChips
                chips={chips}
                activeIds={state.status === 'ready' ? state.themeIds : NO_THEME_IDS}
                onToggle={toggleTheme}
            />
            {isPaged && !isLoading && chapterDates.isSettled && isHiddenNoteShown(hiddenCount, loadedCount) && (
                <Link
                    component="button"
                    type="button"
                    variant="caption"
                    underline="hover"
                    data-hidden-note
                    onClick={() => filtersButtonRef.current?.click()}
                    sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}
                >
                    {t`${hiddenCount} of ${loadedCount} hidden by your filters`}
                </Link>
            )}
            {list && <MyListNotice myList={seen.myList} />}
            <ChapterDatesNote isShown={chapterDates.isUnavailable} />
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
