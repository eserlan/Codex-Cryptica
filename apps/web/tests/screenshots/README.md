# Screenshot matrix

Repeatable screenshots of the real app for the #5424 navigation baseline (#5429). The same run is used for the
baseline now and for the "after" set at the end of the epic, and #5426 and #5427 can add their own screens.

It is **not** part of `test:e2e`, the daily e2e run or `test:changed`.

## Run it

From `apps/web`:

```bash
bun run test:screenshots          # builds, serves a production preview, captures everything
```

Output goes to `apps/web/screenshots-out/` (gitignored): one PNG per capture plus `index.md`.
**Screenshots are never committed.** Store a baseline set as a CI artefact or in R2 and link it, with the commit SHA.

### Filter it

Comma-separated environment variables; leave one out to mean "all".

```bash
SHOT_SCREENS=graph,table SHOT_THEMES=scifi SHOT_WIDTHS=360,1440 SHOT_VAULTS=small SHOT_VARIANTS=gm \
  bun run test:screenshots
```

An unknown value fails straight away and lists what is allowed.

The production build is slow (it has taken over ten minutes on a slow machine), so the web server is given 20 minutes.
For repeated runs, build once and reuse the preview (below). The run never reuses a server it did not start: a stale build
would silently give a baseline for the wrong commit. To use your own, set `SHOT_EXTERNAL_SERVER=1`.

### Use a server you already started

```bash
bun run build && bun run preview --host 127.0.0.1 --port 4174 --strictPort
SHOT_EXTERNAL_SERVER=1 SHOT_PORT=4174 bun run test:screenshots
```

The baseline itself should come from a **production build**, not the dev server (`bunx vite dev`), which adds developer
overlays and compiles on first load.

### Quick walkthrough checks on a dev server

To check a few tasks while working, without waiting for a build, from `apps/web`:

```bash
VITE_HELP_ASSISTANT=true bunx vite dev --host 127.0.0.1 --port 4174 --strictPort
# in another terminal
SHOT_EXTERNAL_SERVER=1 SHOT_PORT=4174 SHOT_STEP_TIMEOUT=20000 \
  bunx playwright test --config=playwright.screenshots.config.ts walkthrough -g "walkthrough T10 "
```

- Keep `VITE_HELP_ASSISTANT=true`. Production sets it in `.env.production`; without it Cif is hidden and T7 fails.
- `SHOT_STEP_TIMEOUT` is how long each step waits, in milliseconds (default 4000).
- Do not use the dev server for a full run or for recorded results. On 2026-12-03 a full walkthrough and reachability run
  took 23 minutes on dev against 14 minutes for a production run including its build, and T1 (find an entity) failed
  there while passing on production, once even with a 20-second step timeout. Confirm any dev failure on a production
  build.

## What it captures

| Axis     | Values                                                                                 |
| -------- | -------------------------------------------------------------------------------------- |
| Widths   | 360, 390, 768, 1440                                                                    |
| Themes   | `fantasy` (Ancient Parchment), `workspace`, `scifi` (Sci-Fi Terminal)                  |
| Vaults   | `empty`, `small` (7 fixed entities), `large` (the performance fixture, 1,600 entities) |
| Variants | `gm`, `gm-ai-off`                                                                      |

File names are `<screen>__<variant>__<theme>__<vault>__<width>.png`.

## Reachability and walkthrough (#5431)

Two more specs run in the same command and write next to the images:

- `reachability.spec.ts` probes each standard view at 360 and 1440px and records whether Graph, Search and Create are visible
  in the shell, with nothing opened first. Output: `reachability.md` and `reachability.json`. It measures; it does not fail on a
  missing control, because the baseline records where the rule fails today.
- `walkthrough.spec.ts` plays the #5430 tasks (`scripts/screenshots/walkthrough.ts`) through today's product, at both widths with
  AI on and off. It counts taps (typing counts as one), records whether the task's success state was reached and the evidence, and
  saves a final screenshot per run under `walkthrough/`. Output: `walkthrough.md` and `walkthrough.json`. A control that is
  missing is recorded as `step-failed` and never worked around.

Run only one of them with a file filter: `bunx playwright test --config=playwright.screenshots.config.ts reachability`.
Set `SHOT_OUT` to keep results from different runs apart.

Not covered yet: the guest variants (they need a published guest vault), and screens that need a saved adventure session.

## Quality measures (#5522)

`quality.spec.ts` counts what WS3 (#5521) is fixing on each surface, at 360 and 1440px in the three themes: small targets
(under 44px on a phone, 24px on desktop), text under 12px, controls in forced capitals, axe violations, cut-off text,
covered controls and covered graph names, and sideways scrolling. Surfaces and measures are listed in
`scripts/screenshots/quality.ts`. Lower is better, and a run fails when a count is higher than
`scripts/screenshots/quality-baseline.json`.

```sh
bunx playwright test --config=playwright.screenshots.config.ts quality
# after a change that improves the numbers, record them:
QUALITY_UPDATE=1 bunx playwright test --config=playwright.screenshots.config.ts quality
```

The `Quality Measures` workflow runs it daily, on demand, and on pull requests that change the measurement. System fonts
differ between machines, so record the baseline from a CI run (its `quality-measures` artefact) if local numbers differ.

## Add a screen

Add one entry to `SCREENS` in `apps/web/scripts/screenshots/matrix.ts`:

```ts
{ id: "shelf", path: "/shelf", variants: ["gm", "gm-ai-off"], kind: "standard" },
```

- `variants` and `vaults` default to `["gm"]` and all vaults.
- `kind` is `standard` or `focused`; the classification comes from #5430.
- `readySelector` waits for an element. A screen that has one is treated as the graph and is also waited on until its layout has stopped moving.

- `setup` builds state no URL reaches. `vtt-session` and `vtt-session-hidden` create a blank map and start the table
  (`map-vtt`, `map-vtt-hidden`); add a case to `setUpScreen` in `helpers.ts` for a new one.

Other screens that need a click path (the mobile overflow drawer, panels, Adventure resume) are not covered yet.

## How it stays repeatable

- Fixed data: the small vault has fixed ids and text; the large vault is the deterministic performance fixture.
- Reduced motion, animations disabled, caret hidden, UTC timezone, fixed locale, fonts awaited.
- The first-run "Choose vault theme" prompt and the developer debug-log pill are suppressed, since neither is the product being scored.
- The theme is applied through `themeStore.setTheme`, the same call Settings makes. That store is exposed on `window` under the
  `__CODEX_PERFORMANCE_CAPTURE__` flag (like `window.vault`).
- The vault is seeded first and the page reloaded, so the app opens a vault that already has its entities.
- The graph is fitted explicitly after the theme and layout have settled; otherwise its framing varies from run to run.

## Known limits

- **Not byte-identical in every case.** Table screens differ by at most one colour level in a few pixels. The Sci-Fi graph
  differed by about 0.3% of pixels (around the node rings) in one run of five. Compare images with a tolerance, not a hash.
- **Guest variant is not captured yet.** It needs a published guest vault to open.
- **Relative times** (for example "this minute") on a screen would change between runs; none of the current screens show them.
- The `large` vault is built with `installLargeVaultFixture`; at 1,600 entities a capture takes noticeably longer.
