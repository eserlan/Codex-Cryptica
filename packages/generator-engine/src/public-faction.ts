import { withPublicCreativeCue } from "./public-creative-diversity";
/**
 * Public Faction + Vampire Clan + Nomad Clan + Dark Fantasy Faction
 * generators — framework-free port of the SEO faction generator
 * (`apps/web/src/lib/services/seo/generators/faction.ts`).
 *
 * Per the unification plan (#1351) this stays framework-free: no AI client, no
 * sessionStorage. The web page builds the prompt here, runs it through
 * aiClientManager, parses with the parse* helpers, and falls back to the
 * generate*Local helpers on failure. Session context is injected as a string.
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
import { NAME_BAN_PROMPT } from "./public-npc";
import {
  type Rng,
  defaultRng,
  pickFrom,
  generatePlaceholderName as generateName,
  indefiniteArticle,
} from "./random-utils";
import { parseFencedJson } from "./llm-response-utils";

// ---------------------------------------------------------------------------
// Config (ported verbatim from seo faction.ts; extracted to public-faction-constants.ts)
// ---------------------------------------------------------------------------
import {
  factionConfig,
  themeIdToLabel,
  vampireConfig,
  nomadClanConfig,
  darkFactionConfig,
  FACTION_THEME_VOICE,
  FACTION_NAMING_STYLES,
  FACTION_NPC_NAMING_STYLES,
} from "./public-faction-constants";
import { formatCampaignContextBlock } from "./campaign-context";
import {
  factionSchema,
  nomadClanSchema,
  vampireSchema,
  darkFactionSchema,
  selectSmartFactionBase,
  selectSmartFactionResource,
} from "./public-faction-schema";
import { resolveSmart, type LockedValue } from "./smart";

export {
  factionConfig,
  themeIdToLabel,
  vampireConfig,
  nomadClanConfig,
  darkFactionConfig,
};

export interface FactionGeneratorOptions {
  type?: string;
  scope?: string;
  alignment?: string;
  campaignContext?: string;
  theme?: string;
}

export interface ResolvedFaction {
  theme: string;
  factionType: string;
  scope: string;
  alignment: string;
  goal: string;
  conflict: string;
  hook: string;
  campaignContext?: string;
  name: string;
  traits: readonly string[];
}

const FACTION_THEME_ALIASES: Readonly<Record<string, string>> = {
  "vampire / gothic noir": "Gothic Horror",
  "gothic horror": "Gothic Horror",
  horror: "Gothic Horror",
  horror_light: "Gothic Horror",
  "blood & noir": "Gothic Horror",
  "archival dossier": "Gothic Horror",
  vampire: "Vampire / Urban Noir",
  vampire_light: "Vampire / Urban Noir",
  "vampire / urban noir": "Vampire / Urban Noir",
  "urban noir": "Vampire / Urban Noir",
  "crimson velvet": "Vampire / Urban Noir",
  "nocturne dossier": "Vampire / Urban Noir",
};

/** Resolves theme ids and legacy `"Vampire / Gothic Noir"` to canonical faction themes. */
export function resolveFactionThemeLabel(theme?: string): string | undefined {
  if (!theme) return theme;
  const trimmed = theme.trim();
  const key = trimmed.toLowerCase();
  return Object.hasOwn(FACTION_THEME_ALIASES, key)
    ? FACTION_THEME_ALIASES[key]
    : trimmed;
}

export function resolveFaction(
  options: FactionGeneratorOptions,
  rng: Rng,
): ResolvedFaction {
  const theme =
    resolveFactionThemeLabel(options.theme) || factionConfig.themes[0];
  const locked: Record<string, LockedValue> = {};
  if (options.type)
    locked.factionType = { value: options.type, source: "manual" };
  if (options.scope) locked.scope = { value: options.scope, source: "manual" };
  if (options.alignment)
    locked.alignment = { value: options.alignment, source: "manual" };

  const { values, traits } = resolveSmart(
    factionSchema,
    { genre: theme, locked },
    rng,
  );

  return {
    theme,
    factionType: values.factionType,
    scope: values.scope,
    alignment: values.alignment,
    goal: values.goal,
    conflict: values.conflict,
    hook: values.hook,
    campaignContext: options.campaignContext?.trim() || undefined,
    name: `${generateName(rng)} Compact`,
    traits,
  };
}

export interface FactionPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedFaction;
}

export function buildFactionPrompt(
  options: FactionGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): FactionPrompt {
  const resolved = resolveFaction(options, rng);
  const { theme, factionType, scope, alignment, campaignContext } = resolved;
  const voice = FACTION_THEME_VOICE[theme] ?? "tabletop RPG";
  const chosenNamingStyle = pickFrom(FACTION_NAMING_STYLES, rng);
  const chosenNpcStyle = pickFrom(FACTION_NPC_NAMING_STYLES, rng);
  const varianceSeed = Math.floor(rng() * 99991) + 10;

  const systemInstruction = `You are an expert RPG campaign writer specialising in ${voice}. You generate detailed, original faction drafts for that setting in JSON format.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "Faction name (follow the naming directive in the user message)",
  "summary": "One sentence: what this faction is and what makes them interesting (e.g. 'A sanitation cult-technocracy that controls clean water in a poisoned city.').",
  "content": "Markdown. Use exactly these four section headers in order: '### What they control', '### What they want', '### Why they are dangerous', '### How to use them at the table'. Each section: 2-4 tight sentences. Include campaign context if provided.",
  "lore": "Markdown. Use EXACTLY this structure with ### headers and '- **Label**: Value' list items:\\n### At a Glance\\n- **📍 Base**: specific named location\\n- **Resource**: what they control that others need\\n- **Symbol**: identifying mark or emblem\\n- **Secret**: hidden truth that would destroy them\\n- **Immediate Hook**: one-sentence GM hook\\n### Notable NPCs\\n- **👤 Name**: one-line description (2-3 NPCs)\\n### Internal Conflict\\none paragraph\\n### Rival Faction\\n- **👥 Name**: one-line rivalry",
  "labels": ["2-5 lowercase tags for the faction's theme and activities, plus 'rpg-faction', 'faction-generator', 'imported-draft'"]
}

QUALITY RULES:
- Every generation must feel like a completely different faction — avoid repeating names, concepts, or structures from prior outputs.
- Avoid generic RPG naming clichés (no 'Gilded Ledger', 'Iron Brotherhood', 'Shadow Hand', etc.).
- ${NAME_BAN_PROMPT}
${sessionContext}
- Before finalising, silently critique for: name originality, internal consistency (NPCs don't contradict each other), logical alignment between public face and secret agenda. Rewrite if issues found.`;

  const userMessage = `Generate a faction. Variation seed: ${varianceSeed}.
- Theme/Genre: ${theme}
- Faction Type: ${factionType}
- Scope: ${scope}
- Moral Posture: ${alignment}${formatCampaignContextBlock(campaignContext)}
- Faction Naming Directive: ${chosenNamingStyle}
- NPC Naming Directive: ${chosenNpcStyle}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "organisation", rng),
    resolved,
  };
}

export function parseFactionResponse(
  text: string,
  resolved: ResolvedFaction,
): PublicGeneratorOutput {
  const data = parseFencedJson(text);
  return {
    type: "faction",
    title: data.title || resolved.name,
    summary: data.summary || "",
    content: data.content || "",
    lore: data.lore || "",
    labels: Array.isArray(data.labels)
      ? data.labels
      : ["rpg-faction", "faction-generator", "imported-draft"],
    status: "active",
  };
}

export function generateFactionLocal(
  options: FactionGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const {
    theme,
    factionType,
    scope,
    alignment,
    goal,
    conflict,
    hook,
    campaignContext,
    name,
    traits,
  } = resolveFaction(options, rng);
  const rival = `${generateName(rng)} Covenant`;
  const leader = generateName(rng);
  const agent = generateName(rng);
  const base = selectSmartFactionBase(factionType, traits, rng);
  const resource = selectSmartFactionResource(factionType, traits, rng);

  const profile = `${alignment.toLowerCase()} ${factionType.toLowerCase()}`;
  const opening = `${indefiniteArticle(profile)} ${profile}`;
  const summary = `${opening.charAt(0).toUpperCase()}${opening.slice(1)} operating across the ${scope.toLowerCase()}.`;
  const campaignSection = campaignContext
    ? `\n\n### Campaign Context\n${campaignContext}`
    : "";

  const factionControlClosers = [
    `Their reach is felt in every trade deal, guarded rumor, and carefully placed favor.`,
    `Nothing moves through this ${scope.toLowerCase()} without them knowing about it — or taking a cut.`,
    `They do not need to be visible to be powerful; their influence runs through the people who handle money, information, and access.`,
    `The faction operates through proxies, debts, and well-timed silences rather than open displays of strength.`,
    `Ask who benefits from the current arrangement in this ${scope.toLowerCase()} and the answer loops back to them.`,
  ] as const;

  const factionWantClosers = [
    `Every action the faction takes, however charitable it appears, serves this underlying drive.`,
    `Their apparent generosity, their public neutrality, their occasional concessions — all of it is navigation toward this goal.`,
    `Understanding this is the key to predicting what they will do next and who they will sacrifice to do it.`,
    `The faction has never lost sight of this, even when circumstances forced temporary retreats.`,
    `Everything else — alliances, conflicts, charitable gestures — is positioning toward this end.`,
  ] as const;

  const factionDangerClosers = [
    `Beyond their internal tensions, they will negotiate before striking — but they do not forget.`,
    `What makes them dangerous is not the threat they represent today but the patience they have shown over years.`,
    `They have survived worse. What they cannot survive is being underestimated by the wrong people at the wrong time.`,
    `The faction does not escalate without cause. When they do, the response is disproportionate by design.`,
    `They play long games. A slight that seems forgotten rarely is.`,
  ] as const;

  const factionHowToUse = [
    (n: string) =>
      `Bring ${n} into play when the party needs leverage, pressure, a sponsor, or a rival who can operate in daylight. They reward players who deal in favors and punish those who make public enemies.`,
    (n: string) =>
      `${n} works best as a recurring power — one the party keeps needing and never fully trusts. Let them be useful before revealing the full cost of their help.`,
    (n: string) =>
      `Use ${n} as the faction the party can never quite get ahead of. Every concession they win should quietly shift something else in the faction's favor.`,
    (n: string) =>
      `${n} is most effective when the party is not sure whether they are an ally, a tool, or a threat. Let that ambiguity persist as long as possible.`,
    (n: string) =>
      `Introduce ${n} through a representative, not the faction itself — let the players build a relationship before they understand what they have walked into.`,
  ] as const;

  const content = `### What they control
${name} is ${indefiniteArticle(factionType)} ${factionType.toLowerCase()} with a firm grip on key resources across the ${scope.toLowerCase()}. ${pickFrom(factionControlClosers, rng)}${campaignContext ? " Within the campaign setting, they already have fingers in the most contested disputes." : ""}

### What they want
${goal} ${pickFrom(factionWantClosers, rng)}

### Why they are dangerous
${conflict} ${pickFrom(factionDangerClosers, rng)}

### How to use them at the table
${pickFrom(factionHowToUse, rng)(name)}`;

  const lore = `### At a Glance
- **Theme / Genre**: ${theme}
- **📍 Base**: ${base}
- **Resource**: ${resource}
- **Symbol**: ${name.split(" ")[0]} iconography worn by inner-circle members
- **Secret**: ${conflict}
- **Immediate Hook**: ${hook}

### Notable NPCs
- **👤 ${leader}**: Public face who insists every deal serves the common good.
- **👤 ${agent}**: Field operative who knows where the faction buries its failures.

### Internal Conflict
${conflict}

### Rival Faction
- **👥 ${rival}**: Pursuing the same influence, relic, or route — and will reach it first if the party does nothing.${campaignSection}`;

  return {
    type: "faction",
    title: name,
    summary,
    content,
    lore,
    labels: ["rpg-faction", "faction-generator", "imported-draft"],
    status: "active",
  };
}

// ---------------------------------------------------------------------------
// Nomad Clan (Cyberpunk) public API
// ---------------------------------------------------------------------------

export type NomadClanGeneratorOptions = {
  role?: string;
  tone?: string;
  territory?: string;
  conflict?: string;
  campaignContext?: string;
};

export interface ResolvedNomadClan {
  role: string;
  tone: string;
  territory: string;
  conflict: string;
  goal: string;
  hook: string;
  secret: string;
  campaignContext?: string;
  name: string;
  traits: readonly string[];
}

function generateNomadName(rng: Rng = defaultRng): string {
  const prefixes = [
    "Dustborn",
    "Ironroad",
    "Ashtrack",
    "Gritline",
    "Burnpath",
    "Scorchway",
    "Cinder",
    "Driftwall",
    "Gridlock",
    "Razorway",
  ];
  const suffixes = [
    "Collective",
    "Convoy",
    "Pack",
    "Riders",
    "Run",
    "Circuit",
    "Syndicate",
    "Compact",
    "Brotherhood",
    "Crew",
  ];
  return `${pickFrom(prefixes, rng)} ${pickFrom(suffixes, rng)}`;
}

export function resolveNomadClan(
  options: NomadClanGeneratorOptions,
  rng: Rng,
): ResolvedNomadClan {
  const locked: Record<string, LockedValue> = {};
  if (options.role) locked.role = { value: options.role, source: "manual" };
  if (options.territory)
    locked.territory = { value: options.territory, source: "manual" };
  if (options.tone) locked.tone = { value: options.tone, source: "manual" };
  if (options.conflict?.trim())
    locked.conflict = { value: options.conflict.trim(), source: "manual" };

  const { values, traits } = resolveSmart(
    nomadClanSchema,
    { genre: "Cyberpunk / Corporate", locked },
    rng,
  );

  const conflictKey = values.conflict.trim().toLowerCase();
  const hookKey = values.hook.trim().toLowerCase();
  const secretPool = nomadClanConfig.secrets.filter((s) => {
    const key = s.trim().toLowerCase();
    return key !== conflictKey && key !== hookKey;
  });

  return {
    role: values.role,
    tone: values.tone,
    territory: values.territory,
    conflict: values.conflict,
    goal: values.goal,
    hook: values.hook,
    secret: pickFrom(
      secretPool.length > 0 ? secretPool : nomadClanConfig.secrets,
      rng,
    ),
    campaignContext: options.campaignContext?.trim() || undefined,
    name: generateNomadName(rng),
    traits,
  };
}

export interface NomadClanPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedNomadClan;
}

export function buildNomadClanPrompt(
  options: NomadClanGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): NomadClanPrompt {
  const resolved = resolveNomadClan(options, rng);
  const { name, role, tone, territory, conflict, campaignContext } = resolved;
  const varianceSeed = Math.floor(rng() * 99991) + 10;

  const systemInstruction = `You are an expert RPG campaign writer specialising in cyberpunk worldbuilding — nomadic road communities, convoy culture, corporate enemies, and survival on the margins. You generate detailed, original nomad clan drafts in JSON format.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "Clan name (a short, punchy road-culture name — avoid generic fantasy naming)",
  "summary": "One sentence: what this clan is and what makes them memorable as a faction.",
  "content": "Markdown. Use exactly these four section headers in order: '### Who they are', '### How they survive', '### What threatens them', '### How to use them at the table'. Each section: 2-4 tight sentences. Include campaign context if provided.",
  "lore": "Markdown. Use EXACTLY this structure with ### headers and '- **Label**: Value' list items:\\n### Clan Profile\\n- **📍 Territory**: their primary routes and stopping points\\n- **Fleet**: convoy composition and vehicle types\\n- **Code**: one-line clan law or initiation rite\\n- **Secret**: hidden truth about the clan\\n- **Immediate Hook**: one-sentence GM hook\\n### Notable Members\\n- **👤 Name**: one-line description (2-3 members)\\n### Current Crisis\\none paragraph\\n### Rival Faction\\n- **👥 Name**: one-line rivalry summary",
  "labels": ["2-5 lowercase tags, plus 'rpg-faction', 'nomad-clan', 'imported-draft'"]
}

QUALITY RULES:
- Every generation must feel like a distinct clan — avoid repeating names, vehicle types, or crisis types from prior outputs.
- Tone should match: ${tone}.
- ${NAME_BAN_PROMPT}
${sessionContext}
- Before finalising, silently check: does the clan feel road-worn and specific? Are the NPCs distinct? Does the crisis create immediate play pressure? Rewrite if not.`;

  const userMessage = `Generate a cyberpunk nomad clan. Variation seed: ${varianceSeed}.
- Clan Name: ${name}
- Role: ${role}
- Tone: ${tone}
- Territory: ${territory}
- Current Conflict: ${conflict}${formatCampaignContextBlock(campaignContext)}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "organisation", rng),
    resolved,
  };
}

export function parseNomadClanResponse(
  text: string,
  resolved: ResolvedNomadClan,
): PublicGeneratorOutput {
  const data = parseFencedJson(text);
  return {
    type: "faction",
    title: data.title || resolved.name,
    summary: data.summary || "",
    content: data.content || "",
    lore: data.lore || "",
    labels: Array.isArray(data.labels)
      ? data.labels
      : ["rpg-faction", "nomad-clan", "imported-draft"],
    status: "active",
  };
}

function asSentence(text: string): string {
  const trimmed = text.trim().replace(/[;,]+(["'”’»)]*)$/, ".$1");
  return /[.!?]["'”’»)]*$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function generateNomadClanLocal(
  options: NomadClanGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const {
    role,
    tone,
    territory,
    conflict,
    goal,
    hook,
    secret,
    campaignContext,
    name,
  } = resolveNomadClan(options, rng);
  const rival = generateNomadName(rng);
  const leader = generateName(rng);
  const mechanic = generateName(rng);
  const scout = generateName(rng);
  // Roles are noun phrases with mixed plurals ("Family Convoy", "Tech
  // Scavengers"), so they sit in brackets rather than behind "a".
  const roleText = role.toLowerCase();
  const territoryText = territory.toLowerCase();
  // Conflict options are fragments; end them as sentences before the crisis
  // copy continues. Keep campaign context intact as supplied by the GM.
  const crisis = asSentence(conflict);
  const contextText = campaignContext?.trim();

  const content = `### Who they are
${name} is a nomad clan (${roleText}) operating across ${territoryText}. Their tone is ${tone.toLowerCase()} — every decision is shaped by the road and the people who depend on the convoy.${contextText ? ` Campaign context: ${contextText}` : ""}

### How they survive
${goal} Their economy runs on what the roads provide — cargo runs, repairs, protection contracts, and trade at waystation markets. Nothing is wasted; everything has a price.

### What threatens them
${crisis} This is the crisis that cannot be deferred. The clan must resolve it before it costs them a route, a vehicle, or a member.

### How to use them at the table
${name} works best as a faction the party keeps running into — on the road, at fuel stops, in waystation bars. They are reliable in a way most factions are not, but their code has limits and their patience for outsiders who cause problems is short.`;

  const lore = `### Clan Profile
- **📍 Territory**: ${territory}
- **Fleet**: Mixed convoy — a lead rig, two cargo haulers, and two scout bikes. Plus whatever they have salvaged this season.
- **Code**: ${tone.split(",")[0]} — don't burn bridges you might need to cross again.
- **Secret**: ${secret}
- **Immediate Hook**: ${hook}

### Notable Members
- **👤 ${leader}**: Convoy lead who makes the calls and takes the blame when they go wrong.
- **👤 ${mechanic}**: Head mechanic whose hands keep the fleet running; knows every vehicle's secrets.
- **👤 ${scout}**: Point rider who has memorised three hundred kilometres of road and is running out of safe routes.

### Current Crisis
${crisis} The clan is managing it — for now — but every day without a resolution narrows their options.

### Rival Faction
- **👥 ${rival}**: Competing for the same routes, safe stops, or cargo contracts. The rivalry is old enough to have its own code of conduct — and new enough that someone recently broke it.`;

  return {
    type: "faction",
    title: name,
    summary: `A nomad clan (${roleText}) operating across ${territoryText}.`,
    content,
    lore,
    labels: ["rpg-faction", "nomad-clan", "imported-draft"],
    status: "active",
  };
}

// ---------------------------------------------------------------------------
// Vampire Clan public API
// ---------------------------------------------------------------------------

export interface VampireGeneratorOptions {
  archetype?: string;
  bloodline?: string;
  feedingHabit?: string;
  weakness?: string;
  scope?: string;
  alignment?: string;
  campaignContext?: string;
}

export interface ResolvedVampire {
  archetype: string;
  bloodline: string;
  feedingHabit: string;
  weakness: string;
  scope: string;
  alignment: string;
  goal: string;
  conflict: string;
  hook: string;
  campaignContext?: string;
  name: string;
  traits: readonly string[];
}

export function resolveVampire(
  options: VampireGeneratorOptions,
  rng: Rng,
): ResolvedVampire {
  const prefixes = ["House ", "The ", "Covenant of ", "Order of ", "Clan "];
  const roots = [
    "Dracul",
    "Karnstein",
    "Von Carstein",
    "Orlok",
    "Bathory",
    "Tepes",
    "Morbius",
    "Sanguis",
    "Vargo",
    "Ruthven",
  ];

  const locked: Record<string, LockedValue> = {};
  if (options.archetype)
    locked.archetype = { value: options.archetype, source: "manual" };
  if (options.bloodline)
    locked.bloodline = { value: options.bloodline, source: "manual" };
  if (options.scope) locked.scope = { value: options.scope, source: "manual" };
  if (options.feedingHabit)
    locked.feedingHabit = { value: options.feedingHabit, source: "manual" };
  if (options.weakness)
    locked.weakness = { value: options.weakness, source: "manual" };
  if (options.alignment)
    locked.alignment = { value: options.alignment, source: "manual" };

  const { values, traits } = resolveSmart(
    vampireSchema,
    { genre: "Vampire / Urban Noir", locked },
    rng,
  );

  return {
    archetype: values.archetype,
    bloodline: values.bloodline,
    feedingHabit: values.feedingHabit,
    weakness: values.weakness,
    scope: values.scope,
    alignment: values.alignment,
    goal: values.goal,
    conflict: values.conflict,
    hook: values.hook,
    campaignContext: options.campaignContext?.trim() || undefined,
    name: pickFrom(prefixes, rng) + pickFrom(roots, rng),
    traits,
  };
}

export interface VampirePrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedVampire;
}

export function buildVampirePrompt(
  options: VampireGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): VampirePrompt {
  const resolved = resolveVampire(options, rng);
  const {
    name,
    archetype,
    bloodline,
    feedingHabit,
    weakness,
    scope,
    alignment,
    campaignContext,
  } = resolved;

  const userMessage = `Generate a detailed RPG vampire clan/faction in JSON format.
Options:
- Name: ${name}
- Clan Archetype: ${archetype}
- Bloodline: ${bloodline}
- Feeding Habit: ${feedingHabit}
- Clan Weakness: ${weakness}
- Scope of Influence: ${scope}
- Moral Posture: ${alignment}
${formatCampaignContextBlock(campaignContext)}

You must return a valid JSON object matching the following structure exactly:
{
  "title": "A single string for the vampire clan/house name",
  "content": "A detailed multi-paragraph overview (markdown formatted) describing its history, public facade in mortal society, dark haven, and how it fits the campaign context if provided.",
  "lore": "Structured GM details (markdown formatted). Use EXACTLY this structure with ### headers and '- **Label**: Value' list items:\n### GM Reference Information\n- **Faction Type**: Vampire Clan (archetype)\n- **Bloodline**: bloodline summary\n- **Scope**: scope of influence\n- **Moral Posture**: moral posture\n- **Feeding Habit**: feeding habit\n- **Clan Weakness**: weakness\n- **Entity Type**: Faction\n\n### Dark Agenda\none paragraph\n\n### Internal Conflict\none paragraph\n\n### Notable NPCs\n- **👤 Sire Name**: one-line description\n- **👤 Thrall Name**: one-line description\n\n### Rival Faction\n- **👥 Rival Name**: one-line rivalry summary\n\n### Adventure Hook\none paragraph",
  "labels": ["rpg-faction", "vampire-clan", "imported-draft"]
}
${NAME_BAN_PROMPT}
${sessionContext}
Return only the JSON object. Do not include markdown code block formatting like \`\`\`json.`;

  return {
    systemInstruction:
      "You are an assistant that generates detailed RPG campaign elements in JSON format.",
    userMessage: withPublicCreativeCue(userMessage, "organisation", rng),
    resolved,
  };
}

export function parseVampireResponse(
  text: string,
  resolved: ResolvedVampire,
): PublicGeneratorOutput {
  const data = parseFencedJson(text);
  return {
    type: "faction",
    title: data.title || resolved.name,
    summary: data.summary || "",
    content: data.content || "",
    lore: data.lore || "",
    labels: Array.isArray(data.labels)
      ? data.labels
      : ["rpg-faction", "vampire-clan", "imported-draft"],
    status: "active",
  };
}

export function generateVampireLocal(
  options: VampireGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const {
    archetype,
    bloodline,
    feedingHabit,
    weakness,
    scope,
    alignment,
    goal,
    conflict,
    hook,
    campaignContext,
    name,
  } = resolveVampire(options, rng);
  const rival = `${generateName(rng)} Inquisition`;
  const sire = generateName(rng);
  const thrall = generateName(rng);
  // The bloodline's parenthetical (e.g. "(Charismatic Mind-Benders)") is a
  // GM hint for the reference block, not prose, so keep it out of the overview.
  const bloodlineName = bloodline.replace(/\s*\([^)]*\)\s*$/, "").toLowerCase();
  const archetypeName = archetype.toLowerCase();

  const content = `### Overview
${name} is a powerful vampire clan of the ${bloodlineName} lineage, operating as ${indefiniteArticle(archetypeName)} ${archetypeName} in the ${scope.toLowerCase()}. They hide their predatory activities behind a carefully crafted mortal facade, manipulating events from the dark.

${campaignContext ? `### Campaign Fit\nUse ${name} in ${campaignContext}. Their influence should touch the local halls of power, forgotten catacombs, or ongoing dark mysteries.\n` : ""}### Public Facade
To the mortal world, members of ${name} present themselves as wealthy philanthropists, eccentric scholars, or influential patrons. Very few suspect that behind this elegant mask lies a tightly organised coven of predators.

### Table Use
Introduce ${name} when the party enters high-society intrigue, investigates occult occurrences, or needs a powerful but dangerous ally who demands blood or secrets as currency.`;

  const lore = `### GM Reference Information
- **Faction Type**: Vampire Clan (${archetype})
- **Bloodline**: ${bloodline}
- **Scope**: ${scope}
- **Moral Posture**: ${alignment}
- **Feeding Habit**: ${feedingHabit}
- **Clan Weakness**: ${weakness}
- **Entity Type**: Faction

### Dark Agenda
${goal}

### Internal Conflict
${conflict}

### Notable NPCs
- **👤 Sire ${sire}**: The ancient leader of the clan who has survived centuries of inquisitions and power struggles.
- **👤 Thrall ${thrall}**: A high-ranking mortal puppet who manages the clan's daytime assets and legal matters.

### Rival Faction
- **👥 The ${rival}**: Seeks to expose, purge, or take control of the secrets and assets held by ${name}.

### Adventure Hook
${hook}`;

  return {
    type: "faction",
    title: name,
    summary: "",
    content,
    lore,
    labels: ["rpg-faction", "vampire-clan", "imported-draft"],
    status: "active",
  };
}

// ---------------------------------------------------------------------------
// Dark Fantasy / Grimdark Faction public API (#1136)
// ---------------------------------------------------------------------------

export interface DarkFactionGeneratorOptions {
  mode?: string;
  factionType?: string;
  scope?: string;
  moralPosture?: string;
  campaignContext?: string;
}

export interface ResolvedDarkFaction {
  mode: string;
  factionType: string;
  scope: string;
  moralPosture: string;
  goal: string;
  conflict: string;
  hook: string;
  campaignContext?: string;
  name: string;
  traits: readonly string[];
}

function generateDarkFactionName(rng: Rng = defaultRng): string {
  const prefixes = [
    "The ",
    "Order of ",
    "Cult of the ",
    "House ",
    "Brotherhood of ",
    "Congregation of ",
  ];
  const roots = [
    "Ashen Veil",
    "Black Rose",
    "Hollow Crown",
    "Ninth Bell",
    "Withered Hand",
    "Long Fast",
    "Pale Oath",
    "Rotten Throne",
    "Grey Penitence",
    "Last Ember",
  ];
  return `${pickFrom(prefixes, rng)}${pickFrom(roots, rng)}`;
}

// Bounded reroll so a rival or NPC never shares the name it is listed against.
function rerollUntilDistinct(taken: string, roll: () => string): string {
  let candidate = roll();
  for (let attempt = 0; candidate === taken && attempt < 10; attempt++) {
    candidate = roll();
  }
  return candidate;
}

// Moral postures are "Head — explanation" pairs; the head is a noun phrase
// that reads well after "with a moral posture of", the explanation a clause.
function splitMoralPosture(posture: string): { head: string; detail: string } {
  const [head, ...rest] = posture.split(" — ");
  return {
    head: stripSentenceEnd(head),
    detail: stripSentenceEnd(rest.join(" — ")),
  };
}

function stripSentenceEnd(text: string): string {
  return text.trim().replace(/[.!?]+$/, "");
}

function withSentenceEnd(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function resolveDarkFaction(
  options: DarkFactionGeneratorOptions,
  rng: Rng,
): ResolvedDarkFaction {
  const locked: Record<string, LockedValue> = {};
  if (options.mode) locked.mode = { value: options.mode, source: "manual" };
  if (options.factionType)
    locked.factionType = { value: options.factionType, source: "manual" };
  if (options.scope) locked.scope = { value: options.scope, source: "manual" };
  if (options.moralPosture)
    locked.moralPosture = { value: options.moralPosture, source: "manual" };

  const { values, traits } = resolveSmart(darkFactionSchema, { locked }, rng);

  return {
    mode: values.mode,
    factionType: values.factionType,
    scope: values.scope,
    moralPosture: values.moralPosture,
    goal: values.goal,
    conflict: values.conflict,
    hook: values.hook,
    campaignContext: options.campaignContext?.trim() || undefined,
    name: generateDarkFactionName(rng),
    traits,
  };
}

export interface DarkFactionPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedDarkFaction;
}

export function buildDarkFactionPrompt(
  options: DarkFactionGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): DarkFactionPrompt {
  const resolved = resolveDarkFaction(options, rng);
  const { mode, factionType, scope, moralPosture, campaignContext } = resolved;
  const chosenNamingStyle = pickFrom(FACTION_NAMING_STYLES, rng);
  const chosenNpcStyle = pickFrom(FACTION_NPC_NAMING_STYLES, rng);
  const varianceSeed = Math.floor(rng() * 99991) + 10;

  const systemInstruction = `You are an expert RPG campaign writer specialising in dark fantasy and grimdark worldbuilding — cursed kingdoms, fallen churches, plague cults, witch-hunters, and institutions doing terrible things for reasons that still make sense from the inside. You generate detailed, original faction drafts for that tone in JSON format.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "Faction name (follow the naming directive in the user message)",
  "summary": "One sentence: what this faction is and what makes them dangerous or sympathetic — never generic evil-for-evil's-sake (e.g. 'A witch-hunter lodge that has started seeing witches everywhere because admitting they were wrong once would cost them everything.').",
  "content": "Markdown. Use exactly these four section headers in order: '### What they control', '### What they want', '### Why they are dangerous', '### How to use them at the table'. Each section: 2-4 tight sentences. Include campaign context if provided.",
  "lore": "Markdown. Use EXACTLY this structure with ### headers and '- **Label**: Value' list items:\\n### At a Glance\\n- **📍 Base**: specific named location\\n- **Resource**: what they control that others need\\n- **Symbol**: identifying mark or emblem\\n- **Secret**: hidden truth that would destroy them\\n- **Immediate Hook**: one-sentence GM hook\\n### Notable NPCs\\n- **👤 Name**: one-line description (2-3 NPCs)\\n### Internal Conflict\\none paragraph\\n### Rival Faction\\n- **👥 Name**: one-line rivalry",
  "labels": ["2-5 lowercase tags for the faction's flavour and activities, plus 'rpg-faction', 'dark-fantasy-faction', 'grimdark', 'imported-draft'"]
}

QUALITY RULES:
- Keep the faction morally sharp and table-usable, not evil for evil's sake — the best grimdark factions are doing something understandable, or think they are.
- Every generation must feel like a completely different faction — avoid repeating names, concepts, or structures from prior outputs.
- Avoid generic RPG naming clichés (no 'Gilded Ledger', 'Iron Brotherhood', 'Shadow Hand', etc.).
- ${NAME_BAN_PROMPT}
${sessionContext}
- Before finalising, silently critique for: name originality, internal consistency (NPCs don't contradict each other), whether the moral posture actually reads as sharp rather than cartoonish. Rewrite if issues found.`;

  const userMessage = `Generate a dark fantasy / grimdark faction. Variation seed: ${varianceSeed}.
- Dark Fantasy Mode: ${mode}
- Faction Type: ${factionType}
- Operating Scope: ${scope}
- Moral Posture: ${moralPosture}${formatCampaignContextBlock(campaignContext)}
- Faction Naming Directive: ${chosenNamingStyle}
- NPC Naming Directive: ${chosenNpcStyle}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "organisation", rng),
    resolved,
  };
}

export function parseDarkFactionResponse(
  text: string,
  resolved: ResolvedDarkFaction,
): PublicGeneratorOutput {
  const data = parseFencedJson(text);
  return {
    type: "faction",
    title: data.title || resolved.name,
    summary: data.summary || "",
    content: data.content || "",
    lore: data.lore || "",
    labels: Array.isArray(data.labels)
      ? data.labels
      : ["rpg-faction", "dark-fantasy-faction", "grimdark", "imported-draft"],
    status: "active",
  };
}

export function generateDarkFactionLocal(
  options: DarkFactionGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const {
    mode,
    factionType,
    scope,
    moralPosture,
    goal,
    conflict,
    hook,
    campaignContext,
    name,
    traits,
  } = resolveDarkFaction(options, rng);
  const rival = rerollUntilDistinct(name, () => generateDarkFactionName(rng));
  const leader = generateName(rng);
  const agent = rerollUntilDistinct(leader, () => generateName(rng));
  const base = selectSmartFactionBase(factionType, traits, rng);
  const resource = selectSmartFactionResource(factionType, traits, rng);

  const { head: postureHead, detail: postureDetail } =
    splitMoralPosture(moralPosture);
  const summary = `${sentenceCase(`${indefiniteArticle(factionType)} ${factionType.toLowerCase()}`)} operating through ${indefiniteArticle(mode)} ${mode.toLowerCase()}, with the moral posture “${postureHead}”.`;

  const content = `### What they control
${name} is ${indefiniteArticle(factionType)} ${factionType.toLowerCase()} with real authority across ${scope.toLowerCase()}, built on the back of the ${mode.toLowerCase()} that made them necessary in the first place.

### What they want
${goal}

### Why they are dangerous
${conflict} Their chosen posture is “${postureHead}”${postureDetail ? `: ${lowerFirst(postureDetail)}.` : "."} They will not stop simply because they are shown to be wrong.

### How to use them at the table
Bring ${name} into play when the party needs a power that is doing something defensible in the worst possible way. Let them be useful, or unavoidable, before the party learns the full cost of what they protect.${campaignContext ? ` Campaign context: ${withSentenceEnd(campaignContext)}` : ""}`;

  const lore = `### At a Glance
- **📍 Base**: ${base}
- **Resource**: ${resource}
- **Symbol**: ${name.split(" ").slice(-2).join(" ")} iconography, worn or branded by the faithful
- **Secret**: see Internal Conflict below.
- **Immediate Hook**: ${hook}

### Notable NPCs
- **👤 ${leader}**: The one who still believes this was the right choice, and needs everyone else to believe it too.
- **👤 ${agent}**: Handles the parts of the work no one else will, and keeps a private ledger of what it has cost them.

### Internal Conflict
${conflict}

### Rival Faction
- **👥 ${rival}**: Wants the same ground, the same relic, or the same absolution — and is no more virtuous in pursuing it.`;

  return {
    type: "faction",
    title: name,
    summary,
    content,
    lore,
    labels: [
      "rpg-faction",
      "dark-fantasy-faction",
      "grimdark",
      "imported-draft",
    ],
    status: "active",
  };
}
