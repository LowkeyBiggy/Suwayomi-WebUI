/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of Similar v2 on the production build (mocked Suwayomi, fixture AniList, a fake Similar service on the
// relay): the service's cards in its order, each with its reason line ("readers" when AniList readers recommend it),
// library titles hidden with or without an AniList id, theme chips (a MangaBaka-only card that opens), one
// service call per rail and no AniList recommendation calls; the service down: the old pipeline, silently, with the
// per-tag recall; a series without an AniList id asks by title; "Data: MangaBaka" on Similar and the About page.
//
// Usage: pnpm build && node tools/scripts/tsuji/similar-v2.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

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

/** Doctor's Rebirth, with its AniList id in the tsuji_anilistId meta. */
const MANGA_ID = 9569;
const SEED_ID = 129_579;
/** A series without an AniList id (no meta, no track record): asked by title, its type from the genres. */
const TITLE_SEED_ID = 50;
const TITLE_SEED = 'Title Only Seed';
/** In the library: by AniList track record, and by title only. */
const LIBRARY_AL_ID = 777;
const LIBRARY_TITLE = 'Library Only Title';
const CHIP_ID = 311;

const item = (baka, title, anilist, why, via = ['tags'], extra = {}) => ({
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
    why,
    via,
    score: 1 / baka,
    url: `https://mangabaka.org/manhwa/${baka}/x`,
    cover: null,
    desc: `About ${title}.`,
    ...extra,
});

/** The rail, in the service's order (library titles in it are hidden on screen). */
const RAIL = [
    item(11, 'Healer Doctor', 1001, ['Doctors', 'Surgery'], ['tags', 'readers']),
    item(12, 'Library By Id', LIBRARY_AL_ID, ['Doctors']),
    item(13, 'Clinic Without AniList', null, ['Medicine', 'Healers']),
    item(14, LIBRARY_TITLE, null, ['Doctors']),
    item(15, 'Second Doctor', 1002, ['Doctors'], ['readers']),
    item(16, 'No Reason Given', 1003, []),
];
const RAIL_SHOWN = ['Healer Doctor', 'Clinic Without AniList', 'Second Doctor', 'No Reason Given'];
/** "Time Manipulation": Hand Jumper (no AniList id, an English original) among them. */
const CHIP_RAIL = [
    item(21, 'Time Loop Doctor', 1004, ['Time Manipulation']),
    item(128, 'Hand Jumper', null, ['Time Manipulation'], ['tags'], {
        type: 'oel',
        url: 'https://mangabaka.org/oel/128/Hand-Jumper',
    }),
];

const answer = (items, chip = null) => ({
    v: 1,
    seed: { baka: 1, title: "Doctor's Rebirth", type: 'manhwa', anilist: SEED_ID, mal: null },
    chips: [
        { id: CHIP_ID, name: 'Time Manipulation' },
        { id: 12, name: 'Doctors' },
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

const createService = () => {
    const state = { down: false, calls: [] };
    const answerFor = (url) => {
        state.calls.push(url.pathname + url.search);
        if (state.down) {
            return { status: 503, body: { error: 'lookup_unavailable' } };
        }
        if (url.pathname === `/similar/v1/by-anilist/${SEED_ID}`) {
            const chip = url.searchParams.get('chip');
            return chip === String(CHIP_ID)
                ? { status: 200, body: answer(CHIP_RAIL, CHIP_ID) }
                : { status: 200, body: answer(RAIL) };
        }
        return { status: 404, body: { error: 'no_match' } };
    };
    return { state, answerFor };
};

const aniListMedia = (id, title) => ({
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
    chapters: 100,
    isAdult: false,
    startDate: { year: 2020, month: 1, day: 1 },
    tags: [
        {
            name: 'Medicine',
            rank: 90,
            category: 'Theme',
            isMediaSpoiler: false,
            isGeneralSpoiler: false,
            isAdult: false,
        },
    ],
    genres: [],
});
const TITLE_BY_ID = Object.fromEntries(
    [...RAIL, ...CHIP_RAIL].filter(({ anilist }) => anilist).map(({ anilist, title }) => [anilist, title]),
);

const seedTags = ['Medicine', 'Doctors', 'Reincarnation', 'Healers', 'Hospital'].map((name, index) => ({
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
        calls.push({ operation, variables, query });
        switch (operation) {
            case 'TsujiBakaDetails':
                return {
                    Page: {
                        media: (variables.ids ?? [])
                            .filter((id) => TITLE_BY_ID[id])
                            .map((id) => aniListMedia(id, TITLE_BY_ID[id])),
                    },
                };
            case 'TsujiSimilarSeed':
                return {
                    Media: {
                        id: SEED_ID,
                        idMal: null,
                        title: { userPreferred: "Doctor's Rebirth", english: "Doctor's Rebirth", romaji: null },
                        synonyms: [],
                        tags: seedTags,
                        recommendations: { nodes: [] },
                    },
                };
            case 'TsujiSimilarHydrate': {
                // Each tag page answers its own titles (only one would carry all four tags at once).
                const pages = Object.fromEntries(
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
                return pages;
            }
            case 'TsujiMyList':
                return { MediaListCollection: { lists: [] } };
            default:
                return {};
        }
    };
    return { calls, answerFor };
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

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const label = (text) => `[${browserName}] ${text}`;
    const service = createService();
    const aniList = createAniList();
    const manga = {
        id: MANGA_ID,
        title: "Doctor's Rebirth",
        sourceId: '1',
        inLibrary: true,
        genre: ['Manhwa'],
        source: { id: '1', name: 'Local source', displayName: 'Local source' },
    };
    const titleSeed = {
        id: TITLE_SEED_ID,
        title: TITLE_SEED,
        sourceId: '1',
        inLibrary: false,
        genre: ['Action', 'Manhwa'],
        source: { id: '1', name: 'Local source', displayName: 'Local source' },
        meta: [],
        trackRecords: { totalCount: 0, nodes: [] },
    };
    const libraryById = {
        id: 60,
        title: 'Some Other Name',
        unreadCount: 3,
        chapters: { totalCount: 3 },
        trackRecords: { nodes: [{ id: 1, trackerId: 2, remoteId: String(LIBRARY_AL_ID) }] },
        meta: [],
    };
    const libraryByTitle = {
        id: 61,
        title: LIBRARY_TITLE,
        unreadCount: 3,
        chapters: { totalCount: 3 },
        trackRecords: { nodes: [] },
        meta: [],
    };
    const server = createMockSuwayomi({
        manga,
        chapters: [],
        pageCount: 0,
        extraMangas: [{ manga: titleSeed, chapters: [], pageCount: 0 }],
        handlers: {
            'Query.mangas': () => ({
                nodes: [manga, libraryById, libraryByTitle],
                totalCount: 3,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
            }),
        },
    });
    server.mangaMeta.set('tsuji_anilistId', String(SEED_ID));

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
            const result = await server.handle(request.postDataJSON());
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
        }
        if (url.pathname.startsWith('/api/')) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill(serveFile(url.pathname));
    });
    await context.routeWebSocket(/.*/, () => {});

    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${ORIGIN}/manga/${MANGA_ID}`);

    const section = page.locator('section[data-similar-source="service"]');
    const row = page.getByRole('group', { name: 'Similar titles' });
    const titles = () =>
        row
            .locator('button[aria-label]:not([aria-label="More actions"])')
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
    await row.waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const shown = await titles();
    check(
        label("the service's cards in its order; library titles hidden (by AniList id and by title)"),
        JSON.stringify(shown) === JSON.stringify(RAIL_SHOWN),
        shown,
    );
    const firstCard = row.locator('button[aria-label="Healer Doctor"]').locator('xpath=..');
    const firstReason = await firstCard
        .locator('[data-reason]')
        .innerText()
        .catch(() => '');
    const noReason = await row
        .locator('button[aria-label="No Reason Given"]')
        .locator('xpath=..')
        .locator('[data-reason]')
        .count();
    check(
        label('reason line: "Doctors · Surgery" with a readers mark on the first card; nothing for an empty why'),
        /Doctors · Surgery/.test(firstReason) && /readers/.test(firstReason) && noReason === 0,
        { firstReason, noReason },
    );
    const credit = section.getByRole('link', { name: 'Data: MangaBaka' });
    check(
        label('"Data: MangaBaka" in the Similar header, to mangabaka.org'),
        (await credit.isVisible().catch(() => false)) &&
            (await credit.getAttribute('href')) === 'https://mangabaka.org',
        await credit.getAttribute('href').catch(() => null),
    );
    const recommendationCalls = () =>
        aniList.calls.filter(({ operation }) => operation === 'TsujiSimilarSeed' || operation === 'TsujiSimilarHydrate')
            .length;
    check(
        label('one service call for the rail, no AniList recommendation calls'),
        service.state.calls.length === 1 &&
            service.state.calls[0] === `/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0` &&
            recommendationCalls() === 0,
        { calls: service.state.calls, operations: aniList.calls.map(({ operation }) => operation) },
    );

    // A theme chip: that theme's cards, Hand Jumper (no AniList id) among them, and it opens.
    const chip = page.getByRole('group', { name: 'Themes' }).getByRole('button', { name: 'Time Manipulation' });
    await chip.click();
    await row
        .locator('button[aria-label="Hand Jumper"]')
        .waitFor({ timeout: 10_000 })
        .catch(() => {});
    const chipShown = await titles();
    check(
        label("chip: one more call (chip=311), the theme's cards with Hand Jumper, the chip active"),
        service.state.calls.length === 2 &&
            service.state.calls[1] === `/similar/v1/by-anilist/${SEED_ID}?n=60&offset=0&chip=${CHIP_ID}` &&
            JSON.stringify(chipShown) === JSON.stringify(['Time Loop Doctor', 'Hand Jumper']) &&
            (await chip.getAttribute('aria-pressed')) === 'true',
        { calls: service.state.calls, chipShown },
    );
    await row.locator('button[aria-label="Hand Jumper"]').click({ button: 'right' });
    const mangaBakaLink = page.getByRole('dialog').getByRole('link', { name: 'Open on MangaBaka' });
    await mangaBakaLink.waitFor({ timeout: 5000 }).catch(() => {});
    check(
        label('Hand Jumper opens: its preview links its MangaBaka page'),
        (await mangaBakaLink.getAttribute('href').catch(() => null)) === 'https://mangabaka.org/oel/128/Hand-Jumper',
        await mangaBakaLink.getAttribute('href').catch(() => null),
    );
    await page.keyboard.press('Escape');
    await chip.click();
    await page.waitForTimeout(800);
    check(
        label('chip again: back to the whole rail, from the cache (no call)'),
        JSON.stringify(await titles()) === JSON.stringify(RAIL_SHOWN) && service.state.calls.length === 2,
        { calls: service.state.calls },
    );

    // A series without an AniList id asks by title, with its type.
    await page.goto(`${ORIGIN}/manga/${TITLE_SEED_ID}`);
    await page.waitForTimeout(2500);
    check(
        label('no AniList id: by title, with the type from the genres'),
        service.state.calls.includes('/similar/v1/by-title?q=Title+Only+Seed&type=manhwa&n=60&offset=0'),
        service.state.calls,
    );

    // The service down: the old pipeline, silently, with one recall page per seed tag.
    service.state.down = true;
    const fresh = await context.newPage();
    fresh.on('pageerror', (error) => pageErrors.push(error.message));
    await fresh.goto(`${ORIGIN}/manga/${MANGA_ID}`);
    const legacy = fresh.locator('section[aria-label="Similar"]:not([data-similar-source])');
    await legacy.waitFor({ timeout: 20_000 }).catch(() => {});
    await fresh
        .getByRole('group', { name: 'Similar titles' })
        .waitFor({ timeout: 20_000 })
        .catch(() => {});
    const hydrate = aniList.calls.find(({ operation }) => operation === 'TsujiSimilarHydrate');
    const legacyCards = await fresh
        .getByRole('group', { name: 'Similar titles' })
        .locator('button[aria-label^="Recall "]')
        .count();
    const legacyText = await legacy.innerText().catch(() => '');
    check(
        label('service 503: the old pipeline, no error shown; recall asks one page per tag (4), 15+ tag candidates'),
        (await legacy.count()) === 1 &&
            !/Couldn't load/.test(legacyText) &&
            !!hydrate &&
            (hydrate.query.match(/t\d: Page/g) ?? []).length === 4 &&
            !hydrate.query.includes('tag_in') &&
            legacyCards >= 15,
        { legacyCards, variables: hydrate?.variables },
    );
    check(
        label('"Data: MangaBaka" on the old pipeline\'s Similar too'),
        await legacy
            .getByRole('link', { name: 'Data: MangaBaka' })
            .isVisible()
            .catch(() => false),
        {},
    );

    // To About through the menu, as a reader gets there: a cold load of /about can race upstream's DebugInformation,
    // which reads `downloadStatus.queue.length` before download status has loaded (CI's Firefox crashed on it).
    await fresh.getByRole('link', { name: 'About' }).first().click();
    await fresh.waitForURL('**/about', { timeout: 10_000 }).catch(() => {});
    // The credit is a link under Links; wait for it (About loads its server info first), and say what showed if not.
    const aboutLink = fresh.getByRole('link', { name: /Data: MangaBaka/ });
    await aboutLink.waitFor({ timeout: 20_000 }).catch(() => {});
    const aboutText = await aboutLink.innerText().catch(() => '');
    check(
        label('About: "Data: MangaBaka" and the full attribution line'),
        /Data: MangaBaka/.test(aboutText) && aboutText.includes('CC BY-NC-SA 4.0'),
        aboutText ||
            (await fresh
                .locator('body')
                .innerText()
                .then((text) => text.slice(0, 600))
                .catch(() => '')),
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
