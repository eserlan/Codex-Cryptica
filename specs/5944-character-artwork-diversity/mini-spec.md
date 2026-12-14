# Character Artwork Diversity (#5944) Mini-Spec

## 1. Specification (What & Why)

### Root Cause Summary

Character (`npc`) portraits generated through Artwork Studio and demand curation briefs converge on nearly identical bust/half-body poses and expressions because:

1. Hardcoded framing boilerplate (`expressive bust or half-body`) appears in both `housePrompt()` (`apps/web/src/lib/services/admin/artwork-curation.ts`) and `curation-proposals.ts` (`packages/adventure-artwork-engine/src/curation-proposals.ts`), as well as `.agent/skills/adventure-artwork/SKILL.md`.
2. Missing axis guidance across pose/action, framing, camera angle, expression, age, physique, gender presentation, and lighting mood when those cues are not explicitly constrained by the proposal.
3. No collection-aware anti-clustering or provenance tracking of intended composition attributes (`provenance.intendedComposition`).

### Acceptance Criteria

- [ ] **Root cause documented**: `docs/adventure-artwork-backlog.md` and `.agent/skills/adventure-artwork/SKILL.md` document the hardcoded bust/half-body boilerplate + missing axis guidance as the root cause of repetition and explain how underrepresented compositions are targeted.
- [ ] **Pure genre-aware diversity engine**: `planNpcPortraitComposition()` generates deterministic, role-compatible, genre-appropriate `npc` composition plans across all 8 axes (`pose`, `framing`, `cameraAngle`, `expression`, `age`, `physique`, `genderPresentation`, `lightingMood`) without 1:1 archetype hardcoding (every mapped role has 3–4 compatible poses plus general pool fallback).
- [ ] **Collection-aware anti-clustering**: Against a sequential 6-archetype cyberpunk batch (`corporate`, `fixer`, `hacker`, `medtech`, `solo`, `techie`) where each published asset joins `catalogue`, selection produces `>= 4` distinct `pose` categories, `>= 3` distinct `(cameraAngle, framing)` combinations, and at most `2` occurrences of any `(pose, framing)` pair; against existing `fantasy` `seedArtwork`, legacy heuristics shift away from overrepresented `medium-close`/`waist-up` bust crops and `adult` defaults.
- [ ] **Explicit-description precedence**: Explicit cues in `proposal` (`elder`, `aged`, `young`, `male`, `female`, `androgynous`, `dwarf`, `elf`, `bearded`, `armoured`, `sunlit`, `exterior`, `neon-lit`, etc.) are never overridden, contradicted, or awkwardly duplicated.
- [ ] **Deterministic seeding & cycling**: Repeated calls with identical `(proposal, catalogue, variantIndex, seed)` produce identical output; incrementing `variantIndex` (`0, 1, 2, ...`) deterministically cycles through underrepresented combinations.
- [ ] **Backward-compatible provenance schema**: `parseCatalogue(seedArtwork)` continues to pass unchanged; `provenance.intendedComposition` is validated strictly when present and omitted for non-NPC assets.
- [ ] **Studio UI**: `ArtworkStudio` shows requested composition chips and a **"Vary composition"** button for `npc` proposals only; clicking **"Vary composition"** increments `variantIndex`, updates the editable prompt and chips, and publishes `provenance.intendedComposition` captured at generation time. Non-NPC proposals keep their exact existing prompt format and hide NPC composition controls.
- [ ] **Impacted validation passes**: `bun run test:changed`, `bun run lint:changed`, workspace typechecks, `bun run fallow:audit`, and `codex-review` pass with 0 errors/findings.

## 2. Technical Plan

- `packages/adventure-artwork-engine/src/catalogue.ts`:
  - Add `IntendedPortraitCompositionSchema` (strict Zod object with optional `cue`-validated fields: `pose`, `framing`, `cameraAngle`, `expression`, `age`, `physique`, `genderPresentation`, `lightingMood`) and export `type IntendedPortraitComposition`.
  - Add `intendedComposition: IntendedPortraitCompositionSchema.optional()` inside `assetSchema`'s `provenance` object.
- `packages/adventure-artwork-engine/src/portrait-diversity.ts` (new):
  - Pure, framework-free module exporting axis tables (`PORTRAIT_POSES`, `PORTRAIT_FRAMINGS`, `PORTRAIT_CAMERA_ANGLES`, `PORTRAIT_EXPRESSIONS`, `PORTRAIT_AGES`, `PORTRAIT_PHYSIQUES`, `PORTRAIT_GENDER_PRESENTATIONS`, `PORTRAIT_LIGHTING_MOODS`) with `tech` vs `historical` genre phrasing, multi-option role-affinity pose pools + 6-pose general fallback, `inspectPortraitCollectionCoverage(catalogue, genre)`, `extractExplicitPortraitConstraints(proposal)`, `planNpcPortraitComposition(proposal, options?)`, and `formatNpcPortraitPrompt(proposal, subjectText, options?)`.
  - Re-export from `packages/adventure-artwork-engine/src/curation.ts` (keep off root `index.ts`).
- `packages/adventure-artwork-engine/src/curation-proposals.ts`:
  - Update `style.npc` from `"painterly tabletop RPG character portrait, expressive bust or half-body, vertical 3:4"` to `"painterly tabletop RPG character portrait, vertical 3:4"`.
- `apps/web/src/lib/services/admin/artwork-curation.ts`:
  - Export `HousePromptOptions` and `planNpcHousePrompt(proposal, options?)`; update `housePrompt(proposal, options?)` to delegate to `planNpcHousePrompt` for `npc` while leaving `monster`/`location`/`scene`/`atmosphere` unchanged; extend `CatalogueEntryInput` with optional `intendedComposition` written into `provenance` for `npc` only.
- `apps/web/src/lib/components/admin/ArtworkPortraitComposition.svelte` (new, ~55 lines) & `ArtworkStudio.svelte` (< 500 lines):
  - Render requested composition chips + **"Vary composition"** (`icon-[lucide--shuffle]`) for `npc` proposals only; capture `generatedComposition` at `generate()` time (using `$state.snapshot`), clear in `discardGeneration()`, pass into `catalogueEntry()`.
- Tests: `catalogue.test.ts`, `portrait-diversity.test.ts` (new), `artwork-curation.test.ts`, `ArtworkCuration.test.ts`.
- Docs: `docs/adventure-artwork-backlog.md` and `.agent/skills/adventure-artwork/SKILL.md`.
