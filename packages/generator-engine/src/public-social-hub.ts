import { withPublicCreativeCue } from "./public-creative-diversity";
/**
 * Public Social Hub + Tavern generators — framework-free port of the SEO
 * social-hub generator (`apps/web/src/lib/services/seo/generators/social-hub.ts`).
 *
 * Migrated onto the smart deterministic framework (#2534).
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
import { NAME_BAN_PROMPT } from "./public-npc";
import {
  type Rng,
  defaultRng,
  pickFrom,
  generatePlaceholderName as generateName,
} from "./random-utils";
import { parseFencedJson, asString } from "./llm-response-utils";
import { visualCuesField } from "./visual-cues-field";
import { formatCampaignContextBlock } from "./campaign-context";
import {
  buildSocialHubDetails,
  pickSocialHubNames,
  toProse,
} from "./public-social-hub-details";
import { withArticle } from "./public-settlement-community";
import {
  buildSocialHubSchema,
  buildTavernSchema,
} from "./public-social-hub-schema";
import { resolveSmart, type LockedValue } from "./smart";
import { socialHubConfig } from "./public-social-hub-config";
import { buildTavernDetails } from "./public-tavern-details";

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export {
  buildSocialHubSchema,
  buildTavernSchema,
  TAVERN_NAMING_STYLES,
} from "./public-social-hub-schema";
export {
  SOCIAL_HUB_PRESETS,
  TAVERN_PRESETS,
} from "./public-social-hub-presets";
export {
  SOCIAL_HUB_TRAIT_VOCABULARY,
  SOCIAL_HUB_EXTRA_TRAITS,
  VENUE_TYPE_TRAITS,
  ATMOSPHERE_TRAITS,
  WEALTH_LEVEL_TRAITS,
  CLIENTELE_TRAITS,
  TROUBLE_TRAITS,
  SETTLEMENT_TYPE_TRAITS,
  SOCIAL_HUB_RULES,
  SOCIAL_HUB_AFFINITIES,
  type SocialHubTrait,
} from "./public-social-hub-traits";

const VENUE_ADJECTIVES = [
  "Sullen",
  "Hollow",
  "Gilded",
  "Rusted",
  "Crooked",
  "Dented",
  "Ashen",
  "Salted",
  "Blackened",
  "Broken",
  "Mended",
  "Tarnished",
  "Pale",
  "Sunken",
  "Knotted",
  "Scorched",
  "Pitted",
  "Leaning",
  "Weathered",
  "Splintered",
  "Cracked",
  "Smoked",
  "Bitter",
  "Coppery",
  "Hammered",
  "Bolted",
  "Warped",
  "Tarred",
  "Lopsided",
];

const VENUE_NOUNS = [
  "Flagon",
  "Anvil",
  "Lantern",
  "Cauldron",
  "Chain",
  "Barrel",
  "Bell",
  "Crow",
  "Hound",
  "Kettle",
  "Nail",
  "Rope",
  "Spoke",
  "Tide",
  "Torch",
  "Wheel",
  "Clasp",
  "Rivet",
  "Whetstone",
  "Tallow",
  "Spit",
  "Hook",
  "Peg",
  "Gust",
  "Ember",
];

function buildTavernName(rng: Rng): string {
  return `The ${pickFrom(VENUE_ADJECTIVES, rng)} ${pickFrom(VENUE_NOUNS, rng)}`;
}

export interface SocialHubGeneratorOptions {
  genre?: string;
  venueType?: string;
  atmosphere?: string;
  wealthLevel?: string;
  clientele?: string;
  campaignContext?: string;
}

export interface TavernGeneratorOptions {
  type?: string;
  atmosphere?: string;
  settlementType?: string;
  wealthLevel?: string;
  clientele?: string;
  campaignContext?: string;
}

export interface ResolvedSocialHub {
  genre: string;
  venueType: string;
  atmosphere: string;
  wealthLevel: string;
  clientele: string;
  campaignContext?: string;
  varianceSeed: number;
  trouble?: string;
  traits?: readonly string[];
}

export interface ResolvedTavern {
  tavernType: string;
  atmosphere: string;
  settlementType: string;
  wealthLevel: string;
  clientele: string;
  campaignContext?: string;
  namingDirective: string;
  varianceSeed: number;
  trouble?: string;
  traits?: readonly string[];
}

export interface SocialHubPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedSocialHub;
}

export interface TavernPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedTavern;
}

export function resolveSocialHub(
  options: SocialHubGeneratorOptions = {},
  rng: Rng = defaultRng,
): ResolvedSocialHub {
  const genre = options.genre || pickFrom(socialHubConfig.genres, rng);
  const locked: Record<string, LockedValue> = {};

  if (options.venueType) {
    locked.venueType = { value: options.venueType, source: "manual" };
  }
  if (options.wealthLevel) {
    locked.wealthLevel = { value: options.wealthLevel, source: "manual" };
  }
  if (options.atmosphere) {
    locked.atmosphere = { value: options.atmosphere, source: "manual" };
  }
  if (options.clientele) {
    locked.clientele = { value: options.clientele, source: "manual" };
  }

  const schema = buildSocialHubSchema();
  const { values, traits } = resolveSmart(schema, { genre, locked }, rng);

  return {
    genre,
    venueType: values.venueType,
    atmosphere: values.atmosphere,
    wealthLevel: values.wealthLevel,
    clientele: values.clientele,
    campaignContext: options.campaignContext?.trim() || undefined,
    varianceSeed: Math.floor(rng() * 99991) + 10,
    trouble: values.trouble,
    traits,
  };
}

export function resolveTavern(
  options: TavernGeneratorOptions = {},
  rng: Rng = defaultRng,
): ResolvedTavern {
  const locked: Record<string, LockedValue> = {};

  if (options.settlementType) {
    locked.settlementType = { value: options.settlementType, source: "manual" };
  }
  if (options.type) {
    locked.tavernType = { value: options.type, source: "manual" };
  }
  if (options.wealthLevel) {
    locked.wealthLevel = { value: options.wealthLevel, source: "manual" };
  }
  if (options.atmosphere) {
    locked.atmosphere = { value: options.atmosphere, source: "manual" };
  }
  if (options.clientele) {
    locked.clientele = { value: options.clientele, source: "manual" };
  }

  const schema = buildTavernSchema();
  const { values, traits } = resolveSmart(
    schema,
    { genre: "Fantasy", locked },
    rng,
  );

  return {
    tavernType: values.tavernType,
    atmosphere: values.atmosphere,
    settlementType: values.settlementType,
    wealthLevel: values.wealthLevel,
    clientele: values.clientele,
    campaignContext: options.campaignContext?.trim() || undefined,
    namingDirective: values.namingDirective,
    varianceSeed: Math.floor(rng() * 99991) + 10,
    trouble: values.trouble,
    traits,
  };
}

export function buildSocialHubPrompt(
  options: SocialHubGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): SocialHubPrompt {
  const resolved = resolveSocialHub(options, rng);
  const systemInstruction = `You are an expert RPG campaign writer. You generate immediately usable social gathering locations for tabletop GMs in JSON format. You write in the register of the specified genre — a cyberpunk noodle bar sounds nothing like a fantasy tavern.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "The venue's name — genre-appropriate and specific. Fantasy: worn adjective + mundane noun (e.g. 'The Sullen Lantern', 'The Dented Kettle'). Cyberpunk: handle or moniker. Western: frontier object or ironic phrase. Avoid stock names like The Golden Goblet, The Silver Stag, The Prancing Pony.",
  "summary": "One sentence: the venue's character and why a GM should use it.",
  "content": "Markdown. Use exactly these four section headers in order: '### The Place', '### The People', '### The Trouble', '### How to use it at the table'. Each section: 2-4 tight sentences. Write in the genre's register. Include campaign context if provided.",
  "lore": "Markdown. Use EXACTLY this structure:\\n### At a Glance\\n- **Type**: venue type\\n- **Atmosphere**: mood and feel\\n- **Owner / Operator**: name and one-line description (genre-appropriate)\\n- **Signature Drink or Service**: specific invented item or service\\n- **Hidden Problem**: the trouble simmering beneath the surface\\n- **Immediate Hook**: one-sentence GM hook\\n### Notable Regulars\\n- **Name**: one-line description (2-3 regulars, genre-appropriate)\\n### Rumours\\n- short rumour (2-3 rumours as bullet points)\\n### Entity Seeds\\n- list of 3-4 Codex entity types that naturally emerge from this venue (e.g. '**Location**: The back room')",
  "labels": ["2-4 lowercase genre-appropriate tags, plus 'rpg-location', 'social-hub-generator', 'imported-draft'"],
  "visualCues": ["3-8 short lowercase cues (one or two words each) describing how this venue looks: setting, architecture, lighting, mood, or striking detail (e.g. lantern-lit, dockside, neon, smoky, tavern). Must agree with the content. No names."]
}

QUALITY RULES:
- Everything — names, slang, concerns, technology — must fit the genre.
- The owner/operator must have a name, a distinguishing detail, and a secret or motive.
- Each regular should feel like a distinct person with a reason to be there.
- Rumours should be specific, not generic.
- Entity seeds should suggest concrete Codex entries a GM could create.
- ${NAME_BAN_PROMPT}
${sessionContext}`;

  const userMessage = `Generate a social gathering location. Variation seed: ${resolved.varianceSeed}.
- Genre / Setting: ${resolved.genre}
- Venue Type: ${resolved.venueType}
- Atmosphere: ${resolved.atmosphere}
- Wealth Level: ${resolved.wealthLevel}
- Primary Clientele: ${resolved.clientele}${formatCampaignContextBlock(resolved.campaignContext)}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "place", rng),
    resolved,
  };
}

export function buildTavernPrompt(
  options: TavernGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): TavernPrompt {
  const resolved = resolveTavern(options, rng);
  const systemInstruction = `You are an expert RPG campaign writer. You generate immediately usable tavern and inn locations for tabletop GMs in JSON format.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "The tavern's name (follow the naming directive in the user message)",
  "summary": "One sentence: the tavern's character and why a GM should use it (e.g. 'A cramped dockside alehouse where smugglers and off-duty guards share the same bad wine.').",
  "content": "Markdown. Use exactly these four section headers in order: '### The Place', '### The People', '### The Trouble', '### How to use it at the table'. Each section: 2-4 tight sentences. Include campaign context if provided.",
  "lore": "Markdown. Use EXACTLY this structure:\\n### At a Glance\\n- **Type**: tavern type\\n- **Atmosphere**: mood and feel\\n- **Owner**: name and one-line description\\n- **Signature Drink or Dish**: specific invented item\\n- **Hidden Problem**: the trouble simmering beneath the surface\\n- **Immediate Hook**: one-sentence GM hook\\n### Notable Patrons\\n- **Name**: one-line description (2-3 patrons)\\n### Rumours\\n- short rumour (2-3 rumours as bullet points)\\n### Entity Seeds\\n- list of 3-4 Codex entity types that naturally emerge from this tavern (e.g. '**Location**: The cellar passage')",
  "labels": ["2-4 lowercase tags, plus 'rpg-location', 'tavern-generator', 'imported-draft'"],
  "visualCues": ["3-8 short lowercase cues (one or two words each) describing how this tavern looks: setting, architecture, lighting, mood, or striking detail (e.g. hearth-lit, timbered, dockside, smoky, cosy). Must agree with the content. No names."]
}

QUALITY RULES:
- The owner must have a name, a distinguishing physical detail, and a secret or motive.
- Each patron should feel like a distinct person with a reason to be there.
- Rumours should be specific, not generic ('a merchant was poisoned last week' beats 'strange things have been happening').
- Entity seeds should suggest concrete Codex entries a GM could create.
- ${NAME_BAN_PROMPT}
${sessionContext}
- Never use: The Prancing Pony, The Silver Stag, The Golden Goblet, The Wandering Wizard, The Rusty Sword, The Dragon's Den, The Black Cat, The Red Lion, or any name that reads like a stock fantasy placeholder.
- Prefer names with a specific, slightly worn quality — something that feels like it was named by a local, not by a committee.`;

  const userMessage = `Generate a tavern. Variation seed: ${resolved.varianceSeed}.
- Type: ${resolved.tavernType}
- Atmosphere: ${resolved.atmosphere}
- Settlement Type: ${resolved.settlementType}
- Wealth Level: ${resolved.wealthLevel}
- Primary Clientele: ${resolved.clientele}${formatCampaignContextBlock(resolved.campaignContext)}
- Naming Directive: ${resolved.namingDirective}`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "place", rng),
    resolved,
  };
}

function parseJson(text: string): Record<string, unknown> {
  return parseFencedJson<Record<string, unknown>>(text);
}

function stringField(data: Record<string, unknown>, key: string): string {
  return asString(data[key]);
}

function parseLocationVenueResponse(
  text: string,
  defaultTitle: string,
  defaultLabels: string[],
): PublicGeneratorOutput {
  const data = parseJson(text);
  return {
    type: "location",
    title: stringField(data, "title") || defaultTitle,
    summary: stringField(data, "summary"),
    content: stringField(data, "content"),
    lore: stringField(data, "lore"),
    labels: Array.isArray(data.labels)
      ? data.labels.filter(
          (label): label is string => typeof label === "string",
        )
      : defaultLabels,
    ...visualCuesField(data.visualCues),
    status: "active",
  };
}

export function parseSocialHubResponse(text: string): PublicGeneratorOutput {
  return parseLocationVenueResponse(text, "The Unnamed Venue", [
    "rpg-location",
    "social-hub-generator",
    "imported-draft",
  ]);
}

export function parseTavernResponse(text: string): PublicGeneratorOutput {
  return parseLocationVenueResponse(text, "The Unnamed Tavern", [
    "rpg-location",
    "tavern-generator",
    "imported-draft",
  ]);
}

/** Space-faring genres name a venue after its operator: "Wren's Dock". */
const SPACE_HUB_SUFFIXES = ["Bay", "Dock", "Zone", "Platform", "Hub"];
const HUB_NAME_SUFFIXES: Record<string, readonly string[]> = {
  Cyberpunk: ["Node", "Den", "Hub", "Spot", "Joint"],
  "Sci-Fi": SPACE_HUB_SUFFIXES,
  Lancer: SPACE_HUB_SUFFIXES,
  "Space Opera Resistance": SPACE_HUB_SUFFIXES,
  "Optimistic Exploration Sci-Fi": SPACE_HUB_SUFFIXES,
  "Space Western": SPACE_HUB_SUFFIXES,
};

function capitaliseFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** GM-notes section for the campaign context; empty when none is given. */
function hubCampaignSection(campaignContext?: string): string {
  const text = campaignContext?.trim() ?? "";
  return text ? `\n\n### Campaign Context\n${text}` : "";
}

export function generateSocialHubLocal(
  options: SocialHubGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const resolved = resolveSocialHub(options, rng);
  const trouble = resolved.trouble || pickFrom(socialHubConfig.troubles, rng);
  const [ownerName, patron1, patron2] = pickSocialHubNames(resolved.genre, rng);
  const details = buildSocialHubDetails({ ...resolved, trouble }, rng);
  const venueType = toProse(resolved.venueType);
  const atmosphere = toProse(resolved.atmosphere);
  const clientele = toProse(resolved.clientele);

  const venueName = HUB_NAME_SUFFIXES[resolved.genre]
    ? `${ownerName}'s ${pickFrom(HUB_NAME_SUFFIXES[resolved.genre], rng)}`
    : buildTavernName(rng);

  const summary = `${capitaliseFirst(withArticle(atmosphere))} ${venueType} serving ${clientele}.`;

  const hubPeopleVariants = [
    `The operator, ${ownerName}, runs a tight establishment. Regular faces include ${patron1}, a well-known local, and ${patron2}, who rarely speaks about where they sleep.`,
    `${ownerName} keeps the place running through a combination of competence and deliberate incuriosity. ${patron1} has been coming here long enough to be furniture. ${patron2} arrived recently and has already become someone people notice.`,
    `The regular crowd cycles around ${patron1}, who provides social continuity, and ${patron2}, whose presence here raises questions nobody has yet asked aloud. ${ownerName} manages both without appearing to manage either.`,
    `${ownerName} knows more about the regulars than they let on. ${patron1} is one of the faces who makes the place feel safe. ${patron2} is one of the faces that does not quite fit, and ${ownerName} has noticed.`,
    `Ask ${ownerName} about the regulars and you get polite generalities. Ask ${patron1} and you get opinions. Ask ${patron2} and they change the subject.`,
  ] as const;

  const hubTroubleClosers = [
    `The operator is aware of enough to be nervous, but not enough to act.`,
    `${ownerName} has chosen not to know more than necessary. That choice is becoming harder to maintain.`,
    `The operator has noticed the signs and filed them under things that resolve themselves. They are starting to reconsider that policy.`,
    `${ownerName} knows something is wrong. They do not know whether getting involved makes it better or makes them a target.`,
    `The place's reputation for discretion is part of what allowed this to take root. ${ownerName} understands that.`,
  ] as const;

  const hubHowToUseVariants = [
    `Use ${venueName} as a home base, an information hub, or a pressure point. The trouble beneath the surface gives any visit the potential to escalate.`,
    `${venueName} works best as a recurring location: somewhere the party keeps returning to, where the regulars remember them and the trouble keeps developing.`,
    `Let the party treat ${venueName} as safe ground early. The hidden trouble is what eventually makes that assumption cost them something.`,
    `Use ${venueName} to deliver information sideways: through regulars, overheard conversations, and things ${ownerName} says without quite saying.`,
    `${venueName} is most effective as a place where the party feels comfortable and the GM knows they should not be.`,
  ] as const;

  const content = `### The Place
${venueName} is ${withArticle(venueType)} catering to ${clientele}. The atmosphere is ${atmosphere}. ${details.roomNote}

### The People
${pickFrom(hubPeopleVariants, rng)}

### The Trouble
${trouble}. ${pickFrom(hubTroubleClosers, rng)}

### How to use it at the table
${pickFrom(hubHowToUseVariants, rng)}`;

  const lore = `### At a Glance
- **Theme / Genre**: ${resolved.genre}
- **Type**: ${resolved.venueType}
- **Atmosphere**: ${resolved.atmosphere}
- **Wealth Level**: ${resolved.wealthLevel}
- **Owner / Operator**: ${ownerName}, who is ${details.ownerNote}
- **Signature Drink or Service**: ${details.signature}
- **Hidden Problem**: ${trouble}
- **Immediate Hook**: ${details.hook}

### Notable Regulars
- **${patron1}**: ${details.patronNotes[0]}
- **${patron2}**: ${details.patronNotes[1]}

### Rumours
${details.rumours.map((rumour) => `- ${rumour}`).join("\n")}

### Entity Seeds
- **📍 ${venueName} (this venue)**: The main location of the venue.
- **👤 ${ownerName} (operator)**: The operator of the venue.
- **👤 ${patron1} (regular)**: A notable regular patron.
- ${details.troubleSeed}${hubCampaignSection(resolved.campaignContext)}`;

  return {
    type: "location",
    title: venueName,
    summary,
    content,
    lore,
    labels: ["rpg-location", "social-hub-generator", "imported-draft"],
    status: "active",
  };
}

/** Three different placeholder names, so the owner and patrons never share one. */
export function distinctNames(rng: Rng): [string, string, string] {
  const names: string[] = [];
  for (let tries = 0; names.length < 3 && tries < 50; tries++) {
    const name = generateName(rng);
    if (!names.includes(name)) names.push(name);
  }
  while (names.length < 3) {
    const base = names[0] ?? "Aeldar";
    let candidate = base;
    let suffix = 2;
    while (names.includes(candidate)) {
      candidate = `${base} ${suffix}`;
      suffix += 1;
    }
    names.push(candidate);
  }
  return [names[0], names[1], names[2]];
}

/** GM-notes section for the campaign context; empty when none is given. */
function tavernCampaignSection(campaignContext?: string): string {
  const text = campaignContext?.trim() ?? "";
  return text ? `\n\n### Campaign Context\n${text}` : "";
}

export function generateTavernLocal(
  options: TavernGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const resolved = resolveTavern(options, rng);
  const trouble = resolved.trouble || pickFrom(socialHubConfig.troubles, rng);
  const [ownerName, patron1, patron2] = distinctNames(rng);
  const tavernName = buildTavernName(rng);
  const details = buildTavernDetails({ ...resolved, trouble }, rng);
  // "Tavern / Inn" reads as "tavern and inn" in prose.
  const tavernType = resolved.tavernType.toLowerCase().replace(" / ", " and ");
  const settlement = resolved.settlementType.toLowerCase();
  const clientele = resolved.clientele.toLowerCase();
  const atmosphere = resolved.atmosphere.toLowerCase();

  const summary = `${capitalise(withArticle(atmosphere))} ${tavernType} serving ${clientele} in ${withArticle(settlement)}.`;

  const tavernPeopleVariants = [
    `The owner, ${ownerName}, runs a tight establishment. Regular patrons include ${patron1}, a well-known local face, and ${patron2}, who rarely speaks about where they sleep.`,
    `${ownerName} keeps order here through reputation as much as authority. ${patron1} has been a fixture long enough that their absence would be noticed. ${patron2} is newer and harder to read.`,
    `Ask ${ownerName} about anything delicate and you get polished deflection. The regulars, ${patron1} in particular, have sharper answers if approached correctly. ${patron2} is the one nobody has quite figured out yet.`,
    `${ownerName} manages the place and the people with equal competence. ${patron1} represents the reliable core of the regulars. ${patron2} is a recent addition who has already become a talking point.`,
    `The owner is ${ownerName}, who knows when to ask questions and when not to. ${patron1} has been here long enough to remember how things used to be. ${patron2} showed up three weeks ago and the other regulars have already started watching them.`,
  ] as const;

  const tavernTroubleClosers = [
    `The owner is aware of enough to be nervous, but not enough to act.`,
    `${ownerName} has made a deliberate choice not to look too closely. That calculation is starting to shift.`,
    `The owner has noticed something is wrong. The question is whether getting involved protects the establishment or endangers it.`,
    `${ownerName} knows the signs of trouble and has been reading them for a week. They have not decided what to do about it yet.`,
    `The trouble has been building long enough that ${ownerName} can no longer claim not to have seen it coming.`,
  ] as const;

  const tavernHowToUseVariants = [
    `Use ${tavernName} as a home base, a rumour hub, or a pressure point. The trouble beneath the surface gives any visit the potential to escalate.`,
    `${tavernName} works best as a recurring location where the party builds relationships and the hidden trouble slowly becomes their problem.`,
    `Let the party feel at home here before the trouble surfaces. The contrast between comfort and complication is the point.`,
    `Use the regulars to deliver information naturally: what ${patron1} says offhand and what ${patron2} avoids saying are both useful.`,
    `${tavernName} is the kind of place campaigns return to. Make it feel lived-in early, and the trouble will land harder when it arrives.`,
  ] as const;

  const content = `### The Place
${tavernName} is ${withArticle(tavernType)} in ${withArticle(settlement)}, catering to ${clientele}. The atmosphere is ${atmosphere}. ${details.roomNote}

### The People
${pickFrom(tavernPeopleVariants, rng)}

### The Trouble
${trouble}. ${pickFrom(tavernTroubleClosers, rng)}

### How to use it at the table
${pickFrom(tavernHowToUseVariants, rng)}`;

  const lore = `### At a Glance
- **Type**: ${resolved.tavernType}
- **Atmosphere**: ${resolved.atmosphere}
- **Owner**: ${ownerName}, who is ${details.ownerNote}
- **Signature Drink or Dish**: ${details.signature}
- **Hidden Problem**: ${trouble}
- **Immediate Hook**: ${details.hook}

### Notable Patrons
- **${patron1}**: ${details.patronNotes[0]}
- **${patron2}**: ${details.patronNotes[1]}

### Rumours
${details.rumours.map((rumour) => `- ${rumour}`).join("\n")}

### Entity Seeds
- **📍 ${tavernName} (this tavern)**: The main location of the tavern.
- **👤 ${ownerName} (owner)**: The owner of the tavern.
- **👤 ${patron1} (regular patron)**: A notable regular patron.
- ${details.troubleSeed}${tavernCampaignSection(resolved.campaignContext)}`;

  return {
    type: "location",
    title: tavernName,
    summary,
    content,
    lore,
    labels: ["rpg-location", "tavern-generator", "imported-draft"],
    status: "active",
  };
}
