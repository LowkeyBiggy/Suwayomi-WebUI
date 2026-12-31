# Tsuji fork of Suwayomi-WebUI: handoff

Everything a new session needs to continue this fork. The fork adds a small set of reading features (a web port of
the owner's Makimono Android fork) to Suwayomi-WebUI and is served by the owner's Suwayomi-Server as the **Custom**
WebUI flavor. Current plan and last execution report: [PLAN.md](PLAN.md).

## State (2026-12-30)

| Branch             | Commit             | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `custom`           | `bc44597b` (r3487) | Briefs #1-#21, MTL read-ahead, reader resume, translated drop notes, Comick unlinked entries, drop rate v6, library Play resume, Similar v2 (the Similar service first, reason lines, theme chips, refill after filters, English original type). Similar v2 shipped 2026-12-27, live check passed but for one ranking miss (open item 9). Unread badge twins shipped 2026-12-28 (r3477). For You: the English original fix and the "English originals" row shipped 2026-12-28 (r3480), the row's fixes after the phone check the same day (r3483). Similar with several themes and a list that keeps loading shipped 2026-12-30 (r3487). |
| `chore/docs-r3487` | this               | Docs only: r3487 shipped. Rides along with the next ship: branch the next feature off it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `master`           | upstream           | Untouched mirror of Suwayomi/Suwayomi-WebUI. Never push to it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Server: Suwayomi-Server **v2.4.2366** (upgraded 2026-10-19 from v2.3.2243; r3401 verified on it 2026-10-20), flavor
Custom. MangaFire is gone (library on Atsumaru, Comix, ...); 32 raw sources (KR/JP/CN) installed, linked and
machine-translated by server-side jobs (rawfinder, mtl-engine on VM110; brief #6 v2). Phone passes and phone UX are
optional: the owner reads on the desktop / projector only.
Remotes: `origin` = Tsuji-Hub/Suwayomi-WebUI (public fork; GitHub now redirects it to LowkeyBiggy/Suwayomi-WebUI,
see Traps), `upstream` = Suwayomi/Suwayomi-WebUI. GitHub's default branch is `custom` (since 2026-12-27), so a
fresh clone starts on it; on the repo's home page never use Sync fork, Discard commits or Contribute: they act on
`custom` against upstream's master.

## In progress: stalled titles filter (branch `feat/stalled-filter`, off `chore/docs-r3487`)

PLAN.md, "Stalled titles". "No new chapter in: Off / 3+ months / 6+ months" under Status on Discover, Similar and in the
library's filters: the picked statuses **or** ongoing titles gone quiet that long. Waits for a live check and "ship".

- Code: `recs/stalled.ts` and `recs/filters.ts` (the rule), `recs/useChapterDates.ts` and `loadChapterDate`
  (`comick/ComickService.ts`: 12 Comick list calls a day, then lookups by title), `library/` (the library's rule).
- Tests: `filters.test.ts`, `libraryStalled.test.ts`, `stalled-filter.e2e.mjs`.
- Not checked: the real relay with 300-row Comick answers (about 1 MB each before compression).

## Shipped: Similar with several themes and no end (r3487)

PLAN.md, "Similar: several themes at once and a list that keeps going" (build items, contract, acceptance list).
The owner's decisions (2026-12-29): no cap on the list, any number of theme chips. The Similar service gained paging
(`offset`, `total`, `next_offset`) and several themes (`chips=`, `selected`, `matched`) on 2026-12-29 (Cowork's side).

- Code: `similar/v2/similarPaging.ts` (pure: lists, when to load, groups), `useSimilarService.ts` (a list per set of
  themes), `SimilarCardList.tsx` (row or grid, the end of the list, "Keep looking"), `useServiceCards.ts` (details
  kept across pages), `SimilarV2Section.tsx` (chips, the hidden line, the sort note).
- An answer without `total` is the old service: Similar then works as on r3483 (one chip, one call, 24 or 48 cards).
- The relay takes about 120 calls a minute per client, then answers 503 with an HTML body: a failed page, the list stays.
- Tests: `similarV2.test.ts` and `similar-chips-scroll.e2e.mjs` (28 checks; 22 fail on the r3483 build).

Live (Cowork, r3487, 2026-12-30, the brief's items 1 to 8 and 10 pass): the first 24 cards as on r3483, then 153
cards over 5 pages with no repeat; Eternal Club and Hand Jumper with Time Manipulation share 2 of the first 12 service
cards; two and three themes with the right groups (three titles have all three); unpicking a theme takes 65 ms and
makes no call; "Keep looking" after the first page and 3 more; `tsuji_recFilters` and every other global setting
unchanged; 390 px width has no sideways overflow. **Not checked live:** a failed page against the real relay, the row
layout (the owner's saved layout is the grid), Firefox, a real phone browser.

Shipped on the owner's "ship" (2026-12-30): `custom` fast-forwarded to `bc44597b`. Pull request 6
closed as merged by the push. CI run 52803700820, which promotes prerelease `r3487-bc44597b` to Latest without a rebuild,
was still waiting for a GitHub runner 90 minutes later: check `releases/latest`, and if it still says r3483, re-run that
run or have the owner tick "Set as the latest release" on r3487 (a cloud session may not edit releases).

Seen on the live check, left as they are:

- On the owner's filters the three-theme list starts at "2 of 3 themes": they hide the three titles with all three.
- Under Top rated (the owner's sort) 20 of 22 cards changed place when the next page came in. Best match only adds at
  the end.
- At phone width the word COMMENTS runs past its button in Similar's header. Not from this change.

## Shipped: the row after the phone check (r3483)

PLAN.md, "Fix: English originals row after the phone check". Two rules
from the revised contract, as in Makimono (mihon pull request 4, `2e6094a`), and one number in the ranking:

- **Not really English**: a series is skipped when it is read (`parseEnglishSearch`) if MangaBaka's
  `original_language` is not `en`, a `titles[]` entry marked `native` has that language, and none marked `native` is
  English. The language alone is wrong for English webtoons (`ja` for The Primal Hunter).
- **One card per franchise** (`onePerFranchise`): after the hide rules, before the cut to 30, the best pick of each
  franchise stays. Franchise = the title up to its first ": " or spaced dash, lowercased; a lead under 4 characters
  is the whole title.
- **Genres at half weight** (`GENRES_WEIGHT` 0.5, was 1.0): the row leaned romance because having both top genres
  was worth as much as the strongest taste tag, so a card with no taste tag outranked one with a mid-weight tag.
  Replay at 50+ chapters: 17 of 30 cards on the genres alone before, 10 of 30 now (in come The Primal Hunter, Room
  of Swords, Forever After and four more with Isekai or Magic). The coordinator's pick of the recommended option;
  the owner then shipped the build that has it. One number, easy to turn back (move the cache version with it, the
  stored picks carry their score). Noted in the contract; Makimono needs the same number.

The picks cache is `foryou:english:v3` (v1 holds the skipped comics and full-weight scores): the first For You after the update asks
MangaBaka's 5 searches once more; the tag lookups are still stored. The WebUI never had a "via" line on these cards.

Verified on mocks: 496 unit tests (4 new), `for-you-english.e2e.mjs` (19 checks; 8 fail on the r3480 build). Replay
on live MangaBaka data (2026-12-28, the default list): the language rule skips 7 of 207 (Radiant, Hero With Another
Opinion, City Hall, Made of Stardust, Yukiko's Spinach, Star Wars: v. 2, The Cursed Princess Must Rewind the Clock);
with no chapter minimum Avatar and Korra go from 9 of 30 cards to 3 (Avatar, The Last Airbender, The Legend of
Korra); at 50+ the row is still 30 of 66 that can show.

Live (Cowork, r3483, 2026-12-28, 7 of 7): no Radiant, City Hall or Hero With Another Opinion in the row or in the 150
stored picks; one card each for Avatar, The Last Airbender and The Legend of Korra with no chapter minimum (eight
before); at the owner's 50 the row is full, cards 1 to 20 match on taste tags and 10 of 30 say only "Matches Fantasy,
Romance" (16 on r3480); the first visit after the update makes 5 searches and no tag lookup, a reload none; a plain
click on a card goes to an all-sources search, right-click opens the preview with "Open on MangaBaka"; the other
rows, Discover, Similar and the stored settings are as on r3480. **Not checked live:** a real source search from a
card, the preview's buttons, long-press on a touch screen, a real phone, Firefox.

Shipped on the owner's "ship" (2026-12-28): `custom` fast-forwarded to `3ab7db03`, CI promoted prerelease
`r3483-3ab7db03` to Latest without a rebuild. Pull request 5 closed as merged by the push.

Seen on the live check, left as they are:

- The Cursed Princess Must Rewind the Clock was a top-three card on r3480 and is gone: MangaBaka lists it as first
  published in Japanese with Japanese native titles, so the language rule skips it. If it is an English original,
  that is MangaBaka's data.
- Six cards at 50+ say only "Matches Isekai". With the 10 genre-only cards, 16 of 30 match on one tag or on the two
  genres alone.

## Shipped: For You's "English originals" row (r3480)

PLAN.md, "For You: English originals row". A row under Best matches with MangaBaka's English originals (`type=oel`;
AniList has none) for the taste: the 12 strongest taste tags and the top two liked genres are looked up by name, two
searches (any tag, both genres) are scored here, and the hide rules run when the row is drawn. Code:
`forYou/englishOriginals.ts` (pure), `EnglishOriginalsService.ts`, `useEnglishOriginals.ts`, the row in `ForYouTab`.
Same contract as Makimono's row (mihon pull request 4); where the WebUI differs is listed in PLAN.md. The taste list
query asks for `genres`, so the profile cache is `v4` and the week cache `v7`.

Live (Cowork, r3480, 2026-12-28, 13 of 13, the same script on r3477 and r3480): the row under Best matches with 30
cards and a "Matches ..." line each, still 30 at 50+ chapters; no row on Manhwa + Manhua; 0 library or list titles
against 294 library titles; nothing shared with "More Dungeon"; 14 tag lookups and 5 searches on a cold visit, one at
a time, none on a reload; the other rows as on r3477; 390 px width clean; no page errors. **Not checked live:**
clicking or marking a card in the row, Show adult titles off, MangaBaka down, the Monday rollover, a real phone,
Firefox.

Shipped on the owner's "ship" (2026-12-28) together with the fix below: `custom` fast-forwarded to `61d6cae8`, CI
promoted prerelease `r3480-61d6cae8` to Latest without a rebuild. Pull requests 3 and 4 closed as merged by the push.

The owner's saved Type filter is Manhwa + Manhua: the row stays hidden for him until English original is ticked too
(by design, as in Makimono). Found on Makimono's phone check after the ship and handled in the section above:
non-English titles under MangaBaka's `oel` type, one franchise crowding the row below a 50 chapter minimum, and the
row leaning romance (16 of the owner's 30 cards on the two genres alone).

## Shipped: For You and English original (r3480)

PLAN.md, "Fix: For You empty with only English original ticked". With only English original ticked in the shared
Type filter, For You was "Nothing left after filters.". Now Best matches, Top picks and the seed rows skip that type
(`withoutEnglishOriginal`, `recs/filters.ts`); "More <Family>" and the "English originals" row (both MangaBaka) keep
the whole filter; the Filters popover on For You says so under Type while the chip is ticked. Makimono has the same
fix (dev-8437). Went out as pull request 3 inside r3480 (above).

Live (Cowork, r3480, 2026-12-28): only English original ticked shows Best matches 30, Top picks 24 and English
originals 30 (r3477 showed "Nothing left after filters."); the line under Type comes and goes with the chip; Manhwa +
English original keeps the AniList rows Korean; Discover and Similar are identical to r3477.

## Shipped: unread badge twins (r3477)

Brief and acceptance list: PLAN.md, "Fix: unread badge counts both scans of a chapter". The card's unread badge
scales the server's row count by the manga meta `tsuji_unread` (`{"n","rows"}`, written by a server-side job of the
owner's). Code: `src/features/tsuji/unread/`.

Live (Cowork, r3477, 2026-12-28, 5 of 5): After Rebirth's card shows 122 while the server counts 203, tooltip "122
chapters (203 with both scans)"; 17 of 17 other titles with the key show the scaled number (one with its meta 3 rows
behind the server, so the ratio rule holds between the job's runs); 13 of 13 titles without the key are unchanged;
library load makes the same 15 GraphQL operations as on r3475; Continue targets and settings unchanged, no page
errors. **Not checked live:** marking a chapter read (122 to 121), list layout and the other category tabs, a title
with `rows` 0 or one row left, sorting and filtering by unread, the phone layout.

Shipped on the owner's "ship" (2026-12-28): `custom` fast-forwarded to `dfbd43b6`, CI promoted prerelease
`r3477-dfbd43b6` to Latest without a rebuild. Pull request 2 closed as merged by the push.

Not built: category or sidebar totals (they count titles), any change to sorting or filtering by unread (server
value, as the brief asks).

## Shipped: Similar v2 (r3475)

Brief and acceptance list: PLAN.md, "Similar v2". Similar asks the private Similar service on the relay
(`/similar/v1/`) first and falls back to the old pipeline silently. Code: `src/features/tsuji/similar/v2/`.

| Build item                                                                             | State |
| -------------------------------------------------------------------------------------- | ----- |
| 1. Service first (4 s timeout, silent fallback, session cache, no cache for `partial`) | Done  |
| 2. Cards in the service's order (AniList card path with id, MangaBaka card without)    | Done  |
| 3. Hide rule (by id, else by normalized title)                                         | Done  |
| 4. Reason line + "readers" mark                                                        | Done  |
| 5. Theme chips (`chip=`, 48 cards, rail-only loading)                                  | Done  |
| 9. r3473 live findings: id-save retry loop, refill after filters, English original     | Done  |
| 6. Fallback recall (one aliased page per tag) + `oel` in MangaBaka searches            | Done  |
| 7. "Data: MangaBaka" in Similar's header + attribution on About                        | Done  |
| 8. No new address (relay base reused)                                                  | Done  |

Verified: `pnpm test:tsuji` (466), all 18 e2e scripts in Chromium and Firefox on CI (`similar-v2.e2e.mjs` covers
acceptance 3, 5, 6, 7, 8, 9 against a fake service; `similar-v2-fixes.e2e.mjs` the three r3473 findings). Live (Cowork,
r3475, 2026-12-27, the owner's saved filters, Best match sort): the service takes `n=60` on by-anilist, by-title and
with `chip=`; rails fill to 24; no retry loop with the service up or stopped; English original brings Hand Jumper
back; the order follows the service's; /about loads cold. One miss: Shadow System (open item 9). **Not checked
live:** the rail in the owner's default sort (Top rated), a real id save for a title without an id, a library title
without an AniList id, the phone layout.

Shipped on the owner's "ship" (2026-12-27): `custom` fast-forwarded to `fbfe2c6a`, CI promoted prerelease
`r3475-fbfe2c6a` to Latest without a rebuild. Pull request 1 closed as merged by the push.

Open questions for the owner (current behaviour in brackets): clicking a card runs Find to read (the MangaBaka page is
in the preview); the card score is MangaBaka's rating (one scale for every card); by-title sends `type` only when the
series' genres say Manhwa / Webtoon / Manhua / OEL / Manga.

## Open items

1. **Reader resume: done** (r3389, verified live 2026-09-27: offset [5, 0.557], F5 and double F5 land within ~4 px
   on the same page, no pull-back, lastPageRead only rises). Webtoon / continuous vertical only. History: PLAN.md,
   "Fix: webtoon resume lands short". r3388/r3389 came from a second thread; this thread owns the fork.
2. **For You: done** (r3391, verified live 2026-09-28 against real AniList: 3 calls, all 200, the 4-seed batch
   without retry; 0 calls on reload; no started/completed/dropped titles in the top picks). PLAN.md, "Brief #3".
3. The server runs r3487 (briefs #4-#21, MTL read-ahead fix, translated drop notes, Comick unlinked entries, drop rate v6, library Play resume, Similar v2, unread badge twins, For You's English original fix and "English originals" row with its fixes, Similar with several themes and paging). Cowork's Discord chapter pings are off since the bell shipped. Older note: release `r3383-eb23a8e3` has a stale sha256 in its notes (its
   `.sha256` asset is right); the workflow no longer rebuilds an existing tag.
4. Brief #4: **duplicate chapters** shipped 2026-10-15 (r3392 on `custom`; PLAN.md, "Brief #4").
5. **Parked (owner: low priority):** paged reading modes follow the route state on F5 and have no in-page offset;
   the service-worker image cache below. **The SW item is still a blocker before any HTTPS / secure-context
   setup:** Firefox with a secure-context allowlist for the server registers the PWA service worker, and upstream's
   `image-cache-manga-thumbnails` CacheFirst route then fails library covers with `NS_ERROR_INTERCEPTION_FAILED`.
   Fix or scope the SW image routes (`vite.config.ts` `runtimeCaching`) first.
6. Later option: write marks to AniList (status/progress) instead of `tsuji_seen`. Needs AniList OAuth in the
   browser.
7. Comments relay: runs next to Suwayomi on CT100, port 4568 (not in this repo); it also serves the MTL action feed
   `/mtl/raws.json` and the pre-signed translate / cancel pages (brief #6), and proxies MangaDex
   (`/mangadex/`) for brief #8. Its `/mangaupdates/` route is retired (brief #9 calls MangaBaka directly). Since brief #15 its
   `/comick/` route also feeds Discover, Similar and For You (limit 120/min, burst 60; `GET /comic/*` and
   `/v1.0/search*` cached 1 h).
   MangaBaka's Cloudflare answers 403 to a "HeadlessChrome" User-Agent: a live browser test against
   `api.mangabaka.org` must set a normal Chrome UA (the mocked e2e is unaffected). The WebUI calls
   `${tsuji_commentsRelay}/comick/...`; unset means the WebUI's own host on port 4568, so no address is in the bundle.
8. External APIs: Jikan (MAL) returned 504 through 2026-09-24/25 (Similar degrades to AniList-only). AniList runs
   in a degraded mode (30 req/min; latency 0.3-10 s; TRENDING_DESC / START_DATE_DESC and `format_not_in` /
   `isAdult` intermittently return empty pages). The client handles all of it; see PLAN.md.
9. **Similar v2, Shadow System theme count (open, from the r3475 live check):** on the owner's saved filters (hide
   library, hide AniList list, Manhwa + Manhua, 50+ chapters) Shadow System (AniList 205175) shows 24 cards but only
   8 of the first 12 are System titles (the brief wants 10+). The filters remove 12 of the service's first 36, 5 of
   them System titles under 50 chapters, and the refill keeps the service's order, so Hunter titles at service
   positions 15, 17, 19 and 21 move up. No cards are missing: it is a ranking question (service side) or a
   chapter-floor question (the owner's filter), not a WebUI bug. Decide with the owner before changing anything.

## Rules (non-negotiable)

- **Base = stable tag, never upstream master.** `custom` is on `v20260726.01` (WebUI r3379, made for server r2243);
  it runs on the server's v2.4.2366 (r2366). Upstream now has `v20260929.01` (r3518, server r2320) and its PREVIEW
  targets r2366. Sync by rebasing `custom` onto the next stable tag that matches the server, only on the owner's go.
- All new code under `src/features/tsuji/**`. Upstream files get one-line hooks only (list below). No methods added
  to `src/lib/requests/RequestManager.ts`. External calls (AniList, Jikan) use `fetch`, never Apollo.
- Upstream conventions: `@/` imports with extensions, MUI `sx`/`styled` (no `style` prop), every user-facing string
  through Lingui, MPL-2.0 header on new files, oxlint + oxfmt clean, `pnpm tsc` clean. Let the husky hook run.
- Metadata: raw `tsuji_*` keys only (upstream migrations delete unregistered `webUI_*` keys). Global:
  `tsuji_libraryProgressBadge`, `tsuji_readerChapterProgress`, `tsuji_recFilters`, `tsuji_anilistUser`,
  `tsuji_similarLayout`, `tsuji_comments`, `tsuji_commentsComick`, `tsuji_commentsRelay`, `tsuji_commentsMatch`,
  per device preset `tsuji[_<device>]_pagePosition` and `tsuji[_<device>]_pageEdgeOffset` (brief #7),
  read-only manga meta `tsuji_raw_links` (written daily by the server's rawfinder / mtl-engine; never written here),
  read-only manga meta `tsuji_unread` (`{"n","rows"}`, a server-side job; the unread badge; never written here),
  marks in `tsuji_seen_0` .. `tsuji_seen_15` (legacy `tsuji_seen` is migrated, then deleted), the chapter bell's
  watermarks in `tsuji_bell_0` .. `tsuji_bell_15` (`{"<mangaId>": highest number seen}`), `tsuji_bellCategories`
  (watched category ids) and `tsuji_bellStart` (first run, brief #10). Manga:
  `tsuji_anilistId`, `tsuji_readScanlator` (JSON scanlator last finished in the reader: duplicate chapters' Resume
  copy). Write through upstream's metadata updater with `isMetadataKey: true`, except read-patch-write values (marks
  shards, bell shards, `tsuji_commentsMatch`): they go through `writeTsujiRawGlobalMeta` (upstream's chunk cleanup
  would treat `tsuji_seen_<n>` as chunks of `tsuji_seen`; never write a bare `tsuji_bell` key for the same reason).
- Global meta values are capped at 4096 chars by the server. Anything that grows with use must be sharded (see
  `seen/seenShards.ts`: bucket = mediaId % 16, refuse past 3800 chars with a visible error).
- Ranking uses **Makimono's shipped constants** (RecommendationRanker.kt), not the brief #1 draft numbers.
- `src/lib/graphql/generated/*` and `src/i18n/locales/*.po` are tool output: regenerate (`pnpm codegen:offline` or
  `pnpm gql:codegen`, then `oxfmt` them; `pnpm i18n:extract`), never hand-merge.
- Features go on `feat/**` off `custom`, with a draft PR against `custom`; `custom` moves only by a fast-forward on
  the owner's "ship" (CLAUDE.md, "Branches and shipping"); `--force-with-lease` only with an explicit go. Never push
  `master`.

## Upstream touch list (39 files)

| File                                                                                                 | Hook                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gql_codegen.ts`                                                                                     | documents glob includes `src/features/tsuji/graphql/**`                                                                                                                                                                                      |
| `src/lib/graphql/manga/MangaFragments.ts`                                                            | spreads `TSUJI_MANGA_PROGRESS_FIELDS` into `MANGA_LIBRARY_FIELDS`                                                                                                                                                                            |
| `src/features/manga/components/MangaBadges.tsx`                                                      | `children` slot after the unread badge                                                                                                                                                                                                       |
| `src/features/manga/components/cards/MangaCard.tsx`                                                  | passes `<TsujiUnreadBadge>`, `<TsujiProgressBadge>` and `<TsujiDropBadge>` into `MangaBadges`; `unread` is 0 where `<TsujiUnreadBadge>` shows (`getTsujiUnreadTwins`); the Play button is `<TsujiContinueReadingButton>` (twin-aware resume) |
| `src/features/library/components/LibraryOptionsPanel.tsx`                                            | progress-badge toggle under Badges; `<TsujiLibraryStalledFilter>` under Status (and Status marked active with it)                                                                                                                            |
| `src/features/manga/components/details/MangaDetails.tsx`                                             | series progress line + Similar section; `<TsujiReadersSection>` under the buttons (drop rate, brief #20)                                                                                                                                     |
| `src/features/reader/overlay/navigation/desktop/ReaderNavBarDesktop.tsx`                             | "Ch. 21 / 200" under the chapter picker, then the Comments and Compare buttons                                                                                                                                                               |
| `src/features/reader/overlay/navigation/mobile/ReaderBottomBarMobile.tsx`                            | Comments icon button after Settings                                                                                                                                                                                                          |
| `src/features/chapter/components/cards/ChapterCard.tsx`                                              | `<TsujiMtlBadge>` and `<TsujiChapterCommentsButton>` after the row's options button                                                                                                                                                          |
| `src/features/reader/settings/general/ReaderGeneralSettings.tsx`                                     | reader progress toggle                                                                                                                                                                                                                       |
| `src/features/reader/settings/layout/ReaderLayoutSettings.tsx`                                       | `<TsujiPagePositionSetting>` after the reader width                                                                                                                                                                                          |
| `src/features/reader/overlay/navigation/desktop/quick-settings/ReaderNavBarDesktopQuickSettings.tsx` | `<TsujiPagePositionQuickSetting>` (Left / Center / Right)                                                                                                                                                                                    |
| `src/App.tsx`                                                                                        | Discover route (lazy)                                                                                                                                                                                                                        |
| `src/base/AppRoute.constants.ts`                                                                     | `discover` route constant                                                                                                                                                                                                                    |
| `src/features/navigation-bar/NavigationBar.constants.ts`                                             | Discover nav item (desktop sidebar, More on mobile)                                                                                                                                                                                          |
| `src/features/navigation-bar/components/DefaultNavBar.tsx`                                           | `<TsujiChapterBell />` after the app bar's `{action}` (brief #10)                                                                                                                                                                            |
| `src/features/app-updates/components/WebUIUpdateChecker.tsx`                                         | wrapper: mount only after server settings load, never for Custom (brief #2)                                                                                                                                                                  |
| `src/features/reader/viewer/ReaderChapterViewer.tsx`                                                 | `useTsujiReaderResume(...)` call (resume pin + in-page offset save); `getPagePositionSx(...)` in the viewer's sx (page position); `useTsujiChapterRefetch` (partial MTL chapter's pages again)                                               |
| `src/features/reader/services/ReaderControls.ts`                                                     | `shouldSkipTsujiProgressWrite` guard before the lastPageRead write; `tsujiOpenForeignChapter` guard in `openChapter` (Next / Previous across English and MTL)                                                                                |
| `src/features/reader/viewer/ReaderViewer.tsx`                                                        | route resume mode via `useTsujiRouteResumeMode` (no state: last read); `useTsujiPagePositionHotkey()` (Shift+L); `<TsujiReaderRawLayer>` (Compare pane, "English ran out" card, partial MTL note, cross-series Next)                         |
| `src/features/reader/services/ReaderService.ts`                                                      | progress update targets via `getTsujiReaderUpdateChapters` (copies); download ahead via `getTsujiChapterIdsForDownloadAhead` (no on-disk rule)                                                                                               |
| `src/features/reader/hooks/useReaderSetChaptersState.ts`                                             | reader chapter list via `tsujiRemoveDuplicates`; `tsujiCutAtForeign` (list cut where an MTL / English chapter of the other series comes next)                                                                                                |
| `src/features/reader/Reader.utils.ts`                                                                | delete-while-reading copies via `tsujiAddDuplicates`                                                                                                                                                                                         |
| `src/features/chapter/services/Chapters.ts`                                                          | `markAsRead` ids via `withTsujiReadCopies` (manual marks reach copies)                                                                                                                                                                       |
| `src/features/chapter/components/ChapterList.tsx`                                                    | Resume FAB chapter via `getTsujiResumeChapter`; visible chapters via `useTsujiInlineMtl`; `<TsujiRawDialogHost />`                                                                                                                           |
| `src/features/chapter/components/cards/ChapterListCard.tsx`                                          | `<TsujiMissingChapters>` under the Missing separator (per-number raw / MTL actions)                                                                                                                                                          |
| `src/features/chapter/components/actions/ChapterActionMenuItems.tsx`                                 | `<TsujiRawChapterMenuItems>` after Open in WebView                                                                                                                                                                                           |
| `src/features/reader/viewer/components/ReaderTransitionPage.tsx`                                     | "There is no next chapter" hidden while the end card shows (`useTsujiHasEndCard`)                                                                                                                                                            |
| `src/features/reader/overlay/navigation/desktop/components/ReaderNavBarDesktopChapterNavigation.tsx` | Next / Previous enabled for a foreign chapter (`useTsujiForeignTargets`)                                                                                                                                                                     |
| `src/features/reader/overlay/progress-bar/mobile/MobileReaderProgressBar.tsx`                        | same for the mobile Next / Previous buttons                                                                                                                                                                                                  |
| `src/features/library/Library.types.ts`                                                              | `'tsujiDropRate'` in `LibrarySortMode`; `tsujiStalledMonths` in `LibraryOptions`                                                                                                                                                             |
| `src/features/library/components/LibraryOptionsPanel.tsx`                                            | "Drop rate" sort option                                                                                                                                                                                                                      |
| `src/features/library/hooks/useGetVisibleLibraryMangas.ts`                                           | sorted list via `tsujiSortLibrary` (Drop rate from the relay's index); status filter via `passesLibraryStatus` while the stalled filter is on                                                                                                |
| `src/features/library/components/LibraryToolbarMenu.tsx`                                             | filter icon active with the stalled filter                                                                                                                                                                                                   |
| `src/features/category/services/CategoryMetadata.ts`                                                 | `tsujiStalledMonths` default                                                                                                                                                                                                                 |
| `src/features/metadata/Metadata.constants.ts`                                                        | `tsujiStalledMonths` conversion and allowed key                                                                                                                                                                                              |
| `src/features/settings/screens/About.tsx`                                                            | `<TsujiAboutCredits>` under Links: "Data: MangaBaka" and its CC BY-NC-SA 4.0 attribution (Similar v2)                                                                                                                                        |
| `src/features/settings/components/DebugInformation.tsx`                                              | upstream master's download-status guard ported (`downloadStatus?.`, `downloadStatusRequest` in the loading / error / retry checks): a cold `/about` no longer crashes on `K.queue is undefined`                                              |

Also changed: `package.json` (vitest + playwright-core devDependencies, `test:tsuji`, `test:tsuji:e2e`,
`codegen:offline`), `pnpm-lock.yaml`. Added at the
root: `gql_codegen.offline.ts`. Added: `docs/tsuji/**`, `.github/workflows/tsuji-release.yml`.

## Traps (hit in past sessions)

- **CI triggers**: only `custom` and `feat/**` pushes build. A `fix/**` branch builds nothing.
- **Actions pauses itself**: GitHub disables Actions on the fork after a quiet spell, and a push then creates no
  run. The owner re-enables it (Settings, Actions) and pushes again (last time: 2026-12-27). A head commit with
  `[skip ci]` builds nothing either, so the push after re-enabling must carry a commit without it. On 2026-12-27 the
  Settings switch was not enough: the fork's Actions tab also needed its one-time "I understand my workflows, go ahead
  and enable them" button (the workflow API still said `active` while no run was created). Seen again on
  2026-12-29: the first push of `feat/similar-chips-scroll` and its pull request created no run, two days after the
  last enable and 19 hours after a run that worked, with every workflow `active` in the API. A second push 14 minutes
  later did start one (cause not known). So check for a run a
  minute after each push; a cloud session cannot read or change the setting.
- **Repo renamed**: GitHub redirects Tsuji-Hub/Suwayomi-WebUI to LowkeyBiggy/Suwayomi-WebUI. Git push and pull work
  with the old URL. A cloud session's `gh api` access is tied to one of the two names: try `repos/LowkeyBiggy/...`
  first (project threads, 2026-12-28), then `repos/Tsuji-Hub/...` (older cloud sessions) when it answers 403.
- **No branch deletes** from cloud sessions (proxy 403): never push throwaway branches.
- **Lingui**: build after `pnpm i18n:extract`, or new strings render as message ids (`PQ_9vM`) and e2e text checks
  fail.
- **Production build has no MUI icon test ids**: select by role, aria-label, href or class in e2e scripts.
- **Count checks across features**: e2e checks that count relay or AniList requests must ignore other features' calls
  (`/mtl/`, `/similar/`, freshness searches). Several checks were loosened this way.
- **Fixtures must match live data**: three CK-card fixes in a row (r3456, r3457, r3458) passed mocks and failed live.
  Comick recommendation entries carry `md_titles`, so a card's `romaji` slot holds a Chinese alternative title. Build
  fixtures from what Cowork reports, and make the new test fail on the old build first.
- **Client timeouts and the relay**: an 8 s client timeout cut cold `/drops` requests (relay 499, then an extra
  AniList call; D1 in r3452). Shared requests must not be cancelled by one caller's unmount.
- **oxfmt on a folder** reformats files you did not touch: review `git status` and revert stray changes before
  committing.
- **Upstream About page race (fixed)**: `DebugInformation` read `downloadStatus.queue.length` before download status
  had loaded, so a cold `/about` could crash to the error page (CI Firefox, run #90). Upstream master's guard is
  ported (touch list). The similar-v2 e2e still reaches About through the menu.
- **The shell safety check** can refuse long heredocs it cannot parse. Write the script to a scratch file and run it.
- **Cloud containers reset** and lose uncommitted work: commit and push early.
- **Meta writes are optimistic**: upstream's metadata updater shows the new value at once and takes it back when the
  write fails. Anything keyed on a value the page itself just saved flips twice. r3473 looped Similar this way
  (`tsuji_anilistId`); keep such a value in memory too (`recs/matchedAniListIds.ts`).
- **MangaBaka ids in fixtures**: the Similar answer is de-duplicated by `baka`, so two fixture items with one id drop
  a card without an error.
- **MangaBaka's Cloudflare** answers 403 to a HeadlessChrome User-Agent in live browser tests. Mocked e2e runs are
  unaffected.

## Commands

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm format:check && pnpm tsc
pnpm test:tsuji            # vitest, src/features/tsuji/**/*.test.ts
pnpm test:tsuji:e2e        # after pnpm build: mocked Suwayomi (+ fixture AniList): reader resume, For You, duplicates, Similar row, comments (fake relay), page position, raws / Compare (fake feed), universal tags + preview tabs (fake MU / Comick) (E2E_BROWSERS=chrome,firefox adds Firefox)
pnpm build                 # output in build/
pnpm codegen:offline       # types from docs/tsuji/schema.graphql, no server needed
pnpm i18n:extract          # en.po only
```

Offline codegen was byte-identical to live codegen against v2.3.2243 (run `oxfmt --write` on the three generated
files afterwards, as the commit hook would). Refresh `docs/tsuji/schema.graphql` from the server's introspection when
the server is upgraded (and keep custom-scalar descriptions out of it, or the generated comments drift), then run
`oxfmt` on it: unformatted, it fails `pnpm format:check` and with it upstream's pull request check (formatting it
changes no generated type). The snapshot
is v2.4.2366's (dumped from the LAN by Cowork, `420a79ea`; cloud sessions can't reach the server); its codegen only
added types (platform / JVM info, cookie clearing, download reorder, deprecations), no fork code changed.

## CI and releases

`.github/workflows/tsuji-release.yml` runs on every push to `custom` and `feat/**`: install, lint, tsc, `test:tsuji`,
build, `test:tsuji:e2e`, zip `build/` like `pnpm build-zip` (with a `revision` file), then publishes a GitHub release tagged
`r<commit count>-<short sha>` with the zip and a `.sha256` file. `feat/**` builds are prereleases. If the tag already
exists (a checked feat prerelease fast-forwarded to `custom`), the run skips build and zip and, on `custom`, only
promotes that prerelease to a full release, so the deployed zip and its sha256 stay the ones that were checked.

The job may take 30 minutes (`timeout-minutes`). r3487's took 29 min 25 s, 28 of them the browser tests in two browsers
(22 on r3483), so the next feature's build can time out. Raising the limit was proposed to the owner on 2026-12-29, not
answered yet: do not change CI without a go. A ship is not affected (it skips the tests).

## Deploy (Cowork, not the coding session)

- The server serves `<dataRoot>/webUI/` when the WebUI flavor is **Custom** and then skips WebUI update checks.
  It copies that folder at startup, so every new build needs a container restart.
- Keep rollback copies: the stock UI is in `webUI.stock-r3379`; rotate the current build to `webUI.r<rev>` before
  copying a new one. Cowork's script: `Homelab_SuwayomiWebUI_Deploy_v1.sh` (in the owner's Cowork outputs).
- Build output is `build/` (not `dist/`); `revision` must contain `r<commit count>`.

## Local Windows builds (if work returns to the owner's machine)

- Keep the pnpm store on the system drive: the project drive once wrote NUL-filled files into a store and broke a
  build. Scan `build/` for NUL-filled files before handing a build off.
- pnpm 11 with a store on another drive can fail `install` with `UNKNOWN: ... symlink ... projects\<hash>`; rename
  that stale entry to a dot-name and retry.
- No `zip` on Windows: use `7z a -tzip -mx=9` for the build zip.
