# Issue #5959: Reviewed Identity Facets & Explicit Fictional NPC Signal Extraction Mini-Spec

- **GitHub Issue:** `#5959` (`[Identity demand 1/5] Define reviewed identity facets and extract explicit fictional NPC signals`)
- **Parent Epic:** `#5958`
- **Handoff Target:** `#5960` (Step 2 — telemetry aggregation/transport; **disabled in `#5959`**)
- **Target Path:** `specs/5959-identity-facets-extraction/mini-spec.md`

---

## 1. Specification (What & Why)

### Problem Statement

Public NPC-emitting generators (`npc`, `dnd-npc`, `bbeg-generator`, and structured NPC records on `one-shot-adventure-generator` and `business`) currently project artwork cues through `apps/web/src/lib/components/seo/generator-artwork-subjects.ts` and `packages/adventure-artwork-engine/src/visual-cues.ts` / `person-visual-cues.ts`. That pipeline only retains bundled `ancestry`, `specific-role`, `generic-role`, `gender`, `age`, and coarse `feature` cues (`BUNDLED_ARTWORK_VOCABULARY`), while `candidate-words.ts` cannot distinguish valid cultural identity from character names, place names, or prose. Consequently:

1. Explicit fictional nationality, cultural heritage, and portrait-relevant visual traits (e.g. complexion, hair colour/texture) are silently dropped, leaving coverage blind spots unmeasured.
2. Specific occupational roles outside the bundled `specific-role` list (for example `"Forensic Accountant"`, currently a curated `Modern Conspiracy` background in `packages/generator-engine/src/public-npc-constants.ts` rather than a `specific-role` cue) risk loss unless preserved via reviewed role cues or structured `role` candidate promotion.
3. Conversely, ad-hoc prose extraction risks leaking user text or inferring identity attributes from names, upbringing/location strings (e.g. inferring complexion or ethnicity from `"Manila"` or `"Filipino"`), or selected portrait artwork.

### Scope & Boundaries

#### In Scope

- Define separate, bounded, reviewed schema/vocabulary types in `packages/adventure-artwork-engine` for explicit fictional:
  - `nationality` (bounded reviewed set; multi-value up to 3 + explicit resolution status)
  - `culturalHeritage` (bounded reviewed set; multi-value up to 3 + explicit resolution status)
  - `visualAppearance` (`complexion`, `hairColour`, `hairTexture` bounded traits; strictly separate from fantasy `ancestry`, `age`, and gender/presentation)
- Define a deterministic, local-only extractor and privacy-stripped handoff payload (`ApprovedNpcIdentityHandoff`) for eligible public generator inputs/outputs only.
- Preserve specific professional roles (e.g. `forensic-accountant`) through existing reviewed `specific-role` cues and structured `source: "role"` candidate entries (`candidate-words.ts`), without mutating `BUNDLED_ARTWORK_VOCABULARY` or confusing occupation with identity.
- Document vocabulary governance, canonical aliases, bounds, and schema compatibility with dynamic `artwork-vocabulary` releases (modularised under `packages/adventure-artwork-engine/src/vocabulary/`).
- Deliver the **Apolonia Dizon** reference fixture and comprehensive unit/contract/invariance tests covering mixed heritage, distinct nationality vs. heritage, fantasy ancestry, unknown, ambiguous, contradictory, user-text leakage, unsupported values, and matching/privacy invariance.

#### Out of Scope (Deferred / Forbidden)

- **Zero new telemetry transmission:** `#5959` MUST NOT enable `/api/artwork-demand/*` payload changes, Worker D1 writes, or network requests (`generator-artwork-report.ts` and `demand-payload.ts` remain untouched).
- **Zero portrait matching or classification changes:** `matching.ts`, `BUNDLED_ARTWORK_VOCABULARY`, `BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT`, `ARTWORK_MATCHER_VERSION` (`11`), `isArtworkCue`, `partitionVisualCues`, `projectPersonVisualCues`, and public-generator fallback UI remain invariant.
- **Zero free-text prose scraping or inference:** never extract identity from unstructured `content`, `lore`, `summary`, `backstory`, `campaignContext`, custom `Own option` user text, names, locations/upbringing, or matched artwork.
- **Zero private/in-app extraction:** private campaign generators (`apps/web/src/lib/components/generators/*`), Vault entity notes (`entity-classification.ts`), and Solo Adventure sessions (`apps/web/src/lib/services/adventure/artwork/*`) are strictly excluded.
- **Exhaustive global taxonomy:** seed only a compact reviewed initial set (`<= 120` canonical identity terms total) designed for dynamic release expansion in `#5960+`.

#### Eligible vs. Excluded Origins Matrix

| Origin / Route                                                                                                                       | Inclusion Status                          | Exact Input Surface Permitted                                                                                                                                                    | Reason / Guardrail                                                                                                                 |
| :----------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| Public `/generators/npc`, `/generators/dnd-npc`, `/generators/bbeg-generator`                                                        | **Eligible**                              | Explicit curated selector state (excluding `Own option` user prose) + explicit schema-validated structured NPC identity metadata + structured `role` / `ancestry` / `visualCues` | Primary public NPC generators already wired through `generator-artwork-subjects.ts`                                                |
| Public `/generators/one-shot-adventure-generator`, `/generators/business`                                                            | **Eligible (structured NPC slices only)** | Structured `output.oneShot.npcs[]` / `output.business.leadership` & `staff[]` metadata (excluding free-form `cues` roleplay prose on `OneShotNpc`, names, and locations)         | Multi-NPC public routes already mapped in `projectOutput`                                                                          |
| Other public generators (`faction-roster`, `personality`, `origin-generator`, `names`, `fantasy-names`, `adventure-generator`, etc.) | **Excluded**                              | None                                                                                                                                                                             | Not in NPC artwork-subject adapters (`docs/adventure-artwork-generators.md`); no structured fictional NPC visual identity contract |
| In-app campaign generators (`campaign-generation.svelte.ts`)                                                                         | **Excluded**                              | None                                                                                                                                                                             | Private user campaign content; zero identity telemetry without separate privacy approval                                           |
| Private Vault entities (`entity-classification.ts`)                                                                                  | **Excluded**                              | None                                                                                                                                                                             | Private user notes/characters                                                                                                      |
| Solo Adventure sessions (`npc-portrait-selection.ts`, `artwork-demand-reporter.ts`)                                                  | **Excluded**                              | None                                                                                                                                                                             | Private player session state (`origin: "adventure"`)                                                                               |

### Acceptance Criteria

1. **Typed Contract & Bounds:** Separate Zod-validated TypeScript types represent `nationality`, `culturalHeritage`, and `visualAppearance` (`complexion`, `hairColour`, `hairTexture`) independently from `fantasyAncestry`, `age`, `genderPresentation`, and `specificRole`, each with bounded reviewed vocabularies, multi-value support (`nationality`, `culturalHeritage`, `hairColour`), and explicit `IdentityFacetResolution` status (`"explicit" | "unspecified" | "ambiguous" | "contradictory"`).
2. **Epistemic Non-Inference:** Automated tests prove that `nationality` never populates `culturalHeritage` or `visualAppearance`, `culturalHeritage` never populates `nationality` or `visualAppearance`, `fantasyAncestry` remains disjoint, and names, upbringing/location strings, artwork tags, and free-form prose produce zero identity values.
3. **Privacy & Zero Leakage:** Automated tests prove `userText` (including custom `Own option` and `campaignContext`), source prose, evidence snippets, and names never enter `ExtractedNpcIdentity`, candidate words, or `ApprovedNpcIdentityHandoff`.
4. **Role Preservation:** Specific occupational roles (including `forensic-accountant`) are preserved via reviewed `specific-role` vocabulary when present or as structured `source: "role"` candidates (`candidate-words.ts`, guarded by `userText` and name blocklists) without polluting identity dimensions.
5. **Apolonia Dizon Fixture:** Evaluating the Apolonia Dizon fixture (explicitly Filipino corporate forensic accountant raised in Manila) preserves `"filipino"` in `nationality` (`status: "explicit"`), leaves `culturalHeritage` and `visualAppearance` `unspecified` unless explicitly provided separately, preserves `forensic-accountant` role where supported (or as structured `role` candidate), records `"Manila"` only as excluded non-identifying context, and leaks zero tokens from `"Apolonia"`, `"Dizon"`, or `"Manila"`.
6. **Edge & Invariance Coverage:** Tests pass for explicit mixed heritage, differing `nationality` vs. `culturalHeritage`, fantasy ancestry, `"unknown"`/`unspecified`, `"ambiguous"`, `"contradictory"`, unsupported values, and unchanged `matching.ts` / `vocabulary-baseline.test.ts` / public-generator fallback / in-app privacy behaviour.
7. **Zero Active Telemetry:** `GeneratorArtworkReporter`, `/api/artwork-demand/*` payloads, `BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT`, and `ARTWORK_MATCHER_VERSION` (`11`) remain unchanged.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

| File / Path                                                                       | Role                                                                                                                                                                                                                                  | Scope / Notes                                                                                                          |
| :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------- |
| `packages/adventure-artwork-engine/src/npc-identity-vocabulary.ts` _(new)_        | Reviewed bounded lexicons, canonical aliases, dimension caps, validation helpers, and release-overlay merge hook                                                                                                                      | Pure data + small lookup maps (`<= 120` canonical entries initially); no Node/DOM deps                                 |
| `packages/adventure-artwork-engine/src/npc-identity-extraction.ts` _(new)_        | Pure Zod schemas, precedence-ordered deterministic extractor, contradiction/ambiguity resolver, blocklist guard, and `#5960` privacy-safe handoff projector                                                                           | Imports `cues.ts`, `candidate-words.ts`, `generator-aliases.ts`, `npc-identity-vocabulary.ts` (`< 350` lines)          |
| `packages/adventure-artwork-engine/src/index.ts` & `package.json`                 | Export typed contracts & extractor (dedicated `./npc-identity` subpath to avoid bloating `/` or non-NPC bundles)                                                                                                                      | Verify bundle impact with `check-entry-graph.mjs`                                                                      |
| `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`                   | Thin local adapter mapping eligible public generator inputs/outputs into `ExplicitNpcIdentityInput` -> `ApprovedNpcIdentityHandoff` (returned only for local testing/#5960 consumption, **not** queued to `GeneratorArtworkReporter`) | `projectOutput` & `captureGenerator` keep `subjects` / `generatorDemand` / `candidates` identical for existing callers |
| `packages/adventure-artwork-engine/tests/npc-identity-extraction.test.ts` _(new)_ | Unit + fixture + negative + invariance tests (including Apolonia Dizon)                                                                                                                                                               | TDD-first                                                                                                              |
| `apps/web/src/lib/components/seo/generator-artwork-subjects.test.ts`              | Integration tests for public routes, excluded prose/user-text leakage, fallback preservation, and zero network/telemetry mutation                                                                                                     | TDD-first                                                                                                              |

---

## 3. Tasks & Execution Sequence (When)

1. **T1 — Write failing unit & fixture contract tests (`packages/adventure-artwork-engine/tests/npc-identity-extraction.test.ts`)**
2. **T2 — Implement bounded reviewed lexicon & governance registry (`packages/adventure-artwork-engine/src/npc-identity-vocabulary.ts`)**
3. **T3 — Implement Zod schemas, deterministic extractor & `#5960` handoff projector (`packages/adventure-artwork-engine/src/npc-identity-extraction.ts`)**
4. **T4 — Wire local read-only projection in `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`**
5. **T5 — Extend SEO subject & privacy/invariance tests (`apps/web/src/lib/components/seo/generator-artwork-subjects.test.ts`)**
6. **T6 — Verification & Entry-Graph Bundle Check**

---

## 4. Verification Gate

```bash
bun run lint:changed
bun scripts/affected-workspaces.mjs
bunx svelte-check --tsconfig apps/web/tsconfig.json --threshold error
bun run test:changed
cd apps/web && bun run build && bun scripts/check-entry-graph.mjs && cd ../..
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
