/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { describe, expect, it } from 'vitest';
import { getTsujiUnreadTwins, getUnreadChapters, parseUnreadTwins } from '@/features/tsuji/unread/unreadTwins.ts';

const meta = (value: string) => [
    { key: 'tsuji_readScanlator', value: '"unofficial"' },
    { key: 'tsuji_unread', value },
];

describe('parseUnreadTwins', () => {
    it('reads the job\'s {"n","rows"}', () => {
        expect(parseUnreadTwins('{"n":122,"rows":203}')).toEqual({ n: 122, rows: 203 });
    });

    it('ignores a missing key, rows 0 and values that are not counts', () => {
        expect(parseUnreadTwins(undefined)).toBeNull();
        expect(parseUnreadTwins('')).toBeNull();
        expect(parseUnreadTwins('{"n":0,"rows":0}')).toBeNull();
        expect(parseUnreadTwins('{"n":"122","rows":203}')).toBeNull();
        expect(parseUnreadTwins('{"n":12.5,"rows":20}')).toBeNull();
        expect(parseUnreadTwins('{"n":-1,"rows":20}')).toBeNull();
        expect(parseUnreadTwins('{"rows":203}')).toBeNull();
        expect(parseUnreadTwins('null')).toBeNull();
        expect(parseUnreadTwins('not json')).toBeNull();
    });

    it('never scales a count up', () => {
        expect(parseUnreadTwins('{"n":204,"rows":203}')).toBeNull();
    });
});

describe('getUnreadChapters', () => {
    const afterRebirth = { n: 122, rows: 203 };

    it('shows the chapter numbers while the server count is the counted one', () => {
        expect(getUnreadChapters(203, afterRebirth)).toBe(122);
    });

    it("follows the server count between the job's runs", () => {
        // ch 165 read in both copies, then one more chapter in a single copy
        expect(getUnreadChapters(201, afterRebirth)).toBe(121);
        expect(getUnreadChapters(200, afterRebirth)).toBe(120);
        // a new chapter in both copies
        expect(getUnreadChapters(205, afterRebirth)).toBe(123);
    });

    it('stays at 1 while anything is unread, and at 0 when nothing is', () => {
        expect(getUnreadChapters(1, { n: 1, rows: 40 })).toBe(1);
        expect(getUnreadChapters(3, { n: 0, rows: 40 })).toBe(1);
        expect(getUnreadChapters(0, afterRebirth)).toBe(0);
    });

    it('keeps the server count without the meta', () => {
        expect(getUnreadChapters(203, null)).toBe(203);
    });
});

describe('getTsujiUnreadTwins', () => {
    it('gives the badge number and the row count for the tooltip', () => {
        expect(getTsujiUnreadTwins({ unreadCount: 203, meta: meta('{"n":122,"rows":203}') })).toEqual({
            chapters: 122,
            rows: 203,
        });
        expect(getTsujiUnreadTwins({ unreadCount: 201, meta: meta('{"n":122,"rows":203}') })).toEqual({
            chapters: 121,
            rows: 201,
        });
    });

    it('is null when the server count stands', () => {
        expect(getTsujiUnreadTwins({ unreadCount: 7, meta: [] })).toBeNull();
        expect(getTsujiUnreadTwins({ unreadCount: 7 })).toBeNull();
        expect(getTsujiUnreadTwins({ unreadCount: 7, meta: meta('{"n":0,"rows":0}') })).toBeNull();
        expect(getTsujiUnreadTwins({ unreadCount: 0, meta: meta('{"n":122,"rows":203}') })).toBeNull();
        expect(getTsujiUnreadTwins({ meta: meta('{"n":122,"rows":203}') })).toBeNull();
        // the scaled number is the server's: nothing to replace
        expect(getTsujiUnreadTwins({ unreadCount: 1, meta: meta('{"n":10,"rows":11}') })).toBeNull();
    });
});
