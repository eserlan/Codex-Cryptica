import type { EffectiveValue, SectionNode } from "@codex/stat-sheet-engine";
import type { StatSheetField } from "schema";

/** A per-row roll shortcut on a game system's skills table (#5848). */
export interface SkillRowAction {
  isSkillsField: (field: Pick<StatSheetField, "id" | "type">) => boolean;
  /** Called with the row's index in the table. */
  onRoll: (rowIndex: number) => void;
}

/** Shared render context threaded through every node component
 * (PresentationRenderer.svelte and apps/web/.../nodes/*). */
export interface PresentationRenderContext {
  fields: StatSheetField[];
  readOnly: boolean;
  /** The entity this sheet belongs to. Needed to record a trade (#3963). */
  entityId?: string;
  mode: "view" | "preview";
  /** The sheet's template id, so system fields (ESSER Strikes, ToV Luck)
   * render through their own control (#5848). Absent: plain rendering. */
  templateId?: string | null;
  /** Roll shortcuts for a system's skills table; absent outside ESSER. */
  skillRowAction?: SkillRowAction;
  /** Species/ancestry effective values by field id; base values stay in `fields`. */
  effectiveValues?: Map<string, EffectiveValue>;
  onUpdateFieldValue: (
    fieldId: string,
    value: number | string | boolean | undefined,
  ) => void;
  onUpdateField: (fieldId: string, updates: Partial<StatSheetField>) => void;
  onAdjustCounter: (field: StatSheetField, direction: 1 | -1) => void;
  /** Section identity (by object reference, from `computeSectionKeys`) ->
   * stable key, used to key collapse/expand viewer state (#2331). */
  sectionKeys: Map<SectionNode, string>;
  isSectionCollapsed: (sectionKey: string) => boolean;
  onToggleSection: (sectionKey: string) => void;
}
