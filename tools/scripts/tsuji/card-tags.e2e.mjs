/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of the preview's tag list on the production build (mocked Suwayomi and AniList, a fake Similar service
// and a fake MangaBaka shaped like its answers of 2026-12-31): right-click on a card shows what the story is about,
// strongest tag first, without format tags, spoilers behind a click; the card's AniList tags when MangaBaka doesn't
// know it; a tag opens Discover on it, and from a Discover card joins the picks. For You's part: for-you.e2e.mjs.
//
// Usage: pnpm build && node tools/scripts/tsuji/card-tags.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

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

const BAKA_HOST = 'api.mangabaka.org';
const MANGA_ID = 9569;
const SEED_ID = 129_579;
/** Known to AniList, but not to MangaBaka. */
const ANILIST_ONLY_ID = 1001;

const tag = (id, name, path, weight, count, extra = {}) => ({
    id,
    name,
    name_path: path,
    parent_id: null,
    series_count: count,
    weight,
    is_spoiler: false,
    is_genre: false,
    content_rating: 'safe',
    ...extra,
});
/** Hand Jumper's list, out of order, with enough passing tags to be cut at 40. */
const HAND_JUMPER_TAGS = [
    ...Array.from({ length: 38 }, (_, index) =>
        tag(900 + index, `Passing ${index}`, `Themes > Passing ${index}`, 'incidental', 100 + index),
    ),
    tag(1, 'Full Color', 'Work Info > Format > Full Color', 'core', 90_000),
    tag(2, 'Longstrip', 'Work Info > Format > Longstrip', 'core', 80_000),
    tag(3, 'Based on a Web Novel', 'Derivative Work > Based on a Web Novel', 'core', 9000),
    tag(4, 'Dystopian', 'Settings > Dystopian', 'unweighted', 1500),
    tag(5, 'Super Powers', 'Themes > Super Powers', 'core', 12_000),
    tag(6, 'Time Rewind', 'Themes > Time Manipulation > Time Rewind', 'core', 700),
    tag(7, 'Time Manipulation', 'Themes > Time Manipulation', 'core', 3000),
    tag(8, 'Female Lead', 'Characters > Female Lead', 'defining', 40_000),
    tag(9, 'Blood as a Weapon', 'Themes > Blood as a Weapon', 'defining', 60, { is_spoiler: true }),
    tag(10, 'Nudity', 'Content > Nudity', 'defining', 3000, { content_rating: 'erotica' }),
];
const LEADING = ['Time Rewind', 'Time Manipulation', 'Super Powers', 'Female Lead', 'Dystopian', 'Passing 0'];
const HIDDEN = ['Full Color', 'Longstrip', 'Based on a Web Novel', 'Nudity', 'Blood as a Weapon'];

const bakaSeries = (id, title, tags) => ({
    id,
    title,
    titles: [{ language: 'en', title, is_primary: true, traits: ['official'] }],
    type: 'manhwa',
    status: 'releasing',
    rating: 80,
    popularity: { global: { current: id } },
    total_chapters: '100',
    content_rating: 'safe',
    year: 2020,
    source: { anilist: { id: null }, my_anime_list: { id: null } },
    tags_v2: tags,
});
const FOUND_ID = 4000;
const FOUND_TAGS = [tag(20, 'Military', 'Themes > Military', 'core', 5000)];

const createBaka = () => {
    const calls = [];
    const answerFor = (url) => {
        calls.push(url.pathname + url.search);
        if (url.pathname === '/v1/series/128') {
            return { status: 200, body: { data: bakaSeries(128, 'Hand Jumper', HAND_JUMPER_TAGS) } };
        }
        if (url.pathname === `/v1/series/${FOUND_ID}`) {
            return { status: 200, body: { data: bakaSeries(FOUND_ID, 'Power Story', FOUND_TAGS) } };
        }
        if (url.pathname === '/v1/series/search') {
            const data = [bakaSeries(FOUND_ID, 'Power Story', FOUND_TAGS)];
            return { status: 200, body: { data, pagination: { count: 1, next: null } } };
        }
        return { status: 404, body: { message: 'Not found' } };
    };
    return { calls, answerFor };
};

const item = (baka, title, anilist, why) => ({
    baka,
    title,
    type: 'manhwa',
    year: 2020,
    rating: 80,
    ratings: 100,
    content_rating: 'safe',
    anilist,
    mal: null,
    ids: anilist ? { anilist } : {},
    why,
    via: ['tags'],
    score: 1 / baka,
    url: `https://mangabaka.org/manhwa/${baka}/x`,
    cover: null,
    desc: `About ${title}.`,
});
const SIMILAR = {
    v: 1,
    seed: { baka: 1, title: "Doctor's Rebirth", type: 'manhwa', anilist: SEED_ID, mal: null },
    chips: [{ id: 7, name: 'Time Manipulation' }],
    hooks: [],
    chip: null,
    items: [item(128, 'Hand Jumper', null, ['Super Powers']), item(11, 'Healer Doctor', ANILIST_ONLY_ID, [])],
    partial: false,
    notes: [],
    ms: 79,
    attribution: 'Titles, tags and covers: MangaBaka (mangabaka.org), CC BY-NC-SA 4.0.',
    attribution_url: 'https://mangabaka.org',
};

const aniListTag = (name, rank, extra = {}) => ({
    name,
    rank,
    category: 'Theme',
    isMediaSpoiler: false,
    isGeneralSpoiler: false,
    isAdult: false,
    ...extra,
});
const answerAniList = ({ query, variables = {} }) => {
    if (query.includes('TsujiBakaDetails')) {
        const media = (variables.ids ?? []).map((id) => ({
            id,
            idMal: null,
            siteUrl: `https://anilist.co/manga/${id}`,
            title: { userPreferred: 'Healer Doctor', english: 'Healer Doctor', romaji: null },
            coverImage: { large: null },
            description: 'About a doctor.',
            averageScore: 70,
            meanScore: null,
            popularity: 5000,
            favourites: 0,
            countryOfOrigin: 'KR',
            format: 'MANGA',
            status: 'FINISHED',
            chapters: 100,
            isAdult: false,
            startDate: { year: 2020, month: 1, day: 1 },
            tags: [aniListTag('Medicine', 90), aniListTag('Full Color', 95, { category: 'Technical' })],
            genres: [],
        }));
        return { Page: { media } };
    }
    if (query.includes('TsujiMyList')) {
        return { MediaListCollection: { lists: [] } };
    }
    return query.includes('TsujiDiscoverPage') ? { Page: { pageInfo: { hasNextPage: false }, media: [] } } : {};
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
    const baka = createBaka();
    const manga = {
        id: MANGA_ID,
        title: "Doctor's Rebirth",
        sourceId: '1',
        inLibrary: true,
        genre: ['Manhwa'],
        source: { id: '1', name: 'Local source', displayName: 'Local source' },
    };
    const server = createMockSuwayomi({ manga, chapters: [], pageCount: 0 });
    server.mangaMeta.set('tsuji_anilistId', String(SEED_ID));

    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const json = ({ status, body }) =>
            route.fulfill({
                status,
                headers: { ...CORS, 'content-type': 'application/json' },
                body: JSON.stringify(body),
            });
        if (url.host === 'graphql.anilist.co') {
            return request.method() === 'OPTIONS'
                ? route.fulfill({ status: 204, headers: CORS })
                : json({ status: 200, body: { data: answerAniList(request.postDataJSON()) } });
        }
        if (url.host === BAKA_HOST) {
            return json(baka.answerFor(url));
        }
        if (url.origin === RELAY) {
            return json(
                url.pathname === `/similar/v1/by-anilist/${SEED_ID}`
                    ? { status: 200, body: SIMILAR }
                    : { status: 404, body: {} },
            );
        }
        if (url.origin !== ORIGIN) {
            return route.abort();
        }
        if (url.pathname.startsWith('/api/graphql')) {
            return json({ status: 200, body: await server.handle(request.postDataJSON()) });
        }
        if (url.pathname.startsWith('/api/')) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill(serveFile(url.pathname));
    });
    await context.routeWebSocket(/.*/, () => {});

    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const dialog = page.getByRole('dialog');
    const tagGroup = dialog.getByRole('group', { name: 'Tags' });
    const openPreview = async (title) => {
        await page.locator(`button[aria-label="${title}"]`).first().click({ button: 'right' });
        await tagGroup.waitFor().catch(() => {});
    };
    const closePreview = async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
    };
    const chips = () => tagGroup.locator('.MuiChip-root').allInnerTexts();
    const highlighted = () => tagGroup.locator('.MuiChip-colorPrimary').allInnerTexts();
    const credit = dialog.getByRole('link', { name: 'Data: MangaBaka' });

    await page.goto(`${ORIGIN}/manga/${MANGA_ID}`);
    await page.locator('button[aria-label="Hand Jumper"]').waitFor({ timeout: 20_000 });
    await openPreview('Hand Jumper');
    const cut = await chips();
    check(
        label('Hand Jumper: 40 tags, strongest and rarest first; no format, adult or spoiler tags'),
        cut.length === 40 &&
            JSON.stringify(cut.slice(0, LEADING.length)) === JSON.stringify(LEADING) &&
            !HIDDEN.some((name) => cut.includes(name)),
        cut.slice(0, 8),
    );
    check(
        label("the list's theme and the card's reason stand out; MangaBaka is credited"),
        JSON.stringify(await highlighted()) === JSON.stringify(['Time Manipulation', 'Super Powers']) &&
            (await credit.isVisible()),
        await highlighted(),
    );
    await tagGroup
        .getByRole('button', { name: 'Show all 43' })
        .click()
        .catch(() => {});
    const all = await chips();
    await tagGroup
        .getByRole('button', { name: 'Show 1 spoiler tag' })
        .click()
        .catch(() => {});
    const withSpoilers = await chips();
    check(
        label('"Show all 43" shows the rest, "Show 1 spoiler tag" the spoiler at the end'),
        all.length === 43 && withSpoilers.length === 44 && withSpoilers.at(-1) === 'Blood as a Weapon',
        { all: all.length, last: withSpoilers.at(-1) },
    );
    await closePreview();

    await openPreview('Healer Doctor');
    check(
        label("unknown to MangaBaka: the card's AniList tags, without the credit"),
        baka.calls.includes(`/v1/source/anilist/${ANILIST_ONLY_ID}`) &&
            JSON.stringify(await chips()) === JSON.stringify(['Medicine']) &&
            (await credit.count()) === 0,
        await chips(),
    );
    await closePreview();

    await openPreview('Hand Jumper');
    check(
        label('opened again: cut and without the spoiler again, from the cache'),
        (await chips()).length === 40 && baka.calls.filter((call) => call === '/v1/series/128').length === 1,
        baka.calls,
    );
    const lastSearch = () => {
        const call = baka.calls.findLast((path) => path.startsWith('/v1/series/search'));
        return call ? new URL(call, ORIGIN).searchParams.getAll('tag') : null;
    };
    await tagGroup
        .getByRole('button', { name: 'Time Rewind' })
        .click()
        .catch(() => {});
    await page
        .locator('button[aria-label="Power Story"]')
        .waitFor()
        .catch(() => {});
    check(
        label('a tag opens Discover on that tag alone'),
        new URL(page.url()).pathname === '/discover' &&
            JSON.stringify(lastSearch()) === JSON.stringify(['6']) &&
            (await page.locator('.MuiChip-root', { hasText: /^Time Rewind$/ }).count()) > 0,
        { url: page.url(), search: lastSearch() },
    );

    await openPreview('Power Story').catch(() => {});
    await tagGroup
        .getByRole('button', { name: 'Military' })
        .click()
        .catch(() => {});
    for (let waited = 0; waited < 5000 && lastSearch()?.length !== 2; waited += 100) {
        // oxlint-disable-next-line no-await-in-loop
        await page.waitForTimeout(100);
    }
    await dialog.waitFor({ state: 'hidden' }).catch(() => {});
    check(
        label('from a Discover card the tag joins the picks'),
        JSON.stringify(lastSearch()) === JSON.stringify(['6', '20']) && (await dialog.count()) === 0,
        lastSearch(),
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
