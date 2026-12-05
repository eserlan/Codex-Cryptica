# Give GM Creative World-Building Freedom Grounded in Vault Facts by Default (#5536) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

During in-character world exploration (for example, asking about a region's ruler or local institutions when Vault records are silent), the GM frequently stonewalls with refusals such as _"I cannot name a single lord or monarch"_ or _"not specified"_, even though `packages/adventure-engine/src/prompt.ts` already includes `Scene & GM IMPROVISATIONAL AUTHORITY`. Conflicting prompt directives — `"never invent canon"` in `stalledSceneLine`, `"state that limit clearly"` in `CHALLENGED EXPLANATIONS`, and `"Do not give a witness knowledge they could not have"` / `witness-limit` guidance — push the model to refuse inventing compatible regional and civic details. By default in Play mode, the GM should creatively invent Vault-consistent world-building details when Vault sources are silent and commit consequential details through supported provisional-fact fields. OOC is a separate player-safe clarification flow that may also establish compatible unspecified facts and persist accepted decisions in session state.

### Scope & Boundaries

- **In Scope**:
  - Scoping anti-invention directives in `packages/adventure-engine/src/prompt.ts` (`stalledSceneLine`, `sceneRecoveryBehavior`, `sceneBehavior` — including `CORE INVARIANTS`, `Scene & GM IMPROVISATIONAL AUTHORITY`, and `CHALLENGED EXPLANATIONS`) so `"never invent canon"` explicitly means never contradicting retrieved Vault records, `historicalAnchor.openMechanisms`, or `GM-ONLY` secrets, rather than prohibiting ordinary unwritten regional/civic details (rulers, post-houses, customs, minor NPCs, landmarks).
  - Instructing the GM in `sceneBehavior` / `sourceBehavior` to ground invented world-building details in retrieved Vault culture, naming, and geography, and commit consequential public details through supported provisional-fact fields (yielding to any canonical Vault record retrieved later) instead of hiding behind _"the NPC doesn't know"_.
  - Updating affected prompt tests, golden fixtures (`packages/adventure-engine/tests/fixtures/prompt-golden/*.golden`), and snapshots (`packages/adventure-engine/tests/__snapshots__/package-prompt.test.ts.snap`), plus adding targeted unit tests for both positive creative-freedom guidance and negative canon/secret/OOC boundaries.
- **Out of Scope**:
  - Changing `AdventureSession` schemas, `provisionalFacts` reducer/storage logic, or Vault retrieval/grounding pipelines.
  - Changing OOC (`packages/adventure-engine/src/ooc.ts` / `buildAdventureOocPrompt`): its existing player-safe flow may establish compatible unspecified details, while preserving Vault canon, unresolved mysteries, hidden secrets, and player agency.
  - Modifying `action-resolution.ts` (`witness-limit` / `non-answer` classification) or `historicalAnchor` open-mechanism enforcement.

### Acceptance Criteria

- [ ] `packages/adventure-engine/src/prompt.ts` (`stalledSceneLine`, `sceneRecoveryBehavior`, `sceneBehavior`) scopes anti-invention rules to canonical Vault records, `historicalAnchor.openMechanisms`, explicitly ambiguous/unresolved source facts, and `GM-ONLY` secrets — without forbidding compatible regional, civic, or everyday world-building details.
- [ ] `sceneBehavior` instructs the GM to invent credible, Vault-consistent details (matching retrieved culture, naming, and geography) when Vault sources are silent on an ordinary world question, and commit consequential new public details using supported fields: `source: "provisional"` for `visiblePatch` facts or `visibility: "player-visible"` for `provisionalFacts`, yielding to any canonical Vault record retrieved later.
- [ ] Witness-limit and `CHALLENGED EXPLANATIONS` guidance distinguishes genuine character ignorance or exhausted investigative leads from GM refusal on ordinary world-building, so the GM does not hide behind _"the NPC doesn't know"_ when a grounded local detail can be established.
- [ ] OOC mode (`buildAdventureOocPrompt` in `packages/adventure-engine/src/ooc.ts`) remains a separate player-safe flow: it may establish compatible unspecified details, while preserving Vault and committed-state canon, unresolved mysteries, hidden secrets, and player agency. It does not inherit Play-only prompt wording.
- [ ] Prompt behaviour stays within `MAX_BEHAVIOR_PROMPT_CHARS` (`24_000`), and all prompt unit tests, golden files, and snapshots pass after regeneration.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-engine/src/prompt.ts`:
    - `stalledSceneLine`: clarify `"never invent canon"` so it forbids contradicting canonical Vault records or leaking `GM-ONLY` secrets, not establishing compatible unwritten scene/world details.
    - `sceneRecoveryBehavior`: align `DIALOGUE LOOP RECOVERY` and `INVESTIGATIVE STALL RECOVERY` so witness knowledge limits apply to privileged/investigative facts rather than blocking ordinary local world-building.
    - `sceneBehavior`: refine `CORE INVARIANTS` (3) Canon, witness-limit phrasing, `Scene & GM IMPROVISATIONAL AUTHORITY`, and `CHALLENGED EXPLANATIONS` so unwritten regional/civic details (rulers, post-houses, customs, minor NPCs, landmarks) are invented consistently with retrieved Vault culture/naming/geography and recorded through supported fields (`visiblePatch.source: "provisional"` or `provisionalFacts.visibility: "player-visible"`), yielding to later canonical Vault records.
  - `packages/adventure-engine/tests/world-entry.test.ts`: update/add assertions covering the clarified improvisational authority, provisional grounding, and canon/secret boundaries.
  - `packages/adventure-engine/tests/scene-pacing.test.ts`: verify `stalledSceneLine` and `MAX_BEHAVIOR_PROMPT_CHARS` budget assertions remain green.
  - `packages/adventure-engine/tests/prompt-golden.test.ts` & `packages/adventure-engine/tests/fixtures/prompt-golden/*.golden`: regenerate golden prompt outputs (`UPDATE_PROMPT_GOLDEN=1`).
  - `packages/adventure-engine/tests/package-prompt.test.ts` & `packages/adventure-engine/tests/__snapshots__/package-prompt.test.ts.snap`: update snapshot (`vitest -u`) and verify package prompt budget/invariants.
  - `apps/web/src/lib/services/adventure/adventure-evaluation-runner.test.ts` & `adventure-multi-scenario-gates.test.ts`: run to confirm no regression in evaluation gates.
- **Data Contracts & State Flow**:
  - No schema or persistence changes; uses existing `visiblePatch` (`source: "provisional"`), `provisionalFacts` (`visibility: "player-visible"`), and `hiddenPatch` contracts in `AdventureSession`.
- **UI & Design Tokens**:
  - N/A (prompt-layer change only; no Svelte component changes).

### Key Technical Decisions & Tradeoffs

- **Prompt-level disambiguation over new runtime flags**: The refusal behaviour stems from conflicting instructions inside `prompt.ts` (`"never invent canon"` vs. `IMPROVISATIONAL AUTHORITY`). Clarifying the scope directly in `prompt.ts` resolves the conflict for all in-character turns without adding new session flags or UI toggles.
- **Preserving `MAX_BEHAVIOR_PROMPT_CHARS` budget**: `allocatePromptBudget` in `packages/adventure-engine/src/context-budget.ts` caps `behavior` at `24_000` characters. Edits to `prompt.ts` must replace or tighten existing clauses rather than appending lengthy new paragraphs.
- **Strict separation of Play vs. OOC**: Keeping `packages/adventure-engine/src/ooc.ts` untouched preserves its separate player-safe flow, which may establish compatible unspecified details as session-scoped provisional facts while preserving Vault and committed-state canon, unresolved mysteries, hidden secrets, and player agency.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: When the player asks an in-character world question not covered by retrieved Vault records (e.g., local ruler, custom, post-house, minor NPC), the prompt directs the GM to invent a credible detail consistent with retrieved Vault lore and commit it using the supported `visiblePatch` or `provisionalFacts` fields.
- **Negative / Boundary Paths**:
  - **Canon / `openMechanisms` / `GM-ONLY` secret protection**: If a source fact is `explicit`, marked `ambiguous`/`unresolved`, listed in `historicalAnchor.openMechanisms`, or gated in `GM-ONLY` state/secrets, the prompt still forbids contradicting or prematurely settling/leaking it.
  - **Prompt budget overflow**: Verify `buildAdventurePrompt` does not truncate `behavior` beyond `MAX_BEHAVIOR_PROMPT_CHARS` in World Entry or package-grounded prompts.
  - **OOC boundary**: Verify `buildAdventureOocPrompt` remains a separate player-safe flow that can establish compatible unspecified details, and does not gain Play-only prompt wording.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — Add/update assertions in `packages/adventure-engine/tests/world-entry.test.ts` and `packages/adventure-engine/tests/scene-pacing.test.ts` for: (a) positive creative-freedom guidance grounded in Vault lore and `provisional` tagging, and (b) negative boundaries (canon, `historicalAnchor.openMechanisms`, `GM-ONLY` secrets, and `MAX_BEHAVIOR_PROMPT_CHARS` budget).
- [ ] **Task 2: Prompt Refinement (`prompt.ts`)** — Update `stalledSceneLine`, `sceneRecoveryBehavior`, and `sceneBehavior` in `packages/adventure-engine/src/prompt.ts` to scope anti-invention rules to canon/secrets/open mechanisms and encourage Vault-consistent provisional world-building.
- [ ] **Task 3: Golden & Snapshot Updates** — Regenerate `packages/adventure-engine/tests/fixtures/prompt-golden/*.golden` (`UPDATE_PROMPT_GOLDEN=1`) and `packages/adventure-engine/tests/__snapshots__/package-prompt.test.ts.snap` (`vitest -u`), and inspect the diffs to confirm only intended wording changed.
- [ ] **Task 4: Evaluation & Edge-Case Verification** — Run `packages/adventure-engine` prompt/evaluation tests and `apps/web/src/lib/services/adventure/adventure-evaluation-runner.test.ts` + `adventure-multi-scenario-gates.test.ts` to confirm no regressions.
- [ ] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 6: Verification Gate** — Execute impacted-only repository quality checks.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # Only if apps/web is affected
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
