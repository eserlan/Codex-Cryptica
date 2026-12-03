# Mini-Spec: Reconcile Scenario Pressure with Living Actors and Resolved Outcomes (#5439)

## Goal

Ensure scenario pressure accurately reflects living/eligible actors, deactivates when a scenario is resolved/abandoned or its actor dies (unless an explicit supernatural mechanism applies), preserves historical pressure/provenance without rewriting canon, and never escalates resolved goals on rest, reload, Director brief, or world-time advancement.

## Root Causes Identified

1. **`rumour-adventure-handoff.svelte.ts` (`buildReadyAdventureScenario`)**: Blindly assigns `npcsAndFactions[0] || "Primary Antagonist"` as `pressure.actor` without checking whether that NPC is a murdered victim/dead or inventing `"Primary Antagonist"` when none is eligible.
2. **`thread-outcome-application.ts` (`applyToScenarioItem`)**: Marks `scenario.status` as `"resolved"` / `"abandoned"` without reconciling `scenario.pressure`, leaving `currentStance: "Active / Escalating"` on resolved scenarios.
3. **`world-time.ts`, `gm-director-scenario-summary.ts`, `prompt.ts`**: Do not check `pressure.status === "inactive"` or dead-actor reconciliation when projecting `pressure` for legacy sessions or ticking time pressures.

## Changes

1. **Schema & Types (`types.ts`, `scenario-schemas.ts`)**:
   - Add optional backward-compatible fields on `ScenarioPressure`: `status?: "active" | "inactive"`, `historicalStance?: string`, `historicalActor?: string`, `deactivatedReason?: string`, `supernaturalAgency?: boolean`.
2. **Pure Pressure Module (`packages/adventure-engine/src/scenario-pressure.ts`)**:
   - `selectEligiblePressureActor(candidates, contextTexts)`: skips dead/murdered/victim candidates (unless supernatural agency is established) and falls back to `"Unknown"` instead of inventing `"Primary Antagonist"`.
   - `reconcileScenarioPressure(scenario, session?)`: deactivates obsolete pressure on `resolved`/`abandoned` outcomes (preserving `historicalStance` and `deactivatedReason`), and deactivates pressure when the actor is established dead/inactive without supernatural agency.
   - `isScenarioPressureActive(scenario, session?)`: gates time-pressure triggers and Director active-pressure cues.
   - `reconcileSessionScenarioPressures(session)`: reconciles all scenarios in a session on turn commit.
3. **Call-site Integration**:
   - `rumour-adventure-handoff.svelte.ts`: use `selectEligiblePressureActor`.
   - `thread-outcome-application.ts`: reconcile pressure when applying outcome to a `ScenarioItem`.
   - `completed-turn.ts`: reconcile session scenario pressures after turn state updates.
   - `world-time.ts`, `gm-director-scenario-summary.ts`, `prompt.ts`: use `isScenarioPressureActive` and `reconcileScenarioPressure`.
4. **Tests**:
   - `packages/adventure-engine/tests/scenario-pressure.test.ts`: synthetic murdered witness / pursuing wardens / achieved civic settlement, living separate goal, rest/reload not ticking resolved pressure, supernatural actor exception, legacy session read/migration, no canon rewrites or hidden leaks.
   - `apps/web/src/lib/stores/oracle/tests/rumour-adventure-handoff.test.ts`: verify murdered victim is skipped in favor of living faction, and unknown fallback when no living actor exists.

## Verification

- `bun --cwd packages/adventure-engine test tests/scenario-pressure.test.ts tests/world-time.test.ts tests/prompt-golden.test.ts`
- `bun --cwd apps/web test src/lib/stores/oracle/tests/rumour-adventure-handoff.test.ts`
- `bun run lint:changed`, `bun run test:changed`, `bun run fallow:audit`, `svelte-check --threshold error`
- `codex-review` + `bun scripts/codex-review-stamp.mjs`
