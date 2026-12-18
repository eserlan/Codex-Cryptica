# Adventure Canvas Live Play-State & Escalation Clock Mini-Spec (#6028 — Phase 3C)

> **Parent Epic**: [#6025](https://github.com/eserlan/Codex-Cryptica/issues/6025) — Adventure Generator Phase 3 (Workstream 3C)  
> **Builds on**: Phase 1 (`specs/ambitious-adventure-generator/mini-spec.md`) & Phase 2 (`specs/ambitious-adventure-generator-phase-2/mini-spec.md`, PR #6029)

> **Status (2026-12-18)**: Delivered in three PR slices (see Section 3), per the PR slice budget. **PR A (engine + guest redaction) merged as #6052.** PR B and PR C remain. Section 2 is updated to the post-#6047/#6052 code on `staging`.

## 1. Specification (What & Why)

### Problem Statement

Between sessions of a **Short Arc** or **Campaign Arc**, Game Masters track live campaign progress on **Adventure Canvas** — which locations were visited or resolved, which clues were uncovered, which leads or NPCs were burned, what happened at each node, and how far the scenario's Escalation Clock has ticked. Today, Adventure Canvas nodes hold no play-state or outcome notes, and the canvas holds no Escalation Clock state. As a result, when a GM clicks **Expand on Canvas** or prepares the next Act in Phase 2's Horizon workflow, they must manually re-type all session outcomes into the _"What happened so far / Party choices"_ prompt.

This slice adds lightweight, local-first live play-state (`undiscovered` | `active` | `resolved` | `burned`), a one-line table `outcomeNote`, and an **Escalation Clock** stepper directly on Adventure Canvas, and deterministically feeds them into Horizon Node and **Prep Next Act** expansions as a concise, human-editable `partyChoices` brief.

### Scope & Boundaries

- **In Scope**:
  - **Live Play-State & Outcome Note on `AdventureNodeData` / `AdventureScenarioNode`**:
    - Optional `playState?: "undiscovered" | "active" | "resolved" | "burned"` and optional 1-line `outcomeNote?: string` (trimmed, single-line, bounded to `180` characters).
  - **Escalation Clock Metadata (`escalationStep`)**:
    - Optional `escalationStep?: number` (`0..escalationBeats.length`) on `AdventureCanvasDocument.metadata` (and synchronised onto `AdventureScenarioDocument.escalationStep` when present), leaving legacy canvases without `escalationBeats` or `escalationStep` valid and clutter-free.
  - **Deterministic Play-State Brief Synthesis (`synthesizeCanvasPlayStateBrief`)**:
    - Pure library function in `packages/generator-engine/src/adventure/adventure-play-state.ts` summarising `burned`, `resolved`, and `active` nodes, their `outcomeNote`s, and the active Escalation Clock step/beat into a concise string (`<= 1100` chars) ready for `sanitizePartyChoices`.
    - Explicitly tags burned nodes with `Burned:` so both AI Horizon prompts and Phase 2's deterministic offline `expandAdventureHorizonLocal` (`LOST_LEAD_PATTERN`) automatically generate backup clue routes where needed.
  - **Adventure Canvas Node, Drawer & HUD Controls**:
    - `AdventureNode.svelte`: semantic status pill/badge with one-click cycle (`undiscovered -> active -> resolved -> burned -> undiscovered`) for GMs, subtle container state tinting (preserving Horizon `border-dashed`), and a 1-line `outcomeNote` preview.
    - `AdventureNodeDrawer.svelte` (+ extracted `AdventureNodePlayStateSection.svelte` & shared `AdventurePlayBriefField.svelte`): segmented play-state selector, 1-line `outcomeNote` input, and automatic pre-population of `partyChoices` in `AdventureNodeHorizonSection.svelte` without overwriting text the GM manually typed unless they click **"Refresh from Canvas state"**.
    - `AdventureCanvasPlayHud.svelte` & `AdventureNextActPopover.svelte` (rendered inside `CanvasHUD.svelte` via an optional `extraHudContent` snippet): compact Escalation Clock `-` / `+` stepper (shown only when `escalationBeats.length > 0`) plus a **Prep Next Act** action on Adventure Canvas (shown when unexpanded Act II–IV Horizon nodes exist) opening an editable pre-filled `partyChoices` popover backed by `useAdventureCanvasExpansion.expandNextAct`.
  - **Persistence, Re-Layout Preservation, Guest Secrecy & Help Docs**:
    - Immediate persistence via `vault.saveCanvas` (and linked `sourceEntity` metadata sync during expansion) through `useAdventurePlayState` and `useAdventureCanvasExpansion`.
    - Full preservation of node `playState`, `outcomeNote`, and `escalationStep` across Phase 2 Horizon expansions (`synthesizeScenarioDocumentFromCanvas`, `generateAdventureGraphTopology`, and `mergeExpandedFlowGraph`).
    - Read-only / hidden controls for `vault.isGuest` in Canvas UI, and complete redaction of GM-only Adventure Canvas fields (`playState`, `outcomeNote`, `escalationStep`, `adventureScenario`, `scenarioGraph`, `sourceLore`, `secret`, `hiddenTruth`, `midpointTurn`, `leverage`, `dilemma`, `agenda`, `tactic`, `horizon`, `escalationBeats`, `climaxSetPiece`, `gatedBy`, `expandedFromPlayContext`) in `GuestExporter.sanitizeCanvas`.
    - User documentation update in `apps/web/src/lib/content/help/adventure-generator.md` (Constitution VII).
- **Out of Scope**:
  - **Workstream 3A**: Specialist Vault entity hydration from Canvas nodes, Catalogue Artwork matching, fixing `handleCreateOrViewEntity`'s `content`/`lore` split, or auto-wiring `vault.addConnection` edges.
  - **Workstream 3B**: Compiling `AdventureScenarioDocument` into `AdventureJsonV1` packages or Solo Adventure Mode runtime changes (`packages/adventure-engine/`).
  - Modifying the SEO generator page refinement panel (`AdventureRefinePanel.svelte`), Delve Room canvas nodes, or adding new public discovery pages (Constitution XIII).
  - Automatic LLM calls when toggling play-state or stepping the Escalation Clock (toggling state is instant, local, and 0-token).

### Acceptance Criteria

- [ ] **Play-State & Outcome Note Persistence**: Setting `playState` (`undiscovered | active | resolved | burned`) via a node's quick status pill or `AdventureNodeDrawer`, or saving a 1-line `outcomeNote` (`<= 180` chars), updates `logic.nodes`, synchronises `canvas.metadata.adventureScenario` when present, and persists immediately via `vault.saveCanvas` across reload.
- [ ] **Escalation Clock Stepper**: When an Adventure Canvas has `escalationBeats` (from `canvas.metadata.adventureScenario.escalationBeats` or legacy `situation.data.escalationBeats`), the Canvas HUD displays `Escalation {step}/{total}` with `-` / `+` stepper controls (clamped `0..total`) and the active beat preview; stepping updates `canvas.metadata.escalationStep` and persists via `vault.saveCanvas`. Canvases with zero `escalationBeats` show no Escalation Clock clutter.
- [ ] **Deterministic Brief Synthesis (`synthesizeCanvasPlayStateBrief`)**:
  - Returns `""` when `escalationStep === 0` and no nodes have `active`, `resolved`, `burned`, or a non-empty `outcomeNote`.
  - Deterministically formats active Escalation Clock step + `Burned:`, `Resolved:`, `Active:`, and `Noted:` summaries within `<= 1100` chars (clean line-boundary truncation with `(+N more)` suffix if exceeded), stripping control chars and keeping `Burned:` phrasing compatible with `expandAdventureHorizonLocal`.
- [ ] **Pre-Population & Non-Overwrite Guard**:
  - Opening an unexpanded Horizon node in `AdventureNodeDrawer` or clicking **Prep Next Act** on Adventure Canvas pre-fills _"What happened so far / Party choices"_ with `synthesizeCanvasPlayStateBrief(...)` whenever the GM has not manually edited the field.
  - Typing custom text sets a manual-edit guard so background play-state updates never overwrite GM-typed text; clicking **"Refresh from Canvas state"** explicitly replaces the field with the current synthesised brief.
- [ ] **Canvas Prep Next Act & Play-State Preservation Across Expansion**:
  - Clicking **Prep Next Act (Act N)** -> **Expand Act N** expands all remaining `horizon` nodes in the earliest unexpanded Act via `expandAdventureHorizonTarget({ kind: "act", act })`, preserves all existing `playState`, `outcomeNote`, and `escalationStep` values across `generateAdventureGraphTopology` re-layout, persists via `vault.saveCanvas`, syncs linked `sourceEntity` Note lore/metadata, and displays a visible completion notice (and inline `role="alert"` on failure without closing).
- [ ] **Guest Secrecy & Read-Only Enforcement**:
  - When `vault.isGuest` is `true`, quick-cycle status buttons, drawer play-state/outcome editors, Escalation Clock steppers, and **Prep Next Act** controls are hidden or non-interactive, `outcomeNote` and Escalation beat spoilers are never shown, and mutations short-circuit without calling `vault.saveCanvas`.
  - `GuestExporter.export(...)` strips `escalationStep`, `adventureScenario`, `scenarioGraph`, `sourceLore`, `playState`, `outcomeNote`, and all GM-only Adventure node fields (`secret`, `hiddenTruth`, `midpointTurn`, `leverage`, `dilemma`, `agenda`, `tactic`, `horizon`, `gatedBy`, `expandedFromPlayContext`, `escalationBeats`, `climaxSetPiece`) from `playerVisible: true` canvases without mutating the GM's source canvas.
- [ ] **Bounded Responsibility (Constitution XIV)**: `CanvasHUD.svelte` (527 lines) gains only one optional snippet prop; `AdventureNodeDrawer.svelte` and `CanvasWorkspace.svelte` stay at or below ~430 and ~470 lines; `use-adventure-canvas-expansion.svelte.ts` stays below 400; new modules stay below ~200 lines.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

Following **Constitution I (Library-First)**, **VIII (Dependency Injection)** and **XIV (Bounded Responsibility)**, all play-state normalisation, clock resolution, scenario sync and brief synthesis live in the engine; `apps/web/` only wires reactive hooks and thin UI components. Line counts are measured on `staging` after #6047 and #6052.

- **Shipped in PR A (#6052) — reuse, do not re-implement**:
  - `packages/generator-engine/src/adventure/adventure-play-state.ts` (451 lines): `normalizeAdventurePlayState`, `cycleAdventurePlayState`, `normalizeOutcomeNote`, `clampEscalationStep`, `resolveCanvasEscalationBeats`, `synthesizeCanvasPlayStateBrief` (`MAX_CANVAS_BRIEF_CHARS = 1100`), `syncCanvasPlayStateIntoScenario`, `preserveCanvasPlayStateOnNodes`.
  - Types: `playState?` / `outcomeNote?` on `AdventureNodeData` and `AdventureScenarioNode`, `escalationStep?` on canvas metadata and `AdventureScenarioDocument`; forwarding through `adventure-horizon-canvas.ts`, `adventure-graph-generator.ts` and `adventure-graph-metadata.ts`.
  - Guest redaction in `packages/vault-engine/src/services/guest-canvas-sanitizer.ts` (strips `escalationStep`, `adventureScenario`, `playState`, `outcomeNote` and GM-only node fields), tested in `GuestExporter.test.ts`.

- **PR B — node play state (web)**:
  - `apps/web/src/lib/components/canvas/adventure-play-state-ui.ts` _(new, ~70)_: semantic-token classes, labels, Iconify icons and accessible cycle labels for the four states.
  - `apps/web/src/lib/components/canvas/hooks/use-adventure-play-state.svelte.ts` _(new, ~170)_: constructor-DI hook (`vault`, `canvasRegistry`, `logic`, `getCanvas`, `notify`) with `$derived` `escalationBeats`, `escalationStep`, `nextHorizonAct`, `synthesizedBrief`, and `setNodePlayState`, `cycleNodePlayState`, `setNodeOutcomeNote`, `setEscalationStep`, `syncScenarioFromNodes`. Optimistic update, `vault.saveCanvas`, revert + notice on failure, guest and Vault-switch guards. PR C reuses it for the clock.
  - `apps/web/src/lib/components/canvas/hooks/adventure-canvas-expansion-helpers.ts`: call `preserveCanvasPlayStateOnNodes` next to `preserveHydratedNodeLinks` in the merge, so play state set in PR B survives Horizon expansion.
  - `canvas-workspace-nodes.ts` (76) and `hooks/use-canvas-node-actions.svelte.ts` (148): inject `onPlayStateChange` into adventure node presentation data (editable canvases only; never persisted).
  - `AdventureNode.svelte` (419 → ≤ 470): status pill in the header (button for GMs, read-only badge for guests on non-`undiscovered` states), subtle state tint, one-line `outcomeNote` preview for GMs. Extract a `AdventureNodePlayStatePill.svelte` if it would pass ~470.
  - `AdventureNodePlayStateSection.svelte` _(new, ~95)_: segmented four-state selector and one-line `outcomeNote` input (`maxlength="180"`).
  - `AdventureNodeDrawer.svelte` (412 → ≤ 430): render the new section and pass values through only; no new state logic in the drawer.
  - `hooks/use-adventure-node-selection.svelte.ts` (62): after a drawer save, call `syncScenarioFromNodes()` and persist immediately.
  - `CanvasWorkspace.svelte` (450 → ≤ 470): construct `useAdventurePlayState` and pass it down. Keep wiring minimal; it is close to the trigger.
  - `content/help/adventure-generator.md` (89): document status pills and outcome notes.

- **PR C — escalation clock and next-act prep (web)**:
  - `AdventurePlayBriefField.svelte` _(new, ~80)_: shared "What happened so far / Party choices" field, pre-filled from `synthesizedBrief`, with a manual-edit guard and a **Refresh from Canvas state** button.
  - `AdventureNodeHorizonSection.svelte` (138): replace the inline `partyChoices` textarea with `AdventurePlayBriefField`.
  - `hooks/use-adventure-canvas-expansion.svelte.ts` (347 → ≤ 400): add `expandNextAct(partyChoices, useAI)` sharing the existing expansion runner (`expandAdventureHorizonTarget({ kind: "act", act })`), syncing play state into the scenario before expansion. Move helpers to `adventure-canvas-expansion-helpers.ts` if it nears 400.
  - `AdventureCanvasPlayHud.svelte` _(new, ~155)_ and `AdventureNextActPopover.svelte` _(new, ~105)_: clock `-`/`+` stepper with the active beat, and the **Prep Next Act** popover.
  - `CanvasHUD.svelte` (527): add one optional `extraHudContent?: Snippet` prop only; no new state or logic (already over the 500-line trigger).
  - `CanvasEditorPanels.svelte` (101) and `CanvasWorkspace.svelte`: pass the HUD snippet and `expandNextAct`.
  - `content/help/adventure-generator.md`: document the clock, Prep Next Act and brief pre-fill.

### Data Contracts & State Flow

1. **Type Contracts (`packages/generator-engine/src/adventure/adventure-graph-types.ts` & `adventure-scenario-types.ts`)**:

   ```ts
   export type AdventureNodePlayState =
     | "undiscovered"
     | "active"
     | "resolved"
     | "burned";

   export const ADVENTURE_NODE_PLAY_STATES = [
     "undiscovered",
     "active",
     "resolved",
     "burned",
   ] as const;

   export const MAX_OUTCOME_NOTE_CHARS = 180;

   export interface AdventureCanvasMetadata extends Record<string, unknown> {
     kind?: string;
     sourceEntityId?: string;
     sourceLore?: string;
     escalationStep?: number;
     lastHorizonExpandedAt?: number;
   }

   // Added to AdventureNodeData:
   //   playState?: AdventureNodePlayState;
   //   outcomeNote?: string;
   // Added to AdventureScenarioNode:
   //   playState?: AdventureNodePlayState;
   //   outcomeNote?: string;
   // Added to AdventureScenarioDocument:
   //   escalationStep?: number;
   ```

2. **Brief Synthesis Contract (`packages/generator-engine/src/adventure/adventure-play-state.ts`)**:

   ```ts
   export const MAX_CANVAS_BRIEF_CHARS = 1100;

   export interface ResolvedEscalationBeat {
     index: number; // 1-based display step
     phase: string;
     summary: string; // concise single-line summary for HUD & brief
     act?: 1 | 2 | 3 | 4;
   }

   export interface SynthesizePlayStateBriefInput {
     nodes: readonly Pick<AdventureNode, "id" | "type" | "data">[];
     escalationStep?: number;
     escalationBeats?: readonly (AdventureEscalationBeat | string)[];
     targetAct?: 2 | 3 | 4;
   }
   ```

   - **Empty / Untouched Return**: When `clampEscalationStep(escalationStep, beats.length) === 0` AND zero nodes have `playState` in `["active", "resolved", "burned"]` AND zero nodes have a non-empty `outcomeNote`, returns `""`.
   - **Formatting Order**:
     1. `Escalation Clock: ${step}/${beats.length} — ${activeBeat.phase}${activeBeat.summary ? `: ${activeBeat.summary}` : ""}` (when `step > 0 && beats.length > 0`).
     2. `Burned: ${title} (${typeLabel}${actLabel})${note ? ` — ${note}` : ""}` for every node with `playState === "burned"` (explicit `"Burned:"` keyword preserves automatic backup-clue creation in `adventure-horizon-local.ts`).
     3. `Resolved: ...` for every node with `playState === "resolved"`.
     4. `Active: ...` for every node with `playState === "active"`.
     5. `Noted: ...` for `"undiscovered"` (or unset) nodes carrying a non-empty `outcomeNote`.
   - **Deterministic Ordering & Clamp**: Nodes sort stably by `(act ?? 99)` ascending then array index; lines join with `\n`; if output exceeds `MAX_CANVAS_BRIEF_CHARS` (`1100`), lines fit whole items first and finish with `(+N more canvas updates)` so the result always fits inside `AdventurePlayBriefField.svelte`'s `maxlength="1200"` and `sanitizePartyChoices`'s `1500`-char limit.

3. **Reactivity & Persistence Flow (Svelte 5 Runes + Immediate `vault.saveCanvas`)**:
   - `useAdventurePlayState` derives `escalationBeats`, `escalationStep`, `nextHorizonAct`, and `synthesizedBrief` via `$derived` / `$derived.by` from `getCanvas()` and `logic.nodes`.
   - **Quick Pill Click (`AdventureNode`)**: `e.stopPropagation()` -> `setNodePlayState(nodeId, cycleAdventurePlayState(current))` -> updates `logic.nodes` immutably, updates `vault.canvases[id]` & `canvasRegistry.canvases[id]` (nodes + synced `metadata.adventureScenario` when present), and calls `await vault.saveCanvas(id)`.
   - **Drawer Save (`AdventureNodeDrawer`)**: saves `playState` and `normalizeOutcomeNote(outcomeNote)` on `updatedNode.data`, triggers `adventureSelection.save` -> `adventurePlayState.syncScenarioFromNodes()` -> `logic.saveNow()`.
   - **Escalation Clock Stepper (`AdventureCanvasPlayHud`)**: `setEscalationStep(step + delta)` clamps `0..beats.length`, writes `metadata.escalationStep` (and `metadata.adventureScenario.escalationStep` when present), updates both `vault.canvases[id]` and `canvasRegistry.canvases[id]`, and calls `await vault.saveCanvas(id)`.
   - **Horizon Expansion (`useAdventureCanvasExpansion`)**:
     1. Calls `resolveCanvasScenarioDoc` (`synthesizeScenarioDocumentFromCanvas`) so the latest `playState`, `outcomeNote`, and `escalationStep` are captured in the `AdventureScenarioDocument`.
     2. Calls `expandAdventureHorizonTarget(doc, target, { useAI, partyChoices, signal })`.
     3. Runs `mergeExpandedFlowGraph` -> `generateAdventureGraphTopology(result.output)` (which copies `playState`/`outcomeNote` from `AdventureScenarioNode`s via `applyScenarioMetadata`) + `preserveCanvasPlayStateOnNodes` (preserving any Canvas-only or manually added nodes' `playState`/`outcomeNote` by `node.id`).
     4. Persists `updatedCanvas` with `metadata.escalationStep` and `metadata.adventureScenario` via `vault.saveCanvas`, syncs linked `sourceEntity` Note, and emits visible `notificationStore.notify(...)` feedback.

4. **UI & Design Tokens**:
   - Strictly Svelte 5 Runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`) and Tailwind 4 semantic tokens (`bg-theme-surface`, `bg-theme-bg`, `text-theme-text`, `text-theme-muted`, `border-theme-border`, `border-theme-primary`, `bg-theme-primary`, `text-theme-on-primary`, `border-theme-accent`, `bg-theme-accent/15`, `text-theme-accent`, `border-theme-danger`, `bg-theme-danger/15`, `text-theme-danger`).
   - Verified Iconify classes only (NEVER `lucide-svelte`):
     - `undiscovered`: `icon-[lucide--circle-dashed]` (`border-theme-border/60 bg-theme-surface/60 text-theme-muted`)
     - `active`: `icon-[lucide--compass]` (`border-theme-primary/60 bg-theme-primary/15 text-theme-primary`)
     - `resolved`: `icon-[lucide--check-circle-2]` (`border-theme-accent/60 bg-theme-accent/15 text-theme-accent`)
     - `burned`: `icon-[lucide--flame]` (`border-theme-danger/60 bg-theme-danger/15 text-theme-danger`)
     - Escalation Clock: `icon-[lucide--clock]`, `icon-[lucide--minus]`, `icon-[lucide--plus]`
     - Prep Next Act / Refresh: `icon-[lucide--layers]`, `icon-[lucide--refresh-cw]`
   - Typography & Accessibility:
     - Readable labels `>= 12px` (`text-xs` / `text-helper`) on HUD controls, drawer inputs, and popovers; `text-micro` / `text-nano` strictly for compact card pills matching `AdventureNode.svelte`.
     - Mobile touch targets (`min-h-11 min-w-11 md:min-h-8 md:min-w-8` or `touch-target`) on HUD stepper buttons; `aria-label` + `title` on icon controls; `aria-pressed` on play-state selector pills; `Escape` closes `AdventureNextActPopover`; `role="alert"` inline error preservation.

### Key Technical Decisions & Tradeoffs

- **Decision 1 — Synchronise `playState`, `outcomeNote`, and `escalationStep` through `AdventureScenarioGraph` + `AdventureScenarioDocument`**:
  - _Alternative_: Keep `playState` exclusively on Flow node data and `canvas.metadata.escalationStep`.
  - _Why chosen_: Phase 2's `mergeExpandedFlowGraph` regenerates Flow nodes from `result.output` via `generateAdventureGraphTopology` + `AdventureFlowLayout`. Carrying `playState` and `outcomeNote` on `AdventureScenarioNode` and syncing via `synthesizeScenarioDocumentFromCanvas` + `applyScenarioMetadata` (backed up by `preserveCanvasPlayStateOnNodes`) guarantees zero play-state loss when Acts II–IV expand, while keeping legacy canvases without `adventureScenario` fully functional.
- **Decision 2 — Extract `AdventureCanvasPlayHud.svelte` & `extraHudContent` Snippet Instead of Widening `CanvasHUD.svelte`**:
  - _Why chosen_: `CanvasHUD.svelte` is already `607` lines (over Constitution XIV's `500`-line trigger). Passing a single `extraHudContent?: Snippet` prop into `CanvasHUD.svelte`'s vertical HUD stack preserves automatic non-overlapping positioning on desktop and mobile while keeping all Escalation Clock and Prep Next Act state in focused `< 160`-line modules.
- **Decision 3 — Shared `AdventurePlayBriefField.svelte` with Explicit Manual-Edit Lock**:
  - _Why chosen_: Sharing one tiny component across `AdventureNodeHorizonSection.svelte` and `AdventureNextActPopover.svelte` enforces Constitution III (no duplicated non-trivial logic) and guarantees identical non-overwrite protection (`hasManualEdit` stops background `synthesizedBrief` updates from clobbering typed notes until the GM switches nodes, reopens the drawer, or clicks **"Refresh from Canvas state"**).
- **Decision 4 — Prefix Burned Nodes with `"Burned:"` in `synthesizeCanvasPlayStateBrief`**:
  - _Why chosen_: Reuses `LOST_LEAD_PATTERN` already shipped in `packages/generator-engine/src/adventure/adventure-horizon-local.ts` so both AI prompts and offline deterministic expansion automatically introduce reachable backup clues when a GM marks an Act I lead or location as `burned`.
- **Decision 5 — Fail-Closed Secrecy in `GuestExporter.sanitizeCanvas` & Live Guest View**:
  - _Why chosen_: `GuestExporter.sanitizeCanvas` currently only filters `type === "entity"` nodes, which would leak Adventure Canvas `metadata.adventureScenario`, `escalationStep`, `playState`, `outcomeNote`, `secret`, `hiddenTruth`, and `leverage` whenever a canvas has `playerVisible: true`. Redacting GM-only Adventure fields inside `GuestExporter.sanitizeCanvas` enforces the same strict boundary already applied to `hexCrawl` maps (`sanitizeGuestMaps`) and `metadata.adventureScenario` on entities (`sanitizePlayerSafeEntity`).

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - GM cycles Act I nodes to `resolved` / `burned` / `active`, adds short `outcomeNote`s in `AdventureNodeDrawer`, ticks the Escalation Clock to `2/4`, and clicks **Prep Next Act (Act 2)** or opens an Act II Horizon node. The brief textarea opens pre-filled with the Escalation Clock step and node outcomes; GM edits or keeps the text, clicks **Expand Act 2** / **Expand on Canvas**, the canvas expands, preserves Act I `playState` + `outcomeNote` + `escalationStep`, saves locally, and shows a confirmation notice.
- **Negative / Error Paths**:
  - **Persistence failure (`vault.saveCanvas` rejects)**: `useAdventurePlayState` catches the rejection, reverts optimistic node/metadata state to the prior snapshot, and surfaces a visible notification (`notificationStore.notify(..., "error")`) — never silently diverging UI state from OPFS.
  - **Horizon expansion failure (network/AI/validation)**: `useAdventureCanvasExpansion` preserves `expansionError` inline (`role="alert"`), keeps `AdventureNodeDrawer` / `AdventureNextActPopover` open with the GM's `partyChoices` intact so nothing is lost, and falls back to `expandAdventureHorizonLocal` when AI fails non-abort.
  - **Corrupt / out-of-bounds legacy data**: `normalizeAdventurePlayState("invalid")` returns `"undiscovered"`; `clampEscalationStep(-3, 4)` -> `0`, `clampEscalationStep(99, 4)` -> `4`, `clampEscalationStep(NaN, 4)` -> `0`; `normalizeOutcomeNote` strips `\r\n`/control characters and clamps at `180` chars.
- **Cancellation & Edge Cases**:
  - **`AbortSignal` / Unmount during `expandNextAct` or `expandNode`**: `useAdventureCanvasExpansion.abort()` cancels in-flight `AbortController` and bumps `requestToken`, dropping stale promises without mutating `logic.nodes` or `canvas.metadata`.
  - **Double-click concurrency guard**: `isExpanding` disables both **Expand on Canvas** and **Prep Next Act** actions while any expansion is in flight.
  - **No active play-state (`escalationStep === 0`, all nodes `undiscovered`, no `outcomeNote`s)**: `synthesizeCanvasPlayStateBrief` returns `""`; `"Refresh from Canvas state"` hides cleanly and textarea remains empty with its placeholder.
  - **Non-empty manual `partyChoices` text**: Never overwritten by canvas play-state changes or drawer re-renders unless the GM explicitly clicks **"Refresh from Canvas state"**.
  - **Guest sessions (`vault.isGuest === true`)**: Play-state buttons, `outcomeNote` input/preview, Escalation Clock stepper, and **Prep Next Act** controls are hidden/non-interactive; direct calls to `setNodePlayState`, `setEscalationStep`, and `expandNextAct` refuse cleanly without calling `vault.saveCanvas`; `GuestExporter` strips all GM-only Adventure Canvas fields.

---

## 3. Tasks & Execution Sequence (When)

Three sequential PR slices, each within the `<= 15–20` non-mechanical file budget and one UI surface. PR B and PR C both depend only on PR A, so they can be built in parallel; whichever merges second rebases on the first (they share `CanvasWorkspace.svelte` and the help article).

### PR A — Engine and guest redaction ✅ merged as #6052

Pure play-state engine, type forwarding through scenario/graph generation, and guest-canvas redaction, with tests. No UI.

### PR B — Node play state (~10 non-test files)

- [ ] **B1: Hook tests (TDD red)** — `hooks/use-adventure-play-state.test.ts`: cycling and setting play state, `outcomeNote` clamp, persistence via `vault.saveCanvas`, revert + error notice when the save rejects, guest refusal without saving, Vault switch mid-save leaves the new Vault untouched, `syncScenarioFromNodes` updates `metadata.adventureScenario`.
- [ ] **B2: Hook implementation** — `use-adventure-play-state.svelte.ts`, `adventure-play-state-ui.ts`.
- [ ] **B3: Expansion preservation (cross-layer contract test)** — extend `use-adventure-canvas-expansion.test.ts`: set Act I play state and notes, expand an Act II Horizon node through the real engine (`expandAdventureHorizonLocal` + `generateAdventureGraphTopology`), assert play state, notes and Vault links all survive. Wire `preserveCanvasPlayStateOnNodes` in `adventure-canvas-expansion-helpers.ts`.
- [ ] **B4: Node card and drawer UI (TDD)** — extend `AdventureNode.test.ts` and the drawer tests: pill renders and cycles with `stopPropagation`, guest sees a read-only badge and no controls, drawer selector and note save, note clamp. Implement `AdventureNodePlayStateSection.svelte`, update `AdventureNode.svelte`, `AdventureNodeDrawer.svelte`, `use-adventure-node-selection.svelte.ts`, `canvas-workspace-nodes.ts`, `use-canvas-node-actions.svelte.ts`, `CanvasWorkspace.svelte`.
- [ ] **B5: Help** — status pills and outcome notes in `adventure-generator.md`.
- [ ] **B6: Gate** — verification gate (Section 4), `codex-review`, stamp, PR.

### PR C — Escalation clock and next-act prep (~10–12 non-test files)

- [ ] **C1: Brief field tests (TDD red)** — `AdventurePlayBriefField` pre-fills from the brief, keeps GM-typed text when the brief changes, **Refresh from Canvas state** replaces it, hidden refresh when the brief is empty.
- [ ] **C2: Brief field + Horizon section** — implement `AdventurePlayBriefField.svelte`, swap it into `AdventureNodeHorizonSection.svelte`.
- [ ] **C3: `expandNextAct` (TDD)** — extend `use-adventure-canvas-expansion.test.ts`: expands the earliest unexpanded Act with the brief as `partyChoices`, keeps `escalationStep` and node play state, `AbortSignal` cancellation, double-click guard, AI failure falls back to local expansion and keeps the GM's text.
- [ ] **C4: HUD clock and popover (TDD)** — `AdventureCanvasPlayHud.test.ts`: stepper bounds (`0` and `beats.length`), active beat shown, hidden with no beats, guest sees no beat spoilers and no controls; popover pre-fill, non-overwrite, failure keeps it open with `role="alert"`, `Escape`/Cancel. Implement `AdventureCanvasPlayHud.svelte`, `AdventureNextActPopover.svelte`, the `CanvasHUD.svelte` snippet prop, and wire `CanvasEditorPanels.svelte` / `CanvasWorkspace.svelte`.
- [ ] **C5: Help** — clock, Prep Next Act and brief pre-fill in `adventure-generator.md`.
- [ ] **C6: Gate** — verification gate (Section 4), `codex-review`, stamp, PR.

### Review stop rule

If a slice's bot review does not shrink between rounds, fix only breakage and privacy leaks, file the rest as follow-up issues, and merge on green.

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
