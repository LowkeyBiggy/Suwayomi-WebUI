/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { TSUJI_META_KEYS } from '@/features/tsuji/Tsuji.constants.ts';

/** `n` unread chapter numbers over `rows` unread chapter rows, as counted by the server-side job. */
export type UnreadTwins = { n: number; rows: number };

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** `tsuji_unread` value: JSON `{"n","rows"}`. Null for anything that can't scale a count down. */
export const parseUnreadTwins = (raw: string | null | undefined): UnreadTwins | null => {
    if (!raw) {
        return null;
    }
    try {
        const value = JSON.parse(raw) as Partial<UnreadTwins> | null;
        if (!value || !isCount(value.n) || !isCount(value.rows) || value.rows === 0 || value.n > value.rows) {
            return null;
        }
        return { n: value.n, rows: value.rows };
    } catch {
        return null;
    }
};

/**
 * Unread chapters with both scans of a chapter counted once. The server's `unreadCount` counts rows; scaling it by
 * the stored ratio keeps the number right between the job's runs (a chapter read or added moves 1 or 2 rows).
 */
export const getUnreadChapters = (unreadCount: number, twins: UnreadTwins | null): number => {
    if (!twins || unreadCount <= 0) {
        return unreadCount;
    }
    return Math.max(1, Math.round((unreadCount * twins.n) / twins.rows));
};

type UnreadHolder = { unreadCount?: number | null; meta?: { key: string; value: string }[] | null };

/** What the card's unread badge shows in place of the server's row count, or null when that count stands. */
export const getTsujiUnreadTwins = (manga: UnreadHolder): { chapters: number; rows: number } | null => {
    const rows = manga.unreadCount ?? 0;
    const raw = manga.meta?.find(({ key }) => key === TSUJI_META_KEYS.unreadTwins)?.value;
    const chapters = getUnreadChapters(rows, parseUnreadTwins(raw));

    return chapters === rows ? null : { chapters, rows };
};
