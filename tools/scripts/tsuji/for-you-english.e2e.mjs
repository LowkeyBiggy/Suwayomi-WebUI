/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of For You's "English originals" row on the production build (build/, or BUILD_DIR): an in-memory
// Suwayomi (mockSuwayomi.mjs), a fixture AniList and a fake MangaBaka whose rows follow the live answers
// (2026-12-28: `/v1/tags?q=` substring matches with `name_path`, `type=oel` series with `tags_v2`, `total_chapters`
// as a string or null). Checks the row sits under Best matches with its cards in score order and their "Matches"
// line, the hide rules (library and AniList list by title, no chapter count under a minimum, the Type filter, adult
// titles), the requests (one lookup per taste name, 3 searches, one at a time), the week's cache, no card twice with
// "More System", and that a MangaBaka failure leaves no row and is tried again on the next visit.
//
// Usage: pnpm build && node tools/scripts/tsuji/for-you-english.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, firefox } from 'playwright-core';
import { createMockSuwayomi } from './mockSuwayomi.mjs';

const BUILD_DIR = resolve(process.env.BUILD_DIR ?? 'build');
const ORIGIN = 'http://suwayomi.test';
const CONTENT_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
};

const tasteTag = (name, rank) => ({
    name,
    rank,
    category: 'Theme-Other',
    isMediaSpoiler: false,
    isGeneralSpoiler: false,
    isAdult: false,
});
/** The liked titles' AniList tags: two MangaBaka has, one it files under "Work Info", one it lacks. */
const TASTE_TAGS = [
    tasteTag('Magic', 90),
    tasteTag('Isekai', 80),
    tasteTag('Anthology', 70),
    tasteTag('Cultivation', 60),
];
const TASTE_GENRES = ['Action', 'Fantasy'];
/** Five liked titles are the least For You builds a taste from; all carry System on MangaBaka ("More System"). */
const LIST_SIZE = 6;
const LISTED_ID = 2001;
const PLANNED_ID = 2002;

/** MangaBaka's tags as `/v1/tags?q=` lists them: every tag whose name contains the query. */
const BAKA_TAGS = [
    { id: 121, name: 'Magic', name_path: 'World Building > Magic' },
    { id: 611, name: 'Magic School', name_path: 'Locations > School > Magic School' },
    { id: 4408, name: 'Mana', name_path: 'World Building > Magic > Mana' },
    { id: 94, name: 'Isekai', name_path: 'Settings > Fantasy > Isekai' },
    { id: 2879, name: 'Reverse Isekai', name_path: 'Settings > Fantasy > Isekai > Reverse Isekai' },
    { id: 5300, name: 'Anthology', name_path: 'Work Info > Format > Anthology' },
    { id: 39, name: 'Action', name_path: 'Themes > Action', is_genre: true },
    { id: 858, name: 'Adapted to Live Action', name_path: 'Derivative Work > Adaptations > Adapted to Live Action' },
    { id: 36, name: 'Fantasy', name_path: 'Settings > Fantasy', is_genre: true },
    { id: 642, name: 'Fantasy World', name_path: 'Settings > Fantasy > Fantasy World' },
    { id: 3081, name: 'System', name_path: 'Settings > Game Elements > System' },
].map((tag) => ({
    parent_id: 1,
    merged_with: null,
    is_spoiler: false,
    is_genre: false,
    content_rating: 'safe',
    ...tag,
}));

const tagsV2 = (...ids) =>
    ids.map((id) => {
        const tag = BAKA_TAGS.find((each) => each.id === id);
        return { id, parent_id: 1, name: tag.name, name_path: tag.name_path, is_spoiler: false, weight: 'defining' };
    });

const oel = (id, title, tagIds, overrides = {}) => ({
    id,
    state: 'active',
    merged_with: null,
    title,
    description: `${title}: a synopsis from MangaBaka.`,
    status: 'releasing',
    content_rating: 'safe',
    type: 'oel',
    rating: 80,
    popularity: { global: { current: id } },
    total_chapters: '60',
    source: { anilist: { id: null } },
    tags_v2: tagsV2(...tagIds),
    ...overrides,
});

const HAND_JUMPER = oel(128, 'Hand Jumper', [121, 3081], { rating: 83.345, total_chapters: '134' });
/** Any taste tag (Magic 121 or Isekai 94), most popular first, two pages. */
const ANY_TAG_PAGES = [
    [
        // Both tags (Mana sits under Magic) and both genres (Isekai sits under Fantasy): the strongest.
        oel(9001, 'Original Double Match', [4408, 94, 39], { total_chapters: '120' }),
        // An English webtoon MangaBaka's language is wrong about (as for The Primal Hunter): it stays.
        oel(9002, 'Original Magic Only', [121], {
            rating: 85.27,
            original_language: 'ja',
            titles: [{ language: 'en', traits: ['official'], title: 'Original Magic Only' }],
        }),
        oel(9003, 'Original Isekai Only', [2879], { rating: 70, total_chapters: '30' }),
        // Print volumes: MangaBaka has no chapter count.
        oel(9004, 'Original No Count', [121], { total_chapters: null }),
        oel(9005, 'Original In Library', [121, 94]),
        oel(9006, 'Original On My List', [121, 94]),
        oel(9007, 'Original Planned', [94]),
        oel(9008, 'Unknown Title 9008', [121]),
        HAND_JUMPER,
        oel(9013, 'Original Merged Away', [121], { merged_with: 9001 }),
        oel(9011, 'Original Adult', [121], { content_rating: 'erotica' }),
        // Filed under English originals, first published in French (as Radiant is).
        oel(9014, 'Original From France', [121, 94], {
            original_language: 'fr',
            titles: [
                { language: 'en', traits: ['official'], title: 'Original From France' },
                { language: 'fr', traits: ['native'], title: 'Originale de France' },
            ],
        }),
        // One franchise, a series each: the stronger one is short.
        oel(9015, 'Original Saga: The Rift', [121, 94], { total_chapters: '10' }),
        oel(9016, 'Original Saga - The Search', [121], { rating: 70 }),
    ],
    [oel(9012, 'Original Second Page', [121], { total_chapters: '80' })],
];
/** Both genres. */
const GENRE_PAGE = [
    oel(9001, 'Original Double Match', [4408, 94, 39], { total_chapters: '120' }),
    oel(9010, 'Original Top Rated', [39, 36], { rating: 95, total_chapters: '200' }),
];
const VISIBLE = [
    'Original Double Match',
    'Original Magic Only',
    'Original Isekai Only',
    'Original No Count',
    'Original Planned',
    'Hand Jumper',
    'Original Top Rated',
    'Original Second Page',
    'Original Saga: The Rift',
];
/** With 20+ chapters: no card without a count, and the franchise's longer comic in place of its short one. */
const AT_TWENTY = [
    ...VISIBLE.filter((title) => title !== 'Original No Count' && title !== 'Original Saga: The Rift'),
    'Original Saga - The Search',
];

const media = (id, overrides = {}) => ({
    id,
    idMal: null,
    siteUrl: `https://anilist.co/manga/${id}`,
    title: { userPreferred: `Pick ${id}`, english: `Pick ${id}`, romaji: null },
    coverImage: { large: null },
    description: 'A test title.',
    averageScore: 70 + (id % 20),
    meanScore: null,
    popularity: 5000 + id * 10,
    favourites: 0,
    countryOfOrigin: 'KR',
    format: 'MANGA',
    status: 'RELEASING',
    chapters: null,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: TASTE_TAGS,
    ...overrides,
});

const listTitle = (title) => ({ media: { title: { english: title, romaji: null, userPreferred: title } } });

/** Fixture AniList: answers by operation name. */
const answerAniList = ({ query, variables = {} }) => {
    switch (query.match(/query\s+(\w+)/)?.[1]) {
        case 'TsujiMyList':
            return {
                MediaListCollection: {
                    lists: [
                        {
                            isCustomList: false,
                            entries: [
                                ...Array.from({ length: LIST_SIZE }, (_, index) => ({
                                    mediaId: 1000 + index,
                                    status: 'COMPLETED',
                                    progress: 100,
                                    ...listTitle(`Liked ${index}`),
                                })),
                                // English originals AniList happens to list: matched to the cards by title.
                                {
                                    mediaId: LISTED_ID,
                                    status: 'DROPPED',
                                    progress: 3,
                                    ...listTitle('Original On My List'),
                                },
                                {
                                    mediaId: PLANNED_ID,
                                    status: 'PLANNING',
                                    progress: 0,
                                    ...listTitle('Original Planned'),
                                },
                            ],
                        },
                    ],
                },
            };
        case 'TsujiTasteList':
            return {
                MediaListCollection: {
                    lists: [
                        {
                            isCustomList: false,
                            entries: Array.from({ length: LIST_SIZE }, (_, index) => ({
                                mediaId: 1000 + index,
                                status: 'COMPLETED',
                                progress: 100,
                                score: 95 - index * 3,
                                updatedAt: Math.floor(Date.now() / 1000) - index * 86_400,
                                media: {
                                    title: { english: `Liked ${index}`, userPreferred: `Liked ${index}`, romaji: null },
                                    tags: TASTE_TAGS,
                                    genres: [...TASTE_GENRES, ...(index === 0 ? ['Drama'] : [])],
                                },
                            })),
                        },
                    ],
                },
            };
        case 'TsujiForYouSeeds':
        case 'TsujiForYouBest':
            return Object.fromEntries(
                Object.entries(variables).map(([key, id], seedIndex) => [
                    `s${key.slice(2)}`,
                    {
                        id,
                        recommendations: {
                            nodes: Array.from({ length: 6 }, (_, index) => ({
                                rating: 40 - index * 5,
                                mediaRecommendation: media(100 + seedIndex * 10 + index),
                            })),
                        },
                    },
                ]),
            );
        case 'TsujiForYouRecall':
            return { core: { media: [media(51), media(52)] }, rotating: { media: [media(53)] } };
        case 'TsujiBakaDetails':
            return { Page: { media: (variables.ids ?? []).map((id) => media(id)) } };
        case 'TsujiDiscoverPage':
            return { Page: { pageInfo: { hasNextPage: false }, media: [] } };
        case 'TsujiTagCatalog':
            return { MediaTagCollection: [], GenreCollection: [] };
        default:
            return {};
    }
};

const ADULT_RATINGS = ['erotica', 'pornographic'];

/** Fake MangaBaka: tags by name, the English originals searches, and what "More System" asks. */
const createBaka = () => {
    const state = { tagQueries: [], oelSearches: [], inFlight: 0, maxInFlight: 0, isDown: false };
    const answer = (url) => {
        if (url.pathname === '/v1/tags') {
            state.tagQueries.push(url.search);
            if (state.isDown) {
                return { status: 503 };
            }
            const query = (url.searchParams.get('q') ?? '').toLowerCase();
            const rows = BAKA_TAGS.filter(({ name }) => name.toLowerCase().includes(query));
            return { status: 200, pagination: { count: rows.length, next: null }, data: rows };
        }
        const sourceMatch = url.pathname.match(/^\/v1\/source\/anilist\/(\d+)$/);
        if (sourceMatch) {
            const id = Number(sourceMatch[1]);
            return {
                status: 200,
                data: {
                    source_response: null,
                    series: [
                        { id: id + 50_000, title: `Baka ${id}`, source: { anilist: { id } }, tags_v2: tagsV2(3081) },
                    ],
                },
            };
        }
        if (url.pathname !== '/v1/series/search') {
            return null;
        }
        const types = url.searchParams.getAll('type');
        const tags = url.searchParams.getAll('tag');
        const page = Number(url.searchParams.get('page') ?? 1);
        if (types.join() !== 'oel') {
            // "More System": every comic type, by one System tag. Hand Jumper is an English original under System.
            const rows =
                tags.join() === '3081' && page === 1
                    ? [
                          HAND_JUMPER,
                          ...Array.from({ length: 12 }, (_, index) => ({
                              id: 3000 + index,
                              title: `Baka ${3000 + index}`,
                              type: 'manhwa',
                              status: 'releasing',
                              rating: 80,
                              popularity: { global: { current: index + 1 } },
                              source: { anilist: { id: 3000 + index } },
                              tags_v2: tagsV2(3081),
                          })),
                      ]
                    : [];
            return { status: 200, data: rows, pagination: { count: rows.length, next: null } };
        }
        state.oelSearches.push(url.search);
        const isAnyTag = url.searchParams.get('tag_mode') === 'or';
        const pages = isAnyTag ? ANY_TAG_PAGES : [GENRE_PAGE];
        const ratings = url.searchParams.getAll('content_rating');
        const rows = (pages[page - 1] ?? []).filter(
            (series) => !ADULT_RATINGS.includes(series.content_rating) || ratings.includes(series.content_rating),
        );
        return {
            status: 200,
            data: rows,
            pagination: {
                count: rows.length,
                next: page < pages.length ? `https://api.mangabaka.org/?page=${page + 1}` : null,
            },
        };
    };
    return { state, answer };
};

const serveFile = (pathname) => {
    const file = join(BUILD_DIR, pathname);
    const isAsset = pathname !== '/' && existsSync(file) && !pathname.endsWith('/');
    const path = isAsset ? file : join(BUILD_DIR, 'index.html');
    return {
        status: 200,
        contentType: CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
        body: readFileSync(path),
    };
};

const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, accept',
    'access-control-allow-methods': 'POST, OPTIONS',
};

const launchers = {
    chrome: () => {
        const candidates = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium', undefined].filter((p) => p !== '');
        return candidates.reduce(
            (attempt, executablePath) =>
                attempt.catch(() =>
                    executablePath === undefined
                        ? chromium.launch({ channel: 'chrome' })
                        : chromium.launch({ executablePath }),
                ),
            Promise.reject(new Error('no browser')),
        );
    },
    firefox: () => firefox.launch(),
};

const failures = [];
const check = (label, ok, detail) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(detail)}`);
    if (!ok) {
        failures.push(label);
    }
};

const sameSet = (a, b) => [...a].sort().join('|') === [...b].sort().join('|');

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const server = createMockSuwayomi({
        manga: {
            id: 1,
            // No tracker: only its title links it to MangaBaka's entry.
            title: 'Original in Library!',
            sourceId: '1',
            inLibrary: true,
            genre: [],
            source: { id: '1', name: 'Local' },
            unreadCount: 40,
            chapters: { totalCount: 40 },
            trackRecords: { nodes: [] },
        },
        chapters: [],
        pageCount: 0,
    });
    const baka = createBaka();
    const pageErrors = [];

    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.host === 'graphql.anilist.co') {
            if (request.method() === 'OPTIONS') {
                return route.fulfill({ status: 204, headers: CORS });
            }
            return route.fulfill({
                status: 200,
                headers: { ...CORS, 'content-type': 'application/json' },
                body: JSON.stringify({ data: answerAniList(request.postDataJSON()) }),
            });
        }
        if (url.host === 'api.mangabaka.org') {
            const isRowRequest = url.pathname === '/v1/tags' || url.searchParams.getAll('type').join() === 'oel';
            if (isRowRequest) {
                baka.state.inFlight += 1;
                baka.state.maxInFlight = Math.max(baka.state.maxInFlight, baka.state.inFlight);
                // Long enough for a second request to overlap if the row sent two at once.
                await new Promise((done) => {
                    setTimeout(done, 60);
                });
                baka.state.inFlight -= 1;
            }
            const result = baka.answer(url);
            return route.fulfill(
                result?.status === 200
                    ? {
                          status: 200,
                          headers: { ...CORS, 'content-type': 'application/json' },
                          body: JSON.stringify(result),
                      }
                    : { status: result?.status ?? 404, headers: CORS, body: '' },
            );
        }
        if (url.origin !== ORIGIN) {
            return route.abort();
        }
        if (url.pathname.startsWith('/api/graphql')) {
            const result = await server.handle(request.postDataJSON());
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
        }
        if (url.pathname.startsWith('/api/')) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill(serveFile(url.pathname));
    });
    await context.routeWebSocket(/.*/, (ws) => ws.close());

    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const label = (text) => `[${browserName}] ${text}`;

    const englishHeading = page.getByRole('heading', { name: 'English originals' });
    const englishRow = page.getByRole('group', { name: 'English originals' });
    const topPicks = page.getByRole('heading', { name: 'Top picks' });
    const rowTitles = () =>
        englishRow
            .locator('[aria-label^="Original "], [aria-label^="Unknown "], [aria-label="Hand Jumper"]')
            .evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));
    /** Waits until the row holds exactly these titles (in any order), then returns what it holds. */
    const rowSettledOn = async (titles) => {
        const wanted = [...titles].sort().join('|');
        for (let waited = 0; waited < 8000; waited += 200) {
            // oxlint-disable-next-line no-await-in-loop
            if ((await rowTitles()).sort().join('|') === wanted) {
                break;
            }
            // oxlint-disable-next-line no-await-in-loop
            await page.waitForTimeout(200);
        }
        return rowTitles();
    };

    await page.goto(`${ORIGIN}/discover`);
    await page.getByRole('tab', { name: 'For You' }).click();
    await topPicks.waitFor({ timeout: 20_000 }).catch(() => {});
    await englishHeading.waitFor({ timeout: 20_000 }).catch(() => {});

    const headings = await page.getByRole('heading', { level: 2 }).allTextContents();
    const bodyText = await page.locator('body').innerText();
    check(
        label('the row sits under Best matches, above Top picks, with its subtitle'),
        headings[0] === 'Best matches' &&
            headings[1] === 'English originals' &&
            headings[2] === 'Top picks' &&
            bodyText.includes('From MangaBaka, matched to your top tags and genres.'),
        headings.slice(0, 4),
    );

    const titles = await rowTitles();
    check(
        label(
            '9 cards: no untitled or merged entry, none in the library or on the AniList list (both by title), no adult one',
        ),
        sameSet(titles, VISIBLE),
        titles,
    );
    check(
        label(
            'no comic first published in another language (a miscoded English webtoon stays); one card per franchise',
        ),
        !titles.includes('Original From France') &&
            titles.includes('Original Magic Only') &&
            titles.includes('Original Saga: The Rift') &&
            !titles.includes('Original Saga - The Search'),
        titles,
    );
    // The "Your taste" chips are in taste order: the two matched names follow it.
    const chips = await page.getByLabel('Your taste').locator('.MuiChip-label').allTextContents();
    const strongestTwo = ['Magic', 'Isekai'].sort((a, b) => chips.indexOf(a) - chips.indexOf(b)).join(', ');
    const cardText = (title) =>
        englishRow.locator(`[aria-label="${title}"]`).locator('xpath=ancestor::div[2]').innerText();
    const doubleText = await cardText('Original Double Match');
    const topRatedText = await cardText('Original Top Rated');
    check(
        label('the title with both taste tags and both genres leads; "Matches" names its two strongest'),
        titles[0] === 'Original Double Match' &&
            chips.includes('Magic') &&
            doubleText.includes(`Matches ${strongestTwo}`) &&
            topRatedText.includes('Matches Action, Fantasy'),
        { first: titles[0], chips, double: doubleText.split('\n').at(-1), topRated: topRatedText.split('\n').at(-1) },
    );
    check(
        label("a card is an English original with MangaBaka's rating and chapter count; a Planned one keeps its badge"),
        doubleText.includes('English original') &&
            doubleText.includes('80%') &&
            doubleText.includes('120') &&
            (await cardText('Original Planned')).includes('Planned'),
        { double: doubleText },
    );

    const { tagQueries, oelSearches } = baka.state;
    const searchParams = oelSearches.map((search) => new URLSearchParams(search));
    check(
        label('one tag lookup per taste name (4 tags, 2 genres), 30 a page'),
        tagQueries.length === 6 &&
            tagQueries.every((search) => new URLSearchParams(search).get('limit') === '30') &&
            sameSet(
                tagQueries.map((search) => new URLSearchParams(search).get('q')),
                ['Magic', 'Isekai', 'Anthology', 'Cultivation', 'Action', 'Fantasy'],
            ),
        tagQueries,
    );
    check(
        label(
            '3 searches: any taste tag (no "Work Info" tag, none MangaBaka lacks) until the last page, then both genres',
        ),
        oelSearches.length === 3 &&
            searchParams[0].getAll('tag').join() === '94,121' &&
            searchParams[0].get('tag_mode') === 'or' &&
            searchParams[1].get('page') === '2' &&
            searchParams[2].getAll('tag').join() === '36,39' &&
            searchParams[2].get('tag_mode') === null,
        oelSearches,
    );
    check(
        label(
            'each search: English originals only, safe ratings, most popular first, 50 a page; one request at a time',
        ),
        searchParams.every(
            (params) =>
                params.getAll('type').join() === 'oel' &&
                params.getAll('content_rating').join() === 'safe,suggestive' &&
                params.get('sort_by') === 'popularity_asc' &&
                params.get('limit') === '50',
        ) && baka.state.maxInFlight === 1,
        { maxInFlight: baka.state.maxInFlight },
    );
    const stored = await page.evaluate(() =>
        Object.keys(localStorage)
            .filter((key) => key.includes('foryou:english:v2:ejustice:'))
            .map((key) => [key, localStorage.getItem(key).length]),
    );
    check(
        label('the picks are stored for the week, per adult setting'),
        stored.length === 1 && stored[0][0].endsWith(':safe') && stored[0][1] < 300_000,
        stored,
    );

    // "More System" also finds Hand Jumper (an English original under System): it stays in the row above only.
    const familyRow = page.getByRole('group', { name: 'More System' });
    await familyRow.waitFor({ timeout: 45_000 }).catch(() => {});
    const familyCount = await familyRow.locator('[aria-label^="Pick "]').count();
    check(
        label('"More System" shows without the title the English originals row already has'),
        familyCount >= 10 &&
            (await familyRow.locator('[aria-label="Hand Jumper"]').count()) === 0 &&
            (await page.locator('[aria-label="Hand Jumper"]').count()) === 1,
        { familyCount },
    );

    const filtersButton = page.getByRole('button', { name: 'Filters' });
    const resetButton = page.getByRole('button', { name: 'Reset' });
    const openFilters = async () => {
        await filtersButton.click();
        await resetButton.waitFor({ timeout: 5000 }).catch(() => {});
    };
    // The open popover hides the page from role queries: close it before looking at the rows.
    const closeFilters = async () => {
        await page.keyboard.press('Escape');
        await resetButton.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    };
    const withFilters = async (change) => {
        await openFilters();
        await change();
        await closeFilters();
    };
    const chaptersGroup = page
        .getByText('Minimum chapters', { exact: true })
        .locator('xpath=following-sibling::div[1]');
    const scoreGroup = page.getByText('Minimum score', { exact: true }).locator('xpath=following-sibling::div[1]');

    // Minimum chapters: a card without a count fails it (print volumes would fill the row otherwise).
    await withFilters(() => chaptersGroup.getByRole('button', { name: '20', exact: true }).click());
    const atTwenty = await rowSettledOn(AT_TWENTY);
    await withFilters(() => chaptersGroup.getByRole('button', { name: '100', exact: true }).click());
    const atHundred = await rowSettledOn(['Original Double Match', 'Hand Jumper', 'Original Top Rated']);
    check(
        label(
            "minimum chapters: 20+ drops the card without a count and shows the franchise's longer comic, 100+ keeps the three long ones",
        ),
        sameSet(atTwenty, AT_TWENTY) &&
            sameSet(atHundred, ['Original Double Match', 'Hand Jumper', 'Original Top Rated']),
        { atTwenty, atHundred },
    );
    await withFilters(() => chaptersGroup.getByRole('button', { name: 'Any', exact: true }).click());
    await rowSettledOn(VISIBLE);

    // The Type filter: the row is English originals only.
    const manhwaChip = page.getByRole('button', { name: 'Manhwa', exact: true });
    const englishChip = page.getByRole('button', { name: 'English original', exact: true });
    await withFilters(() => manhwaChip.click());
    await englishHeading.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    const isHiddenForManhwa =
        !(await englishHeading.isVisible()) && (await page.getByRole('heading', { name: 'Best matches' }).isVisible());
    await withFilters(() => englishChip.click());
    await englishHeading.waitFor({ timeout: 5000 }).catch(() => {});
    const withBothTypes = await rowSettledOn(VISIBLE);
    check(
        label('Type: Manhwa alone hides the whole row (no heading), Manhwa + English original brings it back'),
        isHiddenForManhwa && sameSet(withBothTypes, VISIBLE) && (await topPicks.isVisible()),
        { isHiddenForManhwa, withBothTypes: withBothTypes.length },
    );
    await withFilters(async () => {
        await manhwaChip.click();
        await englishChip.click();
    });

    // A minimum score none of AniList's picks reach: the row alone is no empty tab.
    await withFilters(() => scoreGroup.getByRole('button', { name: '90%', exact: true }).click());
    const atNinety = await rowSettledOn(['Original Top Rated']);
    const ninetyText = await page.locator('body').innerText();
    check(
        label('only English originals pass the filters: the row shows, not "Nothing left after filters."'),
        sameSet(atNinety, ['Original Top Rated']) &&
            !ninetyText.includes('Nothing left after filters.') &&
            !(await topPicks.isVisible()),
        { atNinety, empty: ninetyText.includes('Nothing left after filters.') },
    );
    await withFilters(() => scoreGroup.getByRole('button', { name: 'Any', exact: true }).click());
    await rowSettledOn(VISIBLE);

    // Adult titles: asked for only with the setting on, under their own cache entry; the tags are not looked up again.
    const adultSwitch = page.getByLabel('Show adult titles');
    await withFilters(() => adultSwitch.click());
    const withAdult = await rowSettledOn([...VISIBLE, 'Original Adult']);
    const adultSearches = baka.state.oelSearches.slice(3);
    check(
        label('Show adult titles: 3 more searches with every rating, no new tag lookup, the adult title shows'),
        withAdult.includes('Original Adult') &&
            adultSearches.length === 3 &&
            adultSearches.every((search) => new URLSearchParams(search).getAll('content_rating').includes('erotica')) &&
            baka.state.tagQueries.length === 6,
        { withAdult: withAdult.length, searches: baka.state.oelSearches.length, tags: baka.state.tagQueries.length },
    );
    await withFilters(() => adultSwitch.click());
    const withoutAdult = await rowSettledOn(VISIBLE);
    check(
        label('adult off again: the stored safe picks, nothing asked'),
        sameSet(withoutAdult, VISIBLE) && baka.state.oelSearches.length === 6,
        { searches: baka.state.oelSearches.length },
    );

    // Reload: the stored picks at once.
    await page.reload();
    await topPicks.waitFor({ timeout: 20_000 }).catch(() => {});
    await englishHeading.waitFor({ timeout: 1500 }).catch(() => {});
    check(
        label('reload: the row again at once (within 1.5 s of the cards), 0 MangaBaka requests for it'),
        (await englishHeading.isVisible()) &&
            sameSet(await rowTitles(), VISIBLE) &&
            baka.state.oelSearches.length === 6 &&
            baka.state.tagQueries.length === 6,
        { searches: baka.state.oelSearches.length, tags: baka.state.tagQueries.length },
    );

    // MangaBaka down with nothing stored: no row, no heading, no placeholder, and nothing stored for the week.
    const forgetRow = () =>
        page.evaluate(() =>
            Object.keys(localStorage)
                .filter((key) => key.includes('foryou:english:') || key.includes('baka:tag-named:'))
                .forEach((key) => localStorage.removeItem(key)),
        );
    await forgetRow();
    baka.state.isDown = true;
    await page.reload();
    await topPicks.waitFor({ timeout: 20_000 }).catch(() => {});
    for (let waited = 0; waited < 5000 && baka.state.tagQueries.length < 7; waited += 100) {
        // oxlint-disable-next-line no-await-in-loop
        await page.waitForTimeout(100);
    }
    await page.waitForTimeout(500);
    const downText = await page.locator('body').innerText();
    const storedWhileDown = await page.evaluate(
        () => Object.keys(localStorage).filter((key) => key.includes('foryou:english:')).length,
    );
    check(
        label('MangaBaka fails: no row at all, the rest of For You as usual, the failure is not stored'),
        baka.state.tagQueries.length === 7 &&
            !downText.includes('English originals') &&
            !downText.includes('From MangaBaka') &&
            (await topPicks.isVisible()) &&
            (await page.getByRole('heading', { name: 'Best matches' }).isVisible()) &&
            storedWhileDown === 0,
        { tags: baka.state.tagQueries.length, storedWhileDown },
    );

    baka.state.isDown = false;
    await page.reload();
    await englishHeading.waitFor({ timeout: 20_000 }).catch(() => {});
    check(
        label('the next visit asks again and the row is back'),
        (await englishHeading.isVisible()) && sameSet(await rowSettledOn(VISIBLE), VISIBLE),
        { tags: baka.state.tagQueries.length },
    );

    check(label('no page errors'), pageErrors.length === 0, pageErrors);
    await browser.close();
};

const run = async () => {
    const browserNames = (process.env.E2E_BROWSERS ?? 'chrome').split(',').map((name) => name.trim());
    for (const browserName of browserNames) {
        // oxlint-disable-next-line no-await-in-loop
        await runBrowser(browserName);
    }

    if (failures.length) {
        console.log(`\n${failures.length} check(s) failed`);
        process.exit(1);
    }
    console.log('\nall checks passed');
};

run().catch((error) => {
    console.error(error);
    process.exit(1);
});
