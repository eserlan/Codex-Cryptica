import type { StatSheetField } from "schema";
import {
  ESSER_ATTRIBUTE_LABELS,
  ESSER_SKILL_TIERS,
  type EsserAttribute,
} from "./esser-build";
import {
  ESSER_STRIKES_FIELD_ID,
  ESSER_UNTRAINED_OPTION,
  esserAttributeValue,
  esserSkillOptions,
  esserStrikeCapacity,
  esserStrikesTaken,
  parseEsserAttribute,
} from "./esser-fields";
import { ESSER_MANIFEST } from "./esser-manifest";
import {
  ESSER_RULES_REFERENCE,
  applyStrike,
  recoverStrike,
  type EsserStrikeChange,
} from "./esser-rules";

/**
 * Native ESSER adjudication for the AI GM (#5841). Pure helpers only: the
 * adventure runtime rolls the dice and writes the sheet; the model only ever
 * names the check and declares consequences. Nothing here fetches rules.
 */

/** What the AI GM may ask for. It never carries dice, bonuses or totals. */
export interface EsserAiCheck {
  mode: "standard" | "opposed";
  /** Might, Agility, Mind or Charm (any case). */
  attribute: string;
  /** A skill on the sheet, by name or genre alias. Blank means untrained. */
  skill?: string;
  label: string;
  /** Opposed checks only: the adversary's single combined bonus. */
  opponent?: { name?: string; bonus: number };
}

export const ESSER_AI_OPPONENT_BONUS_MIN = 0;
export const ESSER_AI_OPPONENT_BONUS_MAX = 8;

export type EsserActorBonus =
  | {
      ok: true;
      attribute: EsserAttribute;
      attributeLabel: string;
      /** The name to show: the genre alias when the sheet has one. */
      skillLabel: string;
      /** 0 for untrained, else 1-3. */
      tier: number;
      /** False when a skill was named that the sheet does not have. */
      skillMatched: boolean;
      bonus: number;
    }
  | { ok: false; reason: string };

function norm(text: string): string {
  return text.trim().toLowerCase();
}

/**
 * Attribute + skill for the AI's check, read from the player's sheet. A skill
 * the sheet lacks counts as untrained (+0); the model never sets a bonus.
 * Interface always pairs with Mind, so its tier scales the effect with Mind.
 */
export function resolveEsserAiActorBonus(
  fields: readonly StatSheetField[],
  check: Pick<EsserAiCheck, "attribute" | "skill">,
): EsserActorBonus {
  const named = parseEsserAttribute(check.attribute);
  if (!named) {
    return {
      ok: false,
      reason: `"${check.attribute}" is not an ESSER attribute (Might, Agility, Mind or Charm).`,
    };
  }
  const wanted = check.skill ? norm(check.skill) : "";
  const match = wanted
    ? esserSkillOptions(fields).find(
        (option) =>
          option.key !== ESSER_UNTRAINED_OPTION.key &&
          (norm(option.name) === wanted || norm(option.label) === wanted),
      )
    : undefined;
  const attribute: EsserAttribute =
    match && norm(match.name) === "interface" ? "mind" : named;
  const skill = match ?? ESSER_UNTRAINED_OPTION;
  return {
    ok: true,
    attribute,
    attributeLabel: ESSER_ATTRIBUTE_LABELS[attribute],
    skillLabel: skill.label,
    tier: skill.tier,
    skillMatched: match !== undefined || wanted === "",
    bonus: esserAttributeValue(fields, attribute) + skill.tier,
  };
}

/** True when the opponent bonus the AI named is a plain, sane NPC bonus. */
export function isValidEsserAiOpponentBonus(bonus: unknown): bonus is number {
  return (
    typeof bonus === "number" &&
    Number.isInteger(bonus) &&
    bonus >= ESSER_AI_OPPONENT_BONUS_MIN &&
    bonus <= ESSER_AI_OPPONENT_BONUS_MAX
  );
}

export interface EsserStrikeState {
  /** False when the sheet has no Strikes counter. */
  present: boolean;
  taken: number;
  capacity: number;
  out: boolean;
}

export function readEsserStrikeState(
  fields: readonly StatSheetField[],
): EsserStrikeState {
  const field = fields.find(
    (f) => f.id === ESSER_STRIKES_FIELD_ID && f.type === "counter",
  );
  if (!field) return { present: false, taken: 0, capacity: 3, out: false };
  const taken = esserStrikesTaken(field);
  const { capacity } = esserStrikeCapacity(field);
  return { present: true, taken, capacity, out: taken >= capacity };
}

export type EsserSheetStrikeAction = "strike" | "recover";

export type EsserSheetStrikeResult =
  | { ok: true; fieldId: string; change: EsserStrikeChange }
  | { ok: false; reason: string };

/** The new Strikes value for one action; the caller writes it to the sheet. */
export function applyEsserSheetStrike(
  fields: readonly StatSheetField[],
  action: EsserSheetStrikeAction,
): EsserSheetStrikeResult {
  const field = fields.find(
    (f) => f.id === ESSER_STRIKES_FIELD_ID && f.type === "counter",
  );
  if (!field) {
    return { ok: false, reason: "The sheet has no Strikes counter." };
  }
  const taken = esserStrikesTaken(field);
  const { capacity } = esserStrikeCapacity(field);
  const change =
    action === "strike"
      ? applyStrike(taken, capacity)
      : recoverStrike(taken, capacity);
  return { ok: true, fieldId: field.id, change };
}

export interface EsserGmContextInput {
  characterName: string;
  fields: readonly StatSheetField[];
  /** Strikes the GM has put on named NPCs so far, for continuity. */
  npcStrikes?: Readonly<Record<string, number>>;
}

const MAX_CONTEXT_SKILLS = 12;
const MAX_CONTEXT_NPCS = 8;

/**
 * Compact, versioned rules and sheet state for the AI GM prompt. Includes
 * only what a check needs; never HP, AC, DCs, CR or spell slots.
 */
export function buildEsserGmContext(input: EsserGmContextInput): string {
  const { characterName, fields, npcStrikes } = input;
  const attributes = (
    Object.keys(ESSER_ATTRIBUTE_LABELS) as EsserAttribute[]
  ).map((a) => {
    const value = esserAttributeValue(fields, a);
    return `${ESSER_ATTRIBUTE_LABELS[a]} ${value >= 0 ? "+" : ""}${value}`;
  });
  const skills = esserSkillOptions(fields)
    .filter((s) => s.key !== ESSER_UNTRAINED_OPTION.key)
    .slice(0, MAX_CONTEXT_SKILLS)
    .map((s) => {
      const tier = ESSER_SKILL_TIERS[s.tier as 1 | 2 | 3] ?? "Skilled";
      return `${s.label} (${tier} +${s.tier})`;
    });
  const strikes = readEsserStrikeState(fields);
  const npcs = Object.entries(npcStrikes ?? {})
    .filter(([, count]) => count > 0)
    .slice(0, MAX_CONTEXT_NPCS)
    .map(([name, count]) => `${name}: ${count}`);
  return [
    `${ESSER_MANIFEST.shortName} v${ESSER_MANIFEST.version} rules. The app rolls every die and adds the sheet bonuses; you never roll, state totals or change bonuses.`,
    `Checks: ${ESSER_RULES_REFERENCE.check}`,
    `Opposed: ${ESSER_RULES_REFERENCE.opposed}`,
    `Strikes: ${ESSER_RULES_REFERENCE.strikes}`,
    `Interface: ${ESSER_RULES_REFERENCE.interface}`,
    `Adversaries: ${ESSER_RULES_REFERENCE.adversaries}`,
    'To call for a check return roll-required with esserCheck { mode: "standard" | "opposed", attribute, skill?, label, opponent?: { name?, bonus } } and no dice. Use opposed only against an opponent; bonus is that adversary\'s single combined bonus. Ask only when the outcome is uncertain and a cost matters.',
    'When the result arrives, narrate its band. Success with Cost needs a cost grounded in the stakes. A tie (Stalemate) never causes a Strike. A loss only risks a Strike: you choose. A Decisive win may inflict one. To record a Strike or a recovery, add esserStrikes [{ target: "player" | "npc", npcName?, action: "strike" | "recover", reason }]: at most one per target per turn, only when the fiction supports it. Never advance milestones or levels yourself.',
    "Use only ESSER terms: no hit points, armour class, difficulty classes, challenge rating or spell slots.",
    `Player character ${characterName}: ${attributes.join(", ")}. Skills: ${skills.length > 0 ? skills.join("; ") : "none (untrained +0)"}.${strikes.present ? ` Strikes taken ${strikes.taken} of ${strikes.capacity}${strikes.out ? " (out)" : ""}.` : ""}`,
    ...(npcs.length > 0 ? [`NPC Strikes so far: ${npcs.join(", ")}.`] : []),
  ].join("\n");
}
