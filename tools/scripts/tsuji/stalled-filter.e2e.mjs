/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of the stalled filter ("No new chapter in 3+ / 6+ months") on the production build (mocked Suwayomi,
// fixture AniList, fake relay): Discover and Similar show the picked statuses or the ongoing titles Comick's chapter
// dates call stalled (the ongoing lists first, a title lookup for the rest), titles without a date stay hidden, Comick
// down says so; the library does the same from its own chapter dates, saved per category.
//
// Usage: pnpm build && node tools/scripts/tsuji/stalled-filter.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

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

const MANGA_ID = 77;
const SEED_ID = 5000;
const SEED_TITLE = 'Stalled Test';
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY).toISOString();

/** `listed`: days since the last chapter in Comick's ongoing lists; `lookup`: only its search by title knows. */
const TITLES = [
    { id: 901, title: 'Done', status: 'FINISHED' },
    { id: 902, title: 'Quiet Year', status: 'RELEASING', listed: 400 },
    { id: 903, title: 'Weekly', status: 'RELEASING', listed: 5 },
    { id: 904, title: 'Quiet Spring', status: 'RELEASING', listed: 120 },
    { id: 905, title: 'Obscure Quiet', status: 'RELEASING', lookup: 250 },
    { id: 906, title: 'Undated', status: 'RELEASING' },
    { id: 907, title: 'Long Pause', status: 'HIATUS', listed: 300 },
    { id: 908, title: 'Dropped', status: 'CANCELLED' },
];
const SIX = ['Done', 'Quiet Year', 'Obscure Quiet', 'Long Pause'].sort();
const THREE = [...SIX, 'Quiet Spring'].sort();

const aniListMedia = ({ id, title, status }) => ({
    id,
    idMal: null,
    siteUrl: `https://anilist.co/manga/${id}`,
    title: { userPreferred: title, english: title, romaji: null },
    coverImage: { large: null },
    description: `About ${title}.`,
    averageScore: 80,
    meanScore: null,
    popularity: 5000,
    favourites: 0,
    countryOfOrigin: 'KR',
    format: 'MANGA',
    status,
    chapters: null,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: [],
    genres: [],
});

const comickRow = ({ id, title }, days) => ({
    id,
    hid: `h-${id}`,
    slug: `s-${id}`,
    title,
    country: 'kr',
    status: 1,
    last_chapter: 50,
    bayesian_rating: '7.0',
    user_follow_count: 1000,
    uploaded_at: daysAgo(days),
    external_ids: { anilist: String(id) },
    md_covers: [],
    md_titles: [],
    genres: [],
});

const createFakes = () => {
    const state = { isComickDown: false };
    const lists = [];
    const lookups = [];
    const discoverCalls = [];
    const comick = (url) => {
        if (state.isComickDown) {
            return null;
        }
        if (url.pathname !== '/comick/v1.0/search') {
            return url.pathname === '/comick/genre/' ? [] : null;
        }
        const q = url.searchParams.get('q');
        if (q !== null) {
            lookups.push(q);
            return TITLES.filter(({ title, lookup }) => title === q && lookup).map((item) =>
                comickRow(item, item.lookup),
            );
        }
        lists.push(url.search);
        const isPaused = url.searchParams.get('status') === '4';
        const isFirst = url.searchParams.get('country') === 'kr' && url.searchParams.get('page') === '1';
        return isFirst
            ? TITLES.filter(({ status, listed }) => listed && (status === 'HIATUS') === isPaused).map((item) =>
                  comickRow(item, item.listed),
              )
            : [];
    };
    const similar = () => ({
        v: 1,
        seed: { baka: 1, title: SEED_TITLE, type: 'manhwa', anilist: SEED_ID, mal: null },
        chips: [],
        hooks: [],
        chip: null,
        selected: [],
        offset: 0,
        total: TITLES.length,
        next_offset: null,
        items: TITLES.map(({ id, title }, index) => ({
            baka: id * 10,
            title,
            type: 'manhwa',
            year: 2020,
            rating: 80,
            ratings: 100,
            content_rating: 'safe',
            anilist: id,
            mal: null,
            ids: { anilist: id },
            why: ['Money'],
            via: ['tags'],
            score: 1 / (index + 1),
            url: `https://mangabaka.org/manhwa/${id * 10}/x`,
            cover: null,
            desc: null,
        })),
        partial: false,
        notes: [],
        ms: 60,
        build: { rank: 2 },
        attribution: 'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0.',
        attribution_url: 'https://mangabaka.org',
    });
    const relay = (url) => {
        if (url.pathname.startsWith('/comick/')) {
            return comick(url);
        }
        return url.pathname === `/similar/v1/by-anilist/${SEED_ID}` ? similar() : null;
    };
    const aniList = ({ query, variables = {} }) => {
        switch (query.match(/query\s+(\w+)/)?.[1]) {
            case 'TsujiDiscoverPage':
                discoverCalls.push(variables);
                return {
                    Page: {
                        pageInfo: { hasNextPage: false },
                        media: TITLES.filter(
                            ({ status }) => !variables.statusIn || variables.statusIn.includes(status),
                        ).map(aniListMedia),
                    },
                };
            case 'TsujiBakaDetails':
                return {
                    Page: { media: TITLES.filter(({ id }) => variables.ids?.includes(id)).map(aniListMedia) },
                };
            case 'TsujiMyList':
                return { MediaListCollection: { lists: [] } };
            default:
                return {};
        }
    };
    return { state, lists, lookups, discoverCalls, relay, aniList };
};

/** Library titles: status, days since the newest chapter (null: the source gave no date). */
const LIBRARY = [
    { id: 11, title: 'Shelf Done', status: 'COMPLETED', days: 900 },
    { id: 12, title: 'Shelf Quiet', status: 'ONGOING', days: 200 },
    { id: 13, title: 'Shelf Weekly', status: 'ONGOING', days: 4 },
    { id: 14, title: 'Shelf Spring', status: 'UNKNOWN', days: 120 },
    { id: 15, title: 'Shelf Undated', status: 'ONGOING', days: null },
];
const libraryManga = ({ id, title, status, days }) => ({
    id,
    title,
    status,
    sourceId: '1',
    inLibrary: true,
    genre: [],
    unreadCount: 1,
    downloadCount: 0,
    source: { id: '1', name: 'Local source', displayName: 'Local source' },
    chapters: { totalCount: 3 },
    trackRecords: { totalCount: 0, nodes: [] },
    latestUploadedChapter: { id: id * 10, uploadDate: days === null ? '0' : String(Date.now() - days * DAY) },
    meta: [],
});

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

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const CARD_BUTTONS = 'button[aria-label]:not([aria-label="More actions"])';

/** The fixture titles on screen, sorted. */
const shownOf = (page) =>
    page
        .locator(CARD_BUTTONS)
        .evaluateAll((buttons) => [...new Set(buttons.map((button) => button.getAttribute('aria-label')))])
        .then((labels) => labels.filter((label) => TITLES.some(({ title }) => title === label)).sort());
const waitShown = (page, expected) =>
    waitFor(
        page,
        () => shownOf(page),
        (shown) => same(shown, expected),
        15_000,
    );

const connection = (nodes) => ({
    nodes,
    totalCount: nodes.length,
    pageInfo: { hasNextPage: false, hasPreviousPage: false },
});

const openContext = async (browser, fakes, savedFilters) => {
    const seed = {
        id: MANGA_ID,
        title: SEED_TITLE,
        sourceId: '1',
        inLibrary: true,
        genre: [],
        source: { id: '1', name: 'Local source', displayName: 'Local source' },
    };
    const library = LIBRARY.map(libraryManga);
    const categoryMeta = new Map();
    const category = () => ({
        id: 0,
        name: 'Default',
        order: 0,
        default: true,
        meta: [...categoryMeta].map(([key, value]) => ({ key, value, categoryId: 0, __typename: 'CategoryMetaType' })),
        mangas: connection(library),
    });
    const server = createMockSuwayomi({
        manga: seed,
        chapters: [],
        pageCount: 0,
        globalMeta: savedFilters ? { tsuji_recFilters: JSON.stringify(savedFilters) } : {},
        handlers: {
            'Query.categories': () => connection([category()]),
            'Query.category': category,
            'Query.mangas': ({ condition }) => connection(condition?.categoryIds ? library : [seed]),
            'Mutation.setCategoryMetas': ({ input }) => {
                const metas = input.items.flatMap((item) => item.metas);
                metas.forEach(({ key, value }) => categoryMeta.set(key, value));
                return {
                    categories: [category()],
                    metas: metas.map((item) => ({ ...item, categoryId: 0, category: category() })),
                };
            },
        },
    });
    // The series page finds its AniList id in the meta.
    server.mangaMeta.set('tsuji_anilistId', String(SEED_ID));
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const json = (body) =>
            route.fulfill({
                status: 200,
                headers: { ...CORS, 'content-type': 'application/json' },
                body: JSON.stringify(body),
            });
        if (url.host === 'graphql.anilist.co') {
            return request.method() === 'OPTIONS'
                ? route.fulfill({ status: 204, headers: CORS })
                : json({ data: fakes.aniList(request.postDataJSON()) });
        }
        if (url.origin === RELAY) {
            const body = fakes.relay(url);
            return body === null ? route.fulfill({ status: 404, headers: CORS, body: '' }) : json(body);
        }
        if (url.origin !== ORIGIN) {
            return route.abort();
        }
        if (url.pathname.startsWith('/api/graphql')) {
            return json(await server.handle(request.postDataJSON()));
        }
        if (url.pathname.startsWith('/api/')) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill(serveFile(url.pathname));
    });
    await context.routeWebSocket(/.*/, () => {});
    return { context, server, categoryMeta };
};

const pickMonths = (page, name) =>
    page
        .getByRole('group', { name: 'No new chapter in' })
        .getByRole('button', { name, exact: true })
        .click({ timeout: 5000 })
        .catch(() => {});

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const label = (text) => `[${browserName}] ${text}`;
    const pageErrors = [];
    const openPage = async (context, path) => {
        const page = await context.newPage();
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${ORIGIN}${path}`);
        return page;
    };

    const fakes = createFakes();
    const { context, server, categoryMeta } = await openContext(browser, fakes, { statuses: ['FINISHED'] });

    // Discover: Completed alone, then Completed or stalled.
    const discover = await openPage(context, '/discover');
    const completedOnly = await waitShown(discover, ['Done']);
    check(
        label('Discover, filter off: only the picked status, no Comick lists asked'),
        same(completedOnly, ['Done']) && fakes.lists.length === 0,
        { completedOnly, lists: fakes.lists.length },
    );
    await discover.getByRole('button', { name: 'Filters' }).first().click();
    await pickMonths(discover, '6+ months');
    const six = await waitShown(discover, SIX);
    check(label('Discover, Completed + 6+ months: finished or quiet for 6 months'), same(six, SIX), six);
    await pickMonths(discover, '3+ months');
    const three = await waitShown(discover, THREE);
    check(label('Discover, 3+ months: the one quiet for 120 days joins'), same(three, THREE), three);
    check(
        label('AniList is asked for the ongoing and paused titles too, never for cancelled ones'),
        fakes.discoverCalls.some(({ statusIn }) => same(statusIn, ['FINISHED', 'HIATUS', 'RELEASING'])) &&
            !fakes.discoverCalls.some(({ statusIn }) => statusIn?.includes('CANCELLED')),
        fakes.discoverCalls.map(({ statusIn }) => statusIn),
    );
    const lookups = await waitFor(
        discover,
        async () => [...new Set(fakes.lookups)].sort(),
        (titles) => titles.length >= 2,
    );
    check(
        label('Comick: its 12 ongoing lists once, then a lookup only for the titles they lack'),
        fakes.lists.length === 12 && same(lookups, ['Obscure Quiet', 'Undated']),
        { lists: fakes.lists.length, lookups: fakes.lookups },
    );
    const saved = await waitFor(
        discover,
        () => server.meta.get('tsuji_recFilters') ?? '',
        (value) => value.includes('"stalledMonths":3'),
    );
    check(label('the choice is saved with the other filters'), saved.includes('"stalledMonths":3'), saved);
    await discover.close();

    // Similar, with the saved 3+ months: the dates come from the cache.
    const similar = await openPage(context, `/manga/${MANGA_ID}`);
    const similarShown = await waitShown(similar, THREE);
    check(label('Similar: the same titles, in its own list'), same(similarShown, THREE), similarShown);
    const tag = await similar
        .locator('button[aria-label="Quiet Year"]')
        .first()
        .innerText({ timeout: 3000 })
        .catch(() => '');
    check(label('a stalled card carries its tag (> 1 YR)'), tag.includes('> 1 YR'), tag);
    check(label('no second round of Comick lists'), fakes.lists.length === 12, fakes.lists.length);
    await similar.close();

    // The library: its own chapter dates, saved for the category.
    const library = await openPage(context, '/library');
    const readLibrary = () =>
        library
            .locator('a[href^="/manga/"]')
            .evaluateAll((links) => [...new Set(links.map((link) => Number(link.getAttribute('href').split('/')[2])))])
            .then((ids) => ids.filter((id) => LIBRARY.some((item) => item.id === id)).sort());
    const waitLibrary = (expected) => waitFor(library, readLibrary, (ids) => same(ids, expected));
    const all = await waitLibrary([11, 12, 13, 14, 15]);
    await library
        .getByRole('button', { name: 'Settings' })
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
    await pickMonths(library, '6+ months');
    const stalled = await waitLibrary([12]);
    await pickMonths(library, '3+ months');
    const stalledThree = await waitLibrary([12, 14]);
    check(
        label('library: only titles quiet that long, not completed, weekly or undated ones'),
        same(all, [11, 12, 13, 14, 15]) && same(stalled, [12]) && same(stalledThree, [12, 14]),
        { all, stalled, stalledThree },
    );
    await library
        .getByText('Status', { exact: true })
        .click({ timeout: 5000 })
        .catch(() => {});
    await library
        .getByText('Completed', { exact: true })
        .click({ timeout: 5000 })
        .catch(() => {});
    const withCompleted = await waitLibrary([11, 12, 14]);
    check(
        label('library: ticking Completed adds the completed ones'),
        same(withCompleted, [11, 12, 14]),
        withCompleted,
    );
    await library.reload();
    const reloaded = await waitLibrary([11, 12, 14]);
    check(label('library: kept after a reload'), same(reloaded, [11, 12, 14]), { reloaded, meta: [...categoryMeta] });
    await context.close();

    // Comick away: the picked status still shows, and a line says why nothing else does.
    const awayFakes = createFakes();
    awayFakes.state.isComickDown = true;
    const away = await openContext(browser, awayFakes, { statuses: ['FINISHED'], stalledMonths: 6 });
    const awayPage = await openPage(away.context, '/discover');
    const note = awayPage.getByText("Comick didn't answer with chapter dates");
    await note.waitFor({ timeout: 30_000 }).catch(() => {});
    const awayShown = await shownOf(awayPage);
    check(
        label('Comick down: the completed titles and a line saying stalled ones are missing'),
        same(awayShown, ['Done']) && (await note.isVisible()) && awayFakes.lookups.length === 0,
        { awayShown, note: await note.isVisible(), lookups: awayFakes.lookups.length },
    );
    await away.context.close();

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
