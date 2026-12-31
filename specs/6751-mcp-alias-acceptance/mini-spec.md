# MCP: End-to-End Alias & Rename Continuity Acceptance Tests Mini-Spec

**Issue**: [#6751](https://github.com/eserlan/Codex-Cryptica/issues/6751) (Final slice of Epic [#6747](https://github.com/eserlan/Codex-Cryptica/issues/6747): MCP entity alias management and rename continuity)
**Related**: [#6746](https://github.com/eserlan/Codex-Cryptica/issues/6746) (P1 open bug: `stored` writes disappearing after reconnect or cloud load)
**Status**: Ready for implementation (branch from tip of `origin/feat/6750-s2-rename-preserve-alias-worker`, or `staging` once `#6748`–`#6750` merge)
**Depends on**:

- [#6748](https://github.com/eserlan/Codex-Cryptica/issues/6748) (`origin/feat/6748-mcp-alias-reads-search` — alias reads & alias-aware search, `matchedBy`, `matchedAlias`, `ambiguousMatch`, `ambiguousCount`)
- [#6749](https://github.com/eserlan/Codex-Cryptica/issues/6749) (`origin/feat/6749-s2-alias-edits-engine-web`, `origin/feat/6749-s3-alias-edits-worker` — `create_entity.aliases`, `Snapshot.aliases`, `update_entity_aliases`, `MAX_ENTITY_ALIASES = 16`)
- [#6750](https://github.com/eserlan/Codex-Cryptica/issues/6750) (`origin/feat/6750-s1-rename-preserve-alias-engine-web`, `origin/feat/6750-s2-rename-preserve-alias-worker` — `update_entity.preserveOldTitleAsAlias`, `planTitleRenameAliases`, `canonicalEditPayload`)

---

## 1. Specification (What & Why)

### Problem Statement

Slices `#6748`–`#6750` implemented alias reads, alias-aware search, `create_entity.aliases`, revision-safe `update_entity_aliases`, and atomic `update_entity` rename with `preserveOldTitleAsAlias` across `packages/schema`, `packages/chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay` (including `smoke.mjs` and the updated 17-tool `tools/list` assertion in `publishing-vault.acceptance.test.js`). Each slice has unit and focused tests, but no single acceptance suite verifies the full end-to-end alias and rename continuity workflow across both the web/service-worker/reconciliation layer and the MCP Worker wire layer—including foreground/background transitions, reconnects, vault switching, simulated cloud reload, durable `stored` vs `saved` semantics (`#6746`), and live ChatGPT connector schema discovery.

This final slice adds one self-contained automated CI acceptance suite driven by a single disposable synthetic vault fixture (never touching or mutating the real publishing vault), plus a concise post-deploy operator runbook in `apps/workers/mcp-relay/README.md` documenting the real publishing use case (`Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell`) and manual ChatGPT connector schema verification.

### Scope & Boundaries

- **In Scope**:
  - One shared synthetic disposable-vault fixture at `fixtures/mcp/alias-continuity-vault.json` covering NPCs, pre-existing aliases, `[[Old Title]]` wiki links, graph edges, an alias collision pair, a 16-alias-cap boundary entity, a hidden GM-only NPC (`visibility: "hidden"` + `gmOnlyLore`), and a separate-vault isolation sentinel.
  - Automated web/SW/reconciliation/lifecycle contract suite in `apps/web/src/lib/stores/chat-bridge-alias-continuity.contract.test.ts` exercising:
    - Foreground `ChatBridgeConnection` + `createVaultNoteSource` + `vaultWriter` + `vaultAliasWriter` + `vaultCreator` (RW & RO grants).
    - Background service worker `handleChatPush` + real `fake-indexeddb` + `cacheService` + `entityDb` + `ChatBridgeChanges.save()` / `useTheirs()` (verifying `stored` vs `saved` and durable readback).
    - Reconnect (socket drop + re-pair), vault switching (`ChatBridgeStore` + `vaultEventBus` `VAULT_OPENING`/`VAULT_SWITCHED` returning `paused: true`), and simulated cloud load (reloading pre-drain snapshot while a `stored` mutation waits in `CHAT_BRIDGE_CHANGES_PREFIX + vaultId`).
  - Automated MCP Worker wire-layer acceptance suite in `apps/workers/mcp-relay/alias-continuity.acceptance.test.js` running real `apiHandler` (`./mcp.js`), `Relay` (`./relay.js`, via an in-memory DO stub), `ChatBridgeConnection`, and `answerInBackground` against `fixtures/mcp/alias-continuity-vault.json` (tool discovery, schema checks including `fillIn` omitting `revision`/`requestId` on `update_entity_aliases`, RO rejection `-32602`/`403`, foreground & background alias/rename flows).
  - Concise **Alias and rename continuity acceptance runbook (#6751)** in `apps/workers/mcp-relay/README.md` documenting:
    - The real publishing use case (`Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell`), with an explicit rule that automated tests never touch the publishing vault.
    - Manual post-deploy staging checklist for verifying the actual ChatGPT connector schema and tool discovery (`17` RW / `7` RO tools), disposable staging vault end-to-end checks, reconnect/cloud-load/vault-switch checks, `stored` vs `saved` durability (`#6746`), and redacted results reporting.

- **Out of Scope**:
  - Any modification to runtime code in `packages/schema`, `packages/chat-bridge-engine`, `apps/web`, or `apps/workers/mcp-relay` (if an acceptance test exposes a real defect—including under `#6746`—stop and report a minimal reproduction against the relevant bug issue rather than bundling runtime changes here).
  - Accessing, mutating, migrating, or testing against the real publishing vault in automated CI or local test runs.
  - Editing `apps/web/vite.config.ts`, `package.json`, `fixtures/mcp/publishing-vault.json`, `apps/workers/mcp-relay/publishing-vault.acceptance.test.js`, `apps/workers/mcp-relay/publishing-vault.harness.js`, `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts`, or `apps/workers/mcp-relay/smoke.mjs`.
  - Rewriting `[[Old Title]]` wiki links or prose mentions on rename (rename continuity preserves links via aliases; it never rewrites text).
  - Adding per-alias visibility metadata, new IndexedDB stores/versions, OPFS layout changes, or public discovery pages (Constitution XIII does not apply).

### Acceptance Criteria

- [ ] **Synthetic disposable fixture** (`fixtures/mcp/alias-continuity-vault.json`) contains zero real publishing-vault content and models:
  - Disposable vault `alias-test-vault` (`defaultVisibility: "visible"`) and isolation sentinel vault `other-alias-vault`.
  - A linked NPC fixture set (including an entry with a `[[Old Title]]` prose reference and graph `connections` edge pointing at the renamed NPC's ID).
  - A hidden GM-only NPC (`visibility: "hidden"`, non-blank `gmOnlyLore`).
  - Two distinct entries sharing a colliding alias for ambiguity assertions.
  - One entity holding exactly `16` aliases (`MAX_ENTITY_ALIASES`) for cap-overflow rejection testing.
  - One `other-alias-vault` sentinel entry for cross-vault isolation assertions.
- [ ] **Core alias & rename continuity workflow** (verified on both foreground web bridge and MCP Worker wire layer):
  - `create_entity` creates an NPC with initial `aliases` (preserving display casing, deduplicating case/whitespace/NFC-insensitively) and rejects invalid/empty/control-char/`> 16` alias lists (`-32602` at `apiHandler`, `invalid` in engine).
  - `get_entity` and `search_entities` find the NPC by canonical title and by alias; exact alias matches return `matchedBy: "alias"` and `matchedAlias`; `get_entity` never emits a top-level `content` key (`#6516`).
  - `update_entity_aliases` adds and removes aliases additively while preserving unrelated aliases and display casing; rejects empty add+remove, overlapping normalised keys (`add: ["The Shadow"]`, `remove: ["  the  shadow "]`), and edits overflowing `MAX_ENTITY_ALIASES = 16` (`-32602` / `invalid`).
  - `update_entity` with `field: "title"` and `preserveOldTitleAsAlias: true` atomically renames the NPC and appends the old title as an alias; rejects `preserveOldTitleAsAlias` when `field !== "title"` or non-boolean (`-32602` / `invalid`); rejects overflow on the 16-alias entity atomically (neither `title` nor `aliases` changes).
  - Post-rename verification confirms: same entity `id`, same graph `connections`, search finds the NPC by both old and new names (`matchedBy: "alias"` for old name), and `[[Old Title]]` wiki links / prose mentions in referencing notes are untouched.
- [ ] **Collisions, visibility, stale revisions, retries & read-only rejection**:
  - Two entities sharing an alias both appear in `search_entities` with `ambiguousMatch: true` (and `ambiguousCount: 2` on structured responses) without suppressing either result.
  - Renaming or adding an alias on a hidden GM-only NPC keeps `hiddenFromPlayers: true` and `visibility: "hidden"`, with `gmOnlyLore` kept strictly separate from public `text`/`excerpt`.
  - Stale `revision` on `update_entity_aliases` and `update_entity` returns `conflict` with zero mutation.
  - Repeated `requestId` with equivalent payload replays the prior `saved`/`stored` outcome idempotently; reusing `requestId` with a different payload (including `preserveOldTitleAsAlias: true` vs `false`/omitted, or different requested alias display casing) returns `conflict`.
  - Read-only grant (`scope: ["vault:read"]`, `canWrite: false`/absent): `tools/list` returns strictly the 7 read tools (omitting `update_entity_aliases`, `update_entity`, `create_entity`, and all other write tools); `get_entity` omits `revision`; write calls return `-32602 "Unknown tool"` via `apiHandler` and `403` via `Relay` `/read`.
- [ ] **Connector schema & `fillIn` contract verification** (automated Worker test + documented live ChatGPT check):
  - `tools/list` for RW grants returns all `17` tools, including `update_entity_aliases` (required: `["id"]` only—`revision` and `requestId` omitted because `fillIn` fetches/generates them), `update_entity` (with boolean `preserveOldTitleAsAlias`), and `create_entity` (with `aliases` array `maxItems: 16`).
  - `update_entity_aliases` works both when client omits `revision`/`requestId` (relay `fillIn` path) and when a client with legacy schema supplies both.
- [ ] **Lifecycle, `stored` vs `saved`, durable readback & `#6746` checks**:
  - Foreground writes return `status: "saved"` and mutate the active vault immediately; background `handleChatPush` / `answerInBackground` writes return `status: "stored"`, append to `CHAT_BRIDGE_CHANGES_PREFIX + "alias-test-vault"`, and leave `entityDb.graphEntities` / `entityDb.entityContent` untouched until reconciliation.
  - Immediate post-`stored` readback sees pending aliases/renames via `withChanges`, and `ChatBridgeChanges.save()` reconciles them in order, clears the pending queue with `problems: []`, and stays idempotent on close-after-save replay.
  - Offline edit collision against a pending `stored` alias/rename edit surfaces a conflict (`kind: "aliases"` / `kind: "edit"`) without overwriting user work; `useTheirs()` resolves it cleanly (additively for aliases, atomically for rename+alias).
  - Socket reconnect preserves session continuity and reads/writes succeed using fresh revisions after reconnect.
  - Vault switching (`VAULT_OPENING`/`VAULT_SWITCHED` to `other-alias-vault`) refuses reads/writes with `paused: true` and never reads or mutates `other-alias-vault`; switching back restores access.
  - Simulated cloud load (replacing in-memory `entities` with a pre-drain snapshot while a `stored` change sits in `entityDb.appSettings`) verifies the durable pending queue row remains intact and reconciles cleanly when `ChatBridgeChanges.save()` runs—explicitly recording the `#6746` boundary that UI/in-memory reads reflect committed vault state until the queue drains.
- [ ] **Real publishing use case & manual staging runbook documented**:
  - `apps/workers/mcp-relay/README.md` documents the real publishing use case (`Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell`), explicitly forbids automated tests from mutating the publishing vault, and provides a manual post-deploy staging checklist covering live ChatGPT connector schema/tool discovery, disposable-vault checks, reconnect, cloud load, vault switching, and `#6746` reporting.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR Slice Budget**: **4 files** (3 new, 1 edited), **~700–770 added lines**, zero runtime edits, zero UI edits, zero schema or database migrations—fits cleanly in **1 small PR slice** (well within the `<= 8` files and `<= ~600–800` lines target, and mirroring `#6567`'s 4-file footprint).

- **Affected Files**:
  1. `fixtures/mcp/alias-continuity-vault.json` _(new, ~110 lines)_:
     - Single deterministic JSON source of truth shared by both test suites.
     - Contains `vaultId: "alias-test-vault"`, `otherVaultId: "other-alias-vault"`, `defaultVisibility: "visible"`, synthetic NPCs (`clara-ashworth` created via `create_entity`, existing NPC to rename + linking note containing `[[Old Title]]` + graph `connections` edge, colliding alias pair, 16-alias-cap entity, hidden GM-only NPC), `otherVaultEntities` sentinel, and expected search/alias/rename assertions.
     - Contains zero real publishing-vault text or entries.
  2. `apps/web/src/lib/stores/chat-bridge-alias-continuity.contract.test.ts` _(new, ~290 lines)_:
     - Loads `fixtures/mcp/alias-continuity-vault.json` via `readFileSync(resolve(process.cwd(), "../../fixtures/mcp/alias-continuity-vault.json"), "utf8")` (matching `chat-bridge-publishing-labels.fixture.ts`).
     - Reuses real `fake-indexeddb/auto`, `cacheService`, `entityDb`, `handleChatPush`, `ChatBridgeChanges`, `ChatBridgeStore`, `vaultEventBus`, `createVaultNoteSource`, `vaultWriter`, `vaultAliasWriter`, `vaultCreator`, `createEntity`, and `ChatBridgeConnection` (with a compact in-memory `BridgeSocket` stub inside the file).
     - Covers:
       - Foreground RW flow: `create_entity` with aliases → read/search by title & alias (`matchedBy`/`matchedAlias`) → `update_entity_aliases` add/remove → `update_entity` rename with `preserveOldTitleAsAlias: true` → same ID/edges/`[[Old Title]]` untouched → collision (`ambiguousMatch`/`ambiguousCount`) → 16-alias-cap atomic rejection → hidden GM-only NPC secrecy → stale revision & `requestId` replay/mismatch → RO refusal (`canWrite: false`).
       - Background SW flow: `handleChatPush` returns `status: "stored"` while leaving Dexie entity tables untouched → immediate readback via `withChanges` → `ChatBridgeChanges.save()` durable reconciliation + close-after-save idempotency → offline conflict + `useTheirs()` resolution.
       - Lifecycle flows: socket reconnect continuity, vault switching (`VAULT_OPENING`/`VAULT_SWITCHED` → `paused: true`, cross-vault sentinel untouched), and simulated cloud-load snapshot replacement while `CHAT_BRIDGE_CHANGES_PREFIX + "alias-test-vault"` holds a pending `stored` entry.
  3. `apps/workers/mcp-relay/alias-continuity.acceptance.test.js` _(new, ~280 lines)_:
     - Loads `fixtures/mcp/alias-continuity-vault.json` via `readFileSync(new URL("../../../fixtures/mcp/alias-continuity-vault.json", import.meta.url), "utf8")`.
     - Imports `apiHandler` (`./mcp.js`), `Relay` (`./relay.js`), and `chat-bridge-engine` with `// fallow-ignore-next-line boundary-violation` (matching `apps/workers/mcp-relay/worker.test.js:6` and `publishing-vault.harness.js:6`).
     - Uses a compact in-memory `env.SESSIONS` Durable Object stub forwarding to real `Relay` instances (no `unstable_dev` port contention with `worker.test.js`).
     - Covers:
       - RW `tools/list` (`17` tools) vs RO `tools/list` (`7` tools) and exact JSON schema assertions for `update_entity_aliases`, `update_entity.preserveOldTitleAsAlias`, and `create_entity.aliases`.
       - `fillIn` path (omitting `revision`/`requestId` on `update_entity_aliases`) vs legacy explicit `revision`/`requestId` path.
       - Negative schema validation (`-32602`): overlap, `> 16` items, blank/control-char alias, `preserveOldTitleAsAlias` with `field: "content"`, non-boolean `preserveOldTitleAsAlias`.
       - RO rejection (`-32602 "Unknown tool"` via `apiHandler`, `403` via `Relay` `/read`, `revision` omitted on `get_entity`).
       - Foreground `saved` and background `stored` (`answerInBackground`) alias create/edit/rename + read/search continuity, collisions, visibility, stale revision, `requestId` replay/mismatch, and reconnect.
  4. `apps/workers/mcp-relay/README.md` _(edited, ~65 lines added)_:
     - Adds **Alias and rename continuity acceptance runbook (#6751)** covering:
       - Deploy order (`#6748` + `#6749` S1–S2 + `#6750` S1 `apps/web`/SW first, then `#6749` S3 + `#6750` S2 `apps/workers/mcp-relay`).
       - Real publishing use case documented explicitly: `Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell` (with strict rule: automated tests never touch the publishing vault; real renames are run only by the user/operator after disposable-vault checks pass).
       - Live ChatGPT connector schema & tool discovery check (`17` RW / `7` RO tools; confirm `update_entity_aliases` accepts `{ id, add?, remove? }`, `update_entity` advertises `preserveOldTitleAsAlias`, `create_entity` advertises `aliases`).
       - Disposable staging vault manual walkthrough (foreground/background `saved` vs `stored`, reconnect, cloud load, vault switch, and `#6746` observation notes).
       - Redacted results table template for `#6751`.

- **Verified Unchanged Files (no edits required)**:
  - `apps/web/vite.config.ts`: untouched (`schema` alias prevents importing `apps/workers/mcp-relay/mcp.js` from `apps/web` tests).
  - `fixtures/mcp/publishing-vault.json`, `apps/workers/mcp-relay/publishing-vault.acceptance.test.js`, `apps/workers/mcp-relay/publishing-vault.harness.js`, `apps/web/src/lib/stores/chat-bridge-publishing-labels.contract.test.ts`: untouched (`#6567` acceptance suite remains bounded and independent).
  - `apps/workers/mcp-relay/smoke.mjs`: already updated on `origin/feat/6750-s2-rename-preserve-alias-worker` to assert `update_entity_aliases` in `tools/list` and negative validation.
  - All runtime source files under `packages/schema`, `packages/chat-bridge-engine`, `apps/web/src`, and `apps/workers/mcp-relay`.

- **Blast-Radius Caller & Test Check**:
  - Zero production source files are edited, so zero existing callers are impacted.
  - Both new test files (`chat-bridge-alias-continuity.contract.test.ts` and `alias-continuity.acceptance.test.js`) are auto-selected by `scripts/test-changed.mjs` (`bun run test:changed`).
  - Existing alias/rename tests (`alias-edits.test.ts`, `rename-preserve-alias.test.ts`, `chat-bridge-write.test.ts`, `chat-bridge-create.test.ts`, `worker.test.js`, `smoke.mjs`) stay untouched.

- **Data Contracts & State Flow**:
  - No Svelte component changes, no new stores, no IndexedDB/OPFS/`localStorage` schema changes, and **no migration needed**.
  - Exercises exact contracts from `origin/feat/6750-s2-rename-preserve-alias-worker`:
    - `create_entity` (`aliases?: string[]`, max `16`, display casing preserved, deduplicated by `normalizeEntityAliasKey`) → `{ status: "saved" | "stored", id }`
    - `get_entity` → `{ id, title, type, hiddenFromPlayers?, aliases, aliasesOmitted?, labels, text, gmOnlyLore?, connections, revision? }` (never a `content` key)
    - `search_entities` → `{ results: [{ id, title, type, hiddenFromPlayers?, aliases, aliasesOmitted?, matchedBy?, matchedAlias?, ambiguousMatch?, excerpt | gmOnlyExcerpt }], truncated, nextCursor?, ambiguousMatch?, ambiguousCount? }`
    - `update_entity_aliases` (schema requires `["id"]`; relay `fillIn` injects `revision` + `requestId`) → `{ status: "saved" | "stored", id, aliases }` or `invalid | conflict | editing | unavailable | unknown`
    - `update_entity` (`field: "title"`, `preserveOldTitleAsAlias?: boolean`) → `{ status: "saved" | "stored", id }` or `invalid` (`alias_limit_exceeded` / `invalid_old_title`) | `conflict`
  - Background queue state verified in real `fake-indexeddb`: `entityDb.graphEntities`, `entityDb.entityContent`, and `entityDb.appSettings` (`CHAT_BRIDGE_AI_DISABLED_KEY`, `CHAT_BRIDGE_BACKGROUND_KEY`, `CHAT_BRIDGE_CHANGES_PREFIX + "alias-test-vault"`).

- **UI Conventions**: Not applicable (no UI changes).

- **Constitution Alignment**:
  - **I (Library-First)**: Reuses existing `schema`, `chat-bridge-engine`, `apps/web`, and `apps/workers/mcp-relay` modules directly.
  - **II (TDD)** & **X (Coverage)**: Cross-layer contract and wire-layer acceptance tests covering positive, negative, collision, visibility, conflict, idempotency, lifecycle, and RO-rejection paths.
  - **III (Simplicity & YAGNI)**: 4 files (~745 lines), no duplicate harness packages, no `vite.config.ts` hacks.
  - **V (Privacy)**: 100% synthetic disposable fixture in CI; real publishing vault never mutated by tests; verifies `hiddenFromPlayers`, `gmOnlyLore`/`gmOnlyExcerpt` separation, and vault isolation.
  - **VII (User Docs)**: Concise operator runbook and real publishing use case documented in `apps/workers/mcp-relay/README.md`.
  - **VIII (DI)**: Uses constructor-injected `ChatBridgeConnection`, `ChatBridgeChanges`, `ChatBridgeStore`, `createVaultNoteSource`, and `answerInBackground`.
  - **XIII (Discovery Intent Governance)**: N/A (no public discovery page).
  - **XIV (Bounded Responsibility)**: Every new file stays comfortably under 300 lines (well below the 500-line trigger).

### Key Technical Decisions & Tradeoffs

1. **Dedicated `#6751` files instead of growing `#6567` acceptance files**:
   - `chat-bridge-publishing-labels.contract.test.ts` (495 lines) and `publishing-vault.acceptance.test.js` (567 lines) are already at/above the 500-line Constitution XIV trigger. Creating dedicated `#6751` files keeps both suites bounded, fast, and easy to reason about.
2. **Two test files driven by one JSON fixture** (same proven split as `#6567`):
   - `apps/web/vite.config.ts` aliases `schema` directly to `packages/schema/src/index.ts`, which breaks `schema/src/aliases` subpath imports inside `apps/workers/mcp-relay/update.js`. Splitting web/SW/reconciliation (`apps/web`) from `apiHandler`+`Relay` (`apps/workers/mcp-relay`), sharing `fixtures/mcp/alias-continuity-vault.json`, exercises every layer with zero config changes.
3. **Inline compact DO stub inside `alias-continuity.acceptance.test.js`**:
   - `publishing-vault.harness.js` hardcodes `publishingFixture` and lacks `commitAliases`/`aliases`, so keeping a compact ~70-line in-memory `Relay` DO stub inside the new test file avoids touching `#6567`'s harness and avoids creating a 5th file.
4. **Strict `#6746` boundary**:
   - The tests explicitly distinguish `stored` (queued in `entityDb.appSettings`) from `saved` (committed to the active vault) and simulate a pre-drain cloud-load snapshot replacement. If execution uncovers a genuine silent-loss or stranding bug in runtime code, **stop and report it on `#6746`** rather than smuggling runtime fixes into `#6751`.
5. **Real publishing names in runbook only, synthetic names in CI fixture**:
   - Keeps automated tests 100% synthetic and unambiguous while still documenting the real publishing use case (`Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell`) for the human/operator post-deploy verification.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Create NPC with alias → read & search by both names → add/remove aliases → rename with `preserveOldTitleAsAlias: true` → verify same ID, edges, and untouched `[[Old Title]]` links → background `stored` readback → reconnect → `ChatBridgeChanges.save()` durable reconciliation.
- **Negative / Error Paths**:
  - Invalid alias inputs on `create_entity` / `update_entity_aliases` (blank, newline/`\0`, `> 240` chars, `> 16` items, empty `add`+`remove`, overlapping normalised keys) → `-32602` / `invalid`.
  - Invalid `preserveOldTitleAsAlias` (non-boolean or `field !== "title"`) → `-32602` / `invalid`.
  - 16-alias-cap overflow on `update_entity_aliases` and on `update_entity` rename with `preserveOldTitleAsAlias: true` → atomic `invalid` (`alias_limit_exceeded`), neither `title` nor `aliases` modified.
  - Stale `revision` on `update_entity_aliases` or `update_entity` → `conflict`, zero mutation.
  - Reused `requestId` with mismatched payload (`preserveOldTitleAsAlias: true` vs `false`/omitted, or different requested alias display casing) → `conflict`.
  - RO grant (`scope: ["vault:read"]`, `canWrite: false`/absent) → `-32602 "Unknown tool"` via `apiHandler`, `403` via `Relay` `/read`, `revision` omitted on `get_entity`.
  - Cross-vault isolation (`other-alias-vault` sentinel ID/alias) → refused/absent in reads, searches, and writes.
- **Edge & Lifecycle Paths**:
  - Exact alias collision across two distinct entities → both returned with `ambiguousMatch: true` and `ambiguousCount: 2`.
  - Hidden GM-only NPC rename/alias edit → `hiddenFromPlayers: true`, `visibility: "hidden"`, `gmOnlyLore`/`gmOnlyExcerpt` never leaked into public `text`/`excerpt`.
  - Equivalent `requestId` replay (reordered/normalised equivalent lists) → replays prior `saved`/`stored` outcome without double-applying.
  - Offline edit conflict against pending `stored` alias/rename change → preserves user edit, surfaces conflict, resolves cleanly via `useTheirs()`.
  - Close-after-save idempotency → replaying an already-applied `CHAT_BRIDGE_CHANGES_PREFIX + "alias-test-vault"` row performs zero duplicate writes.
  - Vault switch away (`VAULT_OPENING`/`VAULT_SWITCHED`) → returns `paused: true`; switching back restores access without re-pairing.
  - Simulated cloud load with pending `stored` row → pending row persists in `entityDb.appSettings` and applies on `ChatBridgeChanges.save()`.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (`4 files`, `~700–770 added lines`, 0 runtime edits, 0 UI, 0 migrations). Branch from `origin/feat/6750-s2-rename-preserve-alias-worker` (or `staging` once `#6748`–`#6750` merge).

- [ ] **Task 1: Shared synthetic fixture** — Create `fixtures/mcp/alias-continuity-vault.json` (~110 lines) with `alias-test-vault`, `other-alias-vault` sentinel, linked NPC + `[[Old Title]]` note, alias collision pair, 16-alias-cap entity, hidden GM-only NPC, and expected assertions.
- [ ] **Task 2: Web / SW / reconciliation / lifecycle contract test** — Create `apps/web/src/lib/stores/chat-bridge-alias-continuity.contract.test.ts` (~290 lines) covering foreground RW/RO, background `stored` + `withChanges` + `ChatBridgeChanges.save()`/`useTheirs()` + close-after-save idempotency, reconnect, vault switching (`paused: true`), and simulated cloud load (noting any `#6746` discrepancy without bundling runtime fixes).
- [ ] **Task 3: MCP Worker wire-layer acceptance test** — Create `apps/workers/mcp-relay/alias-continuity.acceptance.test.js` (~280 lines) loading `fixtures/mcp/alias-continuity-vault.json` against real `apiHandler`, `Relay` (compact in-memory DO stub), `ChatBridgeConnection`, and `answerInBackground`, covering 17 RW / 7 RO `tools/list`, JSON schema & `fillIn` contract checks, `-32602`/`403` rejections, and foreground/background continuity. Include `// fallow-ignore-next-line boundary-violation` on the test-only `chat-bridge-engine` import.
- [ ] **Task 4: Operator runbook & real publishing use case** — Add the **Alias and rename continuity acceptance runbook (#6751)** section (~65 lines) to `apps/workers/mcp-relay/README.md` documenting `Edith Fellward` / `Edith Marchbank`, `Hester Deepwell` / `Hester Malkin`, `Cuthbert Redvault` / `Cuthbert Riddell`, live ChatGPT connector schema/tool discovery verification, disposable staging vault walkthrough, `#6746` durability checklist, and redacted results table.
- [ ] **Task 5: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD` (or against the stacked base branch before retargeting), resolve findings, and record the stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification gate** — Run the impacted-only checks in Section 4 and check `git diff --shortstat` to confirm the slice budget (`<= 8` files, `<= ~800` lines).

---

## 4. Verification Gate

```bash
# Slice budget check
git diff --shortstat origin/feat/6750-s2-rename-preserve-alias-worker...HEAD

# Impacted-only tests (auto-selects both new acceptance test files)
bun run test:changed

# Direct targeted runs (for explicit confirmation if needed)
# (inside apps/web) bunx vitest run src/lib/stores/chat-bridge-alias-continuity.contract.test.ts
# (repo root) bun run --filter @codex/mcp-relay test -- alias-continuity.acceptance.test.js

# Impacted lint and scoped type-check
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error  # inside apps/web

# Fallow audit (0 introduced findings)
bun run fallow:audit

# Pre-PR review & stamp (Sweeps 0–8)
bun scripts/codex-review-stamp.mjs
```

> **Note**: Automated CI runs strictly against `fixtures/mcp/alias-continuity-vault.json` and never mutates the publishing vault. After `#6748`–`#6750` deploy to staging (web/SW before Worker), execute the manual runbook in `apps/workers/mcp-relay/README.md` to verify live ChatGPT connector schema/tool discovery (`17` RW / `7` RO tools), disposable staging vault continuity, and `#6746` `stored`-write durability, then record redacted results on [#6751](https://github.com/eserlan/Codex-Cryptica/issues/6751).
