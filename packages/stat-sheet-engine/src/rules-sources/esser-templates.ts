import { ESSER_SYSTEM_ID, type StatSheetTemplate } from "schema";
import { ESSER_ADVERSARY_TIERS } from "./esser-build";
import { ESSER_CHARACTER_STRIKES } from "./esser-rules";

export const ESSER_CHARACTER_TEMPLATE_ID = "builtin-esser-character" as const;
export const ESSER_NPC_TEMPLATE_ID = "builtin-esser-npc" as const;

/**
 * ESSER player character (#5838). Narrative-first: no HP, AC, damage,
 * initiative or spell slots. Skills pair with any attribute at roll time,
 * so the table records only a usual attribute as a hint. Gear records what
 * an item lets you do, never a bonus.
 */
export const ESSER_CHARACTER_TEMPLATE: StatSheetTemplate = {
  id: ESSER_CHARACTER_TEMPLATE_ID,
  name: "ESSER Character",
  description:
    "ESSER v2.0 character: concept, Drive/Edge/Flaw, four attributes, tiered skills with genre names, Interface, signature gear and 3 Strikes.",
  category: "character",
  systemId: ESSER_SYSTEM_ID,
  isBuiltIn: true,
  fields: [
    { id: "sec_identity", label: "Identity", type: "heading" },
    { id: "concept", label: "Concept", type: "text" },
    { id: "drive", label: "Drive", type: "text" },
    { id: "edge", label: "Edge", type: "text" },
    { id: "flaw", label: "Flaw", type: "text" },
    { id: "level", label: "Level", type: "number", min: 1, max: 7 },
    {
      id: "build",
      label: "Build (Starter, Advanced or Homebrew)",
      type: "text",
    },

    { id: "sec_attributes", label: "Attributes", type: "heading" },
    { id: "might", label: "Might", type: "number" },
    { id: "agility", label: "Agility", type: "number" },
    { id: "mind", label: "Mind", type: "number" },
    { id: "charm", label: "Charm", type: "number" },

    { id: "sec_skills", label: "Skills", type: "heading" },
    {
      id: "skills",
      label: "Skills (Master +3, Expert +2, Skilled +1)",
      type: "item-table",
      columns: [
        { id: "skill", label: "Skill", type: "text" },
        { id: "alias", label: "Genre name", type: "text" },
        { id: "tier", label: "Tier bonus", type: "number", min: 1, max: 3 },
        { id: "attribute", label: "Usual attribute", type: "text" },
      ],
      rows: [],
      linkVaultItems: false,
    },
    {
      id: "interface_flavour",
      label: "Interface flavour (Arcane, Tech, Psychic...)",
      type: "text",
    },

    { id: "sec_strikes", label: "Strikes", type: "heading" },
    {
      id: "strikes",
      label: "Strikes taken",
      type: "counter",
      min: 0,
      max: ESSER_CHARACTER_STRIKES,
      startValue: 0,
    },

    { id: "sec_gear", label: "Signature Gear", type: "heading" },
    {
      id: "gear",
      label: "Gear",
      type: "item-table",
      columns: [
        { id: "name", label: "Item", type: "text" },
        { id: "permission", label: "What it lets you do", type: "text" },
      ],
      rows: [],
    },

    { id: "notes", label: "Notes", type: "longtext" },
  ],
};

/**
 * ESSER NPC or adversary (#5838): one combined bonus, a tier and a Strike
 * capacity. Defaults to Tough; the GM sets max Strikes for other tiers.
 */
export const ESSER_NPC_TEMPLATE: StatSheetTemplate = {
  id: ESSER_NPC_TEMPLATE_ID,
  name: "ESSER NPC / Adversary",
  description:
    "ESSER v2.0 NPC or monster: concept, tier (Minion, Tough, Elite, Boss), one combined bonus, Strikes and a trait.",
  category: "npc",
  systemId: ESSER_SYSTEM_ID,
  isBuiltIn: true,
  fields: [
    { id: "concept", label: "Concept", type: "text" },
    {
      id: "tier",
      label: "Tier (Minion, Tough, Elite, Boss)",
      type: "text",
    },
    { id: "bonus", label: "Bonus", type: "number" },
    {
      id: "strikes",
      label: "Strikes taken",
      type: "counter",
      min: 0,
      max: ESSER_ADVERSARY_TIERS.tough.strikes,
      startValue: 0,
    },
    { id: "trait", label: "Trait", type: "longtext" },
  ],
};

export const ESSER_TEMPLATES: readonly StatSheetTemplate[] = [
  ESSER_CHARACTER_TEMPLATE,
  ESSER_NPC_TEMPLATE,
];
