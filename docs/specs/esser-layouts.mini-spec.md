# ESSER layouts: system controls in layouts, and ESSER built-in layouts (#5848) Mini-Spec

Part of epic #5837. Follows #5839 (#5845, #5846).

## 1. Specification (What & Why)

### Problem Statement

An ESSER sheet offers six built-in layouts (Mythras, D&D, Standard Form, Compact Stat Block, Dashboard, Mobile Quick Reference). They all reference fields an ESSER sheet doesn't have, so they show missing-field flags. Choosing any layout also drops what #5839 added. With a layout chosen, `DetailStatsTab` renders `PresentationRenderer` instead of `StatSheetView`, and only `StatSheetView` has the check panel, the skill-row roll icons and the Strikes control. In a layout, Strikes becomes a plain counter and there is no way to roll a check. ToV Luck and Doom have the same gap in the ToV layout.

### Decisions (owner, 2026-12-11)

| Question                                  | Decision                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where the check panel goes in a layout    | **Always above the layout** on an ESSER sheet, including layouts users make themselves. The layout language doesn't change.                                        |
| Special controls (Strikes, ToV Luck/Doom) | **For every system:** the layout renderer uses the same field-to-control lookup as the default view.                                                               |
| Which built-in layouts ESSER sheets offer | **ESSER-only:** Character gets **ESSER Character Sheet** and **ESSER Quick Reference**; NPC/Adversary gets **ESSER Adversary Card**. The generic ones are dropped. |
| Default for a new ESSER sheet             | **The default view, unchanged.** Layouts stay opt-in from the picker.                                                                                              |

### Scope & Boundaries

- **In Scope**:
  - `FieldReferenceNode` renders a field's special control (from `resolveSheetFieldControls`) in place of its normal rendering, for every system and display mode.
  - The ESSER check panel shown above the layout in `DetailStatsTab` for ESSER sheets, with Apply 1 Strike and prefill.
  - Roll icons on an ESSER skills table inside a layout, pre-filling the panel above it.
  - Three ESSER built-in layouts, returned instead of the generic six for the two ESSER schema templates.
- **Out of Scope**:
  - A `:::esser-check` (or any new) layout block, and any change to the parser, validator, visual builder or editor palette.
  - Changing which view a sheet opens in by default.
  - Other systems' layouts (D&D, Mythras, generic, shop) apart from special controls.
  - Placing the check panel inside the layout editor's preview.

### Acceptance Criteria

- [ ] For `builtin-esser-character`, the picker offers exactly ESSER Character Sheet and ESSER Quick Reference, plus vault layouts. For `builtin-esser-npc`, it offers exactly ESSER Adversary Card, plus vault layouts.
- [ ] Each ESSER built-in layout parses and validates against its schema with **no** missing-field nodes.
- [ ] On an ESSER sheet in any layout (built-in or user-made):
  - the check panel shows above the layout
  - the Strikes field renders as the Strikes control (take, recover, end-of-adventure reset, OUT)
  - each skills-table row has a roll icon that pre-fills the panel
- [ ] A lost opposed check's **Apply 1 Strike** updates the sheet's Strikes in layout mode, as it does in the default view.
- [ ] Guests: in layout mode, the check panel rolls, and there's no Apply button and no Strikes buttons.
- [ ] In a ToV layout, Luck and Doom render as their ToV controls. The existing `tov-luck` / `tov-doom` test ids keep working through the `presentation` prefix.
- [ ] In the layout editor preview, special controls render read-only and the check panel doesn't appear.
- [ ] Layouts on generic and other systems' sheets render exactly as before. Their existing tests pass unchanged.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/stat-sheet-engine/src/presentation/esser-layouts.ts` (new): the three layout sources and `getEsserPresentationTemplates(schemaTemplateId)`, built the same way as `getShopPresentationTemplates`.
  - `packages/stat-sheet-engine/src/presentation/built-ins.ts`: return the ESSER layouts for the two ESSER schema ids, before the generic branch (like the merchant branch).
  - `apps/web/src/lib/components/stats/field-controls.ts`: add `"presentation"` to `SheetControlSurface`.
  - `apps/web/src/lib/components/stats/presentation/types.ts`: optional `templateId` and `skillRowAction` on `PresentationRenderContext`. `skillRowAction` holds `{ isSkillsField(field), onRoll(rowIndex) }` and is absent outside ESSER.
  - `.../presentation/nodes/FieldReferenceNode.svelte`: resolve the field's special control first. If there is one, render `<control.component field readOnly={controlsDisabled} onChange testIdPrefix />` and skip the display-mode rendering.
  - `.../presentation/nodes/ItemTableNode.svelte` (called from `FieldReferenceNode`): pass a `rowAction` snippet when `context.skillRowAction?.isSkillsField(field)`. The `rowAction` slot already exists from #5839.
  - `apps/web/src/lib/components/entity-detail/DetailStatsTab.svelte`:
    - in layout mode for an ESSER sheet, render `EsserCheckPanel` above `PresentationRenderer`
    - own the prefill state
    - build `skillRowAction` and `onApplyStrike` from `esserSheetActions` (#5839)
    - put `templateId` on the context
- **Data Contracts & State Flow**:
  - No schema or storage change. The built-in layouts are code, as today. The vault's per-schema default layout and per-entity `presentationTemplateId` are unchanged.
  - A sheet that saved a now-dropped generic layout id for an ESSER schema already falls back to the default view (`resolvePresentationTemplate` / `isTemplateUsable`, FR-010). A test pins this.
- **UI & Design Tokens**: reuse the #5839 components unchanged. Layout sources use only the existing `card`, `row` and `stat-group` blocks and the `plain` / `prominent` display modes.

### Key Technical Decisions & Tradeoffs

- **The panel goes above the layout, not in a layout block.** No parser, validator or editor work. It works in every user-made layout. The cost: authors can't move it.
- **A special control overrides the display mode.** A `display="plain"` Strikes field still renders the Strikes control. This matches the default view, where the control always wins. Otherwise a layout could quietly drop OUT and reset.
- **One lookup for both views** (`resolveSheetFieldControls`), so the default view, tokens and layouts can't drift apart. New system controls only need registering once.
- **ESSER-only built-ins.** The dropped generic layouts referenced no ESSER field, so nothing useful is lost.

### Failure, Edge & Cancellation Paths

- **Positive path**: an ESSER sheet in ESSER Character Sheet shows the panel; a row roll icon pre-fills it; Turned leads to Apply, which saves Strikes.
- **Negative paths**:
  - A layout that omits `strikes` or `skills`: the panel still works, and Apply still updates the sheet's counter through `esserSheetActions`.
  - A sheet with no Strikes counter: Apply says why and stays usable (#5846 behaviour).
  - A saved layout id that no longer exists: falls back to the default view.
- **Edge cases**:
  - Guest/read-only: the panel can roll, and there's no Apply and no Strikes buttons.
  - Editor preview: controls are read-only and there's no panel.
  - A non-ESSER sheet: no panel, no `skillRowAction`, and controls only where the lookup resolves (ToV).

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Engine tests (TDD).**
  - The ESSER schema ids return exactly the three ESSER layouts, split by template.
  - Each layout parses and validates with zero missing-field nodes against `ESSER_CHARACTER_TEMPLATE` / `ESSER_NPC_TEMPLATE`.
  - A non-ESSER id still returns the generic six; the merchant and ToV branches are unchanged.
- [ ] **Task 2: Engine:** write `esser-layouts.ts` and branch on it in `built-ins.ts`.
- [ ] **Task 3: Renderer tests (TDD).** In `FieldReferenceNode` / `PresentationRenderer`:
  - ESSER Strikes renders the Strikes control in view mode and saves on Take
  - it's read-only in preview mode and for guests
  - ToV Luck and Doom render their controls
  - a generic counter renders as before
  - a skills table gets roll icons only when `skillRowAction` is set
- [ ] **Task 4: Renderer:** add the `presentation` surface, the context fields, and the `FieldReferenceNode` / `ItemTableNode` wiring.
- [ ] **Task 5: DetailStatsTab tests (TDD), then implementation.**
  - In layout mode, an ESSER sheet shows the panel, and a row icon pre-fills it.
  - Apply updates Strikes.
  - A non-ESSER layout has no panel.
  - A stale generic layout id on an ESSER sheet falls back to the default view.
- [ ] **Task 6: Verification gate**, then codex-review, then the PR.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd packages/stat-sheet-engine && bunx vitest run)
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```
