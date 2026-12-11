import type { StatSheetField } from "schema";
import {
  ESSER_STRIKES_FIELD_ID,
  applyStrike,
  esserStrikeCapacity,
  esserStrikesTaken,
  isEsserTemplate,
  type EsserStrikeChange,
} from "@codex/stat-sheet-engine";

export interface EsserSheetActions {
  /** Takes 1 Strike on the sheet's own Strikes counter. */
  applyStrike: () => EsserStrikeChange | null;
  isSkillsField: (field: Pick<StatSheetField, "id" | "type">) => boolean;
}

/**
 * Sheet-level ESSER actions (#5839), or null for any other sheet. Reads
 * the fields at call time, so an Apply after an edit uses the latest count.
 */
export function esserSheetActions(
  templateId: string | null | undefined,
  fields: readonly StatSheetField[],
  updateFieldValue: (fieldId: string, value: number) => void,
): EsserSheetActions | null {
  if (!isEsserTemplate(templateId)) return null;
  return {
    applyStrike() {
      const strikes = fields.find(
        (f) => f.id === ESSER_STRIKES_FIELD_ID && f.type === "counter",
      );
      if (!strikes) return null;
      const change = applyStrike(
        esserStrikesTaken(strikes),
        esserStrikeCapacity(strikes).capacity,
      );
      if (change.value !== esserStrikesTaken(strikes)) {
        updateFieldValue(strikes.id, change.value);
      }
      return change;
    },
    isSkillsField: (field) =>
      field.id === "skills" && field.type === "item-table",
  };
}
