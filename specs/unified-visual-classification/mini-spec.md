# Unified Visual Classification & Silhouette Selection Mini-Spec

> **GitHub Issue**: [#5420](https://github.com/eserlan/Codex-Cryptica/issues/5420)

## 1. Specification (What & Why)

### Problem Statement

Vault entity silhouettes currently rely on a permissive bag-of-words scorer (`resolveEntitySilhouette` in `packages/schema/src/silhouettes/heuristics.ts`) that scans raw prose without negation, hypothetical, or cross-subject attribution guards, and duplicates genre-resolution logic. Meanwhile, `@codex/adventure-artwork-engine` already implements guarded, typed visual-cue extraction and matching for Solo Adventure Mode. Consolidating classification onto the guarded extractor while keeping surface-specific selectors (strict abstention for adventure illustrations vs. permissive fallback for SVG silhouettes) eliminates duplicated classification rules and reduces false-positive silhouette matches without introducing a new workspace package.

### Scope & Boundaries

- **In Scope**:
  - Extract a shared entity/subject visual classification helper in `@codex/adventure-artwork-engine` using its guarded cue extractors (`person-visual-cues.ts`, `creature-projection.ts`, `environment-visual-cues.ts`, `cues.ts`).
  - Expose `@codex/adventure-artwork-engine/silhouettes` (isolated from `catalogue/seed.ts` so the 260 KB seed catalogue is never pulled into non-adventure bundles) implementing `resolveEntitySilhouette` over the unified classification + `SILHOUETTES` / `SILHOUETTE_MAP` from `schema`.
  - Migrate the 5 `apps/web` callers of `resolveEntitySilhouette` to `@codex/adventure-artwork-engine/silhouettes` and update `packages/schema/src/silhouettes/` to hold only schemas, catalogue data, and the R2 SVG loader.
  - Preserve existing silhouette behaviour for `item`, `faction`, `note`, and sub-genres (`cyberpunk`, `western`, `steampunk`, `gothic`, `cosmic-horror`), while adding negation/reference-guard regression tests.
- **Out of Scope**:
  - Creating a new workspace package.
  - Merging the SVG silhouette catalogue with the raster Adventure Artwork catalogue or changing Solo Adventure abstention/demand-telemetry rules.
  - Rewriting `SilhouetteDefinition` tags into the strict Adventure Artwork controlled vocabulary (soft tag scoring remains in the silhouette selector).

### Acceptance Criteria

- [ ] A single guarded classification pipeline produces subject category, fine-grained genre/style, and guarded visual cues for both Adventure Artwork and Vault entity silhouette selection.
- [ ] Negated or third-party descriptors in entity prose (e.g. `"not a vampire"`, `"her rival is a wizard"`, `"rumoured dragon"`) no longer boost conflicting silhouette scores.
- [ ] All 5 `apps/web` callers (`SilhouetteAvatar.svelte`, `SilhouettePickerModal.svelte`, `graph-image-sync.ts`, `generator-page-sharing.ts`, `share/[shareId]/+page.svelte`) import `resolveEntitySilhouette` from `@codex/adventure-artwork-engine/silhouettes`, and `SILHOUETTES` / `SILHOUETTE_MAP` remain in `schema`.
- [ ] Importing `@codex/adventure-artwork-engine/silhouettes` does not pull `catalogue/seed.ts` into the bundle.
- [ ] All existing silhouette heuristic regression tests pass alongside new negative/guard tests, with `0` regressions in `packages/adventure-artwork-engine/tests/` and `scripts/artwork-eval.test.ts`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-artwork-engine/package.json`: Add `"./silhouettes": "./src/silhouettes.ts"` subpath export.
  - `packages/adventure-artwork-engine/src/entity-classification.ts`: Shared Vault entity classifier combining high-trust structured fields (`type`, `kind`, `labels`) with guarded prose extraction (`person-visual-cues.ts`, `creature-projection.ts`, `environment-visual-cues.ts`) and fine-grained theme/genre mapping.
  - `packages/adventure-artwork-engine/src/silhouettes.ts`: Surface-specific silhouette selector (`resolveEntitySilhouette`) consuming `SILHOUETTES` / `SILHOUETTE_MAP` from `schema` and the unified classification, with permissive fallback to `generic-humanoid-unknown`.
  - `packages/adventure-artwork-engine/tests/silhouettes.test.ts`: Migrated heuristic regression suite + new negation, hypothetical, and cross-subject attribution test cases.
  - `packages/schema/src/silhouettes/index.ts` & `heuristics.ts`: Remove `heuristics.ts` export from `schema` once all callers are migrated (or keep a deprecated re-export only if external tests require a two-step removal; prefer clean removal since all callers are in `apps/web`).
  - `packages/schema/src/silhouettes.test.ts`: Retain schema, catalogue integrity, and R2 loader tests; move heuristic inference tests to `packages/adventure-artwork-engine/tests/silhouettes.test.ts`.
  - `apps/web/src/lib/components/ui/SilhouetteAvatar.svelte`, `SilhouettePickerModal.svelte`, `graph-image-sync.ts`, `generator-page-sharing.ts`, `apps/web/src/routes/(marketing)/share/[shareId]/+page.svelte`: Update `resolveEntitySilhouette` import to `@codex/adventure-artwork-engine/silhouettes`.
- **Data Contracts & State Flow**:
  - Pure, deterministic, stateless functions (`classifyEntityForVisuals`, `resolveEntitySilhouette`). No persistence, IndexedDB, OPFS, or UI state changes.
- **UI & Design Tokens**:
  - No visual or component markup changes; `SilhouetteAvatar.svelte` and `SilhouettePickerModal.svelte` keep their existing props and Tailwind 4 tokens.

### Key Technical Decisions & Tradeoffs

- **Reuse `@codex/adventure-artwork-engine` instead of creating a new package**: `@codex/adventure-artwork-engine` already depends on `"schema": "workspace:*"` and hosts all guarded cue extractors. Adding a `./silhouettes` subpath avoids circular dependencies and new-package boilerplate while keeping `catalogue/seed.ts` tree-shaken out.
- **Two-tier genre output**: Keep fine-grained `worldStyle` (`cyberpunk`, `western`, `steampunk`, `gothic`, `cosmic-horror`) alongside the coarse Adventure Artwork genre (`fantasy`, `contemporary`, `science-fiction`, `horror`, `neutral`, `unsupported`, `unknown`) so silhouettes do not lose genre specificity.
- **Structured fields stay authoritative**: `entity.silhouette` explicit overrides return immediately; `entity.type`, `entity.kind`, and `entity.labels` remain high-trust signals while `content`/`lore` prose passes through guarded extraction rather than raw tokenization.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Valid Vault entity with `type`, `labels`, `kind`, or guarded prose resolves to the matching category/genre silhouette; explicit `entity.silhouette` ID resolves directly from `SILHOUETTE_MAP`.
- **Negative / Error Path**: Unknown or invalid `entity.silhouette` ID, missing `type`/`title`/`content`, or unknown `worldTheme` never throws; falls back cleanly through category scoring to `generic-humanoid-unknown`.
- **Negation / Attribution Edge Case**: Prose containing negated traits (`"not an orc"`), hypotheticals (`"might become a lich"`), or third-party mentions (`"her brother is a paladin"`) does not contribute conflicting cues to the entity's classification.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Tests (TDD)** — Port the heuristic test suite from `packages/schema/src/silhouettes.test.ts` to `packages/adventure-artwork-engine/tests/silhouettes.test.ts` and add failing tests for negated traits, hypotheticals, third-party references, and unknown/empty entity inputs.
- [x] **Task 2: Shared Entity Classifier** — Implement `classifyEntityForVisuals` in `packages/adventure-artwork-engine/src/entity-classification.ts` reusing the guarded cue extractors and preserving `item`/`faction`/`note` + fine-grained `worldTheme` resolution.
- [x] **Task 3: Silhouette Selector Subpath** — Implement `resolveEntitySilhouette` in `packages/adventure-artwork-engine/src/silhouettes.ts` and export `./silhouettes` in `packages/adventure-artwork-engine/package.json` without importing `catalogue/seed.ts`.
- [x] **Task 4: Caller & Schema Migration** — Update the 5 `apps/web` callers to import `resolveEntitySilhouette` from `@codex/adventure-artwork-engine/silhouettes`, remove `heuristics.ts` from `packages/schema/src/silhouettes/`, and keep schema/catalogue/loader tests in `packages/schema/src/silhouettes.test.ts`.
- [x] **Task 5: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp (`bun scripts/codex-review-stamp.mjs`).
- [x] **Task 6: Verification Gate** — Run impacted tests, lint, type-check, and entry-graph check.

---

## 4. Verification Gate

```bash
bun test packages/adventure-artwork-engine/tests/
bun test packages/schema/src/silhouettes.test.ts
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
```
