# Alien Race Visual Cues & Artwork Subject Mini-Spec

Implements [#6062](https://github.com/eserlan/Codex-Cryptica/issues/6062). Follows the pattern already shipped for NPCs (#5882, #6008, #6010), BBEGs (#6020) and creatures/monsters (#6002, #6005), and the non-NPC cue work in #5939. Base branch: `origin/staging` — the cue infrastructure named below does not exist on older branches.

## 1. Specification (What & Why)

### Problem Statement

NPC, BBEG and creature generators now ask the model for `visualCues` and return them on the output. Those cues pick catalogue artwork, fall back to a silhouette when no art matches, and feed artwork-demand counting, so missing art becomes visible and curatable.

The Alien Race generator (`packages/generator-engine/src/public-alien-race.ts`, public slug `alien-race`) emits no `visualCues`, and `apps/web/src/lib/components/seo/generator-artwork-subjects.ts` has no `alien-race` adapter. A generated species therefore gets no result artwork, records no demand, and — although it already saves to the vault as a `creature` entity (`"alien-race": "creature"` in `packages/generator-engine/src/generator-entity-types.ts`) — gets none of the creature portrait treatment shipped in #5962.

### Scope & Boundaries

- **In Scope**:
  - Creature-style `visualCues` from the alien race AI prompt, the response parser, and the offline local fallback.
  - An `alien-race` artwork subject on the public generator page, so catalogue picking, the silhouette fallback, demand reporting, and candidate words work as they do for creatures.
  - Verification that a species saved to the vault receives the same creature portrait path as a generated creature; a fix only if that path turns out to be slug-gated rather than entity-kind-gated.
  - Tests for the success path and for lore-leaking, invented-anatomy, and malformed-cue failure paths.
- **Out of Scope**:
  - No new artwork subject type. A species is not an individual, so there is no `npc` subject, no NPC identity handoff, and no human portrait (see #5881).
  - No NPC-style categorised cue groups (`visualCueGroups`, `VISUAL_CUE_CATEGORIES`). Species have no demographics, presentation, or age cues.
  - No new artwork vocabulary, catalogue art, Worker endpoint, D1 migration, or demand-protocol change. The `monster` demand type already exists.
  - No generated or uploaded image art. Catalogue picking and silhouettes only, as with creatures.
  - No change to alien race content, sections, option pools, or the in-app generator's exemplar. The in-app generator reuses the public prompt and local fallback through `campaign-generator-registry.ts`, so it inherits the cues without registry changes.

### Acceptance Criteria

- [ ] An AI-generated alien race returns 6–16 valid `visualCues` on `PublicGeneratorOutput`, derived only from player-visible biology, senses, communication, and habitat — never from GM-only `lore`, secrets, weaknesses, or adventure hooks.
- [ ] Counts and placements in the cues match the final visible text exactly, with numbers spelled as words (for example `six-limbs-total`, `four-load-bearing-legs`), as required for creatures in #6002.
- [ ] Cues that invent anatomy absent from the visible text, use digits, use proper names, or exceed the creature cue bounds are dropped by the parser; an output whose cues are all invalid returns no `visualCues` field and otherwise succeeds.
- [ ] The local fallback (no AI) returns deterministic cues for the same seeded options, taken from the resolved body plan and home environment, so offline species also get artwork.
- [ ] On `/generators/alien-race`, a completed run records one `monster` artwork subject, reports demand through the existing reporter, and shows catalogue art or a non-human silhouette — never a human portrait.
- [ ] A species saved to the vault as a `creature` entity receives the same catalogue portrait behaviour as a creature saved from the Creature generator (verified by test; fixed only if the path is slug-gated).
- [ ] Existing alien race behaviour is unchanged when cues are absent: titles, banned-name checks, labels, content, and lore parse exactly as before.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/generator-engine/src/public-alien-race.ts`: prompt cue instruction and consistency pass, `parseAlienRaceResponse` cue field, `generateAlienRaceLocal` cue field.
  - `packages/generator-engine/src/public-alien-race-constants.ts`: explicit cue data for the local fallback (see Decisions).
  - `packages/generator-engine/src/public-alien-race.test.ts`: prompt, parser, and local-fallback tests.
  - `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`: `alien-race` adapter in the `adapters` map, subject type `monster`.
  - `apps/web/src/lib/components/seo/curated-artwork-specs.ts`: add `alienRace` to `GeneratorSubjectForms`, `SLUG_FORM_KEY["alien-race"] = "alienRace"`, and curated selections for the alien form.
  - `apps/web/src/lib/components/seo/generator-artwork-subjects.test.ts` and `generator-artwork-gap.contract.test.ts`: subject, demand, and gap-signal coverage for `alien-race`.
  - `apps/web/src/lib/components/seo/layout/record-generated-entity.ts`: no change expected; it already carries `visualCues` onto the session entity. Confirm by test.
- **Data Contracts & State Flow**:
  - Reuse `creatureVisualCuesField` and `parseCreatureVisualCues` from `packages/generator-engine/src/visual-cues-field.ts` — the same transient spread field the Creature generator uses. No new parser, no schema change, no persistence change: cues stay transient on the output and session entity, exactly as for creatures.
  - `PublicGeneratorOutput.visualCues` already exists in `packages/generator-engine/src/public-generator-types.ts`; no type change is needed.
  - Prompt: mirror the Creature instruction in `public-creature.ts` — 6–16 compact lowercase kebab-case cues, each at most 64 characters and 6 words, counts spelled as words, defining anatomy first. Source sections are the player-visible ones the alien draft already produces (`## Overview`, `## Biology & Lifecycle`, `## Senses, Communication & Psychology`, `## Homeworld & Environment`). End the prompt with the creature-style consistency pass, adapted to name those sections and to forbid cues drawn from `lore`.
  - Curated form fields for the subject: `genre`, `bodyPlan`, and `homeEnvironment` from the alien form (`AlienRaceFormFields.svelte` / `alienRaceConfig`), following the `creature` adapter's use of `category`, `size`, and `habitat`.
- **UI & Design Tokens** (if frontend):
  - No new component or form field. The result artwork renders through the existing generator layout and creature/monster artwork path.
  - Any display change must use Tailwind 4 semantic tokens and Iconify classes (`class="icon-[lucide--name] h-4 w-4"`); never `lucide-svelte`. None is expected.

### Key Technical Decisions & Tradeoffs

- **Monster subject, not NPC.** A species is a kind, not a person. The vault already files it as `creature`, the creature cue vocabulary already covers non-human anatomy, and an `npc` subject would invite a human portrait for a species with none (#5881). This also keeps demand, candidate words (#5885), and Admin curation working unchanged, because they already accept the `monster` type.
- **Creature cue shape, not categorised NPC groups.** Relational anatomy — limb counts, placements, body covering, locomotion, sense organs — is what distinguishes one species from another, and it is exactly what `parseCreatureVisualCues` bounds. NPC categories (`demographics`, `features`, `setting`, `mood`, `time`) describe an individual portrait and do not fit a species.
- **Reuse, do not fork.** No `alienVisualCuesField`, no new constants file, no new subject type. One parser and one demand type means Admin and the catalogue treat alien species and creatures consistently.
- **Explicit cue data for the local fallback.** `generateAlienRaceLocal` derives cues from stored profile data, not by parsing its own generated prose. Add a small `cues` list to the body-plan profiles (and, where a trait is environment-led, the environment profiles) in `public-alien-race-constants.ts`, then combine, deduplicate, and cap them in the local generator. Prose parsing would drift whenever section wording changes.
- **Player-visible sources only.** Weaknesses, internal conflicts, and hooks live in the alien draft's GM-facing material. Cues taken from them would leak secrets into artwork demand and candidate words, which are built from model cues. The consistency pass names this boundary, and a test pins it.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: AI or local generation produces a species whose visible biology reads, for example, as six-limbed and high-gravity-adapted; the output carries matching cues, the page shows catalogue art or a silhouette, and one demand subject is reported.
- **Negative / Error Path**: the model returns cues with digits, names, invented limbs, or lore-only traits. The shared creature parser drops the invalid entries; if none survive, the output simply has no `visualCues` and generation still succeeds. Malformed JSON keeps the existing throw-and-fall-back-to-local behaviour.
- **Cancellation / Edge Case**: no AI (local fallback) still yields cues from profile data. A run with no matching catalogue art shows the non-human silhouette, never a human portrait. An aborted or superseded run reports no demand, through the existing reporter guards. A species whose body plan is energy- or machine-based still gets cues from its profile data rather than an empty set.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)** — In `public-alien-race.test.ts`: prompt asks for creature-shaped cues from the named visible sections and forbids `lore` sources; parser keeps valid cues, drops digit/name/invented/lore-only cues, and omits the field when all are invalid; local fallback returns seeded, deterministic cues. In the web tests: `alien-race` yields one `monster` subject, and a saved species carries `visualCues` onto its session entity.
- [ ] **Task 2: Engine prompt & parser** — Add the cue instruction and consistency pass to `buildAlienRacePrompt`; spread `...creatureVisualCuesField(data.visualCues)` in `parseAlienRaceResponse`.
- [ ] **Task 3: Local fallback cues** — Add profile `cues` data in `public-alien-race-constants.ts` and emit them from `generateAlienRaceLocal`, deduplicated and capped by the shared parser bounds.
- [ ] **Task 4: Public artwork subject** — Add the `alien-race` adapter (`monster`, from `genre`, `bodyPlan`, `homeEnvironment`), the `GeneratorSubjectForms`/`SLUG_FORM_KEY` entries, and curated selections in `curated-artwork-specs.ts`.
- [ ] **Task 5: Vault portrait check** — Prove by test that a species saved as a `creature` entity follows the #5962 creature portrait path; only if it is slug-gated, extend that path to `alien-race` and add the regression test there.
- [ ] **Task 6: Edge cases & polish** — Confirm silhouette (not human portrait) fallback, no demand on abort, and unchanged output when cues are absent.
- [ ] **Task 7: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 8: Verification Gate** — Execute the repository quality checks below (impacted only).

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error # Scoped to affected workspace
bunx tsc --noEmit -p packages/generator-engine # Engine types, compared against staging
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```

No discovery-registry or `llms.txt` change is needed: `/generators/alien-race` already has a registry entry and catalogue listing, and this change adds no page.

## 5. Open Questions

1. **Cue vocabulary growth**: alien anatomy will surface words the creature vocabulary lacks (for example locomotion or sense-organ terms). Those flow into candidate words (#5885) as `monster` candidates, which is the intended path; no vocabulary is added by this issue.
2. **In-vault portrait scope**: if the #5962 creature portrait path proves to be keyed by generator slug rather than entity kind, Task 5 extends it. If it is entity-kind-keyed, this issue needs no vault change and the test alone closes the question.
