/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of the three r3473 live findings on Similar v2 (production build, mocked Suwayomi, fixture AniList, a
// fake Similar service on the relay):
//   1. a series without an AniList id whose matched id cannot be saved: the old pipeline matches it once, the service
//      is asked once by title and once by id, and nothing repeats (r3473 looped every 2 to 3 s on placeholders);
//   2. the rail refills after the reader's filters: one call for 60, the first 24 the filters leave (r3473 asked for
//      24 and showed the 11 to 14 that survived), fewer only when the service has no more;
//   3. the Type filter has "English original" (MangaBaka's `oel`), so Hand Jumper shows with a Type filter set.
//
// Usage: pnpm build && node tools/scripts/tsuji/similar-v2-fixes.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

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

/** Shadow System, with its AniList id in the tsuji_anilistId meta. */
const MANGA_ID = 9569;
const SEED_ID = 205_175;
/** A series without an AniList id (no meta, no track record): asked by title, then matched on AniList by title. */
const TITLE_SEED_ID = 50;
const TITLE_SEED = 'Title Only Seed';
const MATCHED_ID = 4242;
const CHIP_FULL = 311;
const CHIP_SHORT = 12;
const RAIL_SIZE = 24;
const CHIP_RAIL_SIZE = 48;
const SERVICE_ITEMS = 60;

const item = (baka, title, anilist, extra = {}) => ({
    baka,
    title,
    type: 'manhwa',
    year: 2020 + (baka % 5),
    rating: 60 + (baka % 30),
    ratings: 100,
    content_rating: 'safe',
    anilist,
    mal: null,
    ids: anilist ? { anilist } : {},
    why: ['System'],
    via: ['tags'],
    score: 1 / baka,
    url: `https://mangabaka.org/manhwa/${baka}/x`,
    cover: null,
    desc: `About ${title}.`,
    ...extra,
});

// The reader's saved filters, as on the live check: hide library, hide list, Manhwa + Manhua, 50+ chapters.
const FILTERS = { hideInLibrary: true, hideOnMyList: true, types: ['MANHWA', 'MANHUA'], minChapters: 50 };
/** Positions (1-based) in the service's 60 that the filters hide: 13 of the first 24, so 11 are left of them. */
const ON_LIST = new Map([
    [2, 3200],
    [5, 3216],
    [9, 3232],
    [14, 3248],
]);
const IN_LIBRARY_BY_ID = [3, 11];
const SHORT = [4, 8, 16, 20];
const MANGA_TYPE = [7, 18];
const HAND_JUMPER_AT = 22;
const IN_LIBRARY_BY_TITLE_AT = 30;
const LIBRARY_TITLE = 'Library Only Title';

const railItem = (position) => {
    if (position === HAND_JUMPER_AT) {
        return item(128, 'Hand Jumper', null, { type: 'oel', url: 'https://mangabaka.org/oel/128/Hand-Jumper' });
    }
    if (position === IN_LIBRARY_BY_TITLE_AT) {
        return item(1000 + position, LIBRARY_TITLE, null);
    }
    return item(1000 + position, `System ${position}`, ON_LIST.get(position) ?? 2000 + position, {
        type: MANGA_TYPE.includes(position) ? 'manga' : 'manhwa',
    });
};
const RAIL = Array.from({ length: SERVICE_ITEMS }, (_, index) => railItem(index + 1));
const HIDDEN = new Set([
    ...ON_LIST.keys(),
    ...IN_LIBRARY_BY_ID,
    ...SHORT,
    ...MANGA_TYPE,
    HAND_JUMPER_AT,
    IN_LIBRARY_BY_TITLE_AT,
]);
const survivors = (isHidden) => RAIL.filter((_, index) => !isHidden(index + 1)).map(({ title }) => title);
const RAIL_SHOWN = survivors((position) => HIDDEN.has(position)).slice(0, RAIL_SIZE);
const RAIL_SHOWN_WITH_ENGLISH = survivors((position) => HIDDEN.has(position) && position !== HAND_JUMPER_AT).slice(
    0,
    RAIL_SIZE,
);
/** A theme with more than a rail of cards, and one with only a few. */
const CHIP_FULL_RAIL = Array.from({ length: SERVICE_ITEMS }, (_, index) =>
    item(500 + index, `Theme ${index + 1}`, 5000 + index),
);
const CHIP_SHORT_RAIL = Array.from({ length: 5 }, (_, index) => item(700 + index, `Few ${index + 1}`, 7000 + index));
/** What the service answers for the title-only series once it is asked by the matched id. */
const MATCHED_RAIL = Array.from({ length: 6 }, (_, index) => item(800 + index, `Matched ${index + 1}`, 8000 + index));

const answer = (items, chip = null) => ({
    v: 1,
    seed: { baka: 1, title: 'Shadow System', type: 'manhwa', anilist: SEED_ID, mal: null },
    chips: [
        { id: CHIP_FULL, name: 'System' },
        { id: CHIP_SHORT, name: 'Shadows' },
    ],
    hooks: [],
    chip,
    items,
    partial: false,
    notes: [],
    ms: 79,
    attribution: 'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0.',
    attribution_url: 'https://mangabaka.org',
});

/** Gives as many items as asked for (`n`), like the service. `byMatchedId: false` = it has no answer by that id. */
const createService = ({ byMatchedId = true } = {}) => {
    const calls = [];
    const answerFor = (url) => {
        calls.push(url.pathname + url.search);
        const count = Number(url.searchParams.get('n'));
        const chip = Number(url.searchParams.get('chip')) || null;
        if (url.pathname === `/similar/v1/by-anilist/${SEED_ID}`) {
            const items = { [CHIP_FULL]: CHIP_FULL_RAIL, [CHIP_SHORT]: CHIP_SHORT_RAIL }[chip] ?? RAIL;
            return { status: 200, body: answer(items.slice(0, count), chip) };
        }
        if (url.pathname === `/similar/v1/by-anilist/${MATCHED_ID}` && byMatchedId) {
            return { status: 200, body: answer(MATCHED_RAIL.slice(0, count)) };
        }
        return { status: 404, body: { error: 'no_match' } };
    };
    return { calls, answerFor };
};

const aniListMedia = (id, title, chapters = 100) => ({
    id,
    idMal: null,
    siteUrl: `https://anilist.co/manga/${id}`,
    title: { userPreferred: title, english: title, romaji: null },
    coverImage: { large: null },
    description: `About ${title}.`,
    averageScore: 70,
    meanScore: null,
    popularity: 5000 + id,
    favourites: 0,
    countryOfOrigin: 'KR',
    format: 'MANGA',
    status: 'FINISHED',
    chapters,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: [
        { name: 'System', rank: 90, category: 'Theme', isMediaSpoiler: false, isGeneralSpoiler: false, isAdult: false },
    ],
    genres: [],
});
const RAIL_BY_ID = new Map(RAIL.flatMap((each, index) => (each.anilist ? [[each.anilist, { ...each, index }]] : [])));

const seedTags = ['System', 'Shadows', 'Dungeon', 'Hunters'].map((name, index) => ({
    name,
    rank: 95 - index * 5,
    category: 'Theme',
    isMediaSpoiler: false,
    isGeneralSpoiler: false,
    isAdult: false,
}));

const createAniList = () => {
    const calls = [];
    const answerFor = ({ query, variables = {} }) => {
        const operation = query.match(/query\s+(\w+)/)?.[1];
        calls.push({ operation, variables });
        switch (operation) {
            case 'TsujiBakaDetails':
                return {
                    Page: {
                        media: (variables.ids ?? [])
                            .filter((id) => RAIL_BY_ID.has(id))
                            .map((id) => {
                                const { title, index } = RAIL_BY_ID.get(id);
                                return aniListMedia(id, title, SHORT.includes(index + 1) ? 12 : 100);
                            }),
                    },
                };
            // The title search of the old pipeline: one exact match.
            case 'TsujiSearch':
                return {
                    Page: {
                        media: [
                            {
                                id: MATCHED_ID,
                                title: { romaji: null, english: TITLE_SEED, native: null, userPreferred: TITLE_SEED },
                                synonyms: [],
                            },
                        ],
                    },
                };
            case 'TsujiSimilarSeed':
                return {
                    Media: {
                        id: MATCHED_ID,
                        idMal: null,
                        title: { userPreferred: TITLE_SEED, english: TITLE_SEED, romaji: null },
                        synonyms: [],
                        tags: seedTags,
                        recommendations: { nodes: [] },
                    },
                };
            case 'TsujiSimilarHydrate':
                return Object.fromEntries(
                    Object.keys(variables)
                        .filter((key) => /^t\d$/.test(key))
                        .map((key, index) => [
                            key,
                            {
                                media: Array.from({ length: 6 }, (_, each) =>
                                    aniListMedia(3000 + index * 10 + each, `Recall ${index}-${each}`),
                                ),
                            },
                        ]),
                );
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

/** The save of the matched id (upstream writes its own manga meta too, a migration marker). */
const isIdSave = (input) => JSON.stringify(input ?? {}).includes('tsuji_anilistId');

/**
 * A browser context on the build with the fakes wired in. `isBlockedWrite(body)` = this GraphQL request never reaches
 * the server (a write blocker, or the server away): the request is dropped and counted.
 */
const openContext = async (browser, { server, service, aniList, isBlockedWrite = () => false }) => {
    const blockedWrites = [];
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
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
                const { status, body } = service.answerFor(url);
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

const railOf = (page) => page.getByRole('group', { name: 'Similar titles' });
const titlesOf = (page) =>
    railOf(page)
        .locator('button[aria-label]:not([aria-label="More actions"])')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

const libraryManga = (id, title, anilistId) => ({
    id,
    title,
    unreadCount: 3,
    chapters: { totalCount: 3 },
    trackRecords: { nodes: anilistId ? [{ id, trackerId: 2, remoteId: String(anilistId) }] : [] },
    meta: [],
});

/** Findings 2 and 3: the rail on the reader's filters, theme rails, the English original option. */
const runRefill = async (browser, label, pageErrors) => {
    const service = createService();
    const aniList = createAniList();
    const manga = {
        id: MANGA_ID,
        title: 'Shadow System',
        sourceId: '1',
        inLibrary: true,
        genre: ['Manhwa'],
        source: SOURCE,
    };
    const library = [
        ...IN_LIBRARY_BY_ID.map((position, index) => libraryManga(60 + index, `Other Name ${index}`, 2000 + position)),
        libraryManga(70, LIBRARY_TITLE, null),
    ];
    const server = createMockSuwayomi({
        manga,
        chapters: [],
        pageCount: 0,
        globalMeta: {
            tsuji_recFilters: JSON.stringify(FILTERS),
            // Marked as read by hand: hidden like titles on the reader's AniList (ids in bucket 0 of 16).
            tsuji_seen_0: JSON.stringify({ r: [...ON_LIST.values()], s: [] }),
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
    const { context } = await openContext(browser, { server, service, aniList });
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${ORIGIN}/manga/${MANGA_ID}`);
    await railOf(page)
        .waitFor({ timeout: 20_000 })
        .catch(() => {});
    // The details (chapter counts) land after the cards: the short series drop out and the rail refills.
    await page.waitForTimeout(2500);

    const shown = await titlesOf(page);
    check(
        label(
            `refill: 13 of the service's first 24 are hidden, the rail still has ${RAIL_SIZE}, in the service's order`,
        ),
        JSON.stringify(shown) === JSON.stringify(RAIL_SHOWN),
        { count: shown.length, last: shown.at(-1), expectedLast: RAIL_SHOWN.at(-1) },
    );
    const detailCalls = aniList.calls.filter(({ operation }) => operation === 'TsujiBakaDetails');
    check(
        label('refill: one service call for the rail (n=60); AniList details in two requests (50 ids at most each)'),
        service.calls.length === 1 &&
            service.calls[0] === `/similar/v1/by-anilist/${SEED_ID}?n=${SERVICE_ITEMS}&offset=0` &&
            detailCalls.length === 2 &&
            detailCalls.every(({ variables }) => variables.ids.length <= 50) &&
            aniList.count('TsujiSimilarSeed') === 0,
        { calls: service.calls, detailIds: detailCalls.map(({ variables }) => variables.ids.length) },
    );

    // Finding 3: "English original" in the Type filter brings Hand Jumper (oel) back.
    const section = page.locator('section[data-similar-source="service"]');
    await section.getByRole('button', { name: 'Filters' }).click();
    const english = page.getByRole('button', { name: 'English original' });
    await english.waitFor({ timeout: 3000 }).catch(() => {});
    const hasOption = (await english.count()) === 1;
    if (hasOption) {
        await english.click();
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    const withEnglish = await titlesOf(page);
    check(
        label(
            'Type filter: "English original" is an option; with it Hand Jumper shows at its place, the rail stays 24',
        ),
        hasOption &&
            JSON.stringify(withEnglish) === JSON.stringify(RAIL_SHOWN_WITH_ENGLISH) &&
            withEnglish.includes('Hand Jumper') &&
            JSON.parse(server.meta.get('tsuji_recFilters')).types.includes('OEL'),
        { hasOption, count: withEnglish.length, saved: JSON.parse(server.meta.get('tsuji_recFilters')).types },
    );

    // A theme with plenty: 48 cards from one call for 60. A theme with a few: what there is, and no more calls.
    const chips = page.getByRole('group', { name: 'Themes' });
    await chips.getByRole('button', { name: 'System' }).click();
    await railOf(page)
        .locator('button[aria-label="Theme 1"]')
        .waitFor({ timeout: 10_000 })
        .catch(() => {});
    const themeShown = await titlesOf(page);
    check(
        label(`theme: one more call (chip, n=60), the first ${CHIP_RAIL_SIZE} cards`),
        service.calls.length === 2 &&
            service.calls[1] === `/similar/v1/by-anilist/${SEED_ID}?n=${SERVICE_ITEMS}&offset=0&chip=${CHIP_FULL}` &&
            themeShown.length === CHIP_RAIL_SIZE &&
            themeShown.at(-1) === `Theme ${CHIP_RAIL_SIZE}`,
        { calls: service.calls.slice(1), count: themeShown.length, last: themeShown.at(-1) },
    );
    await chips.getByRole('button', { name: 'Shadows' }).click();
    await railOf(page)
        .locator('button[aria-label="Few 1"]')
        .waitFor({ timeout: 10_000 })
        .catch(() => {});
    await page.waitForTimeout(1500);
    const fewShown = await titlesOf(page);
    check(
        label('the service runs out (5 cards for a theme): the 5 show, no further calls'),
        fewShown.length === CHIP_SHORT_RAIL.length && service.calls.length === 3,
        { count: fewShown.length, calls: service.calls.length },
    );
    await context.close();
};

/**
 * Finding 1: a series without an AniList id. The service has no answer by title, the old pipeline matches the title on
 * AniList and saves the id; `save` says what happens to that save. Counts are taken after 12 s (r3473 repeated every
 * 2 to 3 s).
 */
const runIdSave = async (browser, label, pageErrors, { name, save, byMatchedId }) => {
    const service = createService({ byMatchedId });
    const aniList = createAniList();
    const manga = {
        id: TITLE_SEED_ID,
        title: TITLE_SEED,
        sourceId: '1',
        inLibrary: true,
        genre: ['Action', 'Manhwa'],
        source: SOURCE,
        trackRecords: { totalCount: 0, nodes: [] },
    };
    const server = createMockSuwayomi({
        manga,
        chapters: [],
        pageCount: 0,
        handlers: {
            // The server refuses the write.
            'Mutation.setMangaMetas': ({ input }) => {
                if (save === 'refused' && isIdSave(input)) {
                    throw new Error('write refused');
                }
                return undefined;
            },
        },
    });
    const { context, blockedWrites } = await openContext(browser, {
        server,
        service,
        aniList,
        // The write never reaches the server.
        isBlockedWrite: (body) => save === 'blocked' && isIdSave(body.variables?.updateInput),
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${ORIGIN}/manga/${TITLE_SEED_ID}`);
    await page.waitForTimeout(12_000);

    const byTitle = service.calls.filter((call) => call.startsWith('/similar/v1/by-title')).length;
    const byId = service.calls.filter((call) => call.startsWith(`/similar/v1/by-anilist/${MATCHED_ID}`)).length;
    const saves =
        server.mutationLog.filter((mutation) => mutation.name === 'setMangaMetas' && isIdSave(mutation.args.input))
            .length + blockedWrites.length;
    const counts = { byTitle, byId, searches: aniList.count('TsujiSearch'), saves };
    check(
        label(`${name}: one call by title, one by the matched id, one AniList title search, one save, in 12 s`),
        byTitle === 1 && byId === 1 && counts.searches === 1 && saves === 1,
        counts,
    );
    const shown = await titlesOf(page).catch(() => []);
    const skeletons = await page.locator('section[aria-label="Similar"] [aria-busy]').count();
    if (byMatchedId) {
        check(
            label(`${name}: the service's rail for the matched id shows, not placeholders`),
            (await page.locator('section[data-similar-source="service"]').count()) === 1 &&
                JSON.stringify(shown) === JSON.stringify(MATCHED_RAIL.map(({ title }) => title)) &&
                skeletons === 0,
            { shown, skeletons },
        );
    } else {
        const legacy = page.locator('section[aria-label="Similar"]:not([data-similar-source])');
        check(
            label(`${name}: no answer by id either: the old pipeline's cards show, not placeholders`),
            (await legacy.count()) === 1 && shown.some((title) => title.startsWith('Recall ')) && skeletons === 0,
            { cards: shown.length, skeletons },
        );
    }
    if (save === 'saved') {
        check(
            label(`${name}: the matched id is in the series' meta`),
            server.mangaMeta.get('tsuji_anilistId') === String(MATCHED_ID),
            server.mangaMeta.get('tsuji_anilistId') ?? null,
        );
    }
    await context.close();
};

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const label = (text) => `[${browserName}] ${text}`;
    const pageErrors = [];

    await runRefill(browser, label, pageErrors);
    await runIdSave(browser, label, pageErrors, { name: 'id save refused', save: 'refused', byMatchedId: true });
    await runIdSave(browser, label, pageErrors, { name: 'id save blocked', save: 'blocked', byMatchedId: false });
    await runIdSave(browser, label, pageErrors, { name: 'id save works', save: 'saved', byMatchedId: true });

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
