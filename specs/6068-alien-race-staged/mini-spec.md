# Alien Race Generator: Staged Generation and Tighter Prose Rules Mini-Spec

Issue: [#6068](https://github.com/eserlan/Codex-Cryptica/issues/6068)

## 1. Specification (What & Why)

### Problem Statement

The alien race generator writes the whole species in one pass, under one long prompt that holds every rule. A real result ([Qirru](https://codexcryptica.com/share/alien-race-qirru-4d73b5)) met nearly every rule, but the prose suffered:

- About 26 hedges ("X, not Y") and several sentences that echo the checklist back ("Both positions are defensible").
- Limits restated in every section.
- US spelling.
- No example names.
- Gaps between sections that one pass does not catch, such as a species knowing about outsiders it has never met.

Fix the instructions, add cheap deterministic checks, and write the species in stages, ending with a coherence and edit pass.

### Scope & Boundaries

- **In Scope**:
  - Tighter alien-race prompt rules:
    - British English
    - state each limit once, with no rule echoes
    - 3-5 example names
    - concrete sensory detail
    - knowledge consistency
    - the body plan shown in a social concept
  - A pure, framework-free prose-check module for alien-race drafts.
  - A staged AI route (concept → society → politics & play → coherence/edit), modelled on `villain-staged.ts` and `staged-runtime.ts`, with progress steps on the public generator page.
  - Fallback chain: a staged stage that fails after one retry → current one-pass route → local fallback.
- **Out of Scope**:
  - Editing existing shares (Qirru was fixed by hand in D1).
  - Changes to other generators, including adding British English elsewhere.
  - The local (offline) generator's content.
  - Any change to `visualCues` rules, the output contract (`content`/`lore` sections) or persistence.
  - The in-app campaign generator workflow (`campaign-generator-registry.ts`) keeps the one-pass prompt in this issue.

### Acceptance Criteria

- [ ] The one-pass prompt includes these rules: British English; state each exception once with no rule-echo sentences; 3-5 example names plus a full introduction in Naming Conventions; a few concrete sensory details; knowledge about outsiders needs a stated channel; the body plan shows in a social concept in Culture.
- [ ] `checkAlienRaceProse(content, lore)` returns typed findings for:
  - US spellings
  - hedge density over the threshold
  - known rule echoes
  - fewer than 3 example names
  - a paragraph copied into another section (paraphrased repetition is left to the model review in PR 2, since word overlap cannot tell it from shared vocabulary)
  - a missing required section
- [ ] A fixture shaped like the original Qirru is flagged on spelling, hedges, echoes and names. The corrected Qirru fixture passes with no findings.
- [ ] Public `/generators/alien-race` with AI on runs the staged route and shows progress steps. Each stage sees only the validated output of earlier stages.
- [ ] The coherence stage runs the deterministic checks plus one model review, then at most one targeted repair of the affected sections. The repaired result is re-parsed with `parseAlienRaceResponse`.
- [ ] Any stage that stays unusable after one retry makes the route return `null`, and the caller runs the one-pass route. If AI fails entirely, the local generator still runs.
- [ ] Cancellation (`AbortSignal`) throws and returns nothing partial.
- [ ] `visualCues` are still derived only from the player-visible sections; the existing `public-alien-race.test.ts` cue tests pass unchanged.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**PR 1: Prompt + checks (engine only)**

- `packages/generator-engine/src/public-alien-race.ts`: add the new rules to `buildAlienRacePrompt`, and the matching items to its consistency pass. Move the large rule strings into a new `public-alien-race-rules.ts` so the file stays under 500 lines (now 625). The staged prompts reuse these strings.
- `packages/generator-engine/src/public-alien-race-rules.ts` (new): shared rule constants (core concept, consequence, biology-shapes, vary-template, monoculture, style, naming, knowledge).
- `packages/generator-engine/src/alien-race-prose-checks.ts` (new): pure `checkAlienRaceProse`, returning `AlienRaceProseFinding[]` (`kind`, `section`, `detail`), plus the threshold constants.
- `packages/generator-engine/src/alien-race-prose.fixtures.ts` (new): the original and the corrected Qirru text.
- Tests: `alien-race-prose-checks.test.ts` (new) and additions to `public-alien-race.test.ts` (prompt contains the new rules).

**PR 2: Staged route + page wiring**

- `packages/generator-engine/src/alien-race-staged-contracts.ts` (new): stage ids, deps (`complete`, `signal`, `onProgress`, `sessionContext`, `showReasons`, `onStats`), drafts and result types.
- `packages/generator-engine/src/alien-race-staged-prompts.ts` (new): one message builder per stage, each carrying only its own rules plus the earlier drafts as fixed facts; plus the review and repair prompts.
- `packages/generator-engine/src/alien-race-staged.ts` (new): the orchestrator, using `createStageRunner` / `staged-runtime.ts` and `staged-progress.ts`. Each stage returns JSON for its own sections; assembly concatenates them into the `content`/`lore` JSON that `parseAlienRaceResponse` already accepts.
- `packages/generator-engine/src/alien-race-staged.test.ts` (new) with a stubbed `complete`.
- `packages/generator-engine/src/index.ts` / package `exports`: export the subpath `generator-engine/alien-race-staged` if needed, following the villain example.
- `apps/web/src/lib/services/seo/world-generation.ts`: `generateAlienRace` accepts `onProgress`, `signal` and `staged` (default `true`), and tries the staged route before the one-pass route. It runs the staged route through the injected model dependency.
- `apps/web/src/lib/services/seo/generator-engine-specialized.ts`: pass `onProgress` and `signal` through.
- `apps/web/src/lib/components/seo/generator-page-generation.ts`: add `alien-race` to the staged-progress generator list and pass `ctx.onOneShotProgress` and `ctx.oneShotRuns?.start()`.
- Tests: extend `world-generation.test.ts` (staged success, staged `null` → one-pass, abort) and `generator-page-generation.test.ts` (progress wired for alien-race).

**Data Contracts & State Flow**

- Output contract unchanged: `parseAlienRaceResponse` → `GeneratorOutput` with `content`, `lore`, `labels`, `visualCues`.
- Transient only: stage drafts live in memory for one run. No persistence, schema or migration change.

**UI Conventions**

- No new component. The existing staged progress list in `GeneratorOutputCard.svelte` renders the steps. Step labels are plain British English, e.g. "A body and a mind", "A society with a history", "Factions, names and hooks", "Checking it all fits together".

### Key Technical Decisions & Tradeoffs

- **Two PRs.** PR 1 improves every alien-race result straight away, including the in-app workflow, at low risk. PR 2 adds 3-4 extra model calls per generation, behind the same fallback chain the BBEG generator uses. Each PR stays well under 15 files.
- **Deterministic checks before model review.** Spelling, hedges, echoes and names are cheap to detect in code and reliable to test. The model review handles what code can't: contradictions, implausible technology, and knowledge gaps.
- **One repair, scoped to sections.** As in the villain route, the coherence stage repairs only the sections named in the findings, once. If findings remain, the repaired draft still ships when it parses. The goal is better prose, not a hard gate.
- **Hedge threshold is a density, not a ban.** For example, more than 1 hedge per 150 words. Some "rather than" is natural. The exact value will be tuned on the two fixtures.
- **US-spelling list is a closed list** (`-ize`/`-ization` stems with exceptions such as "size" and "seize", plus `armor`, `honor`, `color`, `behavior`, `molt`, `artifact`, `center`, `defense`). This avoids false positives from a stemmer.
- **Rule strings shared, not duplicated.** The one-pass and staged prompts draw on `public-alien-race-rules.ts`, so the next tightening happens in one place.

### Failure, Edge & Cancellation Paths

- **Positive path:** the stages complete → checks plus review → an optional repair → parse → output with progress shown.
- **Negative path:**
  - A stage returns invalid JSON or misses its sections after one retry → `null` → one-pass route.
  - The one-pass route throws → local generator.
  - The repair returns something unparseable → keep the pre-repair draft.
  - A banned title still throws, via the existing parse.
- **Cancellation / edge:**
  - A new generation or leaving the page aborts the signal, and the staged route throws `AbortError` with no partial output.
  - AI is off (`useAI` false) → straight to local, no stages.
  - Empty campaign context → the stages run without a context block.

---

## 3. Tasks & Execution Sequence (When)

### PR 1: Prompt rules + prose checks (`generator-engine` only)

- [ ] **1.1 Tests first:** `alien-race-prose-checks.test.ts` (the original Qirru fixture is flagged on spelling, hedges, echoes and names; the corrected fixture is clean; a missing section is flagged; empty input gives a missing-section finding, not a crash). Prompt tests asserting the new rules and consistency items.
- [ ] **1.2 Extract rules:** move rule strings into `public-alien-race-rules.ts`, keeping the prompt output byte-identical. A snapshot test guards this, then gets updated in 1.3.
- [ ] **1.3 Tighten the prompt:** add the six new rules and consistency items.
- [ ] **1.4 Implement `checkAlienRaceProse`** and tune the thresholds on the fixtures.
- [ ] **1.5 Local review:** `codex-review` on `git diff origin/staging...HEAD`, then `bun scripts/codex-review-stamp.mjs`.
- [ ] **1.6 Verification gate**, then open PR 1.

### PR 2: Staged route + page wiring

- [ ] **2.1 Tests first:** `alien-race-staged.test.ts` with stubbed `complete`:
  - happy path assembles and parses
  - a stage fails twice → `null`
  - abort throws
  - a review finding triggers exactly one repair
  - a bad repair keeps the draft
  - a later stage's prompt includes the earlier drafts

  Also `world-generation.test.ts`: staged success, staged `null` → one-pass, abort propagates.

- [ ] **2.2 Contracts and prompts:** `alien-race-staged-contracts.ts` and `alien-race-staged-prompts.ts`.
- [ ] **2.3 Orchestrator:** `alien-race-staged.ts` on `staged-runtime.ts`, and the export.
- [ ] **2.4 Wiring:** `world-generation.ts`, `generator-engine-specialized.ts`, `generator-page-generation.ts` (+ test).
- [ ] **2.5 Manual check:** run the dev server, generate a Space Opera species with AI on, and confirm the progress steps show and the result passes `checkAlienRaceProse`.
- [ ] **2.6 Local review:** `codex-review` plus the stamp.
- [ ] **2.7 Verification gate**, then open PR 2.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web (PR 2); PR 1: tsc for packages/generator-engine via bun scripts/affected-workspaces.mjs
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
