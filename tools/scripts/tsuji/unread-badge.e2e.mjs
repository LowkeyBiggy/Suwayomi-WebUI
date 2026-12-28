/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Browser test of the library card's unread badge (unread badge twins brief) on the production build: a title whose
// chapters are listed in two scans shows chapters left, not chapter rows. Shaped like After Rebirth: Upgrading
// Through Consumption (/manga/9327, 12-04): 531 rows over 286 chapter numbers, read to ch 164, the server's
// unreadCount 203, manga meta tsuji_unread {"n":122,"rows":203}. The card showed 203 next to 164/286; it shows 122.
// The number comes from the library query's own meta: nothing extra is asked for.
//
// Usage: pnpm build && node tools/scripts/tsuji/unread-badge.e2e.mjs   (E2E_BROWSERS=chrome,firefox for both)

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

const TWINS_ID = 9327;
/** No twins: no meta key, the server's count as before. */
const PLAIN_ID = 20;
/** The key with rows 0: the server's count. */
const EMPTY_ID = 30;
/** Counted at 40 rows over 20 numbers, 3 rows left since: 2. */
const STALE_ID = 40;
/** One row left of a title counted at 30 rows over 10 numbers: 1, never 0. */
const LAST_ID = 50;

const chapter = (mangaId, id, sourceOrder, chapterNumber, scanlator, isRead) => ({
    id,
    mangaId,
    name: `Chapter ${chapterNumber}`,
    chapterNumber,
    sourceOrder,
    scanlator,
    isRead,
    isBookmarked: false,
    isDownloaded: false,
    lastPageRead: 0,
    pageCount: 10,
    uploadDate: '0',
    fetchedAt: '0',
    lastReadAt: '0',
    url: '',
});

/** The rows around the reading position are enough: the counts on the card come from the manga's own fields. */
const chaptersOf = (mangaId) => [
    chapter(mangaId, mangaId * 10 + 4, 4, 165, 'unofficial', false),
    chapter(mangaId, mangaId * 10 + 3, 3, 165, 'Official', false),
    chapter(mangaId, mangaId * 10 + 2, 2, 164, 'unofficial', true),
    chapter(mangaId, mangaId * 10 + 1, 1, 164, 'Official', true),
];

const libraryManga = (id, title, { unreadCount, totalCount, unread }) => {
    const chapters = chaptersOf(id);
    return {
        manga: {
            id,
            title,
            sourceId: '1',
            inLibrary: true,
            genre: [],
            unreadCount,
            downloadCount: 0,
            source: { id: '1', name: 'Local source', displayName: 'Local source' },
            chapters: { totalCount },
            trackRecords: { totalCount: 0, nodes: [] },
            firstUnreadChapter: { ...chapters[1] },
            latestReadChapter: { ...chapters[3] },
            highestNumberedChapter: { id: id * 10 + 9, chapterNumber: 286 },
            ...(unread === undefined
                ? {}
                : { meta: [{ key: 'tsuji_unread', value: unread, mangaId: id, __typename: 'MangaMetaType' }] }),
        },
        chapters,
        pageCount: 10,
    };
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

/** The card's badges, left to right: unread, then series progress ("164/286"). */
const readBadges = (page, mangaId) =>
    page.evaluate((id) => {
        const card = document.querySelector(`a[href="/manga/${id}"]`);
        const texts = [...(card?.querySelectorAll('p') ?? [])].map((node) => node.textContent ?? '');
        return texts.filter((text) => /^\d+(\/\d+)?$/.test(text));
    }, mangaId);

const runBrowser = async (browserName) => {
    const browser = await launchers[browserName]();
    const label = (text) => `[${browserName}] ${text}`;
    const twins = libraryManga(TWINS_ID, 'After Rebirth: Upgrading Through Consumption', {
        unreadCount: 203,
        totalCount: 531,
        unread: JSON.stringify({ n: 122, rows: 203 }),
    });
    // The main manga's meta is the mock's own map (set below), so it is the title without the key.
    const plain = libraryManga(PLAIN_ID, 'Plain Series', { unreadCount: 7, totalCount: 286 });
    const empty = libraryManga(EMPTY_ID, 'Empty Count Series', {
        unreadCount: 5,
        totalCount: 286,
        unread: JSON.stringify({ n: 0, rows: 0 }),
    });
    const stale = libraryManga(STALE_ID, 'Stale Count Series', {
        unreadCount: 3,
        totalCount: 400,
        unread: JSON.stringify({ n: 20, rows: 40 }),
    });
    const last = libraryManga(LAST_ID, 'Last Chapter Series', {
        unreadCount: 1,
        totalCount: 400,
        unread: JSON.stringify({ n: 10, rows: 30 }),
    });
    const library = [twins, plain, empty, stale, last].map((entry) => entry.manga);
    const listOf = () => ({
        nodes: library,
        totalCount: library.length,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
    });
    const category = () => ({ id: 0, name: 'Default', order: 0, default: true, meta: [], mangas: listOf() });
    const server = createMockSuwayomi({
        ...plain,
        extraMangas: [twins, empty, stale, last],
        globalMeta: { webUI_showUnreadBadge: 'true' },
        handlers: {
            'Query.categories': () => ({
                nodes: [category()],
                totalCount: 1,
                pageInfo: { hasNextPage: false, hasPreviousPage: false },
            }),
            'Query.category': category,
            'Query.mangas': listOf,
        },
    });

    const operations = [];
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== ORIGIN) {
            return route.abort();
        }
        if (url.pathname.startsWith('/api/graphql')) {
            const body = request.postDataJSON();
            operations.push(body.operationName);
            const result = await server.handle(body);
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
    const openLibrary = async () => {
        operations.length = 0;
        await page.goto(`${ORIGIN}/library`);
        await page
            .locator(`a[href="/manga/${LAST_ID}"]`)
            .first()
            .waitFor({ timeout: 20_000 })
            .catch(() => {});
        await page.waitForTimeout(1000);
    };

    await openLibrary();
    const twinsBadges = await readBadges(page, TWINS_ID);
    const twinsTitle = await page
        .locator(`a[href="/manga/${TWINS_ID}"] .tsuji-unread-badge`)
        .getAttribute('title', { timeout: 2000 })
        .catch(() => null);
    check(
        label('two scans: the badge shows 122 chapters left next to 164/286, not the 203 rows'),
        twinsBadges.join(' ') === '122 164/286',
        twinsBadges,
    );
    check(label('its tooltip gives both numbers'), twinsTitle === '122 chapters (203 with both scans)', twinsTitle);
    const plainBadges = await readBadges(page, PLAIN_ID);
    const emptyBadges = await readBadges(page, EMPTY_ID);
    check(
        label("no twins, or the key with rows 0: the server's count, as before"),
        plainBadges[0] === '7' &&
            emptyBadges[0] === '5' &&
            (await page.locator(`a[href="/manga/${PLAIN_ID}"] .tsuji-unread-badge`).count()) === 0 &&
            (await page.locator(`a[href="/manga/${EMPTY_ID}"] .tsuji-unread-badge`).count()) === 0,
        { plainBadges, emptyBadges },
    );
    const staleBadges = await readBadges(page, STALE_ID);
    const lastBadges = await readBadges(page, LAST_ID);
    check(
        label('between two counts the badge follows the server (3 of 40 rows over 20 numbers: 2); 1 row left: 1'),
        staleBadges[0] === '2' && lastBadges[0] === '1',
        { staleBadges, lastBadges },
    );
    // The bell asks for its own chapters on every page: not the card's.
    const extraOperations = operations.filter(
        (name) => /CHAPTER|MANGA_META|GET_MANGA_/.test(name ?? '') && !name.startsWith('TSUJI_BELL'),
    );
    check(
        label('library load: the number comes with the library query, no chapter list and no meta query'),
        extraOperations.length === 0,
        operations,
    );

    // Ch 165 read in both copies: the server's count drops by 2 rows, the badge by 1 chapter (the meta is unchanged
    // until the job's next run).
    twins.manga.unreadCount = 201;
    await openLibrary();
    const afterRead = await readBadges(page, TWINS_ID);
    const afterReadTitle = await page
        .locator(`a[href="/manga/${TWINS_ID}"] .tsuji-unread-badge`)
        .getAttribute('title', { timeout: 2000 })
        .catch(() => null);
    check(
        label('ch 165 read in both copies and reloaded: 121'),
        afterRead[0] === '121' && afterReadTitle === '121 chapters (201 with both scans)',
        { afterRead, afterReadTitle },
    );

    // List layout: the same badge.
    server.meta.set('webUI_gridLayout', '2');
    await openLibrary();
    const listBadges = await readBadges(page, TWINS_ID);
    const listPlainBadges = await readBadges(page, PLAIN_ID);
    check(
        label('list layout: the same numbers'),
        listBadges.join(' ') === '121 164/286' && listPlainBadges[0] === '7',
        { listBadges, listPlainBadges },
    );

    // The unread badge switched off (Library options): neither badge.
    server.meta.set('webUI_showUnreadBadge', 'false');
    await openLibrary();
    const hiddenBadges = await readBadges(page, TWINS_ID);
    const hiddenPlainBadges = await readBadges(page, PLAIN_ID);
    check(
        label('unread badges off: none on either title, the progress badge stays'),
        hiddenBadges.join(' ') === '164/286' && hiddenPlainBadges.join(' ') === '164/286',
        { hiddenBadges, hiddenPlainBadges },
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
