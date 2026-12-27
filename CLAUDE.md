# CLAUDE.md: Tsuji fork of Suwayomi-WebUI

Read first, in this order: this file, [docs/tsuji/HANDOFF.md](docs/tsuji/HANDOFF.md) (state, in-progress work, rules,
upstream touch list, traps), then the relevant section of [docs/tsuji/PLAN.md](docs/tsuji/PLAN.md) (one section per
brief, newest near the top, each with its acceptance list).

The fork adds reading features (a web port of the owner's Makimono Android fork) to Suwayomi-WebUI. The owner's
Suwayomi-Server serves it as the **Custom** WebUI flavor. A separate agent, "Cowork", deploys builds to the server,
runs the live acceptance checks and relays the owner's "ship". Coding sessions build, test, push and report.

## Toolchain

- Node 24+ (`engines`; Node 22 works with a warning), pnpm 11 (`packageManager: pnpm@11.1.2`).
- Playwright Chromium for the e2e scripts: `playwright-core` is a dev dependency; the scripts try `CHROMIUM_PATH`,
  then `/opt/pw-browsers/chromium`, then a system Chrome. Firefox runs only where it is installed (CI has it).

## Commands

```bash
pnpm install --frozen-lockfile
pnpm lint                  # oxlint src tools
pnpm format:check          # oxfmt --check . (pnpm format to fix)
pnpm tsc                   # type check (tsgo)
pnpm test:tsuji            # vitest: src/features/tsuji/**/*.test.ts
pnpm build                 # production build into build/ (not dist/)
pnpm test:tsuji:e2e        # needs a fresh pnpm build first: browser tests against build/ with a mocked Suwayomi
node tools/scripts/tsuji/<name>.e2e.mjs                  # one e2e script (E2E_BROWSERS=chrome,firefox for both)
pnpm i18n:extract          # Lingui catalog (src/i18n/locales/en.po); run before pnpm build or e2e text checks fail
pnpm codegen:offline       # GraphQL types from docs/tsuji/schema.graphql (no server needed)
```

Full check before a push: `pnpm lint && pnpm format:check && pnpm tsc && pnpm test:tsuji && pnpm i18n:extract && pnpm
build && pnpm test:tsuji:e2e` (the e2e chain takes about 15 minutes).

## Git hook (committed, runs on every commit)

`.husky/pre-commit` runs `pnpm lint-staged` (`lint-staged.config.js`): oxfmt and `oxlint --fix` on staged files,
`pnpm i18n:extract` (and stages the `.po`), `pnpm tsc`. A commit takes about a minute. Never skip it.

## Branches and shipping

- `custom` is the fork's main branch (what the server runs). `master` is an untouched upstream mirror: never push it.
- New work goes on a feature branch off `custom`: `feat/<name>`. Push it and open a **draft PR** against `custom`.
  Only `custom` and `feat/**` pushes trigger CI (`.github/workflows/tsuji-release.yml`). A `fix/**` branch builds
  nothing, so use `feat/` for fixes too.
- Each `feat/**` push builds and tests, then publishes a GitHub **prerelease** tagged `r<commit count>-<short sha>`
  (zip + `.sha256`). Report that tag and sha256: Cowork deploys exactly that build and checks it live.
- **Ship** only when the owner says "ship":
    1. `git push origin origin/<feat-branch>:refs/heads/custom` (fast-forward only).
    2. Wait for CI on `custom`: it promotes that prerelease to Latest without rebuilding.
    3. Put a docs-only note on `chore/docs-r<NNNN>` with `[skip ci]` in the subject. Branch the next feature off it so
       the note goes out with the next ship.
- Never force-push without an explicit go from the owner. Never rewrite `custom`'s history.
- Commit messages: `type(tsuji): summary`, a short body saying why, and a `Co-Authored-By:` trailer for the model.

## Code rules (details in HANDOFF.md, "Rules")

- All new code under `src/features/tsuji/**`. Upstream files get one-line hooks only, and each one is listed in
  HANDOFF.md's "Upstream touch list".
- MPL-2.0 header on new files; `@/` imports with extensions; MUI `sx` / `styled` only; every user-facing string
  through Lingui; no em dashes in strings or docs.
- Metadata: raw `tsuji_*` keys only. Global meta values are capped at 4096 characters: shard anything that grows.
- External APIs (AniList, MangaBaka, the relay) use `fetch`, never Apollo.
- Never hand-merge generated files (`src/lib/graphql/generated/*`, `src/i18n/locales/*.po`): regenerate them.
- No home-network addresses, secrets or tokens in code, docs or tests (public repo). The relay base is the
  `tsuji_commentsRelay` global meta, else the WebUI's own host on port 4568.

## Testing conventions

- Unit tests sit next to the code (`*.test.ts`); keep logic pure so it is testable without React.
- e2e scripts (`tools/scripts/tsuji/*.e2e.mjs`) run the production build in Playwright against
  `tools/scripts/tsuji/mockSuwayomi.mjs` (schema-driven GraphQL mock), with AniList, MangaBaka and the relay faked
  through `context.route`. Every new feature gets a script added to `test:tsuji:e2e` in `package.json`.
- Shape fixtures like the live data the brief or Cowork shows, and first show the new check failing on the old build
  (stash `src`, build, run), then passing.

## What a cloud session cannot do

- Reach the owner's LAN: the Suwayomi server, the relay (comments, MTL feed, drop map, Similar service) and the
  homelab hosts. Live checks are Cowork's; cloud work is tested against mocks.
- Delete remote branches (the proxy refuses), so do not push throwaway branches.
- Read anything that is only on the owner's machine: Cowork's notes and deploy script, local Claude settings, MCP
  config. If a session needs something from there, the owner adds it to this file or HANDOFF.md.
