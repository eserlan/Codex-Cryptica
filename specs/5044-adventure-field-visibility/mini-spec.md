# Field-Level Visibility in Adventure JSON v1 Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In `adventure-json/v1`, `visibility` applies only to whole records (`"player-visible"` or `"gm-only"`). When a player-visible record (such as an actor, scene, encounter, clue, rumour, item, location, faction, or ending) contains specific fields that should remain GM-only (for example an actor's hidden `motivation`, a scene's `conditions`, or a location's `description`), authors must either hide the whole record or split it manually into `secrets`. Adding an optional additive `fieldVisibility` map lets converters and reviewers mark individual content fields `"gm-only"` while staying 100% backward-compatible with existing `adventure-json/v1` packages.

### Scope & Boundaries

- **In Scope**:
  - Optional `fieldVisibility` map on `locations`, `actors`, `factions`, `scenes`, `encounters`, `clues`, `rumours`, `items`, and `endings` in `AdventureJsonV1Schema` and its Draft 2020-12 JSON Schema (`adventure-json-v1.schema.json` plus both static `apps/web/static/schemas/.../v1.json` copies), keeping `additionalProperties: false` intact everywhere.
  - Strict fail-closed validation in `reference-contract.ts`, `validator.ts`, and `preflight.ts`: reject unknown field names, reject non-redactable structural fields (`id`, `visibility`, `epistemicStatus`, `sourceRef`, `fieldVisibility`), reject `fieldVisibility` on `secrets` and `unresolved`, and reject `"player-visible"` entries on `"gm-only"` records or inherently GM-only fields (`clues[].reveals`, `rumours[].truth`).
  - Runtime projection and secrecy enforcement across `retrieval-record-lines.ts`, `retrieval-excerpts.ts`, `retrieval-selection.ts`, `retrieval-privacy.ts`, `package-progress-view.ts`, `creature-proposals.ts`, `adventure-creature-import.ts`, `conversion-score-document.ts`, `ApprovedAdventurePackageVersion.svelte`, `AdventureCreatureImportDialog.svelte`, and `AdventureImportReview*.svelte`.
  - Concise documentation updates in `conversion-guide.ts` and `docs/adventure-json-interchange.md`, plus cross-layer GM-secrecy canary and leak harness coverage in `gm-leak-harness.ts`, `gm-canary-fixture.ts`, `gm-secrecy-outputs.test.ts`, and `gm-secrecy-playthrough.test.ts`.
- **Out of Scope**:
  - Dynamic runtime "reveal-later" state transitions for individual fields (`fieldVisibility` is a static GM/player split).
  - Bumping `formatVersion` to `v2` or altering hashes/behaviour of existing packages that omit `fieldVisibility`.

### Acceptance Criteria

- [x] Existing `adventure-json/v1` documents without `fieldVisibility` validate and hash identically.
- [x] `AdventureJsonV1Schema`, `adventure-json-v1.schema.json`, and both static `apps/web/static/schemas/.../v1.json` files stay in exact sync and pass Ajv Draft 2020-12 parity tests with `additionalProperties: false` everywhere.
- [x] `validateAdventureJson` and `preflightAdventureJson` reject unknown keys, structural keys (`id`, `visibility`, `epistemicStatus`, `sourceRef`, `fieldVisibility`), `fieldVisibility` on `secrets`/`unresolved`, `"player-visible"` on a `"gm-only"` record, and `"player-visible"` on `clues[].reveals` or `rumours[].truth`, reporting `INVALID_FIELD_VISIBILITY` with actionable hints.
- [x] `retrieveAdventureJsonContext` routes fields marked `"gm-only"` in `fieldVisibility` (and records reached solely via GM-only reference fields) into `gmOnly` and excludes them from `playerSafe`.
- [x] `adventureJsonGmOnlyText`, `projectPlayerPackageProgress`, `buildCreatureProposals` / `buildCreatureEntryText`, `importCreatures`, and `ApprovedAdventurePackageVersion.svelte` respect `fieldVisibility` without leaking `"gm-only"` field text into player outputs or creature `content` / public metadata.
- [x] `AdventureImportReview*.svelte` displays clear contrast-compliant GM-only indicators for fields marked `"gm-only"` in `fieldVisibility` and preserves fail-closed `fieldVisibility` invariants when toggling record visibility.
- [x] Cross-layer `gm-leak-harness.ts`, `gm-secrecy-outputs.test.ts`, and `gm-secrecy-playthrough.test.ts` prove `fieldVisibility` GM-only canary strings never leak across player outputs and fail the harness on a deliberate leak.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-engine/src/adventure-json/reference-contract.ts`: Define `FIELD_VISIBILITY_COLLECTIONS`, `NON_REDACTABLE_FIELD_VISIBILITY_KEYS`, `INHERENTLY_GM_ONLY_FIELDS`, and `REDACTABLE_FIELDS_BY_COLLECTION` as the single source of truth.
  - `packages/adventure-engine/src/adventure-json/schema.ts`: Add per-record strict optional `fieldVisibility` schema (`z.object(...).strict().optional()`, locking inherently GM-only keys `reveals` / `truth` to `z.literal("gm-only").optional()`).
  - `packages/adventure-engine/src/adventure-json/adventure-json-v1.schema.json`, `apps/web/static/schemas/adventure-json/v1.json`, `apps/web/static/schemas/adventure/v1.json`: Regenerate from `getAdventureJsonV1JsonSchema()` so all copies match byte-for-byte.
  - `packages/adventure-engine/src/adventure-json/validator.ts` & `preflight.ts`: Add `INVALID_FIELD_VISIBILITY` error code, map Zod `fieldVisibility` issues cleanly, validate fail-closed cross-field rules, and map preflight category/hints.
  - `packages/adventure-engine/src/adventure-json/retrieval-text.ts`, `retrieval-record-lines.ts`, `retrieval-excerpts.ts`, `retrieval-selection.ts`, `retrieval-privacy.ts`: Respect `fieldVisibility` on every field line, omit empty player-safe shells, keep GM-only link traversal out of `playerSafe`, and collect `fieldVisibility[field] === "gm-only"` text in `adventureJsonGmOnlyText`.
  - `packages/adventure-engine/src/adventure-json/creature-proposals.ts` & `apps/web/src/lib/services/adventure/adventure-creature-import.ts`: Separate GM-only fields (including `aliases`/`labels` and `title`/`actorIds`-masked encounters) into GM-only `lore` / `concealed` defaults.
  - `packages/adventure-engine/src/package-progress-view.ts` & `packages/adventure-engine/src/adventure-json/conversion-score-document.ts`: Redact GM-only `fieldVisibility` fields from player progress projections and secret-leak scoring false positives.
  - `apps/web/src/lib/components/oracle/adventure/`: Add `AdventureReviewFieldGmBadge.svelte`, update `adventure-review-collection-helpers.ts`, `AdventureImportReview.svelte`, `AdventureImportReviewWorldSections.svelte`, `AdventureImportReviewFactions.svelte`, `AdventureImportReviewPlaySections.svelte`, `AdventureImportReviewEncounter.svelte`, `AdventureImportReviewClueSections.svelte`, `AdventureImportReviewSecrets.svelte`, `AdventureCreatureImportDialog.svelte`, and `ApprovedAdventurePackageVersion.svelte`.
  - `apps/web/src/routes/(marketing)/adventure-import/conversion-guide.ts` & `docs/adventure-json-interchange.md`: Document `fieldVisibility` and `INVALID_FIELD_VISIBILITY`.
  - `apps/web/src/lib/stores/oracle/tests/gm-leak-harness.ts`, `gm-canary-fixture.ts`, `gm-leak-harness.test.ts`, `gm-secrecy-outputs.test.ts`, `gm-secrecy-playthrough.test.ts`: Add `fieldVisibility` leak collection and canary verification.
- **UI & Design Tokens**:
  - Use Svelte 5 Runes (`$props`, `$derived`), `text-theme-text` on `bg-theme-surface` / `border-theme-border`, and Iconify `class="icon-[lucide--eye-off] h-3 w-3 shrink-0"` with `aria-hidden="true"`.

### Key Technical Decisions & Tradeoffs

- **Per-record strict `fieldVisibility` schema vs unconstrained `Record<string, Visibility>`**: Defining per-record `z.object(...).strict().optional()` driven from `reference-contract.ts` preserves `"additionalProperties": false` everywhere in Draft 2020-12 JSON Schema, guarantees Zod + Ajv schema parity for unknown/structural keys and `reveals`/`truth` literal enforcement, while `validator.ts` maps all Zod `fieldVisibility` failures plus cross-field `"gm-only"` record checks into `INVALID_FIELD_VISIBILITY`.
- **Fail-closed link traversal**: When a scene, encounter, actor, clue, item, or rumour is linked into retrieval exclusively through a field marked `"gm-only"` in `fieldVisibility`, its excerpt stays available to the GM (`gmOnly`) and is never admitted into `playerSafe`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: A `"player-visible"` record with `fieldVisibility: { motivation: "gm-only" }` validates cleanly, routes `motivation` into GM-only excerpts and `adventureJsonGmOnlyText`, places GM-only creature fields into `lore`, hides them from `projectPlayerPackageProgress`, and badges them GM-only in review UI.
- **Negative / Error Path**: Unknown keys, structural keys (`id`, `visibility`, `epistemicStatus`, `sourceRef`, `fieldVisibility`), `fieldVisibility` on `secrets`/`unresolved`, `"player-visible"` on a `"gm-only"` record, or `"player-visible"` on `reveals`/`truth` all fail validation with `INVALID_FIELD_VISIBILITY`.
- **Cancellation / Edge Case**: Toggling a `"player-visible"` record to `"gm-only"` in `AdventureImportReview` strips `"player-visible"` field overrides while retaining `"gm-only"` field marks so toggling back never exposes hidden fields; records with all fields marked `"gm-only"` omit empty `playerSafe` excerpt shells.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Reference Contract, Schema, Validator & Preflight** — Define field-visibility metadata, update Zod + static JSON Schemas, enforce fail-closed validation and preflight hints, and add schema/Ajv/validator/preflight tests.
- [x] **Task 2: Retrieval, Privacy, Proposals & Progress** — Wire `fieldVisibility` into retrieval lines/excerpts/selection, `adventureJsonGmOnlyText`, `package-progress-view.ts`, `creature-proposals.ts`, `adventure-creature-import.ts`, and `conversion-score-document.ts` with unit tests.
- [x] **Task 3: Review UI, Start View & Docs** — Update `AdventureImportReview*.svelte`, `ApprovedAdventurePackageVersion.svelte`, `AdventureCreatureImportDialog.svelte`, `conversion-guide.ts`, and `docs/adventure-json-interchange.md` with component & guide tests.
- [x] **Task 4: Cross-Layer GM-Secrecy Canary & Harness** — Extend `gm-leak-harness.ts`, `gm-canary-fixture.ts`, `gm-leak-harness.test.ts`, `gm-secrecy-outputs.test.ts`, and `gm-secrecy-playthrough.test.ts`.
- [x] **Task 5: Review & Verification Gate** — Run `codex-review` (Sweeps 0–8), stamp `HEAD`, run impacted lint, typecheck, tests, discovery audit, and fallow audit.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --threshold error
bun scripts/test-changed.mjs --base origin/staging
bun test packages/adventure-engine/tests/adventure-json/
cd apps/web && bunx vitest run src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts src/lib/stores/oracle/tests/gm-secrecy-playthrough.test.ts
bun scripts/discovery-audit.mjs
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
