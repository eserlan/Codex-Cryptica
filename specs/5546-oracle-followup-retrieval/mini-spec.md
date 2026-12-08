# Oracle Follow-Up Topic Carryover & Polity Recall Mini-Spec

> Issue: [#5546](https://github.com/eserlan/Codex-Cryptica/issues/5546) — `[P1][Oracle] Carry recent conversation topic/entities into follow-up Vault retrieval`

## 1. Specification (What & Why)

### Problem Statement

In multi-turn Lore Oracle conversations, follow-up questions that use pronouns or omit the subject entity search the Vault using only the raw follow-up text, causing retrieval to drift to unrelated records. In addition, title/polity questions such as `"Who is the king of Pagen?"` can stop at a single historical match (`King Kasen`) instead of surfacing closely related governance and reign records for that polity (`pagen-royal-reigns`, `top-leadership-of-pagen`).

### Scope & Boundaries

- **In Scope**:
  - Carry forward recent conversation entity/topic anchors into Vault retrieval when a follow-up turn uses unresolved pronouns (`he`/`him`/`she`/`her`/`it`/`they`/`there`/etc.) or omits a Vault entity (e.g., `"Really? In the year 640?"`, `"Who would be the king in year 640?"`).
  - Strengthen focus resolution in `packages/oracle-engine` so pronoun and subject-omitting follow-ups resolve reliably to the active conversation anchor(s) without being derailed by noisy verbose queries or unrelated FlexSearch hits.
  - Broaden narrow/single-hit polity and title queries in `packages/ai-engine` (`DefaultContextRetrievalService`) by backfilling from the matched polity/anchor entity and its inbound/outbound connections (respecting guest Fog-of-War visibility and the `MAX_CHARS` budget).
  - Unit tests in `packages/oracle-engine` and `packages/ai-engine` covering pronoun follow-ups, subject-omitting follow-ups, explicit topic-switch negative cases, and multi-entity polity/reign recall.
- **Out of Scope**:
  - Changes to IndexedDB chat history schema, OPFS vault storage, or Dexie migrations.
  - UI/composer changes or new slash commands in `apps/web`.
  - Replacing FlexSearch or introducing new third-party NLP dependencies.
  - Altering Adventure Play mode retrieval or guest visibility rules.

### Acceptance Criteria

- [ ] **Pronoun follow-up carryover**: Given turn 1 `"Who's baaaarg"` (resolving to `Baaargh`) and turn 2 `"Tell me as much as you can about him, be elaborate, invent if you need"`, retrieval carries `Baaargh` forward as the primary anchor and does not drift to an unrelated character.
- [ ] **Subject-omitting follow-up carryover**: Given turn 1 `"Who is the king of Pagen?"`, turn 2 `"Really? In the year 640?"`, and turn 3 `"Who would be the king in year 640?"`, retrieval carries `Pagen` forward into the follow-up search rather than dropping it and returning a ruler from another polity.
- [ ] **Explicit topic-switch negative case**: When a follow-up turn explicitly names a different visible Vault entity (e.g., `"What about Rosintas?"` or `"Where was Elira Zöldmező born? Is she old?"`), retrieval does **not** stick to the previous turn's entity and resolves to the newly named entity instead.
- [ ] **Broadened polity/title recall**: Given `"Who is the king of Pagen?"` where `Pagen` is connected to `King Kasen`, `pagen-royal-reigns`, and `top-leadership-of-pagen` (via outbound or inbound links), retrieval surfaces the related governance/reign records alongside `King Kasen` rather than stopping at a single hit.
- [ ] **Guest Fog-of-War preserved**: Hidden/GM-only entities are never carried over as conversation anchors or backfilled via connections when `vault.isGuest` is `true`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

Both `packages/oracle-engine/src/oracle-generator.ts` (695 lines) and `packages/ai-engine/src/context-retrieval.service.ts` (731 lines) are already above the 500-line Constitution XIV review trigger. New logic MUST live in small, focused helper modules rather than expanding those files.

- **Affected Packages / Files**:
  - `packages/oracle-engine/src/conversation-focus.ts`: Extend focus resolution to support:
    - `there` and broader anaphora, plus `creature` in `KIND_KEYWORDS` (so creature NPCs like `Baaargh` are not mishandled).
    - Subject-omitting follow-up detection (short/contextual follow-ups such as `"Really? In the year 640?"` or `"Who would be the king in year 640?"` that name no visible Vault entity while a recent conversation anchor exists).
    - Extracting recent visible anchor entities from the last 2–3 turns (`entityId`, `sourceIds`, or explicit entity mentions in recent user messages) so multi-turn follow-ups retain the polity/topic anchor (`Pagen`) even if an intermediate turn had no `entityId`.
  - `packages/oracle-engine/src/oracle-generator.ts`: Minimal wiring in `retrieveForQuery` / `buildSearchQuery` to pass resolved conversation anchor IDs/titles to `contextRetrieval.retrieveContext` without bloating the method.
  - `packages/ai-engine/src/polity-recall.ts` (new focused helper): Pure helper for broadening narrow/single-hit queries when an explicit subject or anchor entity is present — collects inbound and outbound connected entities (e.g., `pagen-royal-reigns`, `top-leadership-of-pagen`) and optional anchor-title backfill hits while enforcing `isEntityVisible` for guests.
  - `packages/ai-engine/src/context-retrieval.service.ts`: Minimal wiring to:
    - Accept optional `conversationAnchorIds?: string[]` (or reuse `lastEntityId` + anchor fallback) in `retrieveContext` options so carried-over anchors are prioritised ahead of noisy generic hits when no new explicit subject is named.
    - Invoke `polity-recall.ts` when `results.length <= 2` (or when an explicit subject has connected governance/related records not yet in `results`), pre-loading their content before assembling `contextMap`.
  - `packages/oracle-engine/src/conversation-focus.test.ts`: Unit tests for pronoun follow-ups, subject-omitting follow-ups, multi-turn anchor carryover, and explicit topic-switch negative cases.
  - `packages/ai-engine/src/context-retrieval.service.test.ts` (or `packages/ai-engine/src/polity-recall.test.ts`): Unit tests for polity/reign backfill, inbound+outbound connection expansion, guest Fog-of-War filtering, and topic-switch non-stickiness.

- **Data Contracts & State Flow**:
  - Additive optional field on `retrieveContext` options: `{ pinnedEntityIds?: string[]; focusEntityIds?: string[] }`. Existing callers omitting `focusEntityIds` keep identical behaviour.
  - No persistence changes; conversation anchors are derived transiently from `context.chatHistory.messages` (existing `ChatMessage.entityId` / `sourceIds` / `content`).
  - Constructor-based DI preserved in `DefaultContextRetrievalService`.

- **UI & Design Tokens**:
  - N/A (backend/engine retrieval logic only; no Svelte component changes).

### Key Technical Decisions & Tradeoffs

- **Deterministic anchor carryover before LLM query expansion**: Carrying over visible Vault entity IDs/titles from recent turns deterministically avoids extra latency, works offline/when AI expansion is disabled, and prevents misspelled user text (`"baaaarg"`) from failing local NLP extraction.
- **Separate `focusEntityIds` from `pinnedEntityIds`**: Explicit `@` mentions (`pinnedEntityIds`) always win unconditionally; conversation `focusEntityIds` only apply when the current turn does not explicitly name a different Vault entity, preventing topic-switch stickiness.
- **Inbound + outbound connection backfill for narrow hits**: `DefaultContextRetrievalService` currently only expands outbound `entity.connections` for `results.slice(0, 3)`. Expanding both outbound and `vault.inboundConnections` for the matched subject/anchor (bounded by `MAX_CHARS`) surfaces records like `pagen-royal-reigns` that link _to_ `Pagen` without requiring a schema change.
- **Bounded Responsibility (Constitution XIV)**: Placing polity/connection backfill in `packages/ai-engine/src/polity-recall.ts` and keeping follow-up resolution in `packages/oracle-engine/src/conversation-focus.ts` avoids growing `oracle-generator.ts` and `context-retrieval.service.ts`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Pronoun follow-up (`"Tell me as much as you can about him..."`) resolves to `Baaargh` and retrieves `Baaargh` as primary context.
  - Subject-omitting follow-up (`"Who would be the king in year 640?"`) carries `Pagen` forward from recent turns and retrieves `Pagen` plus its reign/leadership records.
  - Polity/title query (`"Who is the king of Pagen?"`) surfaces `King Kasen` plus connected `Pagen` governance/reign records.
- **Negative / Error Path (Topic Switch & Visibility)**:
  - Explicit topic switch: `"What about Rosintas?"` or `"Where was Elira Zöldmező born? Is she old?"` names a different Vault entity, so carryover is suppressed and retrieval targets the new entity.
  - Hidden entity in Guest mode: If the previous anchor or a connected governance record is hidden under Fog-of-War, it is excluded from carryover and backfill.
- **Cancellation / Edge Case**:
  - Empty chat history or cleared conversation: No anchors exist; retrieval behaves as a fresh standalone query.
  - Standalone general question with no recent entity anchor (e.g., `"List all factions"`): Does not fabricate an anchor or force unrelated entities into context.
  - Budget exhaustion (`MAX_CHARS`): Backfilled enrichment records are skipped cleanly once the character budget is reached without truncating pinned or primary entities.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add failing unit tests in `packages/oracle-engine/src/conversation-focus.test.ts` and `packages/ai-engine/src/polity-recall.test.ts` covering:
  - Pronoun follow-up (`"Tell me as much as you can about him..."` -> `Baaargh`).
  - Subject-omitting multi-turn follow-up (`"Really? In the year 640?"` -> `"Who would be the king in year 640?"` carrying `Pagen`).
  - Topic-switch negative cases (explicitly naming a new entity must not stick to the old entity).
  - Multi-entity polity/reign recall (inbound + outbound connections and anchor backfill for `"Who is the king of Pagen?"`).
  - Guest Fog-of-War exclusion for hidden anchors and connected records.
- [ ] **Task 2: Conversation Focus Carryover (`packages/oracle-engine`)** — Extend `conversation-focus.ts` to extract recent visible topic/entity anchors from recent turns and resolve both pronoun and subject-omitting follow-ups; wire into `oracle-generator.ts`.
- [ ] **Task 3: Polity & Anchor Recall (`packages/ai-engine`)** — Implement `packages/ai-engine/src/polity-recall.ts` and wire `focusEntityIds` + inbound/outbound backfill into `DefaultContextRetrievalService.retrieveContext`.
- [ ] **Task 4: Edge Cases & Regression Check** — Verify empty history, standalone queries, `MAX_CHARS` budget limits, and existing `oracle-generator.test.ts` / `context-retrieval.service.test.ts` suites.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute repository quality checks.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
