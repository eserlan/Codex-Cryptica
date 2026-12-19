# Adventure Generator: Structure Before Prose Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The staged adventure generator is graph-_checked_, not graph-_first_. The model invents the structure (`connectsTo`, `foundAt`, `opens`, climax location) as a side effect while writing prose, and code only derives and tests the graph afterwards. Every structural failure costs a full stage rewrite, and the failures that slip through are the ones GMs notice: a midpoint that fires on arrival, every location linked to every other, journeys that cost nothing, a climax away from what the objective needs, and the same fact restated in several sections. A review of a live adventure made after the #6080/#6081 fixes ("The Dome That Answered") found all of these.

A fully deterministic topology would fix the invariants but make adventures feel samey and ignore what the premise needs (a siege is not a clue web). So the model should still design the structure, but as a small, structure-only step chosen from a menu of proven shapes, validated and repaired by code **before** any prose is written. Prose then fills fixed slots.

We have been judging every change on one sample. Slice 0 adds a measurement harness and a baseline, so the rebuild is justified (or not) by numbers.

### Scope & Boundaries

- **In Scope**:
  - Slice 0: an evaluation harness that generates adventures per scale through the real staged route and scores them, plus a committed baseline report.
  - Slice 1: a shape menu and a structure-only skeleton contract in `packages/generator-engine`, with deterministic validation and repair, and the local (offline) builder using the same shapes.
  - Slice 2: a structure stage in the staged route; Stages 2 and 3 fill the skeleton's slots, and checks verify adherence.
  - Slice 3: one-pass route parity and Adventure Canvas showing shape and travel costs.
- **Out of Scope**:
  - Prose quality rules (word repetition, sentence style, physical plausibility). Those stay with #6098 and the final consistency review.
  - Adventure JSON v1, import, playthrough state or any persisted schema change. `adventureGraph` on `PublicGeneratorOutput` stays optional and backward compatible.
  - Other generators (dungeon, heist, mystery, point crawl) — they already have their own topology code.
  - A user-facing shape picker. The shape is chosen by the model (seeded); exposing it is a later decision.

### Acceptance Criteria

Measured by the Slice 0 harness, 10 runs per scale (30 per condition), against the committed baseline:

- [ ] **Midpoint earned**: ≥ 90% of adventures have at least two midpoint-foreshadowing discoveries found at different places, and the midpoint is triggered by a discovery or action, not arrival (rubric).
- [ ] **Climax at the objective**: ≥ 90% have the climax at the node that holds what the primary objective needs (skeleton fact, confirmed by rubric).
- [ ] **Real geography**: no adventure has a complete location graph at 4+ locations; every link has a travel cost in the clock's units.
- [ ] **Clocks counted**: 100% of adventures with a clock state a count or duration.
- [ ] **Variety holds**: across 10 runs of one scale, at least 4 distinct shapes are used, and no shape exceeds 40%.
- [ ] **No quality regression**: the LLM rubric's overall score is not lower than baseline; restated-fact count (`repeatedPhrases`) is lower.
- [ ] **Cost bounded**: the staged route's fallback rate stays ≤ 10%; median latency rises by ≤ 25%; AI calls per adventure rise by at most one on average.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

**Slice 0 — measurement**

- `scripts/adventure-eval.ts` (new): reuses `AB_CASES`, `proxyComplete` and `mintAutomationToken` from `scripts/adventure-ab.ts`; runs `generateAdventureStaged` N times per scale (`--runs`, `--scale`, `--judge`, `--json`, `--fixtures`). Follows the `scripts/heist-eval.ts` pattern (structural invariants of a generated document; local proxy with `wrangler dev`, whose session guard fails open).
- `scripts/adventure-eval-metrics.ts` (new, pure): deterministic metrics from the staged parts and `adventureGraph`:
  - max overused-term count and number of overused terms (`overusedTerms`)
  - restated facts (`repeatedPhrases`)
  - midpoint-foreshadowing discoveries and their distinct places
  - routes into the climax (`analyzeScenarioGraph`), link density (edges / possible edges)
  - clock present / clock counted (number or unit in `primaryObjective`)
  - shape signature (node count, degree sequence, gated count; later the declared shape)
  - calls, latency, fallback, remaining issues
- `scripts/adventure-eval-judge.ts` (new): a fixed rubric prompt scoring 1–5 on: earned midpoint, climax staging, geography and travel, internal consistency, GM usability, novelty. Returns JSON; parsed with `extractJsonObject`. Optional (`--judge`), since it doubles token cost.
- `docs/adventure-generation-baseline.md` (new): the baseline table, the command used, model and date. Reports only; no generated adventures committed beyond a small fixture set.

**Slice 1 — shapes and skeleton (pure engine)**

- `packages/generator-engine/src/adventure/adventure-shapes.ts` (new): the shape menu. Each shape: `id`, plain description, when it suits a premise, node roles (entry, hub, gate, midpoint, objective/climax, optional), link rules, and per-scale counts. Initial set: clue web, hub and spokes, funnel, loop, race, siege/defence, heist plan and twist, layered descent.
- `packages/generator-engine/src/adventure/adventure-skeleton.ts` (new): the Zod schema for the skeleton —
  - `shape`
  - `nodes[]`: `id`, `kind` (location | npc), `role`, `purpose` (one line), `act`
  - `links[]`: `from`, `to`, `cost` (number), `gatedBy?`
  - `clock`: `unit`, `length`
  - `conclusions[]`: `id`, `statement`
  - `clues[]`: `id`, `at` (node), `supports` (conclusion), `foreshadowsMidpoint`
  - `midpoint`: `trigger` (a clue, conclusion or action — never a node arrival)
  - `climax`: `at` (node), `objectiveNeeds`
  - plus `validateSkeleton` (reachability, lock-before-key, ≥ 2 routes into the climax, each conclusion supported by ≥ 2 clues at ≥ 2 nodes — 3 at Campaign Arc, link density cap, every link costed, climax node = the objective's node) and `repairSkeleton` (deterministic fixes: drop excess links, add a missing route, move or duplicate a clue, recompute acts). Repair returns what it changed so the harness can count it.
- `adventure-skeleton-prompt.ts` (new): the structure-stage message — premise from Stage 1, a seeded shortlist of 3–4 suitable shapes (shuffled by `rng` so the same premise doesn't always get the same shape), the schema, and "no prose".
- `adventure-local-builder.ts` / `adventure-local-stage-planner.ts`: sample a shape and build a skeleton from it, so the offline route shares the same structures.

**Slice 2 — staged route fills the skeleton**

- `adventure-staged.ts`: new structure stage between Stage 1 (situation) and Stage 2 (cast). The premise is needed to pick a shape, so the structure cannot come first. Run: model reply → `validateSkeleton` → `repairSkeleton` → re-validate; one model retry with the problems if repair cannot fix it; if that fails, fall back to today's route (structure inferred from prose), recorded in stats.
- `adventure-staged-prompts.ts`: Stage 2 and 3 messages list the skeleton's slots ("location `n2` (role: gate, purpose …): write description, hazard, leverage; it holds clue `c3`"). Names are assigned in Stage 2; skeleton ids map to names.
- `adventure-staged-checks.ts`: adherence checks replace inference — every node filled once, every clue placed where the skeleton says, climax location = skeleton climax node, links match the skeleton. The current soft midpoint and travel checks become redundant on this path.
- `adventure-scenario-graph.ts`: build the graph from the skeleton plus filled slots when present, keeping `buildScenarioGraphFromStages` for the fallback.
- `adventure-consistency.ts`: lock skeleton-derived fields as it already locks graph links.

**Slice 3 — parity and canvas**

- `public-adventure.ts`: one-pass prompt asks for the skeleton block first in the same reply; parse and validate it with the same functions.
- `adventure-graph-generator.ts` / canvas: show shape name and link costs on edges.

- **Data Contracts & State Flow**: the skeleton is transient generation state, carried into the output as an optional additive `adventureGraph.skeleton` (or node/edge `cost`, `role` fields). No IndexedDB, OPFS, `localStorage` or Adventure JSON change; no migration.
- **UI Conventions**: Slice 3 canvas labels use Tailwind 4 semantic tokens and Iconify classes.

### Key Technical Decisions & Tradeoffs

- **Model designs, code constrains** — chosen over a fully deterministic topology (samey, premise-blind) and over today's prose-first approach (structure as a side effect, expensive retries). The model is good at meaning, code is good at invariants; each does its part.
- **Shape menu, not free-form graphs** — proven structures make validation and repair tractable and give variety a floor. Shape choice is seeded so repeat premises still vary.
- **Repair before retry** — most structural faults (an extra link, a misplaced clue) are fixed in code at no token cost; the model is re-asked only when repair fails.
- **Structure after the premise** — the structure stage follows Stage 1 because a shape must suit the premise. Cost: one extra small call.
- **Measure first** — Slice 0 ships alone, and later slices report before/after numbers in their PRs. If Slice 2 doesn't beat baseline, we stop there.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: the model returns a valid skeleton, or code repairs it; Stages 2–3 fill it; adherence checks pass.
- **Negative / Error Path**: unreadable or unrepairable skeleton after one retry → today's route runs, `stats.skeleton = "fell-back"`; a later stage that breaks adherence gets a stage retry naming the slot; the harness reports both rates.
- **Cancellation / Edge Case**: an abort during the structure stage stops the run like any stage (`throwIfAborted`); a premise that suits no shape uses the closest one with a recorded mismatch; one-shot scale with 2–3 locations uses only shapes valid at that size.

---

## 3. Tasks & Execution Sequence (When)

### PR 0: Measurement harness and baseline (~6 files)

- [ ] **Task 0.1: Tests first** — `adventure-eval-metrics.test.ts` on fixture adventures: a known-good fixture scores as expected; a fixture with a midpoint clue at one place, a complete graph and an uncounted clock fails those metrics; the judge parser rejects malformed replies.
- [ ] **Task 0.2: Metrics and judge** — pure metric functions; rubric prompt and parser.
- [ ] **Task 0.3: Runner** — `scripts/adventure-eval.ts` with `--runs`, `--scale`, `--judge`, `--json`, `--fixtures` (offline, for CI-safe checks).
- [ ] **Task 0.4: Baseline** — run 10 per scale against today's staging, with and without judge; write `docs/adventure-generation-baseline.md`.
- [ ] **Task 0.5: Review & gate** — `codex-review`, stamp, verification gate.

### PR 1: Shapes and skeleton engine (~8 files)

- [ ] **Task 1.1: Tests first** — every shape builds a valid skeleton at every scale; `validateSkeleton` rejects: an unreachable climax, a key behind its own lock, a complete graph, an uncosted link, a conclusion with one clue, a midpoint triggered by arrival; `repairSkeleton` fixes each repairable case and reports what it changed, and refuses unrepairable ones.
- [ ] **Task 1.2: Shapes, schema, validate, repair.**
- [ ] **Task 1.3: Local builder** samples shapes; its existing tests still pass.
- [ ] **Task 1.4: Review & gate.**

### PR 2: Staged route fills the skeleton (~10 files)

- [ ] **Task 2.1: Tests first** — staged pipeline with a fake model: skeleton accepted; skeleton repaired without a retry; skeleton retried once then falls back to today's route; Stage 2 that misplaces a node is retried naming the slot; abort during the structure stage.
- [ ] **Task 2.2: Structure stage, slot prompts, adherence checks, graph from skeleton, consistency locks.**
- [ ] **Task 2.3: Cross-layer contract test** — staged output → `generateAdventureGraphTopology` → canvas document keeps skeleton links and costs.
- [ ] **Task 2.4: Eval** — run the harness; put the before/after table in the PR. Stop if acceptance criteria are not met.
- [ ] **Task 2.5: Review & gate.**

### PR 3: One-pass parity and canvas (~8 files)

- [ ] **Task 3.1: Tests first** — one-pass reply with a skeleton block parses and validates; a missing or broken block takes the existing repair path.
- [ ] **Task 3.2: One-pass prompt and parser; canvas shape label and edge costs.**
- [ ] **Task 3.3: Review & gate.**

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
(cd packages/generator-engine && bunx tsc --noEmit -p .)   # compare with staging's error count
bunx svelte-check --tsconfig ./tsconfig.json --threshold error  # in apps/web, PR 3 only
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
# Live-model evaluation (needs a provider key in apps/workers/oracle-proxy/.dev.vars and `bun run dev:proxy`):
bun scripts/adventure-eval.ts --runs 10 --judge --json > eval.json
```
