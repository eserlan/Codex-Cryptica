# Mini-Spec: #5556 — Fix Stale `focusTitle` Carryover & False `empty` Candidate Omissions

## Problem Statement

Live staging Oracle diagnostic snapshots surfaced two retrieval bugs:

1. **Stale `focusTitle` hijacking explicit topic queries**:
   - Query: `"Who is the current king of Pagen in year 640"`
   - Produced `effectiveSearchQuery: "Who is the current king of Pagen in year 640 (about Summer Solstice - year 640)"` with `focusTitle: "Summer Solstice - year 640"`.
   - Appending the stale `focusTitle` boosted `summer-solstice-year-640` to #1 (`3.04`), crowding out `Pagen` and its reign/leadership notes.
2. **False `reason: "empty"` candidate omissions**:
   - Turn 1: `king-halrik-of-pagen` matched by title (`1.0196`) and was `omitted` with `reason: "empty"`.
   - Turn 2: `summer-solstice-year-640` was `delivered` in Turn 1, then `omitted` with `reason: "empty"` in Turn 2.

## Root Causes

### 1. `conversation-focus.ts` — Over-broad subject-omitting follow-up detection

- `CONTEXTUAL_FOLLOWUP` matches `in year \d+` anywhere in the query, classifying `"Who is the current king of Pagen in year 640"` as a subject-omitting follow-up.
- `namesExplicitEntity` only checks exact full `entity.title` and `entity.aliases`. If the vault entity is titled `"Kingdom of Pagen"` (or `"Pagen"` is not an exact standalone title), `namesExplicitEntity` returns `false`, and the stale prior-turn anchor (`Summer Solstice - year 640`) is appended.

### 2. `context-manager.svelte.ts` + `context-retrieval.service.ts` — Snapshot hydration gap & connection-only entities dropped as `empty`

- **Snapshot hydration gap**: `OracleContextManager.getExecutionContext()` passes `vault.entities` as `$state.snapshot(s.vault.entities)` (a detached clone, also structured-cloned across Comlink when running in the Oracle worker). Calling `vault.loadEntityContent(id)` mutates the live `s.vault.entities[id]` on the main thread, **not** the snapshot passed into `DefaultContextRetrievalService.retrieveContext()`. Any entity whose body was not already hydrated before `getExecutionContext()` ran remained `content: ""` in the snapshot and was omitted with `reason: "empty"`.
- **Missing preload IDs**: `candidateIds` in `retrieveContext()` omitted `pinned`, `explicitSubject`, and `primaryEntityId`.
- **Connection-only entities dropped early**: `addEntityToContext()` checked `if (!mainContent && !isEnrichment)` and returned `reason: "empty"` _before_ collecting outbound/inbound connections, dropping stub entities whose facts live in connections/relationships.

## Plan

1. **`packages/oracle-engine/src/conversation-focus.ts`**:
   - Add `hasExplicitNamedSubject(query)` to detect explicit named subjects in prepositional phrases (e.g. `king of Pagen`, `in Ashford`, `of the Iron Empire`) while excluding generic time/anaphora words (`year`, `time`, `this`, `that`, etc.).
   - Extend `namesOf(entity)` (or `explicitNamesOf(entity)`) to also match the core polity/subject name when an entity title uses a standard prefix like `Kingdom of Pagen` / `The Empire of ...`.
   - Suppress subject-omitting carryover in `resolveConversationFocus` whenever either `namesExplicitEntity` or `hasExplicitNamedSubject(query)` is true.
2. **`packages/schema/src/ai.ts`**:
   - Broaden `VaultMinimal.loadEntityContent` return type to `Promise<void | { content?: string; lore?: string }>` (backward compatible).
3. **`apps/web/src/lib/stores/oracle/context-manager.svelte.ts`** (and `guest-chat.svelte.ts` if applicable):
   - Wrap `loadEntityContent` so that after awaiting `s.vault.loadEntityContent(id)`, it returns `{ content: entity.content, lore: entity.lore }` from the live vault store.
4. **`packages/ai-engine/src/context-retrieval.service.ts`**:
   - Include `pinned`, `explicitSubject`, and `primaryEntityId` in `candidateIds` preloading.
   - Add a small helper `hydrateEntityContent(vault, id)` that awaits `vault.loadEntityContent(id)` and, if it returns `{ content?, lore? }`, merges those fields into `vault.entities[id]` (used for both style entity and all candidates).
   - In `addEntityToContext`, build `connectionContext` before checking emptiness; only omit with `reason: "empty"` when both `mainContent` and `connectionContext` are empty.

## Test Cases

- `packages/oracle-engine/src/conversation-focus.test.ts`:
  - Explicit query `"Who is the current king of Pagen in year 640"` with prior turn on `"Summer Solstice - year 640"` returns `null` (both when `"Pagen"` is titled `"Kingdom of Pagen"` and when `"Pagen"` is not an exact entity title, and for lowercase `"pagen"` matching `"Kingdom of Pagen"`).
  - Genuine subject-omitting follow-ups (`"Who would be the king in year 640?"`, `"Really? In the year 640?"`) still carry the polity focus forward.
- `packages/ai-engine/src/context-retrieval.service.test.ts`:
  - Detached snapshot `vault.entities` where `loadEntityContent` returns `{ content, lore }` hydrates `vault.entities[id]` and delivers the candidate instead of omitting it as `empty`.
  - Entity with empty body (`content: ""`, `lore: ""`) but valid connections is delivered with its connections instead of omitted as `empty`.
  - Entity with neither body nor connections is still omitted with `reason: "empty"`.
  - `pinned` and `explicitSubject` IDs are included in `loadEntityContent` preloading.
- `apps/web/src/lib/stores/oracle.svelte.test.ts`:
  - `context.vault.loadEntityContent(id)` returns `{ content, lore }` after loading from the live vault store.
