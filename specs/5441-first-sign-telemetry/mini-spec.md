# Mini-Spec: Clarify and Validate First-Sign / First-Actionable-Lead Telemetry (#5441)

## Audit Findings

1. **Scope & Baseline**: `worldEntryDiscoveryMetrics(session)` in `packages/adventure-engine/src/world-entry-pacing.ts` intentionally measures **World Entry** sessions only (`Boolean(session.worldEntry)`), returning 1-based committed turn numbers (`unit: "turns"`, never fictional minutes) for:
   - `timeToFirstSign`: first committed turn where a player-observable scenario sign surfaces (`scenario.events` with `visibility === "player"`, revealed scenario secret, player-visible `provisionalFact` with `scenarioId`, or legacy `gmThreads` reveal when `scenarioCollection` is absent).
   - `timeToFirstActionableLead`: first committed turn where a genuinely actionable lead is reached (`scenario.events` `stage-change` to `"actionable-clue"`/`"revelation-crisis"`, player-visible `"discovery"` event, or player-visible `provisionalFact` with `kind === "clue"` and `scenarioId`).
2. **Gap in Diagnostics**: `diagnosticSummary` (`apps/web/src/lib/services/adventure/adventure-diagnostic-summary.ts`) exposed `timeToFirstSign: number | null` and `timeToFirstActionableLead: number | null` without distinguishing _why_ a value is `null` (World Entry not-yet-observed vs. non-World-Entry authored/manual or emergent-only `not-applicable` vs. `legacy-unavailable`).

## Changes

1. **`packages/adventure-engine/src/world-entry-pacing.ts`**:
   - Add `DiscoveryMetricStatus = "observed" | "not-yet-observed" | "not-applicable" | "legacy-unavailable"` and `DiscoveryMetricEligibility = "world-entry" | "authored-manual" | "emergent-only" | "legacy"`.
   - Add `worldEntryDiscoveryDiagnostics(session): WorldEntryDiscoveryDiagnostics` returning `{ eligibility, unit: "turns", timeToFirstSign, signStatus, timeToFirstActionableLead, leadStatus }`, preserving `worldEntryDiscoveryMetrics(session)` unchanged for backward compatibility.
   - Classify:
     - `!session.worldEntry` -> `not-applicable` (with `authored-manual` when a manual/heard scenario exists, `legacy` when `schemaVersion < 3` without `scenarioCollection` or `emergentThreads`, otherwise `emergent-only`).
     - `session.worldEntry` on `schemaVersion < 3` without `scenarioCollection` and `turns.length > 0` where neither sign nor lead is observed -> `legacy-unavailable` (if no legacy `gmThreads` reveal was observed).
     - Eligible `world-entry` -> `observed` when non-null, `not-yet-observed` when null.
2. **Diagnostics (`adventure-diagnostic-summary.ts`, `adventure-diagnostic-snapshot.ts`)**:
   - Include `discoveryTelemetry: worldEntryDiscoveryDiagnostics(session)` in `diagnosticSummary`.
   - Document World-Entry-only semantics, 1-based `turns` unit, and `discoveryTelemetry` statuses in `DIAGNOSTIC_README`.
3. **Tests**:
   - `packages/adventure-engine/tests/world-entry-pacing.test.ts`: fixtures for World Entry (hidden seed -> visible sign -> actionable lead), authored/manual session already starting with a lead, emergent-only pursuit, never-heard scenario, and legacy sessions.
   - `apps/web/src/lib/services/adventure/adventure-diagnostic-summary.test.ts`: verify `discoveryTelemetry` fields and statuses in GM diagnostic summary.

## Verification

- `bun --cwd packages/adventure-engine test tests/world-entry-pacing.test.ts tests/emergent-30-turn.test.ts`
- `bun --cwd apps/web test src/lib/services/adventure/adventure-diagnostic-summary.test.ts src/lib/services/adventure/adventure-review-capture.test.ts`
- `bun run lint:changed`, `bun run test:changed`, `bun run fallow:audit`, `svelte-check --threshold error`
- `codex-review` + `bun scripts/codex-review-stamp.mjs`
