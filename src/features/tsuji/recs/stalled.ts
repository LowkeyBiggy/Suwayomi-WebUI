/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { RecMedia } from '@/features/tsuji/recs/Recs.types.ts';
import { isOngoingStatus, MONTH_MS } from '@/features/tsuji/recs/mergedScore.ts';

/** The stalled filter: no new chapter in this many months; 0 = off. */
export const STALLED_MONTH_OPTIONS = [0, 3, 6];

/** Whether the last chapter is at least `months` old (the freshness tags' months); an unknown date never is. */
export const isQuietFor = (
    lastChapterAt: number | null | undefined,
    months: number,
    now: number = Date.now(),
): boolean => months > 0 && !!lastChapterAt && (now - lastChapterAt) / MONTH_MS >= months;

/** Still marked ongoing or on hiatus, but without a new chapter for `months`. */
export const isStalled = (
    { status, lastChapterAt }: Pick<RecMedia, 'status' | 'lastChapterAt'>,
    months: number,
    now?: number,
): boolean => isOngoingStatus(status) && isQuietFor(lastChapterAt, months, now);
