# Defer Non-Shell Features from the `/(app)` Entry (#6502) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The `/(app)` route currently loads **691.95 KiB gzip** (**2,542.40 KiB raw**) of static assets before the user interacts with a vault: JS **621.12 KiB gzip / 1,889.95 KiB raw** across 152 files, and CSS **70.83 KiB gzip / 652.46 KiB raw** across 4 files. The current budget in [check-entry-graph.mjs](file:///home/antigravity/eserlan/Codex-Cryptica/apps/web/scripts/check-entry-graph.mjs#L133-L135) is `750 KiB`.

Production build tracing (against `apps/web/build/_app/immutable/` from commit `8201c85`; uncommitted `#6498` slice 2 marketing changes do not touch `/(app)`) shows that several non-shell features are still pinned to `/(app)` by secondary static edges rather than only by `+layout.svelte`:

- **Proposer + `@google/generative-ai`**: `16.29 KiB gz / 52.40 KiB raw` (`BQAlRJQ9.js`, `Dxdl46PM.js`, `Bm1K11xt.js`, `BDiDRYuS.js`). Removing `(app)/+layout.svelte:5` alone saves **0.00 KiB** because `VaultControls.svelte:18` also statically imports `proposer.svelte.ts`.
- **Solo session bar & store**: `14.17 KiB gz / 40.84 KiB raw` standalone chunks (`D6Vhe-dA.js`, `BR6dQlqP.js`), plus `14` `Solo*` Svelte modules inlined inside `nodes/2.CCaHQSGO.js` and `CUQkdjQi.js` (`record-table-roll.ts`, `0.43 KiB gz`). Removing `solo-session-instance.ts` from `(app)/+layout.svelte:30` alone saves **0.00 KiB** because `LayoutHeader.svelte:4`, `VaultActionsMenu.svelte:4`, `P2PStatus.svelte:5`, and `utility-items.ts:9` also import it.
- **Changelog JSON (`releases.json`)**: `13.17 KiB gz / 34.51 KiB raw` (`COtZBY4l.js`, 38,365 bytes on disk). Its only static consumer in `/(app)` is `layout-onboarding.svelte.ts:125` (`releases[0]?.version ?? VERSION`).
- **Oracle store + `@codex/oracle-engine` + `ai-engine/vault-tools` + `random-source-engine` + `guest-chat` + `@codex/audio-engine`**: `67.17 KiB gz` (`NaUNeWwO.js` `31.33 KiB`, `D9ZJHCqd.js` `12.48 KiB`, `COstI6Tb.js` `0.70 KiB`, `CL7XKg2P.js` `8.45 KiB`, `CO5upun_.js` `7.86 KiB`, `BM2kRiue.js` `3.04 KiB`, `fA4IoDxY.js` `0.78 KiB`, `BXEK0XAP.js` `2.53 KiB`). `random-source-engine` (`CL7XKg2P.js`) stays in `/(app)` until all four static edges are cut: `layout-bootstrap.svelte.ts:6`, `solo-session-instance.ts:22`, `CUQkdjQi.js` (via `SoloSessionBar`), and `oracle-adapter.svelte.ts` (inside `oracle.svelte.ts`).

**Corrections to issue #6502 assumptions (verified in the built graph):**

- `GlobalModalProvider.svelte`'s 34 modal bodies are **already** dynamically imported via `loadModal(() => import(...))`. Only its static `oracle` (`:5`) and transitive `guestChatStore` imports affect `/(app)`.
- `DOMPurify` (`D39BgVGo.js`, `12.24 KiB gz`) is kept alive by vault core modules (`vault/adapters.svelte.ts`, `vault/io.ts`, `vault/registry.ts`, `vault/entities.ts`, `vault/entity-content-loader.svelte.ts`) importing `apps/web/src/lib/utils/markdown.ts`, not solely by `QuickNoteScratchpad`.
- `EntityTemplateConstants.ts` is 30,683 bytes on disk; its combined chunk `BQ4Uhx5V.js` (with `entity-template-engine` and template store) is `14.47 KiB gz / 39.28 KiB raw` (total `17.51 KiB gz / 45.64 KiB raw` including `BuBDW4w9.js` and `BCEyDmLv.js`). It is pinned by `vault/lifecycle.ts:8`, `VaultControls.svelte:16-17`, and `ai-engine-loader.ts:2`.

### Scope & Boundaries

- **In Scope**:
  - Deferring the proposer store, `@codex/proposer`, and `@google/generative-ai` off `/(app)`.
  - Deferring `releases.json` off `/(app)` while preserving exact first-time-user `markVersionAsSeen` behaviour (`releases[0].version` is `"0.39.0"` while `VERSION` is `"0.39.19"`).
  - Splitting a lightweight `soloPlayGuard` / stored-session check out of `solo-session-instance.ts` and lazily loading `SoloSessionBar.svelte` only when a solo session is active.
  - Deferring `oracle.svelte.ts`, `@codex/oracle-engine`, `ai-engine/vault-tools`, `random-source-engine`, `guest-chat.svelte.ts`, and `@codex/audio-engine` off `/(app)` behind lightweight shell facades / lazy loaders.
  - Explicit failure, retry, and cancellation handling for every new lazy `import()`, with no visual flash on first interaction.
  - Adding denylist entries and lowering `ROUTE_GZIP_BUDGETS_KB["/(app)"]` in `apps/web/scripts/check-entry-graph.mjs` (plus matching assertions in `check-entry-graph.test.js`).
- **Out of Scope**:
  - Core vault/schema libraries: `marked` (`CYlVgHEn.js`, `16.24 KiB gz` via `vault-engine/src/utils/wikilink.ts`), `js-yaml` (`vqUXNDO3.js`, `17.30 KiB gz` via `vault-engine/src/parser.ts`), `dexie` (`BfJutOv5.js`, `32.10 KiB gz`), and `zod` (`BTmt3A2v.js` + `DvfRBgT7.js`, `79.63 KiB gz`).
  - Reworking all 34 `loadModal` sites inside `GlobalModalProvider.svelte` (already lazy; their silent catch is noted as a separate UX follow-up).
  - Optional follow-up Slice 4 (deferred): `EntityTemplate` (`17.51 KiB gz`), `EmbeddedEntityView.svelte` via `EntityExplorerWorkspace.svelte:2` (`3.53 KiB gz`), `QuickNoteScratchpad` / `LazyMarkdownEditor` (`2.21 KiB gz` + inlined components), and splitting `sanitizeId` out of `utils/markdown.ts` to release `dompurify` (`12.24 KiB gz` + `1.24 KiB gz`).
  - Changing persisted IndexedDB, OPFS, or `localStorage` schemas (zero migrations).

### Acceptance Criteria

- [ ] **PR 1**: `/(app)` static closure excludes `proposer.svelte.ts`, `@codex/proposer`, `@google/generative-ai`, and `releases.json`. Verified drop: `~29.46 KiB gz / ~86.91 KiB raw` (`691.95 KiB` → `~662.5 KiB gz` estimated; exact figure re-measured post-build).
- [ ] **PR 2**: `/(app)` static closure excludes `solo-session-engine`, `solo-session-instance.ts`, and `SoloSessionBar.svelte` (plus its 13 inlined `Solo*` children and `CUQkdjQi.js`). Verified drop: `≥ 14.60 KiB gz / ~41.5 KiB raw` (`~662.5 KiB` → `~647.9 KiB gz` or lower once Rollup moves the 14 modules out of `nodes/2.CCaHQSGO.js`).
- [ ] **PR 3**: `/(app)` static closure excludes `oracle.svelte.ts`, `@codex/oracle-engine`, `random-source-engine`, `ai-engine/vault-tools`, `guest-chat.svelte.ts`, and `@codex/audio-engine`. Combined PR 1–3 drop: **`≥ 111.2 KiB gz / ~337 KiB raw JS`** (`691.95 KiB` → `~580.7 KiB gz` estimated; JS raw `1,889.95 KiB` → `~1,553 KiB`).
- [ ] `ENTRY_GRAPH_DENYLIST` in `check-entry-graph.mjs` guards each deferred module/package across PR 1–3, and `ROUTE_GZIP_BUDGETS_KB["/(app)"]` is stepped down from `750` after each post-build measurement (target ~6–7% headroom: `~705` after PR 1, `~690` after PR 2, `~620` after PR 3; exact integers set from actual `bun run build` output).
- [ ] First-interaction parity: `CONNECTION_REMOVED` rejection tracking still persists even if fired before idle warmup; pressing `p` or clicking Share still enforces solo/shared guards synchronously; promoting a rumor draft still opens the entity-create form immediately; opening Oracle, Search, QuickNote, Solo bar, or Sound Bites works without jarring layout flash.
- [ ] Every lazy loader clears its cached in-flight promise on rejection so subsequent calls retry cleanly, surfaces a clear error state or toast instead of swallowing failures silently, and guards against disposed/stale contexts.

---

## 2. Technical Plan (How & Where)

### Measured Static Closure Summary (`apps/web/build/_app/immutable/`)

| Target                                                                        | Chunks Dropped (Non-Overlapping)                           |      Gzip Savings |       Raw Savings | Slice |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------: | ----------------: | ----- |
| Proposer (`proposer.svelte.ts` + `@codex/proposer` + `@google/generative-ai`) | `Bm1K11xt.js`, `BQAlRJQ9.js`, `Dxdl46PM.js`, `BDiDRYuS.js` |       `16.29 KiB` |       `52.40 KiB` | PR 1  |
| Changelog (`releases.json`)                                                   | `COtZBY4l.js`                                              |       `13.17 KiB` |       `34.51 KiB` | PR 1  |
| Solo bar + `solo-session-instance` (`solo-session-engine`)                    | `D6Vhe-dA.js`, `BR6dQlqP.js`, `CUQkdjQi.js`*               |      `14.60 KiB`+ |      `41.47 KiB`+ | PR 2  |
| Oracle store + `@codex/oracle-engine` + `ai-engine/vault-tools`               | `NaUNeWwO.js`, `D9ZJHCqd.js`, `COstI6Tb.js`, `CO5upun_.js` |       `52.37 KiB` |      `167.62 KiB` | PR 3  |
| Random sources (`random-source-engine` + `features/random/index.ts`)          | `CL7XKg2P.js`                                              |        `8.45 KiB` |       `24.10 KiB` | PR 3  |
| Guest chat UI flag decoupling (`guest-chat.svelte.ts` + tools)                | `BM2kRiue.js`, `fA4IoDxY.js`                               |        `3.82 KiB` |       `10.44 KiB` | PR 3  |
| Audio engine (`@codex/audio-engine`)                                          | `BXEK0XAP.js`                                              |        `2.53 KiB` |        `6.51 KiB` | PR 3  |
| **Total (PR 1–3)**                                                            | **16 chunks**                                              | **`111.23 KiB`+** | **`337.05 KiB`+** | —     |

_\*`+` marks lower bounds: moving `SoloSessionBar.svelte` and its 13 `Solo*` children out of `nodes/2.CCaHQSGO.js` removes additional bytes from the layout node chunk itself, measured on real build._

### Architecture & Touchpoints

#### PR 1 — Defer Proposer & `releases.json` (15 files)

- `apps/web/src/lib/stores/ui/proposer-draft.svelte.ts` _(new, ~25 lines)_ + `proposer-draft.svelte.test.ts` _(new)_: minimal Svelte 5 `$state` slot holding `draftEntity`, `setDraftEntity`, and `clearDraftEntity`. Zero engine imports.
- `apps/web/src/lib/stores/oracle/hooks.ts` + `hooks.test.ts`: add `loadConnectionProposer(): Promise<ConnectionProposer>` with a single-flight promise that returns the registered proposer or lazily runs `import("../proposer.svelte.js")`, clearing the promise on rejection so retries work. Keep `setConnectionProposer` / `getConnectionProposer` for existing synchronous callers and tests.
- `apps/web/src/lib/stores/oracle/revision-manager.svelte.ts:293` & `apps/web/src/lib/stores/oracle/context-manager.svelte.ts:413`: switch `getConnectionProposer()` to `await loadConnectionProposer()` (both functions are already `async`).
- `apps/web/src/lib/stores/proposer.svelte.ts`: delegate `draftEntity`, `promoteToRumor`, and `clearDraftEntity` to `proposerDraft` so existing `EntityProposals.svelte`, `DetailProposals.svelte`, `ProposalHistory.svelte`, and `DetailChatsTab.svelte` callers stay untouched.
- `apps/web/src/lib/components/VaultControls.svelte:18,92,98` & `apps/web/src/lib/components/modals/MobileCreateEntitySheet.svelte:12,40,45`: import `proposerDraft` instead of `proposerStore`.
- `apps/web/src/routes/(app)/+layout.svelte:5`: remove bare side-effect import `import "#lib/stores/proposer.svelte.js"`.
- `apps/web/src/routes/(app)/layout-bootstrap.svelte.ts`: subscribe to `vaultEventBus` so `CONNECTION_REMOVED` triggers `loadConnectionProposer()` and forwards the event if the proposer was not yet loaded (plus optional `requestIdleCallback` warm-up once `vault.activeVaultId` is set and not in guest mode).
- `apps/web/src/routes/(app)/layout-onboarding.svelte.ts:12,125`: remove static `releases.json` import; inside the `!onboardingStore.lastSeenVersion` `$effect` guard, dynamically `import("#lib/content/changelog/releases.json")`, verify the user/session still needs marking, and call `onboardingStore.markVersionAsSeen(mod.default[0]?.version ?? VERSION)`. On rejection, fall back to `VERSION` and log a warning (avoiding an infinite retry loop while never blocking vault launch).
- `apps/web/src/routes/(app)/layout.route.test.ts`: update mocks and assert no eager proposer/releases import, plus failure/fallback cases.
- `apps/web/scripts/check-entry-graph.mjs` + `apps/web/scripts/check-entry-graph.test.js`: add `packages/proposer/src/`, `node_modules/@google/generative-ai/`, and `src/lib/content/changelog/releases.json` to `ENTRY_GRAPH_DENYLIST`; update the `toEqual` test; lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` based on post-build measurement (estimated `~705`).

#### PR 2 — Split `soloPlayGuard` & Defer `SoloSessionBar` (13 files)

- `apps/web/src/lib/stores/ui/solo-play-guard.ts`: define `SOLO_SESSION_KEY_PREFIX`, `SHARED_SOLO_NOTE`, and `SOLO_SHARED_NOTE` directly here to remove the line-1 import from `../solo-session.svelte`.
- `apps/web/src/lib/stores/solo-session.svelte.ts`: re-export those three constants from `./ui/solo-play-guard` so existing callers and tests do not break.
- `apps/web/src/lib/stores/ui/solo-play-state.svelte.ts` _(new, ~65 lines)_ + `solo-play-state.svelte.test.ts` _(new)_: constructor-injected reactive helper reading `browserStorage.getItem(SOLO_SESSION_KEY_PREFIX + vaultId)` (parsing only `status === "active"` or non-ended state safely inside `try/catch`), listening to cross-tab `storage` events and an in-tab notifier called by `SoloSessionStore`, and exporting `soloPlayGuard` wired to `isSharedPlayOn()` and `modalUIStore.openShare()`.
- `apps/web/src/lib/stores/solo-session-instance.ts`: re-export `soloPlayGuard` from `./ui/solo-play-state.svelte` (so `map-page-controller.svelte.ts` and existing tests remain untouched) and notify `soloPlayState` on local active-session transitions.
- `apps/web/src/routes/(app)/+layout.svelte:30`, `VaultActionsMenu.svelte:4`, `P2PStatus.svelte:5`, `utility-items.ts:9`: import `soloPlayGuard` from `#lib/stores/ui/solo-play-state.svelte.js`.
- `apps/web/src/routes/(app)/LayoutHeader.svelte:4,68`: gate a lazy `import("#lib/components/solo/SoloSessionBar.svelte")` on `soloPlayState.hasActiveSession && !sessionModeStore.isGuestMode`. Clear in-flight state on rejection, show a compact inline retry strip using Tailwind 4 semantic tokens (`bg-theme-surface`, `text-theme-primary`, `border-theme-border`) and Iconify `icon-[lucide--alert-circle]` (only when a session is actually active), and keep height reserved when active to prevent header jump.
- `apps/web/src/routes/(app)/layout.route.test.ts`: update mocks and cover active-session mount, failure, and retry.
- `apps/web/scripts/check-entry-graph.mjs` + `apps/web/scripts/check-entry-graph.test.js`: add `packages/solo-session-engine/src/` and `src/lib/stores/solo-session-instance.ts` to `ENTRY_GRAPH_DENYLIST`; update `toEqual` test; lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` based on post-build measurement (estimated `~690`).

#### PR 3 — Defer Oracle Facade, Random Sources, Guest Chat Flag & Audio Engine (19 files)

- `apps/web/src/lib/stores/oracle/shell-facade.svelte.ts` _(new, ~90 lines)_ + `shell-facade.svelte.test.ts` _(new)_: lightweight reactive shim following the existing `oracle/hooks.ts` seam pattern. Holds `isOpen`, `isModal`, `pendingPrompt`, `open(modal?)`, `close()`, `toggle()`, `toggleModal()`, `setPendingPrompt()`, `takePendingPrompt()`, and `loadOracle(): Promise<OracleStore>` (single-flight, cleared on rejection, notifies via `notificationStore` on failure so `Ctrl+Z` / `open()` retries cleanly). Note: does **not** move logic into the `OracleStore` facade; once loaded, `oracle.svelte.ts` delegates UI state to the shell state (or mirrors into `ui-manager.svelte.ts`).
- `apps/web/src/routes/(app)/+layout.svelte:37,142`: switch `oracle` to `oracleShell` (same `undo()` signature for `useGlobalShortcuts.svelte.ts`).
- `apps/web/src/lib/components/modals/GlobalModalProvider.svelte:5,60`: read `oracleShell.isOpen` instead of importing `oracle.svelte.ts`. Keep the 34 already-lazy modal loaders untouched; ensure `OracleWindow` failure still surfaces retry rather than blanking (minimal guard or reuse `oracleShell.loadError`).
- `apps/web/src/routes/(app)/layout-bootstrap.svelte.ts:6,37,39,40,152-160`:
  - Dynamically import `#lib/features/random/index.js` inside the `vault.activeVaultId` `$effect` (guarded by a `disposed`/active-vault check and logging on failure without poisoning retry).
  - Remove static `oracle`, `oracleBridge`, and `initAudioEngine` imports. In dev/staging, `loadFeatureWindowGlobals()` already dynamically imports `oracle.svelte.ts`.
- `apps/web/src/lib/stores/quicknote.svelte.ts:10,308-309`: dynamically import `./oracle.svelte` inside `triggerAIElevation()` (and check `oracle.apiKey` / `modelName` only when elevating).
- `apps/web/src/lib/config/image-defaults.ts` _(new)_ (or re-export from `packages/oracle-engine/src/image-defaults.ts` if shared): extract `DEFAULT_CF_IMAGE_MODEL` constant so `world.svelte.ts:12` stops pulling `@codex/oracle-engine`.
- `apps/web/src/lib/stores/world.svelte.ts:10,12`: replace static `oracle` and `DEFAULT_CF_IMAGE_MODEL` imports with lazy `loadOracle()` inside briefing/image calls and the extracted constant.
- `apps/web/src/lib/stores/ui/guest-chat-ui.svelte.ts` _(new, ~15 lines)_: reactive `showChatModal = $state(false)` slot; `guest-chat.svelte.ts` delegates `showChatModal` to it, and `nav-items.ts:10` reads `guestChatUI.showChatModal` instead of importing `guest-chat.svelte.ts`.
- `apps/web/src/lib/services/audio-engine-loader.ts` _(new, ~35 lines)_ + `audio-engine-loader.test.ts` _(new)_: single-flight `ensureAudioEngineInitialized()` dynamically importing `@codex/audio-engine` and `#lib/stores/oracle.svelte.js` (plus `oracleBridge`, clearing promise on rejection). Called by the 3 existing lazy consumers: `DetailSoundBite.svelte`, `entity-actions.svelte.ts`, and `guest-sound-bite-handler.ts`.
- `apps/web/src/routes/(app)/layout.route.test.ts`: update mocks and verify lazy Oracle / random-source failure and retry paths.
- `apps/web/scripts/check-entry-graph.mjs` + `apps/web/scripts/check-entry-graph.test.js`: add `packages/oracle-engine/src/`, `src/lib/stores/oracle.svelte.ts`, `packages/random-source-engine/src/`, `src/lib/features/random/index.ts`, `src/lib/stores/guest-chat.svelte.ts`, `packages/audio-engine/src/`, and `packages/ai-engine/src/vault-tools.ts` to `ENTRY_GRAPH_DENYLIST`; update `toEqual` test; lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` based on post-build measurement (estimated `~620`).

### Data Contracts & State Flow

- **Svelte 5 Runes**: `proposerDraft`, `soloPlayState`, `oracleShell`, and `guestChatUI` use `$state` only (no `$state` initialised from props). Pass `$state.snapshot(...)` where non-reactive consumers receive objects.
- **Oracle store rule**: existing logic remains in `apps/web/src/lib/stores/oracle/` managers (`ui`, `chat`, `context`, `actions`, `settingsManager`, `revision`). `shell-facade.svelte.ts` is strictly a dependency-free entry seam mirroring `oracle/hooks.ts`.
- **Persistence**: unchanged. `soloPlayState` reads the existing `codex-solo-session:<vaultId>` `localStorage` key read-only; no IndexedDB, OPFS, or schema migration is required.
- **Dependency injection**: `soloPlayState`, `loadConnectionProposer`, `oracleShell`, and `ensureAudioEngineInitialized` accept injected loaders/storage/clock dependencies with production defaults and export both factory/class and default singleton where applicable.

### UI Conventions

- Follow `docs/STYLE_GUIDE.md`: Svelte 5 Runes, Tailwind 4 semantic tokens (`bg-theme-surface`, `text-theme-primary`, `border-theme-border`, `text-theme-muted`), and Iconify utility classes (`class="icon-[lucide--alert-circle] h-4 w-4"`, never `lucide-svelte`).
- Zero UX flash:
  - `SoloSessionBar` chunk starts fetching on mount **only** when `soloPlayState.hasActiveSession` is true; non-solo visitors pay zero bytes and see zero flash. For active solo users, reserve a compact bar skeleton (`min-h-10`) while loading so layout height does not shift.
  - `OracleWindow` / `SidebarPanelHost` already handle async loading (`SidebarPanelHost.svelte` shows `"Loading Panel..."` and a Retry button); keeping `oracleShell.isOpen` synchronous ensures immediate click feedback.
  - `proposerDraft` and `guestChatUI.showChatModal` are synchronous reactive state, so creating a rumor draft or toggling Guest Chat responds on the same frame.

### Key Technical Decisions & Tradeoffs

- **Three PR slices instead of one or two**: bundling PR 1 + PR 2 would touch ~24 files (above the `<= 15–20` non-mechanical file guideline). Three focused slices (15, 13, and 19 files) keep every review small, isolate regressions, and lower the `check-entry-graph.mjs` budget incrementally.
- **Dynamic `import()` of `releases.json` over duplicating a `LATEST_RELEASE_VERSION` constant**: `releases[0].version` (`0.39.0`) intentionally differs from `VERSION` (`0.39.19`), because `hasUnseenMinorRelease` tracks minor releases. Dynamic import removes all `13.17 KiB gz` with zero drift risk.
- **Reading `codex-solo-session:<vaultId>` directly in `soloPlayState`**: avoids pulling `solo-session-engine` into the shell while preserving synchronous `'p'` shortcut and Share-button blocking (plus cross-tab `storage` updates). Tradeoff: the tiny status check duplicates the key shape check (`status === "active"` or non-ended JSON); share the prefix constant from `solo-play-guard.ts` and cover the shared key contract with a test against `SoloSessionStore`.
- **Single-flight promise clearing on rejection**: every lazy loader resets its cached promise in `.catch(...)` (matching `loadConfiguredAIEngine` in `ai-engine-loader.ts:23-26` and `OracleStore.loadAdventureManager` in `oracle.svelte.ts:298-301`) so transient offline or chunk-load errors never permanently wedge a feature.
- **Keep `vault-engine` (`marked`, `js-yaml`, `dexie`) and `zod` out of scope**: deferring them requires restructuring vault parsing and schema validation, far beyond #6502's shell-deferral scope.

### Blast-Radius Caller Check

- **Proposer (`proposer.svelte.ts`, `oracle/hooks.ts`)**: `EntityProposals.svelte`, `DetailProposals.svelte`, `ProposalHistory.svelte`, `DetailChatsTab.svelte`, `VaultControls.svelte`, `MobileCreateEntitySheet.svelte`, `oracle/revision-manager.svelte.ts`, `oracle/context-manager.svelte.ts`. Impacted tests to verify: `proposer.svelte.test.ts`, `oracle/hooks.test.ts`, `oracle/tests/gm-secrecy-outputs.test.ts` (if `context-manager` / `revision-manager` changed), `layout.route.test.ts`.
- **Solo (`solo-play-guard.ts`, `solo-session.svelte.ts`, `solo-session-instance.ts`)**: `VaultActionsMenu.svelte`, `P2PStatus.svelte`, `utility-items.ts`, `map-page-controller.svelte.ts`, `PlayPage.svelte`, `Solo*` components, `help-runtime.ts`. Re-exporting constants and `soloPlayGuard` preserves all callers; run `SoloSessionBar.test.ts`, `SoloSessionBar.svelte.test.ts`, and `solo-play-guard` / `solo-session.svelte` tests explicitly if not auto-selected.
- **Oracle / random / guest-chat / audio**: `quicknote.svelte.ts`, `world.svelte.ts`, `guest-chat.svelte.ts`, `nav-items.ts`, `GlobalModalProvider.svelte`, `DetailSoundBite.svelte`, `entity-actions.svelte.ts`, `guest-sound-bite-handler.ts`, `AISettings.svelte` (if `DEFAULT_CF_IMAGE_MODEL` stays re-exported from `@codex/oracle-engine`, zero change needed). Run `lazy-ai-engine-services.test.ts`, `oracle/tests/action-manager.test.ts`, `quicknote.svelte.test.ts` (if present), and `check-entry-graph.test.js`.
- **Cross-layer contract note**: because PR 2 relies on `codex-solo-session:<vaultId>` written by `SoloSessionStore` and read by `soloPlayState`, include one real contract test exercising both together (no mocked reader) verifying active, ended, malformed JSON, and cross-tab updates. Similarly, PR 1 includes a test verifying `loadConnectionProposer()` registers and executes `CONNECTION_REMOVED` replay against the real `vaultEventBus` + `oracle/hooks.ts` contract (mocking only IndexedDB/network).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: cold visit to `/` loads none of the deferred chunks. Idle warmup (proposer on non-guest vaults), active solo session detection (`LayoutHeader`), `oracleShell.open()`, `triggerAIElevation()`, or opening Sound Bites loads the corresponding chunk once and caches it.
- **Negative / Error Path**: lazy `import()` fails due to offline state, version skew (`isVersionSkewError`), or network error → in-flight promise is cleared so the next click/call retries; `LayoutHeader` renders an inline Retry control for `SoloSessionBar`; `oracleShell.loadOracle()` and `ensureAudioEngineInitialized()` notify via `notificationStore` / caller error state; `releases.json` failure falls back to `VERSION` without blocking boot; `soloPlayState` catches corrupt `localStorage` JSON and treats the session as inactive (fail-safe).
- **Cancellation / Edge Case**:
  - Guest mode: proposer idle warmup, `SoloSessionBar`, and `audio-engine` do not mount/warm for guests; `soloPlayGuard` still reads cleanly.
  - Vault switch or unmount mid-import: `LayoutHeader`, `layout-bootstrap`, and `layout-onboarding` re-check `disposed` / active `vaultId` before mutating state or showing stale UI.
  - `CONNECTION_REMOVED` fired before proposer finishes loading: queued/replayed after `loadConnectionProposer()` resolves, unless the vault was deleted or switched meanwhile.
  - Duplicate concurrent clicks (`oracleShell.open()` twice, `loadConnectionProposer()` twice): deduplicated via single-flight promise.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice 1 — Defer Proposer & `releases.json` (15 files, single surface: `(app)` shell)

- [ ] **Task 1.1: Tests first** — Add `proposer-draft.svelte.test.ts` and extend `oracle/hooks.test.ts` for `loadConnectionProposer()` (success, concurrent single-flight, rejection resets cache for retry). Add tests in `layout.route.test.ts` covering `releases.json` lazy load (success + fallback to `VERSION` on failure) and `CONNECTION_REMOVED` replay.
- [ ] **Task 1.2: Implement proposer seam** — Add `proposer-draft.svelte.ts`, extend `oracle/hooks.ts`, update `revision-manager.svelte.ts`, `context-manager.svelte.ts`, `proposer.svelte.ts`, `VaultControls.svelte`, `MobileCreateEntitySheet.svelte`, remove `(app)/+layout.svelte:5`, and add `CONNECTION_REMOVED` relay + idle warmup in `layout-bootstrap.svelte.ts`.
- [ ] **Task 1.3: Defer `releases.json`** — Replace static import in `layout-onboarding.svelte.ts` with guarded dynamic `import()` and `VERSION` fallback.
- [ ] **Task 1.4: Entry-graph gate** — Add `packages/proposer/src/`, `node_modules/@google/generative-ai/`, and `src/lib/content/changelog/releases.json` to `ENTRY_GRAPH_DENYLIST` in `check-entry-graph.mjs`, update `check-entry-graph.test.js`, run `cd apps/web && bun run build`, and lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` from `750` to measured + ~6–7% headroom (estimated `~705`).
- [ ] **Task 1.5: Review & Gate** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, record stamp with `bun scripts/codex-review-stamp.mjs`, and run Section 4 checks.

### PR Slice 2 — Split `soloPlayGuard` & Defer `SoloSessionBar` (13 files, single surface: `(app)` header/solo guard)

- [ ] **Task 2.1: Tests first** — Add `solo-play-state.svelte.test.ts` including a contract test with `SoloSessionStore` (active, ended, corrupt JSON, cross-tab `storage` event, guest mode). Add `LayoutHeader` / `layout.route.test.ts` cases for lazy `SoloSessionBar` mount, failure retry UI, and unmount cancellation.
- [ ] **Task 2.2: Split lightweight guard** — Move constants to `solo-play-guard.ts`, re-export from `solo-session.svelte.ts`, add `solo-play-state.svelte.ts`, re-export `soloPlayGuard` from `solo-session-instance.ts`, and update imports in `(app)/+layout.svelte`, `VaultActionsMenu.svelte`, `P2PStatus.svelte`, and `utility-items.ts`.
- [ ] **Task 2.3: Lazy `SoloSessionBar`** — Gate dynamic `import("#lib/components/solo/SoloSessionBar.svelte")` in `LayoutHeader.svelte` on `soloPlayState.hasActiveSession && !sessionModeStore.isGuestMode`, with height reservation while loading and inline Retry button on failure.
- [ ] **Task 2.4: Entry-graph gate** — Add `packages/solo-session-engine/src/` and `src/lib/stores/solo-session-instance.ts` to `ENTRY_GRAPH_DENYLIST`, update `check-entry-graph.test.js`, run `cd apps/web && bun run build`, and lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` to measured + ~6–7% headroom (estimated `~690`).
- [ ] **Task 2.5: Review & Gate** — Run `codex-review` (Sweeps 0–8), record stamp, and run Section 4 checks.

### PR Slice 3 — Defer Oracle Facade, Random Sources, Guest Chat Flag & Audio Engine (19 files, single surface: `(app)` shell seams)

- [ ] **Task 3.1: Tests first** — Add `shell-facade.svelte.test.ts` and `audio-engine-loader.test.ts` covering success, single-flight deduplication, rejection clearing/retry, and `undo()` / `open()` before Oracle loads. Update `layout.route.test.ts` for deferred random-source loading (including vault-switch cancellation and load failure).
- [ ] **Task 3.2: Implement lightweight seams** — Add `oracle/shell-facade.svelte.ts`, `lib/config/image-defaults.ts`, `stores/ui/guest-chat-ui.svelte.ts`, and `services/audio-engine-loader.ts`.
- [ ] **Task 3.3: Rewire shell edges** — Update `(app)/+layout.svelte`, `layout-bootstrap.svelte.ts`, `GlobalModalProvider.svelte`, `quicknote.svelte.ts`, `world.svelte.ts`, `guest-chat.svelte.ts`, `nav-items.ts`, `DetailSoundBite.svelte`, `entity-actions.svelte.ts`, and `guest-sound-bite-handler.ts`.
- [ ] **Task 3.4: Entry-graph gate** — Add `packages/oracle-engine/src/`, `src/lib/stores/oracle.svelte.ts`, `packages/random-source-engine/src/`, `src/lib/features/random/index.ts`, `src/lib/stores/guest-chat.svelte.ts`, `packages/audio-engine/src/`, and `packages/ai-engine/src/vault-tools.ts` to `ENTRY_GRAPH_DENYLIST`, update `check-entry-graph.test.js`, run `cd apps/web && bun run build`, and lower `ROUTE_GZIP_BUDGETS_KB["/(app)"]` to measured + ~6–7% headroom (estimated `~620`).
- [ ] **Task 3.5: Review & Gate** — Run `codex-review` (Sweeps 0–8), record stamp, and run Section 4 checks.

### Optional Follow-Up (Not in #6502 Slices 1–3)

- Defer `EntityTemplate` (`17.51 KiB gz`), `EmbeddedEntityView.svelte` inside `EntityExplorerWorkspace.svelte:2` (`3.53 KiB gz`), `QuickNoteScratchpad` / `LazyMarkdownEditor` (`2.21 KiB gz` + inlined components), and split `sanitizeId` out of `utils/markdown.ts` to release `dompurify` (`13.48 KiB gz`).

---

## 4. Verification Gate

Run per PR slice (impacted-only; never full-repo `bun run test` / `bun run lint` / `bun run lint:types`):

```bash
bun run test:changed
# Impacted consumer tests (run explicitly if not auto-selected by test:changed):
# PR 1:
#   bunx vitest run src/lib/stores/proposer.svelte.test.ts src/lib/stores/oracle/hooks.test.ts src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts  (in apps/web)
# PR 2:
#   bunx vitest run src/lib/components/solo/SoloSessionBar.test.ts src/lib/components/solo/SoloSessionBar.svelte.test.ts  (in apps/web)
# PR 3:
#   bunx vitest run src/lib/stores/oracle/lazy-ai-engine-services.test.ts src/lib/stores/oracle/tests/action-manager.test.ts  (in apps/web)
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
cd apps/web && bun run build   # executes scripts/check-entry-graph.mjs against the production build
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
