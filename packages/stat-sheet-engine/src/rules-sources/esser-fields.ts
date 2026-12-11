import type { StatSheetField } from "schema";
import {
  ESSER_ADVERSARY_TIERS,
  ESSER_ATTRIBUTES,
  parseEsserTier,
  type EsserAttribute,
  type EsserIssue,
  type EsserTier,
} from "./esser-build";
import { ESSER_CHARACTER_STRIKES } from "./esser-rules";
import {
  ESSER_CHARACTER_TEMPLATE_ID,
  ESSER_NPC_TEMPLATE_ID,
} from "./esser-templates";
import { cellText, readNumber, toNumber } from "./esser-values";

/**
 * Sheet-level helpers for the ESSER play controls (#5839): which fields get
 * special controls, and the options a check panel offers.
 */

/** The one canonical field id for Strikes on an ESSER sheet. */
export const ESSER_STRIKES_FIELD_ID = "strikes" as const;

/** The skill that always pairs with Mind. */
export const ESSER_INTERFACE_SKILL = "interface" as const;

export function isEsserTemplate(
  templateId: string | null | undefined,
): boolean {
  return (
    templateId === ESSER_CHARACTER_TEMPLATE_ID ||
    templateId === ESSER_NPC_TEMPLATE_ID
  );
}

export function isEsserCharacterTemplate(
  templateId: string | null | undefined,
): boolean {
  return templateId === ESSER_CHARACTER_TEMPLATE_ID;
}

/** True only for the Strikes counter of an ESSER sheet. */
export function isEsserStrikesField(
  templateId: string | null | undefined,
  field: Pick<StatSheetField, "id" | "type">,
): boolean {
  return (
    isEsserTemplate(templateId) &&
    field.id === ESSER_STRIKES_FIELD_ID &&
    field.type === "counter"
  );
}

/**
 * Strike capacity from the counter's `max`. A missing or broken max falls
 * back to 3 and says so, rather than letting a sheet with max 0 be "out".
 */
export function esserStrikeCapacity(field: Pick<StatSheetField, "max">): {
  capacity: number;
  fallback: boolean;
} {
  const max = field.max;
  if (typeof max === "number" && Number.isInteger(max) && max >= 1) {
    return { capacity: max, fallback: false };
  }
  return { capacity: ESSER_CHARACTER_STRIKES, fallback: max !== undefined };
}

export function esserStrikesTaken(
  field: Pick<StatSheetField, "value">,
): number {
  const n = toNumber(field.value);
  return n !== null && Number.isInteger(n) && n > 0 ? n : 0;
}

/** Matches "Mind", "mind", "MIND" or the attribute id. */
export function parseEsserAttribute(text: unknown): EsserAttribute | null {
  if (typeof text !== "string") return null;
  const key = text.trim().toLowerCase();
  return (ESSER_ATTRIBUTES as readonly string[]).includes(key)
    ? (key as EsserAttribute)
    : null;
}

export interface EsserSkillOption {
  /** Stable key for selects: the row index, or "untrained". */
  key: string;
  /** Canonical skill name as written in the Skill column. */
  name: string;
  /** What to show: the genre name when set, else the skill name. */
  label: string;
  /** Skill bonus: 1, 2 or 3; 0 for untrained. */
  tier: number;
  /** Attribute to pre-select, if the row names one (Interface: Mind). */
  attribute: EsserAttribute | null;
}

export const ESSER_UNTRAINED_OPTION: EsserSkillOption = {
  key: "untrained",
  name: "Untrained",
  label: "Untrained",
  tier: 0,
  attribute: null,
};

/**
 * The skills a character can roll, in sheet order, then Untrained (+0).
 * Rows without a name or with a tier outside 1-3 are not offered; their
 * problems are reported by `readEsserCharacter`.
 */
export function esserSkillOptions(
  fields: readonly StatSheetField[],
): EsserSkillOption[] {
  const rows = fields.find((f) => f.id === "skills")?.rows ?? [];
  const options: EsserSkillOption[] = [];
  rows.forEach((row, index) => {
    const name = cellText(row, "skill");
    const tier = toNumber(cellText(row, "tier"));
    if (!name || tier === null || ![1, 2, 3].includes(tier)) return;
    const alias = cellText(row, "alias");
    const isInterface = name.toLowerCase() === ESSER_INTERFACE_SKILL;
    options.push({
      key: String(index),
      name,
      label: alias || name,
      tier,
      attribute: isInterface
        ? "mind"
        : parseEsserAttribute(cellText(row, "attribute")),
    });
  });
  return [...options, ESSER_UNTRAINED_OPTION];
}

export function esserAttributeValue(
  fields: readonly StatSheetField[],
  attribute: EsserAttribute,
): number {
  const n = toNumber(fields.find((f) => f.id === attribute)?.value);
  return n ?? 0;
}

export interface EsserAdversary {
  tier: EsserTier | null;
  /** The single combined bonus. Never added to an attribute or skill. */
  bonus: number;
  capacity: number;
  trait: string;
}

/**
 * Reads an ESSER NPC sheet. A blank bonus falls back to the tier's lowest
 * bonus (Tough +2 when no tier); a non-numeric bonus does too, and is
 * reported.
 */
export function readEsserAdversary(fields: readonly StatSheetField[]): {
  adversary: EsserAdversary;
  issues: EsserIssue[];
} {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const issues: EsserIssue[] = [];
  const tier = parseEsserTier(byId.get("tier")?.value);
  const fallbackBonus = ESSER_ADVERSARY_TIERS[tier ?? "tough"].bonusMin;
  const bonus = readNumber(
    byId.get("bonus")?.value,
    fallbackBonus,
    () => ({
      field: "bonus",
      message: `Bonus is not a number; counted as +${fallbackBonus}.`,
    }),
    issues,
  );
  const strikes = byId.get(ESSER_STRIKES_FIELD_ID);
  const capacity = strikes
    ? esserStrikeCapacity(strikes).capacity
    : ESSER_ADVERSARY_TIERS[tier ?? "tough"].strikes;
  const rawTrait = byId.get("trait")?.value;
  const trait = typeof rawTrait === "string" ? rawTrait.trim() : "";
  return { adversary: { tier, bonus, capacity, trait }, issues };
}
