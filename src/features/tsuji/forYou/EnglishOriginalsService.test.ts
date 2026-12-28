/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchBaka = vi.fn<(kind: 'search' | 'other', path: string) => Promise<unknown>>();
const cache = new Map<string, { value: unknown; ttl: number }>();

vi.mock('@/features/tsuji/tags/bakaService.ts', () => ({ fetchBaka }));
vi.mock('@/features/tsuji/services/TsujiCache.ts', () => ({
    TsujiCache: {
        get: (key: string) => cache.get(key)?.value ?? null,
        set: (key: string, value: unknown, ttl: number) => cache.set(key, { value, ttl }),
    },
}));

const { loadEnglishOriginals, peekEnglishOriginals } =
    await import('@/features/tsuji/forYou/EnglishOriginalsService.ts');
const { getTasteNames } = await import('@/features/tsuji/forYou/englishOriginals.ts');

const NOW = new Date(2026, 11, 28, 12); // Monday noon: the week ends in 6.5 days
const WEEK_START = new Date(2026, 11, 28).getTime();

const TAG_IDS: Record<string, [number, string]> = {
    Isekai: [94, 'Settings > Fantasy > Isekai'],
    Magic: [121, 'World Building > Magic'],
    Action: [39, 'Themes > Action'],
    Fantasy: [36, 'Settings > Fantasy'],
};

const series = (id: number, paths: [number, string][]) => ({
    id,
    merged_with: null,
    title: `Original ${id}`,
    type: 'oel',
    status: 'releasing',
    rating: 80,
    content_rating: 'safe',
    total_chapters: '60',
    source: { anilist: { id: null } },
    tags_v2: paths.map(([tagId, namePath]) => ({ id: tagId, name_path: namePath })),
});

/** MangaBaka: each tag by name; 2 pages of any taste tag, 1 of both genres. */
const answer = () =>
    fetchBaka.mockImplementation(async (_kind, path) => {
        const url = new URL(path, 'https://api.mangabaka.org');
        if (url.pathname === '/v1/tags') {
            const found = TAG_IDS[url.searchParams.get('q')!];
            return {
                data: found
                    ? [
                          {
                              id: found[0],
                              name: url.searchParams.get('q'),
                              name_path: found[1],
                              merged_with: null,
                              content_rating: 'safe',
                          },
                      ]
                    : [],
            };
        }
        const page = Number(url.searchParams.get('page'));
        if (url.searchParams.get('tag_mode') === 'or') {
            return {
                data: [series(page * 10, [TAG_IDS.Isekai]), series(page * 10 + 1, [TAG_IDS.Magic])],
                pagination: { next: page < 2 ? 'next' : null },
            };
        }
        return {
            data: [series(10, [TAG_IDS.Isekai]), series(99, [TAG_IDS.Action, TAG_IDS.Fantasy])],
            pagination: { next: null },
        };
    });

const request = (overrides = {}) => ({
    userName: 'ejustice',
    weekKey: '2026-W53',
    weekStart: WEEK_START,
    names: getTasteNames({ Isekai: 1, Magic: 0.5, Cultivation: 0.2 }, ['Action', 'Fantasy']),
    showAdult: false,
    ...overrides,
});

const paths = (kind: 'search' | 'other') =>
    fetchBaka.mock.calls.filter(([calledKind]) => calledKind === kind).map(([, path]) => path);

describe('loadEnglishOriginals', () => {
    beforeEach(() => {
        fetchBaka.mockReset();
        cache.clear();
    });

    it('looks each name up once, pages both searches, scores, and stores the week', async () => {
        answer();
        const picks = await loadEnglishOriginals(request(), NOW);

        expect(paths('other')).toEqual([
            '/v1/tags?q=Isekai&limit=30',
            '/v1/tags?q=Magic&limit=30',
            '/v1/tags?q=Cultivation&limit=30',
            '/v1/tags?q=Action&limit=30',
            '/v1/tags?q=Fantasy&limit=30',
        ]);
        // Any taste tag until MangaBaka has no next page (2 of up to 3), then both genres.
        expect(paths('search')).toEqual([
            '/v1/series/search?tag=94&tag=121&tag_mode=or&type=oel&content_rating=safe&content_rating=suggestive&sort_by=popularity_asc&page=1&limit=50',
            '/v1/series/search?tag=94&tag=121&tag_mode=or&type=oel&content_rating=safe&content_rating=suggestive&sort_by=popularity_asc&page=2&limit=50',
            '/v1/series/search?tag=36&tag=39&type=oel&content_rating=safe&content_rating=suggestive&sort_by=popularity_asc&page=1&limit=50',
        ]);
        expect(picks.map(({ media, score, matched }) => [media.id, score, matched])).toEqual([
            [-10, 1.8, ['Isekai']],
            [-20, 1.8, ['Isekai']],
            [-99, 1.8, ['Action', 'Fantasy']],
            [-11, 1.3, ['Magic']],
            [-21, 1.3, ['Magic']],
        ]);

        const stored = cache.get('foryou:english:v2:ejustice:2026-W53:safe')!;
        expect(stored.ttl).toBe(6.5 * 24 * 60 * 60 * 1000);
        expect(peekEnglishOriginals(request())).toEqual(picks);

        fetchBaka.mockClear();
        expect(await loadEnglishOriginals(request(), NOW)).toEqual(picks);
        expect(fetchBaka).not.toHaveBeenCalled();
    });

    it('other taste names or the adult setting: asked again, the tags from their week-long cache', async () => {
        answer();
        await loadEnglishOriginals(request(), NOW);
        fetchBaka.mockClear();

        const renamed = request({ names: getTasteNames({ Magic: 1 }, ['Action', 'Fantasy']) });
        expect(peekEnglishOriginals(renamed)).toBeNull();
        await loadEnglishOriginals(renamed, NOW);
        expect(paths('other')).toEqual([]);
        expect(paths('search')).toHaveLength(3);

        fetchBaka.mockClear();
        await loadEnglishOriginals(request({ showAdult: true }), NOW);
        expect(paths('search')[0]).toContain(
            'content_rating=safe&content_rating=suggestive&content_rating=erotica&content_rating=pornographic',
        );
        expect(cache.has('foryou:english:v2:ejustice:2026-W53:adult')).toBe(true);
    });

    it('a failure stores nothing, so the next visit asks again; two callers share one build', async () => {
        fetchBaka.mockRejectedValue(new Error('MangaBaka answered 503'));
        await expect(loadEnglishOriginals(request(), NOW)).rejects.toThrow('503');
        expect(peekEnglishOriginals(request())).toBeNull();

        answer();
        fetchBaka.mockClear();
        const [first, second] = await Promise.all([
            loadEnglishOriginals(request(), NOW),
            loadEnglishOriginals(request(), NOW),
        ]);
        expect(first).toBe(second);
        expect(paths('search')).toHaveLength(3);
    });

    it('no taste names: nothing is asked', async () => {
        expect(await loadEnglishOriginals(request({ names: getTasteNames({}, []) }), NOW)).toEqual([]);
        expect(fetchBaka).not.toHaveBeenCalled();
    });

    it('MangaBaka knows none of the names: no search, an empty week', async () => {
        fetchBaka.mockResolvedValue({ data: [] });
        expect(await loadEnglishOriginals(request(), NOW)).toEqual([]);
        expect(paths('search')).toEqual([]);
    });
});
