import { withPublicCreativeCue } from "./public-creative-diversity";
/**
 * Public NPC generator — framework-free port of the SEO NPC generator
 * (`apps/web/src/lib/services/seo/generators/npc.ts`). Owns the rich,
 * theme-keyed content data, the local fallback generator, the AI prompt
 * builder, and response parsing.
 *
 * Migrated onto the smart deterministic framework (#2532).
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
import {
  type Rng,
  defaultRng,
  pickFrom,
  pickRandomItems as getRandomItems,
  generatePlaceholderName as generateName,
} from "./random-utils";
import { parseFencedJson } from "./llm-response-utils";
import { resolveHorrorVampireThemeAlias } from "./theme-id-labels";
import { visualCuesField } from "./visual-cues-field";
import {
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
  dndNpcQuickStatsByRole,
  NPC_THEME_VOICE,
  NPC_NAMING_STYLES,
  DELVE_ROLES,
  DELVE_SECTOR_LOCATIONS,
  DELVE_INHABITANT_RELATIONS,
  DELVE_SECRET_TIES,
  type MoralityAnchor,
} from "./public-npc-constants";
import { formatCampaignContextBlock } from "./campaign-context";
import {
  buildNpcSchema,
  LOCAL_CONTRADICTIONS,
  LOCAL_SENSORY_TAGS,
  LOCAL_IMMEDIATE_WANTS,
  LOCAL_RELATIONSHIP_HOOKS,
  LOCAL_KNOWLEDGE_SECRETS,
} from "./public-npc-schema";
import { resolveSmart, type LockedValue } from "./smart";
import {
  buildTableCardSystemInstruction,
  generateNpcTableCardLocal,
} from "./public-npc-table-card";
import {
  DELVE_DOSSIER_PROMPT_INSTRUCTION,
  buildDossierSystemInstruction,
  generateNpcDossierLocal,
} from "./public-npc-dossier";

export {
  BANNED_NAMES,
  NAME_BAN_PROMPT,
  HUMAN_ONLY_NPC_THEMES,
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
  DELVE_ROLES,
  DELVE_SECTOR_LOCATIONS,
  DELVE_INHABITANT_RELATIONS,
  DELVE_SECRET_TIES,
  DELVE_ALERT_STAGES,
} from "./public-npc-constants";

export {
  buildNpcSchema,
  LOCAL_MANNERISMS,
  LOCAL_FACTION_STANCES,
  LOCAL_LEVERAGE_PRICES,
  LOCAL_CONTRADICTIONS,
  LOCAL_SENSORY_TAGS,
  LOCAL_IMMEDIATE_WANTS,
  LOCAL_RELATIONSHIP_HOOKS,
  LOCAL_KNOWLEDGE_SECRETS,
} from "./public-npc-schema";

function getDndNpcQuickStats(role: string) {
  return (
    dndNpcQuickStatsByRole[role] ?? {
      archetype: `${role} / Level 3`,
      tableRating: "CR 1",
    }
  );
}

export function injectDndNpcQuickStats(lore: string, role: string): string {
  const { archetype, tableRating } = getDndNpcQuickStats(role);
  const quickStats = `- **Class / Archetype**: ${archetype}
- **Table Rating**: ${tableRating}`;

  if (lore.includes("- **Class / Archetype**:")) return lore;

  if (!lore.includes("### At a Glance")) {
    return `### At a Glance
${quickStats}

${lore}`.trim();
  }

  return lore.replace(
    /(### At a Glance\s*)/,
    `$1${quickStats}
`,
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface DelveContextData {
  delveTitle?: string;
  theme?: string;
  sectors?: string[];
  secret?: string;
  inhabitants?: string;
  conflict?: string;
}

export type NpcMode = "dossier" | "table-card";

export interface NpcGeneratorOptions {
  race?: string;
  ancestry?: string;
  background?: string;
  role?: string;
  alignment?: string;
  campaignContext?: string;
  delveContext?: DelveContextData | string;
  theme?: string;
  includeDndQuickStats?: boolean;
  mode?: NpcMode | "short";
}

export function isDelveContext(options: NpcGeneratorOptions): boolean {
  if (options.delveContext) return true;
  if (options.role && DELVE_ROLES.has(options.role)) return true;
  if (
    options.campaignContext &&
    (/\[Delve Context\]/i.test(options.campaignContext) ||
      /\[Dungeon Context\]/i.test(options.campaignContext) ||
      /\b(?:delve|dungeon|inhabitant factions|central secret|key sectors)\b/i.test(
        options.campaignContext,
      ))
  ) {
    return true;
  }
  return false;
}

/** Resolved inputs shared by the prompt builder and the local fallback. */
export interface ResolvedNpc {
  race: string;
  background: string;
  role: string;
  alignment: string;
  motive: string;
  mannerism: string;
  secret: string;
  faction: string;
  factionStance: string;
  leverage: string;
  plotHook: string;
  campaignContext?: string;
  delveContext?: DelveContextData | string;
  theme?: string;
  name: string;
  moralityAnchor?: MoralityAnchor;
  isDelve: boolean;
  isHumanOnly: boolean;
  traits: readonly string[];
  mode: NpcMode;
  immediateWant?: string;
  contradiction?: string;
  relationshipHook?: string;
  sensoryTag?: string;
  knowledgeSecrets?: string;
}

function buildNpcLockedAxes(
  options: NpcGeneratorOptions,
  isHumanOnly: boolean,
): Record<string, LockedValue> {
  const locked: Record<string, LockedValue> = {};
  const ancestry = isHumanOnly ? undefined : options.ancestry || options.race;
  const entries: ReadonlyArray<[string, string | undefined]> = [
    ["ancestry", ancestry],
    ["background", options.background],
    ["role", options.role],
    ["alignment", options.alignment],
  ];
  for (const [axis, value] of entries) {
    if (value) locked[axis] = { value, source: "manual" };
  }
  return locked;
}

function pickTableCardFields(mode: NpcMode, rng: Rng) {
  if (mode !== "table-card") return {};
  return {
    immediateWant: pickFrom(LOCAL_IMMEDIATE_WANTS, rng),
    contradiction: pickFrom(LOCAL_CONTRADICTIONS, rng),
    relationshipHook: pickFrom(LOCAL_RELATIONSHIP_HOOKS, rng),
    sensoryTag: pickFrom(LOCAL_SENSORY_TAGS, rng),
    knowledgeSecrets: pickFrom(LOCAL_KNOWLEDGE_SECRETS, rng),
  };
}

/** Resolves theme ids and legacy labels (e.g. `"Vampire / Gothic Noir"`) to canonical NPC themes. */
export function resolveNpcThemeLabel(theme?: string): string | undefined {
  if (!theme) return theme;
  return resolveHorrorVampireThemeAlias(theme);
}

export function resolveNpc(
  options: NpcGeneratorOptions,
  rng: Rng,
): ResolvedNpc {
  const isDelve = isDelveContext(options);
  const theme = resolveNpcThemeLabel(options.theme);
  const isHumanOnly = isHumanOnlyNpcTheme(theme);
  const locked = buildNpcLockedAxes(options, isHumanOnly);

  const schema = buildNpcSchema(isDelve);
  const { values, traits } = resolveSmart(
    schema,
    { genre: theme ?? "Classic Fantasy", locked },
    rng,
  );

  const effectiveTheme = theme ?? "Classic Fantasy";
  const moralityAnchor = npcThemeConfig.moralities[effectiveTheme]?.find(
    (m) => m.id === values.alignment,
  );

  const mode: NpcMode =
    options.mode === "table-card" || options.mode === "short"
      ? "table-card"
      : "dossier";

  return {
    race: values.ancestry,
    background: values.background,
    role: values.role,
    alignment: values.alignment,
    motive: values.motive,
    mannerism: values.mannerism,
    secret: values.secret,
    faction: values.faction,
    factionStance: values.factionStance,
    leverage: values.leverage,
    plotHook: values.plotHook,
    campaignContext: options.campaignContext?.trim() || undefined,
    delveContext: options.delveContext,
    theme,
    name: generateName(rng),
    moralityAnchor,
    isDelve,
    isHumanOnly,
    traits,
    mode,
    ...pickTableCardFields(mode, rng),
  };
}

export interface NpcPrompt {
  systemInstruction: string;
  userMessage: string;
  /** Resolved inputs, so the caller can pass them to {@link parseNpcResponse}. */
  resolved: ResolvedNpc;
}

export function formatDelveContextBlock(
  delveContext?: DelveContextData | string,
): string {
  if (!delveContext) return "";
  if (typeof delveContext === "string") {
    return `\n- Delve/Dungeon Context: ${delveContext.trim()}`;
  }
  const lines: string[] = ["\n[Delve Source Context]"];
  if (delveContext.delveTitle)
    lines.push(`- Dungeon Location: ${delveContext.delveTitle}`);
  if (delveContext.theme) lines.push(`- Dungeon Theme: ${delveContext.theme}`);
  if (delveContext.conflict)
    lines.push(`- Current Conflict: ${delveContext.conflict}`);
  if (delveContext.inhabitants)
    lines.push(`- Inhabitants & Factions: ${delveContext.inhabitants}`);
  if (delveContext.secret)
    lines.push(`- Central Secret / Mystery: ${delveContext.secret}`);
  if (delveContext.sectors?.length)
    lines.push(`- Key Sectors: ${delveContext.sectors.join(", ")}`);
  return lines.join("\n");
}

const GENDER_CUE_PATTERN =
  /\b(?:man|men|woman|women|male|female|boy|girl|uncle|aunt|brother|sister|father|mother|husband|wife|son|daughter|niece|nephew|grandfather|grandmother|king|queen|matron|patriarch|widow|widower|gentleman|lady|he|him|his|she|her|hers|non-?binary|androgynous|they|them|their|theirs)\b/i;

const AGE_CUE_PATTERN =
  /\b(?:young(?:er|est|ster)?|youth|teen(?:age|ager|s)?|child|kid|adult|old(?:er|est)?|elder(?:ly)?|aged|middle-aged|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|(?:20|30|40|50|60|70|80|90)'?s|retired|\d+\s*-?\s*years?\s*-?\s*old)\b/i;

const PRESENTATION_BUCKETS: ReadonlyArray<readonly [number, string]> = [
  [0.45, "female"],
  [0.45, "male"],
  [0.1, "androgynous"],
];

const AGE_BUCKETS: ReadonlyArray<readonly [number, string]> = [
  [0.25, "young adult"],
  [0.5, "adult in their 30s-50s"],
  [0.25, "older / elderly"],
];

function pickWeightedDemographic(
  buckets: ReadonlyArray<readonly [number, string]>,
  rng: Rng,
): string {
  const roll = rng();
  let threshold = 0;
  for (const [weight, value] of buckets) {
    threshold += weight;
    if (roll < threshold) return value;
  }
  return buckets[buckets.length - 1][1];
}

function buildDemographicDirective(
  role: string,
  background: string,
  rng: Rng,
): string {
  // Only the NPC's own role and background can rule a demographic in or out.
  // Campaign context describes the wider setting and other characters, so the
  // directive defers to it in words ("unless Campaign Context specifies
  // otherwise") and leaves resolving it to the model.
  const sourceText = `${role} ${background}`;
  const parts: string[] = [];
  if (!GENDER_CUE_PATTERN.test(sourceText)) {
    parts.push(pickWeightedDemographic(PRESENTATION_BUCKETS, rng));
  }
  if (!AGE_CUE_PATTERN.test(sourceText)) {
    parts.push(pickWeightedDemographic(AGE_BUCKETS, rng));
  }
  if (parts.length === 0) return "";
  return `\n- Demographic Focus (unless Campaign Context specifies otherwise): ${parts.join(", ")}`;
}

const DIVINE_ROLE_PATTERN =
  /\b(?:cleric|priest(?:ess)?|paladin|cultist|clergy)\b/i;
const ARCANE_ROLE_PATTERN =
  /\b(?:wizard|mage|archmage|sorcerer|sorceress|warlock|necromancer|enchanter|illusionist|evoker|diviner|abjurer|conjurer|transmuter)\b/i;

function buildRoleTraditionDirective(role: string): string {
  const parts: string[] = [];
  if (DIVINE_ROLE_PATTERN.test(role)) {
    parts.push(
      "State their deity's domain/portfolio (e.g. tyranny, sun, death, life, nature, tempest) and reflect it in their bearing, vestments, and holy iconography.",
    );
  }
  if (ARCANE_ROLE_PATTERN.test(role)) {
    parts.push(
      "State their arcane school or magical specialty (e.g. necromancy, evocation, divination, illusion, abjuration) and reflect it in their arcane focus, attire, and habits.",
    );
  }
  if (parts.length === 0) return "";
  return `\n- Role Guidance: ${parts.join(" ")}`;
}

/**
 * Build the AI prompt for an NPC. `sessionContext` is the Session Hub fragment
 * (built web-side from sessionStorage); pass "" when none.
 */
export function buildNpcPrompt(
  options: NpcGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): NpcPrompt {
  const resolved = resolveNpc(options, rng);
  const {
    race,
    background,
    role,
    theme,
    campaignContext,
    delveContext,
    moralityAnchor,
    alignment,
    isDelve,
    isHumanOnly,
  } = resolved;
  const voice = (theme && NPC_THEME_VOICE[theme]) || "tabletop RPG";
  const chosenNamingStyle = pickFrom(NPC_NAMING_STYLES, rng);
  const varianceSeed = Math.floor(rng() * 99991) + 10;
  const delveInstruction = isDelve ? DELVE_DOSSIER_PROMPT_INSTRUCTION : "";

  const systemInstruction =
    resolved.mode === "table-card"
      ? buildTableCardSystemInstruction(
          voice,
          delveInstruction,
          isDelve,
          sessionContext,
          isHumanOnly,
        )
      : buildDossierSystemInstruction(
          voice,
          delveInstruction,
          isDelve,
          sessionContext,
          isHumanOnly,
        );

  const behavioralDirective = moralityAnchor?.aiPromptDirective ?? alignment;
  const moralityLabel = moralityAnchor?.label ?? alignment;
  const themeLine = theme ? `- Genre/Theme: ${theme}\n` : "";
  const ancestryLine = isHumanOnly ? "" : `- Ancestry/Race: ${race}\n`;
  const roleTraditionLine = buildRoleTraditionDirective(role);
  const demographicLine = buildDemographicDirective(role, background, rng);

  const userMessage = `Generate an NPC. Variation seed: ${varianceSeed}.
${themeLine}${ancestryLine}- Background: ${background}
- Role: ${role}${roleTraditionLine}
- Moral Stance: ${moralityLabel}
- Behavioral Directive: ${behavioralDirective}${demographicLine}${formatCampaignContextBlock(campaignContext)}${formatDelveContextBlock(delveContext)}
- Naming Directive: ${chosenNamingStyle}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "character", rng),
    resolved,
  };
}

function normalizeNpcLabels(
  rawLabels: unknown,
  isDelve: boolean,
  mode: NpcMode,
): string[] {
  const labels = Array.isArray(rawLabels)
    ? [...rawLabels]
    : ["rpg-character", "npc-generator", "imported-draft"];
  if (isDelve) {
    if (!labels.includes("delve-boss")) labels.unshift("delve-boss");
    if (!labels.includes("dungeon-npc")) labels.unshift("dungeon-npc");
  }
  if (mode === "table-card" && !labels.includes("table-card")) {
    labels.unshift("table-card");
  }
  return labels;
}

function buildNpcFallbackSummary(resolved: ResolvedNpc): string {
  const morality = (
    resolved.moralityAnchor?.label ?? resolved.alignment
  ).toLowerCase();
  const role = resolved.role.toLowerCase();
  if (resolved.isHumanOnly) {
    return `A ${morality} ${role} (${resolved.background.toLowerCase()}) with something to hide.`;
  }
  return `A ${morality} ${resolved.race.toLowerCase()} ${role} with something to hide.`;
}

/**
 * Parse the AI's JSON response into a {@link PublicGeneratorOutput}. Tolerates
 * markdown code fences. Throws on invalid JSON so the caller can fall back to
 * {@link generateNpcLocal}.
 */
export function parseNpcResponse(
  text: string,
  options: NpcGeneratorOptions,
  resolved: ResolvedNpc,
): PublicGeneratorOutput {
  const data = parseFencedJson(text);
  const rawLore = data.lore || "";

  return {
    type: "character",
    title: data.title || resolved.name,
    summary: data.summary || buildNpcFallbackSummary(resolved),
    content: data.content || "",
    lore: options.includeDndQuickStats
      ? injectDndNpcQuickStats(rawLore, resolved.role)
      : rawLore,
    labels: normalizeNpcLabels(data.labels, resolved.isDelve, resolved.mode),
    ...visualCuesField(data.visualCues),
    status: "active",
  };
}

/** Local, AI-free NPC generator — the fallback when AI is unavailable. */
export function generateNpcLocal(
  options: NpcGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const resolved = resolveNpc(options, rng);
  const { role, moralityAnchor, alignment, isDelve } = resolved;

  const traits = getRandomItems(npcConfig.traits, 2, rng);
  const moralityLabel = moralityAnchor?.label ?? alignment;

  const delveSector = isDelve
    ? pickFrom(DELVE_SECTOR_LOCATIONS, rng)
    : undefined;
  const delveRelation = isDelve
    ? pickFrom(DELVE_INHABITANT_RELATIONS, rng)
    : undefined;
  const delveSecretTie = isDelve ? pickFrom(DELVE_SECRET_TIES, rng) : undefined;
  const delveContext = { isDelve, delveSector, delveRelation, delveSecretTie };

  const rendered =
    resolved.mode === "table-card"
      ? generateNpcTableCardLocal(resolved, delveContext, moralityLabel)
      : generateNpcDossierLocal(
          resolved,
          delveContext,
          moralityLabel,
          traits,
          rng,
        );

  return {
    type: "character",
    title: rendered.title,
    summary: rendered.summary,
    content: rendered.content,
    lore: options.includeDndQuickStats
      ? injectDndNpcQuickStats(rendered.lore, role)
      : rendered.lore,
    labels: rendered.labels,
    status: "active",
  };
}
