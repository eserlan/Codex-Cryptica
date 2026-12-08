# Promote Adventure Play Discoveries & Chronicles to Vault Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

During Adventure Play, the Oracle and player invent or discover provisional NPCs (`people`), visited `places`, `provisionalFacts`, and a rolling session chronicle (`storySoFar`). Currently, `AdventureProvisionalFacts.svelte` and `AdventureSurfacePromotion` only surface uncolliding `provisionalFacts`, silently skip any title collisions, and omit `people`, `places`, and `storySoFar` chronicles. Keepers need an explicit, user-reviewed **Promote to Vault** workflow so they can inspect, resolve name/alias conflicts, and save selected adventure discoveries and chronicles as canonical Vault Markdown entities and notes without silent auto-mutation.

### Scope & Boundaries

- **In Scope**:
  - Pure promotion candidate extraction and payload builder covering player-visible `provisionalFacts`, unlinked `people` (`AdventurePerson[]` without `sourceRecordId`), unlinked `places` (`Place[]` without `sourceRecordId`), and `storySoFar` chronicle notes from an `AdventureSession`.
  - Conflict detection against existing Vault entities by normalised `title` **and** `aliases`, giving the user an explicit per-item choice: **Append / Merge** into the existing entity or **Keep Separate** (create a new entity).
  - Curated review modal/drawer UI (`AdventurePromoteToVaultDialog.svelte`) accessible from Adventure Play controls (`AdventureFocusControls.svelte`) and the completion panel (`AdventureCompletionPanel.svelte`).
  - Canonical Vault writes via `createEntity` and `updateEntity` (emitting `BATCH_CREATED` / `ENTITY_UPDATED` so `SearchEngine` indexes them immediately), plus optional `sourceRecordId` back-linking for promoted places and people.
  - Idempotent, marker-guarded append formatting when merging into an existing entity so repeated promotions do not duplicate content.
- **Out of Scope**:
  - Silent background auto-promotion of `people`, `places`, or `storySoFar` (explicitly excluded; user review is required before any Vault write).
  - Promoting `gm-only` provisional facts, `hiddenState`, or unheard `scenarioCollection` truths (player-visible and GM-safe items only, except where the user explicitly reviews their own session chronicle).
  - Rewriting existing `AdventureCreatureImportDialog.svelte` (package pre-play creature import) or `artwork-promotion.ts` (portrait/artwork promotion, which already operates by exact entity ID).
  - Cross-entity graph edge inference beyond entity `content`, `aliases`, and `labels`.

### Acceptance Criteria

- [ ] Opening **Promote to Vault** from an active or completed Adventure session lists selectable candidates across four groups: **People** (`session.people`), **Places** (`session.places`), **Facts & Discoveries** (`session.provisionalFacts` with `visibility === "player-visible"`), and **Chronicle** (`session.storySoFar`).
- [ ] No Vault entity or note is created or modified until the user explicitly confirms in the review dialog; cancelling or closing the dialog leaves Vault state completely unchanged.
- [ ] When a candidate's name or alias matches an existing Vault entity's `title` or `aliases` (case-insensitive, whitespace-normalised), the UI displays the conflicting Vault entity and lets the user choose **Append / Merge** or **Keep Separate** (or skip).
- [ ] Confirming **Keep Separate** calls `createEntity` with the appropriate `EntityType` (`character`, `location`, `faction`, `item`, `event`, or `note`) and Markdown `content`; confirming **Append / Merge** calls `updateEntity` to append a clearly attributed adventure section (guarded by an idempotency marker) and any new aliases without overwriting existing user prose.
- [ ] Created and updated entities are persisted through the Vault store (`EntityWriteMutations`), triggering `BATCH_CREATED` / `ENTITY_UPDATED` so `SearchEngine` indexes them for Oracle and future adventure retrieval.
- [ ] Promoted `Place` and `AdventurePerson` records without a `sourceRecordId` are linked to their resulting Vault entity ID (`linkAdventurePlaceRecord` / `linkAdventurePersonRecord`) on a best-effort basis after Vault persistence succeeds.
- [ ] Switching the active adventure or Vault mid-batch aborts remaining writes cleanly and reports interruption without corrupting the new Vault.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-engine/src/scenario-collection.ts` (and `index.ts`): Add `linkAdventurePersonRecord` alongside `linkAdventurePlaceRecord` to record `person.sourceRecordId` once an NPC is promoted or merged.
  - `apps/web/src/lib/services/adventure/adventure-vault-promotion.ts` (new): Pure candidate extraction (`buildVaultPromotionCandidates`), conflict matching against `title` and `aliases` (`findVaultEntityConflicts`), idempotent Markdown merge formatting (`appendAdventurePromotionContent`), and constructor-DI/port-based executor (`executeVaultPromotion`).
  - `apps/web/src/lib/services/adventure/adventure-vault-promotion.test.ts` (new): Unit tests covering candidate generation, name/alias conflict detection, merge vs keep-separate execution, idempotency, Vault-switch interruption, and zero-mutation cancellation.
  - `apps/web/src/lib/stores/oracle/adventure-scenarios.ts` & `apps/web/src/lib/stores/oracle/adventure-manager.svelte.ts`: Expose `linkPersonRecord(personId, recordId)` delegating to `linkAdventurePersonRecord`.
  - `apps/web/src/lib/components/oracle/adventure/AdventurePromoteToVaultDialog.svelte` (new): Curated review dialog with per-category filtering, selection checkboxes, conflict resolution toggles (`merge` | `separate`), preview, and explicit Confirm / Cancel actions.
  - `apps/web/src/lib/components/oracle/adventure/AdventurePromoteToVaultDialog.test.ts` (new): Component tests covering selection, conflict choice switching, and cancel leaving `createEntity`/`updateEntity` uncalled.
  - `apps/web/src/lib/components/oracle/adventure/AdventureFocusControls.svelte`, `AdventureCompletionPanel.svelte`, and `AdventureSurface.svelte`: Wire the **Promote to Vault** trigger and dialog host, passing constructor-injected Vault/manager dependencies.
- **Data Contracts & State Flow**:
  - **Svelte 5 Runes**: `AdventurePromoteToVaultDialog.svelte` uses `$state` for draft selection, per-item conflict resolution (`Record<string, "merge" | "separate">`), busy/error state, and `$derived` for filtered candidates, conflict counts, and action summaries.
  - **DI Boundaries**: `executeVaultPromotion(candidates, decisions, deps)` accepts an explicit `VaultPromotionDeps` port (`isCurrent`, `getEntities`, `createEntity`, `updateEntity`, `linkPlaceRecord`, `linkPersonRecord`) — no direct singleton imports inside the service, mirroring `FactPromotionDeps` in `adventure-provisional-fact-creator.ts` and `PromotePersonArtworkPorts` in `artwork/artwork-promotion.ts`.
  - **Persistence**: Standard Vault Markdown entities in OPFS/IndexedDB via `oracle.vault.createEntity` and `oracle.vault.updateEntity`; `SearchEngine` indexing happens automatically via `vaultEventBus` (`BATCH_CREATED` / `ENTITY_UPDATED`). Session `sourceRecordId` links persist via `AdventureScenarios.mutate`.
- **UI & Design Tokens**:
  - Tailwind 4 semantic tokens only: `bg-theme-surface`, `bg-theme-bg`, `text-theme-text`, `text-theme-muted`, `border-theme-border`, `bg-theme-primary`, `text-theme-on-primary`, `focus-visible:outline-theme-primary`.
  - Iconify utility classes only (never `lucide-svelte`): `icon-[lucide--book-up]`, `icon-[lucide--user]`, `icon-[lucide--map-pin]`, `icon-[lucide--scroll-text]`, `icon-[lucide--alert-triangle]`, `icon-[lucide--x]`, `icon-[lucide--check]`.

### Key Technical Decisions & Tradeoffs

1. **Dedicated promotion service + dialog rather than overloading `AdventureProvisionalFacts.svelte`**: `AdventureProvisionalFacts.svelte` is already 507 lines (at the Constitution XIV review threshold) and has a `fallow-ignore-file complexity` suppression. Building a focused `adventure-vault-promotion.ts` service and `AdventurePromoteToVaultDialog.svelte` keeps bounded responsibility and leaves existing quick-dismissal behaviour intact while sharing `ENTITY_TYPE_BY_FACT_KIND` mapping.
2. **Normalised `title` + `aliases` conflict index**: Matching only `entity.title` (as `adventure-surface-promotion.ts` currently does) misses entities known under aliases. Indexing both `entity.title` and `entity.aliases` with `trim().replace(/\s+/g, " ").toLocaleLowerCase()` catches alias collisions while letting the user override with **Keep Separate** when two distinct characters share a name.
3. **Marker-guarded append on Merge (`<!-- adventure-promotion:<sessionId>:<candidateKey> -->`)**: Following the idempotent marker pattern in `contested-lore.ts`, appending under a `## Adventure Notes — <adventureTitle>` heading with an HTML comment marker prevents duplicate appends if the user retries after a partial failure, while preserving all existing entity `content` and frontmatter.
4. **Deduplication between `people`/`places` and `provisionalFacts`**: When a `ProvisionalFact` with `kind === "person"` or `kind === "place"` is already represented in `session.people` (`linkedFactIds`) or `session.places`, `buildVaultPromotionCandidates` merges their summaries into a single candidate per person/place so the user is not prompted twice for the same NPC or location.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: User opens **Promote to Vault**, reviews 3 candidates (1 new NPC, 1 colliding place resolved as **Append / Merge**, 1 `storySoFar` chronicle note), and clicks **Save to Vault**. `createEntity` creates the NPC and chronicle `note`, `updateEntity` appends to the existing place, `SearchEngine` indexes all three, `sourceRecordId` links update on the session, and a summary toast confirms the count.
- **Negative / Error Path**:
  - `createEntity` or `updateEntity` rejects (e.g., OPFS/IndexedDB write failure): halt or record per-item failure, keep already-written items marked, surface an inline error banner in the dialog without closing it, and do not link `sourceRecordId` for failed items.
  - Vault is uninitialised or read-only/guest mode: disable the **Save to Vault** action and show a clear inline message explaining that a writable Vault is required.
- **Cancellation / Edge Case**:
  - User clicks **Cancel**, presses `Escape`, or closes the dialog: zero calls to `createEntity`, `updateEntity`, `linkPlaceRecord`, or `linkPersonRecord`.
  - Empty session (no `people`, `places`, `provisionalFacts`, or `storySoFar`): show an accessible empty state ("Nothing new to promote from this adventure yet") with **Close** only.
  - Active adventure or Vault changes mid-batch (`!deps.isCurrent()`): stop immediately before the next write, return `{ interrupted: true }`, and notify the user without mutating the newly selected Vault.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Write failing unit tests in `packages/adventure-engine/tests/scenario-collection.test.ts` (for `linkAdventurePersonRecord`), `apps/web/src/lib/services/adventure/adventure-vault-promotion.test.ts` (candidate extraction, title/alias conflicts, merge vs separate, idempotency, Vault-switch interruption, and error handling), and `AdventurePromoteToVaultDialog.test.ts` (selection, conflict toggle, and zero-mutation cancel).
- [ ] **Task 2: Engine & Store Links** — Add `linkAdventurePersonRecord` in `packages/adventure-engine/src/scenario-collection.ts` (exported from `index.ts`) and wire `linkPersonRecord` on `AdventureScenarios` / `AdventureManager`.
- [ ] **Task 3: Promotion Service** — Implement `adventure-vault-promotion.ts` with constructor/port DI (`buildVaultPromotionCandidates`, `findVaultEntityConflicts`, `appendAdventurePromotionContent`, `executeVaultPromotion`), reusing `ENTITY_TYPE_BY_FACT_KIND`.
- [ ] **Task 4: UI Integration** — Create `AdventurePromoteToVaultDialog.svelte` using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify `icon-[lucide--*]` classes; wire triggers in `AdventureFocusControls.svelte`, `AdventureCompletionPanel.svelte`, and `AdventureSurface.svelte`.
- [ ] **Task 5: Edge Cases & Polish** — Verify empty states, read-only/guest guardrails, keyboard focus restoration on close, and `Escape` handling.
- [ ] **Task 6: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 7: Verification Gate** — Run impacted-only validation checks.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # inside apps/web
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
