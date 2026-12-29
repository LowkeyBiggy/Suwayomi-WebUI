/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { SimilarAnswer, SimilarChip, SimilarItem } from '@/features/tsuji/similar/v2/similarApi.ts';

/*
 * Similar, several themes and a list that keeps going: the pure parts. The service gives its whole ordered list in
 * pages of 60; a list here is what has been loaded of it for one set of themes, and it grows a page at a time.
 */

/**
 * Pages asked for in a row without the reader scrolling again (or pressing "Keep looking"): each page also costs
 * AniList details lookups (50 ids a request), and filters that hide nearly everything would otherwise load forever.
 */
export const MAX_PAGES_IN_A_ROW = 3;

/** The "hidden by your filters" line shows once the filters hide at least this share of the loaded cards. */
export const HIDDEN_NOTE_SHARE = 0.5;

export type SimilarList = {
    /** The first page's answer: seed, chips, the chosen themes, the credit. */
    first: SimilarAnswer;
    /** Every card loaded so far, in the service's order, each once. */
    items: SimilarItem[];
    /** Where the next page starts; null when the list has ended (always on a service without paging). */
    nextOffset: number | null;
    /** `failed`: the last page did not arrive; what is shown stays and the page can be asked for again. */
    status: 'idle' | 'loading' | 'failed';
};

/** The key of a set of themes (their order does not matter); '' is the default list. */
export const getThemeKey = (themeIds: readonly number[]): string => [...themeIds].sort((a, b) => a - b).join(',');

/**
 * A tap on a theme chip adds or removes it. A service without several themes (`canCombine` false) holds one at a
 * time: another chip replaces the active one.
 */
export const toggleTheme = (themeIds: readonly number[], themeId: number, canCombine: boolean): number[] => {
    if (themeIds.includes(themeId)) {
        return themeIds.filter((id) => id !== themeId);
    }
    return canCombine ? [...themeIds, themeId].sort((a, b) => a - b) : [themeId];
};

/** A service with paging and several themes says how long the whole list is. */
export const canPage = (answer: SimilarAnswer): boolean => answer.total !== null;

/**
 * Cards not in the list yet: the index is rebuilt weekly, so a page can repeat a card of an earlier one. By MangaBaka
 * id, and by AniList id (two MangaBaka entries of one AniList series are one card).
 */
const withoutRepeats = (known: readonly SimilarItem[], items: readonly SimilarItem[]): SimilarItem[] => {
    const bakaIds = new Set(known.map(({ baka }) => baka));
    const aniListIds = new Set(known.flatMap(({ anilist }) => (anilist === null ? [] : [anilist])));
    return items.filter(({ baka, anilist }) => {
        if (bakaIds.has(baka) || (anilist !== null && aniListIds.has(anilist))) {
            return false;
        }
        bakaIds.add(baka);
        if (anilist !== null) {
            aniListIds.add(anilist);
        }
        return true;
    });
};

/** A next offset that does not move on would ask for the same page forever: the list ends there. */
const getNextOffset = (answer: SimilarAnswer, offset: number): number | null =>
    answer.nextOffset !== null && answer.nextOffset > offset ? answer.nextOffset : null;

/** A list from its first page. */
export const startList = (first: SimilarAnswer): SimilarList => ({
    first,
    items: withoutRepeats([], first.items),
    nextOffset: getNextOffset(first, 0),
    status: 'idle',
});

export const markLoading = (list: SimilarList): SimilarList => ({ ...list, status: 'loading' });

/** The page did not arrive: the list stays as it is, and the same page can be asked for again. */
export const markFailed = (list: SimilarList): SimilarList => ({ ...list, status: 'failed' });

/** The next page arrived (`offset`: where it was asked from): its new cards go on the end. */
export const appendPage = (list: SimilarList, page: SimilarAnswer, offset: number): SimilarList => ({
    ...list,
    items: [...list.items, ...withoutRepeats(list.items, page.items)],
    nextOffset: getNextOffset(page, offset),
    status: 'idle',
});

/**
 * What to do about the end of the shown cards. `wantsMore`: fewer cards than one screen of the section pass the
 * filters, or the reader is near the end of them. `load`: ask for the next page now. `paused`: the pages in a row
 * are used up, or the last one failed: a "Keep looking" button takes over. `wait`: nothing to do. A failed page is
 * asked for again when a new run starts (the button, or scrolling away from the end and back).
 */
export const getPagingStep = ({
    list,
    isSettled,
    wantsMore,
    pagesInARow,
}: {
    list: Pick<SimilarList, 'nextOffset' | 'status'>;
    /** The loaded cards have their details (chapter counts decide what the filters hide). */
    isSettled: boolean;
    wantsMore: boolean;
    pagesInARow: number;
}): 'load' | 'paused' | 'wait' => {
    if (list.nextOffset === null || list.status === 'loading' || !isSettled || !wantsMore) {
        return 'wait';
    }
    const hasJustFailed = list.status === 'failed' && pagesInARow > 0;
    return hasJustFailed || pagesInARow >= MAX_PAGES_IN_A_ROW ? 'paused' : 'load';
};

export type ThemeGroup<Card> = { matched: number | null; cards: Card[] };

/**
 * The cards under their group labels when two or more themes are chosen: the titles with every chosen theme first,
 * then one fewer, down to 0 (titles that only mention a theme), as the service sends them. One group without a label
 * (`matched` null) for one theme or none. Groups the filters empty are left out.
 */
export const groupByMatched = <Card extends { matched: number | null }>(
    cards: readonly Card[],
    chosenCount: number,
): ThemeGroup<Card>[] => {
    if (chosenCount < 2) {
        return cards.length ? [{ matched: null, cards: [...cards] }] : [];
    }
    const groups = new Map<number, Card[]>();
    cards.forEach((card) => {
        const matched = Math.min(Math.max(card.matched ?? 0, 0), chosenCount);
        groups.set(matched, [...(groups.get(matched) ?? []), card]);
    });
    return [...groups.entries()].sort(([a], [b]) => b - a).map(([matched, group]) => ({ matched, cards: group }));
};

/** The reasons of a card in a theme list, without the chosen themes themselves (they are what the list is about). */
export const withoutChosenThemes = (why: readonly string[], chosen: readonly SimilarChip[]): string[] => {
    const names = new Set(chosen.map(({ name }) => name.trim().toLowerCase()));
    return why.filter((reason) => !names.has(reason.trim().toLowerCase()));
};

/** "42 of 60 hidden by your filters" shows when the filters hide a lot of what is loaded. */
export const isHiddenNoteShown = (hidden: number, loaded: number): boolean =>
    loaded > 0 && hidden / loaded >= HIDDEN_NOTE_SHARE;
