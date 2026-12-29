/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of Similar with several themes and a list that keeps going (production build, mocked Suwayomi, fixture
// AniList, a fake Similar service with paging on the relay: `offset`, `chips=`, `total`, `next_offset`, `selected`,
// `matched`, `build.rank` 2). Shaped like the live numbers of 2026-12-29: Eternal Club, its eight themes, 42 of the
// first 60 cards hidden by the reader's saved filters (26 by type, 4 short, 4 in the library, 8 on the AniList list).
//   1. the row on the saved filters: page one's cards in the service's order, "42 of 60 hidden by your filters" (opens
//      the filters), the end of the row loads the next page, no card twice (page two repeats cards of page one);
//   2. themes add up: `chip=` for one, `chips=` for two and three, group labels, unpicking makes no call, reason lines
//      leave the chosen themes out, another sort orders inside the groups and says what it sorts;
//   3. the grid: the first screen is full (page two is asked for at once), "More", then the bottom loads on;
//   4. filters that hide nearly everything: three pages in a row, then "Keep looking";
//   5. a failed page keeps the cards and can be retried; a failed call for a new set keeps the list; a list ends.
// The saved filters (`tsuji_recFilters`) are never written unless the reader changes one.
//
// Usage: pnpm build && node tools/scripts/tsuji/similar-chips-scroll.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, firefox } from 'playwright-core';
import { createMockSuwayomi } from './mockSuwayomi.mjs';

const BUILD_DIR = resolve(process.env.BUILD_DIR ?? 'build');
const ORIGIN = 'http://suwayomi.test';
const RELAY = 'http://suwayomi.test:4568';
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

/** Eternal Club, with its AniList id in the tsuji_anilistId meta. */
const MANGA_ID = 9569;
const SEED_ID = 143_956;
const PAGE = 60;
/** Cards of the page before that a page repeats after a rebuild of the index. */
const REPEATED = 3;
const TIME = { id: 311, name: 'Time Manipulation' };
const MONEY = { id: 3084, name: 'Money' };
const TRADING = { id: 5005, name: 'Trading' };
const SHORT_THEME = { id: 7001, name: 'Research' };
const CHIPS = [
    MONEY,
    TRADING,
    { id: 7002, name: 'Sudden Acquisition of Power' },
    TIME,
    { id: 7003, name: 'Economics' },
    SHORT_THEME,
    { id: 7004, name: 'Anti-Hero' },
    { id: 7005, name: 'Age Regression' },
];
const ALL_THREE = [
    'The Lord of Coins',
    'I Have a Mansion in the Post-Apocalyptic World',
    'Hero of the Three Continents',
];

/**
 * The service's lists, per set of themes (ids ascending). `matched(position)`: how many of the chosen themes the card
 * at that place has. AniList ids say which list and place a card is from: `base + place * 16`, plus 1 unless the
 * title is on the reader's AniList list (those are multiples of 16, all in one shard of the marks).
 */
const LISTS = {
    '': { base: 100_000, total: 7199, name: 'Default', why: ['Money', 'Trading'] },
    [TIME.id]: { base: 200_000, total: 3537, name: 'Time', why: ['Regression', 'Second Chance'] },
    [`${TIME.id},${MONEY.id}`]: {
        base: 300_000,
        total: 3179,
        name: 'Both',
        why: ['Regression', 'Trading'],
        matched: (position) => {
            if (position < 24) {
                return 2;
            }
            return position < 3100 ? 1 : 0;
        },
    },
    [`${TIME.id},${MONEY.id},${TRADING.id}`]: {
        base: 400_000,
        total: 3200,
        name: 'Three',
        why: ['Regression'],
        matched: (position) => {
            if (position < ALL_THREE.length) {
                return 3;
            }
            return position < 29 ? 2 : 1;
        },
        title: (position) => ALL_THREE[position],
    },
    [SHORT_THEME.id]: { base: 500_000, total: 70, name: 'Research', why: ['Scientists'] },
};

// The reader's saved filters, as on the live check: hide library, hide list, Manhwa + Manhua, 50+ chapters.
const FILTERS = { hideInLibrary: true, hideOnMyList: true, types: ['MANHWA', 'MANHUA'], minChapters: 50, sort: 'BEST' };
/** Places (0-based, in every page of 60) the saved filters hide, by rule. The library ones only on a list's first page. */
const TYPE_HIDDEN = new Set([
    4, 6, 8, 9, 10, 12, 14, 15, 16, 18, 21, 23, 25, 28, 30, 33, 36, 38, 41, 43, 46, 49, 51, 54, 56, 58,
]);
const SHORT = new Set([5, 17, 31, 47]);
const ON_LIST = new Set([7, 13, 19, 27, 35, 44, 52, 59]);
const IN_LIBRARY = new Set([3, 11, 22, 40]);
/** The default list's one English original, in its first page: all that a Type filter of English original leaves. */
const ENGLISH_AT = 21;
/** Pages whose on-list cards are in the marks (a meta value holds 4096 characters). */
const MARKED_PAGES = 6;

const isOnList = (position) => ON_LIST.has(position % PAGE) && position < MARKED_PAGES * PAGE;
const isInLibrary = (position) => position < PAGE && IN_LIBRARY.has(position);
const isHiddenBySaved = (position) =>
    TYPE_HIDDEN.has(position % PAGE) || SHORT.has(position % PAGE) || isOnList(position) || isInLibrary(position);
const aniListId = (list, position) => list.base + position * 16 + (isOnList(position) ? 0 : 1);
const titleOf = (list, position) => list.title?.(position) ?? `${list.name} ${position + 1}`;

const itemAt = (key, position) => {
    const list = LISTS[key];
    const isEnglish = key === '' && position === ENGLISH_AT;
    let type = 'manhwa';
    if (isEnglish) {
        type = 'oel';
    } else if (TYPE_HIDDEN.has(position % PAGE)) {
        type = 'manga';
    }
    const anilist = isEnglish ? null : aniListId(list, position);
    // The service leaves the chosen themes out of `why`; one card here still names one (the app drops it too).
    const why = key.includes(',') && position === 1 ? [MONEY.name, ...list.why] : list.why;
    return {
        baka: list.base + position + 1,
        title: isEnglish ? 'Hand Jumper' : titleOf(list, position),
        type,
        year: 2015 + (position % 10),
        // Later cards rate higher, so "Top rated" visibly reorders what is loaded.
        rating: 50 + (position % 45),
        ratings: 100,
        content_rating: 'safe',
        anilist,
        mal: null,
        ids: anilist ? { anilist } : {},
        why,
        via: position % 7 === 0 ? ['tags', 'readers'] : ['tags'],
        score: 1 / (position + 1),
        url: `https://mangabaka.org/${type}/${list.base + position + 1}/x`,
        cover: null,
        desc: null,
        ...(list.matched ? { matched: list.matched(position) } : {}),
    };
};

/** What the fixture AniList knows of a card, from its id. */
const describeId = (id) => {
    const list = Object.values(LISTS).find(({ base }) => id >= base && id < base + 100_000);
    if (!list) {
        return null;
    }
    const position = Math.floor((id - list.base) / 16);
    return { title: titleOf(list, position), chapters: SHORT.has(position % PAGE) ? 12 : 100, position };
};

const keyOf = (url) => {
    const chips = url.searchParams.get('chips');
    const ids = (chips ? chips.split(',') : [url.searchParams.get('chip')].filter(Boolean)).map(Number);
    return ids.sort((a, b) => a - b).join(',');
};

/**
 * The service with paging. `repeatAt`: the page from that offset starts three cards early (the weekly rebuild moved
 * the list between two pages). `fail(call)`: that call gets the relay's 503.
 */
const createService = ({ repeatAt = null } = {}) => {
    const calls = [];
    const state = { fail: () => false };
    const answerFor = (url) => {
        const call = url.pathname + url.search;
        calls.push(call);
        if (url.pathname !== `/similar/v1/by-anilist/${SEED_ID}`) {
            return { status: 404, body: { error: 'no_match' } };
        }
        if (state.fail(call)) {
            // The relay's rate limit: an HTML page, not JSON.
            return { status: 503, html: '<html><body><h1>503 Service Temporarily Unavailable</h1></body></html>' };
        }
        const key = keyOf(url);
        const list = LISTS[key];
        if (!list) {
            return { status: 400, body: { error: 'bad_chip' } };
        }
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const count = Math.min(Number(url.searchParams.get('n')), list.total - offset);
        const start = offset === repeatAt ? offset - REPEATED : offset;
        const selected = key ? key.split(',').map((id) => CHIPS.find((chip) => chip.id === Number(id))) : [];
        return {
            status: 200,
            body: {
                v: 1,
                seed: { baka: 8202, title: 'Eternal Club', type: 'manhua', anilist: SEED_ID, mal: null },
                chips: CHIPS,
                hooks: [],
                chip: selected.length === 1 ? selected[0].id : null,
                selected,
                offset,
                total: list.total,
                next_offset: offset + count < list.total ? offset + count : null,
                items: Array.from({ length: count }, (_, index) => itemAt(key, start + index)),
                partial: false,
                notes: [],
                ms: 60,
                build: { rank: 2 },
                attribution: 'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0.',
                attribution_url: 'https://mangabaka.org',
            },
        };
    };
    const offsets = (key = '') =>
        calls
            .map((call) => new URL(call, RELAY))
            .filter((url) => keyOf(url) === key)
            .map((url) => Number(url.searchParams.get('offset')));
    return { calls, state, answerFor, offsets };
};

const aniListMedia = (id, { title, chapters }) => ({
    id,
    idMal: null,
    siteUrl: `https://anilist.co/manga/${id}`,
    title: { userPreferred: title, english: title, romaji: null },
    coverImage: { large: null },
    description: `About ${title}.`,
    averageScore: 50 + (Math.floor((id % 100_000) / 16) % 45),
    meanScore: null,
    popularity: 5000,
    favourites: 0,
    countryOfOrigin: 'KR',
    format: 'MANGA',
    status: 'FINISHED',
    chapters,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: [],
    genres: [],
});

const createAniList = () => {
    const calls = [];
    const answerFor = ({ query, variables = {} }) => {
        const operation = query.match(/query\s+(\w+)/)?.[1];
        calls.push({ operation, variables });
        switch (operation) {
            case 'TsujiBakaDetails':
                return {
                    Page: {
                        media: (variables.ids ?? []).flatMap((id) => {
                            const known = describeId(id);
                            return known ? [aniListMedia(id, known)] : [];
                        }),
                    },
                };
            case 'TsujiMyList':
                return { MediaListCollection: { lists: [] } };
            default:
                return {};
        }
    };
    const count = (operation) => calls.filter((call) => call.operation === operation).length;
    return { calls, answerFor, count };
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

const SOURCE = { id: '1', name: 'Local source', displayName: 'Local source' };

/**
 * A browser context on the build with the fakes wired in. `isBlockedWrite(body)` = this GraphQL request never reaches
 * the server (a write blocker, or the server away): the request is dropped and counted.
 */
const openContext = async (browser, { server, service, aniList, isBlockedWrite = () => false, width = 1400 }) => {
    const blockedWrites = [];
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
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
                body: JSON.stringify({ data: aniList.answerFor(request.postDataJSON()) }),
            });
        }
        if (url.origin === RELAY) {
            if (url.pathname.startsWith('/similar/')) {
                const { status, body, html } = service.answerFor(url);
                if (html) {
                    return route.fulfill({ status, headers: { ...CORS, 'content-type': 'text/html' }, body: html });
                }
                return route.fulfill({
                    status,
                    headers: { ...CORS, 'content-type': 'application/json' },
                    body: JSON.stringify(body),
                });
            }
            return route.fulfill({ status: 404, headers: CORS, body: '' });
        }
        if (url.origin !== ORIGIN) {
            return route.abort();
        }
        if (url.pathname.startsWith('/api/graphql')) {
            const body = request.postDataJSON();
            if (isBlockedWrite(body)) {
                blockedWrites.push(body.operationName);
                return route.abort('connectionrefused');
            }
            const result = await server.handle(body);
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
        }
        if (url.pathname.startsWith('/api/')) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill(serveFile(url.pathname));
    });
    await context.routeWebSocket(/.*/, () => {});
    return { context, blockedWrites };
};

const sectionOf = (page) => page.locator('section[data-similar-source="service"]');
const CARD_BUTTONS =
    'button[aria-label]:not([aria-label="More actions"]):not([aria-label="Scroll left"]):not([aria-label="Scroll right"])';
/** The card titles on screen, in order (every row or the grid). */
const titlesOf = (page) =>
    sectionOf(page)
        .locator(`[data-similar-list] ${CARD_BUTTONS}`)
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
const labelsOf = (page) =>
    sectionOf(page)
        .locator('[data-theme-group]')
        .evaluateAll((labels) => labels.map((label) => label.textContent));
const pressedOf = (page) =>
    page
        .getByRole('group', { name: 'Themes' })
        .locator('[aria-pressed="true"]')
        .evaluateAll((chips) => chips.map((chip) => chip.textContent));
const chipOf = (page, { name }) =>
    page.getByRole('group', { name: 'Themes' }).getByRole('button', { name, exact: true });
const keepLookingOf = (page) => sectionOf(page).getByRole('button', { name: 'Keep looking' });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hasNoRepeat = (titles) => new Set(titles).size === titles.length;

/** Waits until `read()` passes `isDone` (the last value either way). */
const waitFor = async (page, read, isDone, timeout = 10_000) => {
    const deadline = Date.now() + timeout;
    let value = await read();
    while (!isDone(value) && Date.now() < deadline) {
        // oxlint-disable-next-line no-await-in-loop
        await page.waitForTimeout(100);
        // oxlint-disable-next-line no-await-in-loop
        value = await read();
    }
    return value;
};

/** The last row scrolled to its end (the row layout). */
const scrollRowToEnd = (page) =>
    sectionOf(page)
        .locator('[data-similar-list] [role="group"]')
        .last()
        .evaluate((row) => row.scrollTo({ left: row.scrollWidth }), undefined, { timeout: 3000 })
        .catch(() => {});

/** What the saved filters leave of a list's first `count` cards, in the service's order. */
const savedVisible = (key, count, from = 0) =>
    Array.from({ length: count }, (_, index) => from + index)
        .filter((position) => !isHiddenBySaved(position))
        .map((position) => titleOf(LISTS[key], position));

const libraryManga = (id, title, anilistId) => ({
    id,
    title,
    unreadCount: 3,
    chapters: { totalCount: 3 },
    trackRecords: { nodes: [{ id, trackerId: 2, remoteId: String(anilistId) }] },
    meta: [],
});

/** The series page with the fakes: the saved filters unless `filters` says otherwise. */
const openSeries = async (browser, pageErrors, { service, filters = FILTERS, layout, width }) => {
    const aniList = createAniList();
    const manga = {
        id: MANGA_ID,
        title: 'Eternal Club',
        sourceId: '1',
        inLibrary: true,
        genre: ['Manhua'],
        source: SOURCE,
    };
    // In the library: four cards of every list's first page, under other names (hidden by AniList id).
    const library = Object.values(LISTS).flatMap((list, listIndex) =>
        [...IN_LIBRARY].map((position, index) =>
            libraryManga(60 + listIndex * 10 + index, `Other Name ${listIndex}-${index}`, aniListId(list, position)),
        ),
    );
    const marks = Object.values(LISTS).flatMap((list) =>
        Array.from({ length: Math.min(list.total, MARKED_PAGES * PAGE) }, (_, position) => position)
            .filter(isOnList)
            .map((position) => aniListId(list, position)),
    );
    const savedFilters = JSON.stringify(filters);
    const server = createMockSuwayomi({
        manga,
        chapters: [],
        pageCount: 0,
        globalMeta: {
            tsuji_recFilters: savedFilters,
            // Marked as read by hand: hidden like titles on the reader's AniList (ids in bucket 0 of 16).
            tsuji_seen_0: JSON.stringify({ r: marks, s: [] }),
            ...(layout ? { tsuji_similarLayout: layout } : {}),
        },
        handlers: {
            'Query.mangas': () => ({
                nodes: [manga, ...library],
                totalCount: library.length + 1,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
            }),
        },
    });
    server.mangaMeta.set('tsuji_anilistId', String(SEED_ID));
    const { context } = await openContext(browser, { server, service, aniList, width });
    // A control that is not there fails its check instead of stalling the run.
    context.setDefaultTimeout(5000);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${ORIGIN}/manga/${MANGA_ID}`, { timeout: 30_000 });
    await sectionOf(page)
        .locator('[data-similar-list]')
        .waitFor({ timeout: 20_000 })
        .catch(() => {});
    await sectionOf(page)
        .scrollIntoViewIfNeeded()
        .catch(() => {});
    const filterWrites = () =>
        server.mutationLog.filter(({ args }) => JSON.stringify(args ?? {}).includes('tsuji_recFilters')).length;
    const isFilterUntouched = () => filterWrites() === 0 && server.meta.get('tsuji_recFilters') === savedFilters;
    return { page, context, server, aniList, isFilterUntouched };
};

/** 1 and 2: the row on the saved filters, then themes. */
const runRow = async (browser, label, pageErrors) => {
    const service = createService({ repeatAt: PAGE });
    const { page, context, aniList, isFilterUntouched } = await openSeries(browser, pageErrors, { service });
    const pageOne = savedVisible('', PAGE);
    const shown = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, pageOne),
    );
    // Settled: the 18 cards fill the row, so nothing more is asked for until the reader goes on.
    await page.waitForTimeout(1500);
    check(
        label("row: one call (n=60, offset=0); the 18 cards the saved filters leave of 60, in the service's order"),
        same(shown, pageOne) &&
            shown.length === 18 &&
            same(service.calls, [`/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0`]),
        { count: shown.length, calls: service.calls },
    );

    const note = sectionOf(page).locator('[data-hidden-note]');
    const noteText = await note.innerText().catch(() => '');
    await note.click().catch(() => {});
    const filtersOpened = await page
        .getByText("Hide what's in my library")
        .waitFor({ timeout: 3000 })
        .then(() => true)
        .catch(() => false);
    await page.keyboard.press('Escape');
    check(
        label('"42 of 60 hidden by your filters" under the chips; it opens the filters'),
        noteText === '42 of 60 hidden by your filters' && filtersOpened,
        { noteText, filtersOpened },
    );

    // The end of the row asks for the next page; it repeats three cards of page one (one of them on screen), shown once.
    await scrollRowToEnd(page);
    const pageTwo = savedVisible('', PAGE - REPEATED, PAGE);
    const afterTwo = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, [...pageOne, ...pageTwo]),
    );
    check(
        label('the end of the row loads the next page (offset=60): its cards go on the end, none twice'),
        same(afterTwo, [...pageOne, ...pageTwo]) && hasNoRepeat(afterTwo) && same(service.offsets(), [0, 60]),
        { count: afterTwo.length, expected: pageOne.length + pageTwo.length, offsets: service.offsets() },
    );
    await scrollRowToEnd(page);
    await waitFor(
        page,
        () => service.offsets().length,
        (count) => count >= 3,
    );
    await waitFor(
        page,
        () => titlesOf(page),
        (titles) => titles.length > afterTwo.length,
    );
    await scrollRowToEnd(page);
    await waitFor(
        page,
        () => service.offsets().length,
        (count) => count >= 4,
    );
    const afterFour = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => titles.length > afterTwo.length + 22,
    );
    check(
        label('going on keeps adding cards, a page per reach of the end, past the old 24 and 60'),
        same(service.offsets(), [0, 60, 120, 180]) && afterFour.length > 60 && hasNoRepeat(afterFour),
        { count: afterFour.length, offsets: service.offsets() },
    );
    const detailCalls = aniList.calls.filter(({ operation }) => operation === 'TsujiBakaDetails');
    check(
        label('AniList details: two requests a page at most, 50 ids at most each'),
        detailCalls.length <= 8 && detailCalls.every(({ variables }) => variables.ids.length <= 50),
        detailCalls.map(({ variables }) => variables.ids.length),
    );

    // One theme: `chip=`, the list from its first page.
    await chipOf(page, TIME).click();
    const timeOne = savedVisible(TIME.id, PAGE);
    const timeShown = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, timeOne),
    );
    check(
        label('one theme: chip=311 from offset 0, its first page, no group label, the hidden line again'),
        same(timeShown, timeOne) &&
            service.calls.at(-1) === `/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0&chip=${TIME.id}` &&
            same(await labelsOf(page), []) &&
            (await note.innerText().catch(() => '')) === '42 of 60 hidden by your filters',
        { count: timeShown.length, last: service.calls.at(-1), labels: await labelsOf(page) },
    );

    // Two themes: `chips=`, the titles with both first.
    await chipOf(page, MONEY).click();
    const key2 = `${TIME.id},${MONEY.id}`;
    const both = savedVisible(key2, 24);
    const rest = savedVisible(key2, PAGE - 24, 24);
    const twoShown = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, [...both, ...rest]),
    );
    const twoLabels = await labelsOf(page);
    check(
        label(
            'two themes: chips=311,3084, both chips active, "All 2 themes" over the titles with both, then "1 of 2 themes"',
        ),
        same(twoShown, [...both, ...rest]) &&
            service.calls.at(-1) === `/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0&chips=${key2}` &&
            same(twoLabels, ['All 2 themes', '1 of 2 themes']) &&
            same(await pressedOf(page), [MONEY.name, TIME.name]),
        { labels: twoLabels, pressed: await pressedOf(page), last: service.calls.at(-1), both: both.length },
    );
    const firstGroup = await sectionOf(page)
        .getByRole('group', { name: 'All 2 themes' })
        .locator(CARD_BUTTONS)
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
    check(label('the "All 2 themes" group holds exactly the titles with both'), same(firstGroup, both), firstGroup);

    // Three themes.
    await chipOf(page, TRADING).click();
    const threeLabels = await waitFor(
        page,
        () => labelsOf(page),
        (labels) => labels[0] === 'All 3 themes',
    );
    const allThree = await sectionOf(page)
        .getByRole('group', { name: 'All 3 themes' })
        .locator(CARD_BUTTONS)
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
    const callsAfterThree = service.calls.length;
    check(
        label(
            'three themes: chips=311,3084,5005, three chips active, "All 3 themes" holds the three, then "2 of 3 themes"',
        ),
        service.calls.at(-1) === `/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0&chips=${key2},${TRADING.id}` &&
            same(threeLabels.slice(0, 2), ['All 3 themes', '2 of 3 themes']) &&
            same(allThree, ALL_THREE) &&
            (await pressedOf(page)).length === 3,
        { labels: threeLabels, allThree, last: service.calls.at(-1) },
    );

    // Unpicking the third: the two-theme list again, at once, from memory.
    await chipOf(page, TRADING).click();
    const backLabels = await waitFor(
        page,
        () => labelsOf(page),
        (labels) => labels[0] === 'All 2 themes',
        2000,
    );
    check(
        label('unpicking Trading: the two-theme list is back with no call'),
        same(backLabels, ['All 2 themes', '1 of 2 themes']) &&
            same(await titlesOf(page), [...both, ...rest]) &&
            service.calls.length === callsAfterThree,
        { labels: backLabels, calls: service.calls.length - callsAfterThree },
    );
    const reasons = await sectionOf(page)
        .locator('[data-reason]')
        .evaluateAll((lines) => lines.map((line) => line.getAttribute('title')));
    check(
        label('reason lines never repeat a chosen theme (one card of the service still named Money)'),
        reasons.length > 0 && reasons.every((reason) => !reason.includes(MONEY.name) && !reason.includes(TIME.name)),
        [...new Set(reasons)],
    );
    check(label('the saved filters (tsuji_recFilters) were not written'), isFilterUntouched(), {});

    // Another sort: the groups stay, the cards inside are ordered, and the control says what it sorts.
    await sectionOf(page).getByRole('combobox').click();
    await page.getByRole('option', { name: 'Top rated' }).click();
    const sortNote = await sectionOf(page)
        .locator('[data-sort-note]')
        .innerText({ timeout: 3000 })
        .catch(() => '');
    const sortedBoth = await waitFor(
        page,
        () =>
            sectionOf(page)
                .getByRole('group', { name: 'All 2 themes' })
                .locator(CARD_BUTTONS)
                .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
        (titles) => titles.length === both.length && !same(titles, both),
        3000,
    );
    check(
        label('Top rated: "Sorts the cards loaded so far"; the groups keep their order, the cards inside are sorted'),
        sortNote === 'Sorts the cards loaded so far' &&
            same(await labelsOf(page), ['All 2 themes', '1 of 2 themes']) &&
            same([...sortedBoth].sort(), [...both].sort()) &&
            sortedBoth[0] === both.at(-1),
        { sortNote, first: sortedBoth[0], expectedFirst: both.at(-1) },
    );
    await context.close();
};

/** The grid before "More", as the app works it out: 24 cards, 4 rows at most at this width. */
const gridCapOf = (page) =>
    sectionOf(page)
        .locator('[data-similar-list]')
        .evaluate((list) => Math.min(24, Math.max(1, Math.floor((list.clientWidth + 12) / 152)) * 4), undefined, {
            timeout: 3000,
        })
        .catch(() => 0);

/**
 * 3: the grid. Narrow (three columns: 12 cards before "More", which the 18 of page one fill) and wide (24 before
 * "More": 18 are not a full screen, so page two is asked for at once).
 */
const runGrid = async (browser, label, pageErrors, { width, isFullAtOnce }) => {
    const service = createService();
    const { page, context, isFilterUntouched } = await openSeries(browser, pageErrors, {
        service,
        layout: 'grid',
        width,
    });
    const more = sectionOf(page).getByRole('button', { name: 'More', exact: true });
    await more.waitFor({ timeout: 10_000 }).catch(() => {});
    const cap = await gridCapOf(page);
    const pageOne = savedVisible('', PAGE);
    const firstPages = isFullAtOnce ? [0, 60] : [0];
    // Cards show before their chapter counts land: the short ones then drop out.
    const capped = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, savedVisible('', firstPages.length * PAGE).slice(0, cap)),
    );
    await page.waitForTimeout(1500);
    check(
        label(
            isFullAtOnce
                ? `grid at ${width}px: 18 of the first 60 pass and the grid holds 24, so the next page is asked for at once and the first screen is full`
                : `grid at ${width}px: the grid holds 12 before "More", the 18 of page one fill it, one call`,
        ),
        cap === (isFullAtOnce ? 24 : 12) &&
            same(capped, savedVisible('', firstPages.length * PAGE).slice(0, cap)) &&
            same(service.offsets(), firstPages) &&
            (await more.count()) === 1,
        { cap, count: capped.length, offsets: service.offsets() },
    );
    await more.click().catch(() => {});
    const opened = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => titles.length > cap && same(titles.slice(0, pageOne.length), pageOne),
    );
    check(
        label('"More" shows the loaded cards past the first screen'),
        opened.length > cap && same(opened.slice(0, pageOne.length), pageOne),
        { count: opened.length },
    );
    // The bottom of the grid asks for the next page, each time it is reached (once the page before is on screen).
    const expected = () => savedVisible('', service.offsets().length * PAGE);
    const reachBottom = async (pages) => {
        await waitFor(
            page,
            () => titlesOf(page),
            (titles) => same(titles, expected()),
        );
        await sectionOf(page)
            .locator('[data-similar-end]')
            .scrollIntoViewIfNeeded()
            .catch(() => {});
        await waitFor(
            page,
            () => service.offsets().length,
            (count) => count >= pages,
        );
    };
    await reachBottom(3);
    await reachBottom(4);
    const grown = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, expected()),
    );
    check(
        label('the bottom of the grid loads on, page after page in order, no card twice'),
        same(grown, expected()) &&
            same(
                service.offsets(),
                service.offsets().map((_, index) => index * PAGE),
            ) &&
            service.offsets().length >= 4 &&
            hasNoRepeat(grown) &&
            isFilterUntouched(),
        { count: grown.length, offsets: service.offsets() },
    );
    await context.close();
};

/** 4: a Type filter that hides nearly everything. */
const runSparse = async (browser, label, pageErrors) => {
    const service = createService();
    const { page, context, aniList } = await openSeries(browser, pageErrors, {
        service,
        filters: { ...FILTERS, types: ['OEL'], minChapters: 0 },
    });
    const keepLooking = keepLookingOf(page);
    await keepLooking.waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const shown = await titlesOf(page);
    check(
        label(
            'filters that hide nearly everything: the first page and three more, then "Keep looking" and no further call',
        ),
        same(service.offsets(), [0, 60, 120, 180]) && (await keepLooking.count()) === 1 && same(shown, ['Hand Jumper']),
        { offsets: service.offsets(), shown },
    );
    check(
        label('AniList is not hammered: two details requests a page at most'),
        aniList.count('TsujiBakaDetails') <= 8,
        aniList.count('TsujiBakaDetails'),
    );
    const started = Date.now();
    await sectionOf(page).getByRole('button', { name: 'Filters', exact: true }).click();
    const isResponsive = await page
        .getByText("Hide what's in my library")
        .waitFor({ timeout: 2000 })
        .then(() => true)
        .catch(() => false);
    await page.keyboard.press('Escape');
    check(label('the page stays responsive (the filters open)'), isResponsive, { ms: Date.now() - started });
    await keepLooking.click().catch(() => {});
    await waitFor(
        page,
        () => service.offsets().length,
        (count) => count >= 7,
    );
    await keepLooking.waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    check(
        label('"Keep looking": three more pages, then the button again'),
        same(service.offsets(), [0, 60, 120, 180, 240, 300, 360]) && (await keepLooking.count()) === 1,
        service.offsets(),
    );
    await context.close();
};

/** 5: a failed page, a failed call for a new set, a list that ends. */
const runFailures = async (browser, label, pageErrors) => {
    const service = createService();
    const { page, context } = await openSeries(browser, pageErrors, { service });
    const pageOne = savedVisible('', PAGE);
    await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, pageOne),
    );
    await page.waitForTimeout(1000);

    service.state.fail = (call) => call.includes('offset=60');
    await scrollRowToEnd(page);
    const keepLooking = keepLookingOf(page);
    await keepLooking.waitFor({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    check(
        label('a failed page: the cards stay, "Keep looking" at the end, the page is not asked for over and over'),
        same(await titlesOf(page), pageOne) && (await keepLooking.count()) === 1 && same(service.offsets(), [0, 60]),
        { offsets: service.offsets() },
    );
    service.state.fail = () => false;
    await keepLooking.click().catch(() => {});
    const retried = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, [...pageOne, ...savedVisible('', PAGE, PAGE)]),
    );
    check(
        label('"Keep looking" asks for the failed page again: its cards arrive'),
        same(retried, [...pageOne, ...savedVisible('', PAGE, PAGE)]) && same(service.offsets(), [0, 60, 60]),
        { count: retried.length, offsets: service.offsets() },
    );

    // A new set that gets no answer: the list and the chips stay as they were.
    service.state.fail = (call) => call.includes('chip=');
    const before = await titlesOf(page);
    await chipOf(page, TIME).click();
    await waitFor(
        page,
        () => service.calls.filter((call) => call.includes('chip=')).length,
        (count) => count === 1,
    );
    await page.waitForTimeout(800);
    check(
        label('a failed call for a new theme keeps the list as it was, no chip active'),
        same(await titlesOf(page), before) && same(await pressedOf(page), []),
        { pressed: await pressedOf(page) },
    );
    service.state.fail = () => false;

    // A short list: 70 cards, two pages, then it ends (no end cell, nothing more to ask for).
    await chipOf(page, SHORT_THEME).click();
    const shortOne = savedVisible(SHORT_THEME.id, PAGE);
    await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, shortOne),
    );
    await scrollRowToEnd(page);
    const shortAll = [...shortOne, ...savedVisible(SHORT_THEME.id, 10, PAGE)];
    const ended = await waitFor(
        page,
        () => titlesOf(page),
        (titles) => same(titles, shortAll),
    );
    await scrollRowToEnd(page);
    await page.waitForTimeout(1000);
    check(
        label('a list that ends (next_offset null): its last cards, then no end cell and no further call'),
        same(ended, shortAll) &&
            same(service.offsets(String(SHORT_THEME.id)), [0, 60]) &&
            (await sectionOf(page).locator('[data-similar-end]').count()) === 0,
        { count: ended.length, offsets: service.offsets(String(SHORT_THEME.id)) },
    );
    await context.close();
};

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const label = (text) => `[${browserName}] ${text}`;
    const pageErrors = [];

    await runRow(browser, label, pageErrors);
    await runGrid(browser, label, pageErrors, { width: 1400, isFullAtOnce: false });
    await runGrid(browser, label, pageErrors, { width: 2600, isFullAtOnce: true });
    await runSparse(browser, label, pageErrors);
    await runFailures(browser, label, pageErrors);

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
