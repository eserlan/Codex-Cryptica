# 04 — MCP: Publishing Vault Label Acceptance Test Mini-Spec

**Issue**: [#6567](https://github.com/eserlan/Codex-Cryptica/issues/6567) (WS04 of Epic [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563))
**Status**: Ready for implementation (blocked on PR [#6573](https://github.com/eserlan/Codex-Cryptica/pull/6573) — WS03 Slice 3)
**Depends on**:

- WS01 [#6564](https://github.com/eserlan/Codex-Cryptica/issues/6564) (landed at `c1a5402`)
- WS02 [#6565](https://github.com/eserlan/Codex-Cryptica/issues/6565) (landed at `fdf9aa9`)
- WS03 Slices 1–2 [#6566](https://github.com/eserlan/Codex-Cryptica/issues/6566) (landed at `59b0bfa`, `4906a7b`)
- WS03 Slice 3 (PR [#6573](https://github.com/eserlan/Codex-Cryptica/pull/6573): exposes `update_entity_labels` in `apps/workers/mcp-relay/update.js` and `mcp.js`)

---

## 1. Specification (What & Why)

### Problem Statement

WS01–WS03 delivered label discovery (`list_labels`), label- and type-filtered search (`search_entities`), `create_entity` with initial `labels`, and safe additive/subtractive edits (`update_entity_labels`) across `packages/schema`, `packages/chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay` (once PR [#6573](https://github.com/eserlan/Codex-Cryptica/pull/6573) lands). Each individual workstream has unit and focused contract tests, but nothing yet verifies the full end-to-end publishing-vault workflow — paginated inventory, safe additive classification preserving mixed-case legacy labels, dual-purpose deliverable creation, `all`/`any`/combined query verification, background `stored` readback and foreground reconciliation, and read-only grant rejection — against one shared synthetic publishing-vault fixture across both the app/service-worker layer and the MCP Worker wire layer.

This slice adds a single, self-contained automated CI acceptance suite using a synthetic publishing-vault fixture (never touching real vault data in CI), plus a short post-deploy operator acceptance runbook in `apps/workers/mcp-relay/README.md` for the subsequent live check against the user's authorised publishing vault.

### Scope & Boundaries

- **In Scope**:
  - One shared synthetic publishing-vault fixture at `fixtures/mcp/publishing-vault.json`, containing publishing operations entries, fictional worldbuilding entries, dual-purpose deliverables (`"The Crooked Copper"`, `"Crooked Copper Scenario"`), pre-existing mixed-case and duplicate legacy labels, a hidden GM-only entry (`visibility: "hidden"` + `"hidden"` label + `gmOnlyLore`), and a separate-vault isolation sentinel.
  - Automated CI contract/acceptance suite in `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` exercising the full WS01–WS03 workflow across:
    - **Foreground WebSocket bridge path**: `createVaultNoteSource` + `vaultWriter` + `vaultLabelWriter` + `vaultCreator` + `ChatBridgeConnection` over an in-memory `BridgeSocket` stub (including `canWrite: true` and `canWrite: false`).
    - **Background & reconciliation path**: real `fake-indexeddb` + `cacheService` + `entityDb` + `handleChatPush` (`apps/web/src/lib/service-worker/chat-answers.ts`) + `ChatBridgeChanges.save()` / `useTheirs()` (verifying `stored` readback via `withChanges`, pending-integration state, conflict resolution, and close-after-save idempotency).
  - Automated CI MCP wire-layer acceptance suite in `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` loading the same `fixtures/mcp/publishing-vault.json` against real `apiHandler` (`./mcp.js`), `Relay` (`./relay.js`), `ChatBridgeConnection`, and `answerInBackground` (using an in-memory Durable Object stub so there is no `unstable_dev` port contention with `worker.test.js`).
  - A concise **Publishing vault label acceptance runbook** section in `apps/workers/mcp-relay/README.md` covering the manual post-deploy operator run against the user's authorised publishing vault (staging deploy order, connector refresh, bounded-page inventory, additive edits, verification, and reporting coverage, ambiguous cases, and pending background integration).

- **Out of Scope**:
  - Any modification to application, engine, schema, service-worker, UI, or Worker runtime code (if an acceptance test uncovers a real defect, stop and fix it in a focused bug-fix PR rather than bundling runtime changes here).
  - Accessing, exporting, migrating, or testing against the user's real publishing vault in CI.
  - Automatic global migration or bulk label rewriting of vault entries.
  - Editing `apps/web/vite.config.ts`, `package.json`, `fixtures/adventures/*`, `smoke.mjs`, or existing test files.
  - Saved views, new IndexedDB stores/versions, OPFS layout changes, or public discovery pages (Constitution XIII does not apply).
  - Changing `apps/workers/mcp-relay/fixture.txt` (remains untouched for smoke/pilot compatibility).

### Acceptance Criteria

- [ ] **Shared synthetic fixture** (`fixtures/mcp/publishing-vault.json`) contains no real user data and models:
  - Publishing operations entries: `"Etsy Listing Checklist"` and `"Gumroad Release Plan"`.
  - Fictional worldbuilding entries: NPC `"Agatha Whitcombe"` (`character`) and faction `"Lantern Guild"` (`faction`).
  - Dual-purpose deliverables: `"The Crooked Copper"` (`location`) and `"Crooked Copper Scenario"` (`note`), with `connections` linking `"The Crooked Copper"` and `"Lantern Guild"` to `"Agatha Whitcombe"`.
  - Pre-existing mixed-case legacy labels (including `"Draft-Copy"`, `"NPC"`, `"Storefront"`, `"Tavern"`, `"Zine-Issue-1"`, `"Adventure"`, `"Operations"`, `"Launch"`, `"Innkeeper"`, `"Faction"`, `"Street"`, `"Plot-Twist"`, `"Reference"`) plus mixed-case duplicate `["Draft-Copy", "draft-copy"]` on `"Style Sheet Notes"`.
  - Hidden GM-only entry: `"Harbour Ledger Broker"` (`visibility: "hidden"`, `labels: ["hidden", "NPC", "Plot-Twist"]`, non-blank `gmOnlyLore`).
  - Vault-isolation sentinel in `"other-vault"`: `"Private Other Entry"` (`labels: ["other-vault-only", "publishing"]`).
- [ ] **Scenario 1 — Paginated inventory**: `list_labels` (bounded pages with `limit: 2`, following `nextCursor` until `truncated: false`) returns all 14 initial canonical lowercase labels in deterministic `count` descending, code-unit `label` ascending order, omits `nextCursor` on the final page, omits `hiddenCount` when `0`, reports `hiddenCount: 1` for `npc`, `hidden`, and `plot-twist`, collapses `["Draft-Copy", "draft-copy"]` to `count: 3` (never `4`), and never includes `"other-vault-only"`. Paginated `search_entities` (e.g. `{ labels: ["draft-copy"], limit: 1 }` and `{ type: "note", limit: 2 }`) returns disjoint, deterministic pages sorted by `title` ascending then `id` ascending, with `truncated` and `nextCursor` behaving accurately.
- [ ] **Scenario 2 — Safe additive classification**: `update_entity_labels` classifies publishing operations (`add: ["Publishing"]`), fictional worldbuilding (`add: ["Worldbuilding"]`), and dual-purpose deliverables (`add: ["Publishing", "Worldbuilding"]`):
  - Stores canonical lowercase labels and preserves every pre-existing legacy label (normalised), `id`, `title`, `content`, `gmOnlyLore`, `visibility`, and `connections`.
  - Rejects case-insensitive `add`/`remove` overlap (e.g. `add: ["Publishing"]`, `remove: [" publishing "]`) with `-32602` at `apiHandler` and `{ status: "invalid" }` in the engine.
  - Keeps `update_entity` rejecting `field: "labels"`.
  - Returns `conflict` on a stale `revision` after a concurrent label or text edit.
  - Replays the prior `saved`/`stored` outcome idempotently on repeated `requestId` with equivalent casing/order (e.g. `["Publishing", "Worldbuilding"]` then `["worldbuilding", "publishing"]`), and returns `conflict` when the same `requestId` carries a different payload.
  - Preserves `hiddenFromPlayers: true` on `"Harbour Ledger Broker"` (`visibility: "hidden"`) even if `"hidden"` is removed or `"revealed"` is added, without mutating `entity.visibility`.
- [ ] **Scenario 3 — Dual-labelled deliverable creation**: `create_entity` creates `"Crooked Copper Handout Map"` (`type: "note"`, `labels: ["Publishing", "Worldbuilding"]`, `content`, `gmOnlyLore`) and persists canonical lowercase `["publishing", "worldbuilding"]` in both foreground and background paths. Invalid `labels` payloads are rejected with `-32602` / `invalid`.
- [ ] **Scenario 4 — Full readback & query verification**:
  - `get_entity` on every changed and created entry confirms canonical labels, preserved legacy labels, `text`, `gmOnlyLore`, `hiddenFromPlayers`, and `connections`, and never emits a top-level `content` key (#6516).
  - Label-only `search_entities` with `{ labels: ["publishing", "worldbuilding"], labelMatch: "all" }` returns strictly `["crooked-copper-handout-map", "crooked-copper-scenario", "the-crooked-copper"]` (and `["crooked-copper-scenario", "the-crooked-copper"]` prior to creation), excluding publishing-only, worldbuilding-only, unclassified, hidden, and other-vault entries.
  - Label-only `search_entities` with `{ labels: ["publishing", "worldbuilding"], labelMatch: "any" }` returns strictly the 7-entry union (excluding `"Harbour Ledger Broker"`, `"Style Sheet Notes"`, and `"Private Other Entry"`).
  - Combined `query` + `labels` + `type` succeeds for a lore-only match (`{ query: "smuggler", labels: ["publishing", "worldbuilding"], type: "note" }` → `"crooked-copper-scenario"` with `gmOnlyExcerpt`, never leaking into `excerpt`), a public-text match (`{ query: "harbour", labels: ["publishing", "worldbuilding"], type: "location" }` → `"the-crooked-copper"`), and a non-matching combination (`{ query: "smuggler", labels: ["publishing"], type: "character" }` → `{"results":[],"truncated":false}`).
  - Final `list_labels` counts report 16 distinct canonical labels led by `publishing` (`count: 5`, no `hiddenCount`), `worldbuilding` (`count: 5`, no `hiddenCount`), `draft-copy` (`count: 3`), and `npc` (`count: 2`, `hiddenCount: 1`).
- [ ] **Scenario 5 — Background `stored` mutation → immediate readback → foreground reconciliation**:
  - Real `handleChatPush` + `fake-indexeddb` stores background `update_entity_labels` and `create_entity` mutations under `CHAT_BRIDGE_CHANGES_PREFIX + "pub-vault"` and returns `{ status: "stored" }` without modifying `entityDb.graphEntities` or `entityDb.entityContent`.
  - Immediate follow-up `get_entity`, `search_entities` (`all` / `any`), and `list_labels` reads reflect the pending `withChanges` state right away.
  - Foreground `ChatBridgeChanges.save()` applies pending mutations in order, clears `CHAT_BRIDGE_CHANGES_PREFIX + "pub-vault"`, and leaves `problems: []`.
  - An offline user label edit (`["local-note"]`) colliding with a pending background `update_entity_labels` (`add: ["publishing"]`) surfaces `{ kind: "labels", problem: "conflict" }` without overwriting the user's labels; `useTheirs()` applies the additive delta (`["local-note", "publishing"]`) while preserving unrelated user labels and content. Re-running `save()` on an already-applied row is idempotent (no duplicate rewrite).
- [ ] **Scenario 6 — Read-only grant rejection**:
  - On a read-only/legacy grant (`scope: ["vault:read"]`, `canWrite` absent/`false`), `tools/list` returns strictly `["search_entities", "get_entity", "list_labels"]`.
  - `list_labels`, `get_entity`, and filtered `search_entities` (`all` / `any` / combined) succeed.
  - Calling `update_entity_labels`, `create_entity`, or `update_entity` via `apiHandler` returns JSON-RPC `-32602` (`"Unknown tool"`), and direct `Relay` `/read` returns `403`.
- [ ] **Operator runbook documented**: `apps/workers/mcp-relay/README.md` includes a short post-deploy operator acceptance runbook describing the real-vault manual run (separate from CI), including coverage reporting, ambiguous cases, and pending background integration checks.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Slice Budget**: **4 files** (3 new, 1 edited), zero app/engine/Worker runtime edits, zero UI files, zero schema or database migrations — fits cleanly in **one PR slice** (well within the `<= 10` file target). An optional 5th helper file (`apps/web/src/lib/stores/chat-bridge-publishing-labels.fixture.ts`) may be split out only if the web contract test approaches 500 lines (Constitution XIV).

- **Affected Files**:
  1. `fixtures/mcp/publishing-vault.json` _(new)_: Static, deterministic JSON fixture holding:
     - `vaultId: "pub-vault"`, `defaultVisibility: "visible"`, `otherVaultId: "other-vault"`.
     - `entities`: 8 synthetic records for `pub-vault` (`etsy-listing-checklist`, `gumroad-release-plan`, `agatha-whitcombe`, `lantern-guild`, `the-crooked-copper`, `crooked-copper-scenario`, `harbour-ledger-broker`, `style-sheet-notes`) with `id`, `title`, `type`, `labels`, `visibility`, `content`, `lore`, and `connections`.
     - `otherVaultEntities`: 1 sentinel record (`private-other-entry`) for vault-isolation assertions.
     - `plan`: declarative classification steps (`classifyOps`, `classifyWorldbuilding`, `classifyDual`, `newDeliverable`) and expected initial/final label counts and query ID lists so both test suites assert against one source of truth.
  2. `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` _(new)_:
     - Loads `fixtures/mcp/publishing-vault.json` via `readFileSync(resolve(process.cwd(), "../../fixtures/mcp/publishing-vault.json"), "utf8")` (matching `apps/web/src/lib/stores/oracle/tests/adventure-fixtures.ts`).
     - Uses `import "fake-indexeddb/auto"`, `cacheService`, `entityDb`, `handleChatPush`, `ChatBridgeChanges`, `createVaultNoteSource`, `vaultCreator`, `vaultWriter`, `vaultLabelWriter`, `createEntity`, and `ChatBridgeConnection` (matching `chat-bridge-changes.contract.test.ts` and `chat-answers.contract.test.ts`).
     - Two focused `describe` blocks:
       - **Foreground WebSocket bridge (`ChatBridgeConnection` + `createVaultNoteSource` + writers)**: drives Scenarios 1–4 across an in-memory `BridgeSocket` stub (verifying `setPermissions({ canWrite: true })` and `canWrite: false` refusal on `update_entity_labels` / `create_entity`), plus stale revision conflict, `requestId` mixed-case replay vs payload mismatch conflict, overlapping `add`/`remove` rejection, `visibility: "hidden"` precedence, and vault isolation.
       - **Background service worker (`handleChatPush` + real `fake-indexeddb`) & reconciliation (`ChatBridgeChanges`)**: drives Scenarios 1–5 end-to-end against IndexedDB, verifying `stored` leaves `entityDb.graphEntities`/`entityDb.entityContent` untouched, immediate readback sees `withChanges`, `ChatBridgeChanges.save()` reconciles in order and clears `CHAT_BRIDGE_CHANGES_PREFIX + "pub-vault"`, offline conflict surfaces `{ kind: "labels", problem: "conflict" }` and resolves additively via `useTheirs()`, and close-after-save replay is idempotent.
  3. `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` _(new)_:
     - Loads `fixtures/mcp/publishing-vault.json` via `readFileSync(new URL("../../../fixtures/mcp/publishing-vault.json", import.meta.url), "utf8")`.
     - Imports `apiHandler` from `./mcp.js`, `Relay` from `./relay.js`, and `chat-bridge-engine` with `// fallow-ignore-next-line boundary-violation` (matching `apps/workers/mcp-relay/worker.test.js:6`).
     - Uses a tiny in-memory `env.SESSIONS` Durable Object stub forwarding `/open`, `/claim`, `/read`, `/take`, `/answer`, and WebSocket messages to real `Relay` instances — avoiding `unstable_dev` startup cost and port `8791` contention with `worker.test.js`.
     - Covers:
       - RW `tools/list` (7 tools including `update_entity_labels`) vs RO/legacy `tools/list` (3 tools: `search_entities`, `get_entity`, `list_labels`).
       - Scenario 6 RO grant rejection (`-32602` `"Unknown tool"` via `apiHandler` for `update_entity_labels`, `create_entity`, `update_entity`; `403` via `Relay` `/read`; reads `list_labels`, `get_entity`, filtered `search_entities` succeed).
       - Scenarios 1–4 across real `apiHandler` JSON-RPC validation + `Relay` + foreground `ChatBridgeConnection` (including `-32602` on overlapping `add`/`remove`, invalid `labels` on `create_entity`, and `update_entity` `field: "labels"`).
       - Background `answerInBackground` over real `apiHandler` + `Relay` (`/take` + `/answer`): `stored` label mutation and `create_entity`, immediate `get_entity`/`search_entities`/`list_labels` readback, stale revision conflict, and mixed-case `requestId` replay.
  4. `apps/workers/mcp-relay/README.md` _(edited)_:
     - Add a concise **Publishing vault label acceptance runbook (#6567)** section documenting the manual post-deploy operator validation (separate from CI):
       1. Prerequisites: deploy `apps/web` staging build (WS01–WS03 Slices 1–2) first, then `apps/workers/mcp-relay` staging (including PR `#6573`), then refresh the connector schema in ChatGPT and confirm 7 tools appear for RW grants (3 for RO grants).
       2. Use the user-authorised publishing vault only — never run automated global migrations or touch unrelated legacy labels.
       3. Inventory in bounded `list_labels` and `search_entities` pages; record initial label count, total entities checked, and any ambiguous overlap candidates before editing.
       4. Classify publishing ops as `publishing`, fictional entities as `worldbuilding`, and dual-purpose deliverables (`"The Crooked Copper"`, `"Crooked Copper Scenario"`) as both via additive `update_entity_labels` (using fresh `revision` and `requestId` per call).
       5. Verify every changed entity via `get_entity` (confirming legacy labels, `text`, `gmOnlyLore`, `hiddenFromPlayers`, and `connections` are intact) and verify `search_entities` (`labelMatch: "all"`, `labelMatch: "any"`, combined `query` + `labels` + `type`) plus `list_labels` counts (`count` + `hiddenCount`).
       6. Report coverage (classified vs skipped vs remaining), ambiguous cases deferred to the user, and any pending background `stored` changes awaiting app-open reconciliation.

- **Verified Unchanged Files (no edits required)**:
  - `apps/web/vite.config.ts`: `apps/web` aliases `schema` straight to `packages/schema/src/index.ts`, which intentionally prevents `apps/web` tests from importing `apps/workers/mcp-relay/mcp.js` (which imports `schema/src/labels` and `schema/src/chat-bridge-creation`). Splitting the two test files keeps `vite.config.ts` untouched.
  - `apps/workers/mcp-relay/{mcp.js,update.js,relay.js,worker.test.js,relay.test.js,smoke.mjs}`: Unchanged by WS04 (PR `#6573` delivers the `update_entity_labels` exposure).
  - `packages/chat-bridge-engine/**` and `packages/schema/**`: Unchanged.
  - `apps/web/src/lib/service-worker/chat-answers.ts` and `apps/web/src/lib/stores/chat-bridge*.ts`: Unchanged.

- **Blast-Radius Caller & Test Check**:
  - Zero production source files are modified, so no existing callers outside this PR are impacted.
  - `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` and `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` are both auto-selected by `scripts/test-changed.mjs` (`bun run test:changed`).
  - Existing `chat-bridge-changes.contract.test.ts`, `chat-answers.contract.test.ts`, `worker.test.js`, and `relay.test.js` remain intact and do not duplicate the full publishing-vault fixture workflow.

- **Data Contracts & State Flow**:
  - No Svelte component changes, no new stores, no IndexedDB/OPFS/`localStorage` schema changes, and **no migration needed**.
  - Exercises existing WS01–WS03 contracts verbatim:
    - `list_labels` → `{ labels: [{ label, count, hiddenCount? }], truncated, nextCursor? }`
    - `search_entities` (structured) → `{ results: [{ id, title, type, hiddenFromPlayers?, labels, labelsOmitted?, excerpt | gmOnlyExcerpt }], truncated, nextCursor? }`
    - `get_entity` → `{ id, title, type, hiddenFromPlayers?, aliases, labels, labelsOmitted?, text, gmOnlyLore?, truncated?, connections, connectionsOmitted?, revision? }` (never a `content` key)
    - `update_entity_labels` → `{ status: "saved" | "stored", id, labels, message? }` or `{ status: "invalid" | "conflict" | "editing" | "unavailable" | "unknown", message? }`
    - `create_entity` → `{ status: "saved" | "stored", id, message? }` or conflict/invalid
  - Background persistence verified in real `fake-indexeddb`: `entityDb.graphEntities`, `entityDb.entityContent`, and `entityDb.appSettings` (`CHAT_BRIDGE_BACKGROUND_KEY`, `CHAT_BRIDGE_CHANGES_PREFIX + "pub-vault"`).

- **UI Conventions**: Not applicable (no frontend UI changes).

- **Constitution Alignment**:
  - **I (Library-First)**: Tests reuse existing `schema`, `chat-bridge-engine`, `apps/web` stores/SW, and `apps/workers/mcp-relay` modules without introducing new runtime helpers.
  - **II (TDD)** & **X (Coverage)**: Real cross-layer contract and acceptance tests covering positive, negative, conflict, idempotency, secrecy, isolation, and RO-rejection paths.
  - **III (Simplicity & YAGNI)**: Single shared JSON fixture + two targeted test files + README runbook; zero `vite.config.ts` hacks or duplicate test harnesses.
  - **V (Privacy)**: 100% synthetic fixture in CI; real publishing vault touched only in manual operator runbook; asserts vault isolation and `gmOnlyExcerpt` / `hiddenFromPlayers` secrecy.
  - **VII (User Docs)**: Concise operator runbook added in `apps/workers/mcp-relay/README.md`.
  - **VIII (DI)**: Reuses existing constructor-injected `ChatBridgeConnection`, `ChatBridgeChanges`, `createVaultNoteSource`, and `answerInBackground` seams.
  - **XII (Labels Over Tags)**: Strictly validates `labels` / `list_labels` / `labelMatch` / `update_entity_labels`.
  - **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
  - **XIV (Bounded Responsibility)**: Both new test files stay under 500 lines (optional `.fixture.ts` extraction if web test grows near 500 lines).

### Key Technical Decisions & Tradeoffs

1. **Two targeted test files over one cross-app import**:
   - `apps/web/vite.config.ts` aliases `schema` directly to `packages/schema/src/index.ts`, which breaks `schema/src/labels` and `schema/src/chat-bridge-creation` imports inside `apps/workers/mcp-relay/mcp.js`. Meanwhile `@codex/mcp-relay` has no `fake-indexeddb`/`dexie` dependency. Keeping the web+SW+reconciliation suite in `apps/web` and the `apiHandler`+`Relay` wire-layer suite in `apps/workers/mcp-relay`, both driven from `fixtures/mcp/publishing-vault.json`, exercises every layer with zero config changes and zero boundary violations beyond the repo's existing `worker.test.js` precedent.
2. **In-memory `Relay` DO stub in `publishing-vault.acceptance.test.js` instead of `unstable_dev`**:
   - Avoids port `8791` collision with `worker.test.js` and keeps CI runs fast and deterministic while still running the real `apiHandler`, `readThrough`, `Relay`, `ChatBridgeConnection`, and `answerInBackground` code paths. Full HTTP/OAuth/DO integration remains covered by `worker.test.js` and `smoke.mjs`.
3. **CI synthetic fixture + separate post-deploy operator runbook (locked-in decision)**:
   - Never connects CI to live staging endpoints or user vault data. Real publishing-vault verification happens once after `apps/web` + `mcp-relay` (including PR `#6573`) deploy to staging, following the runbook in `apps/workers/mcp-relay/README.md`.
4. **Canonical `fixtures/mcp/publishing-vault.json` following `fixtures/adventures/` convention**:
   - One JSON source of truth prevents drift between entity titles, legacy labels, expected counts, and query assertions across both suites.
5. **Re-confirm existing `// fallow-ignore-next-line boundary-violation` convention**:
   - Mirrors `apps/workers/mcp-relay/worker.test.js:6` so `bun run fallow:audit` reports zero new findings without loosening `.fallowrc.json` `"workers"` boundary rules.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Full sequence runs cleanly from initial paginated inventory → additive `update_entity_labels` → `create_entity` with mixed-case labels → `get_entity` / `search_entities` (`all`, `any`, combined `query`+`labels`+`type`) / `list_labels` verification → background `stored` readback → foreground `ChatBridgeChanges.save()` reconciliation.
- **Negative / Error Path**:
  - RO grant (`scope: ["vault:read"]`, `canWrite: false`/absent): `update_entity_labels`, `create_entity`, and `update_entity` return JSON-RPC `-32602` (`"Unknown tool"`) via `apiHandler` and `403` via `Relay` `/read`.
  - Overlapping `add`/`remove` after trim+lowercase (`add: ["Publishing"]`, `remove: [" publishing "]`): `-32602` in `apiHandler`, `{ status: "invalid" }` in engine.
  - `update_entity` with `field: "labels"`: rejected (`-32602` / invalid).
  - Invalid `labels` item on `create_entity` (blank, control char, `> 64` chars, non-array): rejected (`-32602` / invalid).
  - Stale `revision` after a concurrent label or text edit: `{ status: "conflict" }`.
  - Reused `requestId` with a different payload: `{ status: "conflict" }`.
  - Cross-vault leak attempt (`get_entity` on `"private-other-entry"`, `search_entities` for `"other-vault-only"`, `list_labels` containing `"other-vault-only"`): refused / absent.
- **Cancellation / Edge Cases**:
  - Duplicate mixed-case legacy labels on one entity (`["Draft-Copy", "draft-copy"]`): counted once (`count: 3`, not `4`).
  - Hidden GM-only entry (`"Harbour Ledger Broker"`, `visibility: "hidden"`): removing `"hidden"` label or adding `"revealed"` leaves `hiddenFromPlayers: true` and `entity.visibility === "hidden"`.
  - Combined lore-only query (`"smuggler"`): matched excerpt appears strictly in `gmOnlyExcerpt`, never in `excerpt`.
  - Idempotent `requestId` replay with equivalent casing/order (`["Publishing", "Worldbuilding"]` vs `["worldbuilding", "publishing"]`): replays `saved`/`stored` without double-applying.
  - Background `stored` mutation pending when the user edits labels offline (`["local-note"]`): `ChatBridgeChanges.save()` preserves the user's labels, reports `{ kind: "labels", problem: "conflict" }`, and `useTheirs()` merges additively to `["local-note", "publishing"]`.
  - Close-after-save idempotency: re-inserting an already-applied `CHAT_BRIDGE_CHANGES_PREFIX + "pub-vault"` row resolves cleanly with zero duplicate `updateEntity` writes.
  - Empty match combined query: returns `{"results":[],"truncated":false}` (never `"{}"`).

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (4 files, 0 runtime code edits, 0 UI, 0 migrations). **Prerequisite**: confirm PR [#6573](https://github.com/eserlan/Codex-Cryptica/pull/6573) is merged onto `staging` before branching.

- [ ] **Task 1: Shared synthetic fixture** — Create `fixtures/mcp/publishing-vault.json` with the 8 `pub-vault` entries, 1 `other-vault` sentinel, mixed-case/duplicate legacy labels, hidden GM-only entry, connections, declarative classification plan, and expected initial/final label counts and query ID lists.
- [ ] **Task 2: Web / SW / reconciliation contract suite** — Create `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts` covering Scenarios 1–5 across both foreground (`ChatBridgeConnection` + `createVaultNoteSource` + `vaultWriter`/`vaultLabelWriter`/`vaultCreator`) and background (`fake-indexeddb` + `cacheService` + `handleChatPush` + `ChatBridgeChanges.save()` / `useTheirs()` / close-after-save idempotency), plus visibility precedence, vault isolation, and RO refusal. Extract a `.fixture.ts` helper only if the file nears 500 lines.
- [ ] **Task 3: MCP Worker wire-layer acceptance suite** — Create `apps/workers/mcp-relay/publishing-vault.acceptance.test.js` loading `fixtures/mcp/publishing-vault.json` against real `apiHandler`, `Relay` (with an in-memory DO stub), `ChatBridgeConnection`, and `answerInBackground`, covering Scenarios 1–4, background `stored` readback, and Scenario 6 (RO `tools/list`, `-32602`, `403`). Include `// fallow-ignore-next-line boundary-violation` on the test-only `chat-bridge-engine` import.
- [ ] **Task 4: Operator acceptance runbook** — Add the concise **Publishing vault label acceptance runbook (#6567)** section to `apps/workers/mcp-relay/README.md` covering post-deploy staging checks against the user's authorised publishing vault (coverage, ambiguous cases, pending background integration, no automated global migration).
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only commands in Section 4 and report exact results (noting live operator run remains deferred until post-deploy).

---

## 4. Verification Gate

```bash
# Impacted-only tests (auto-selects both new acceptance test files)
bun run test:changed

# Explicit direct runs for clarity if needed
# (inside apps/web) bunx vitest run src/lib/stores/chat-bridge-publishing-labels.contract.test.ts
# (repo root) bun run --filter @codex/mcp-relay test -- publishing-vault.acceptance.test.js

# Impacted lint and scoped type-check
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error  # inside apps/web

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0–8 on git diff origin/staging...HEAD)
bun scripts/codex-review-stamp.mjs
```

> Note: Automated CI runs solely against `fixtures/mcp/publishing-vault.json`. After `apps/web` and `apps/workers/mcp-relay` (including PR [#6573](https://github.com/eserlan/Codex-Cryptica/pull/6573)) deploy to staging, run the manual operator runbook in `apps/workers/mcp-relay/README.md` against the user's authorised publishing vault and record redacted coverage, ambiguous cases, and pending background integration results on [#6567](https://github.com/eserlan/Codex-Cryptica/issues/6567).
