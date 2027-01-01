import { EXEMPLARS } from "./campaign-generator-exemplars";
import { formatConceptBlock, rollConcept } from "./concept-dimensions";
import { defaultRng, type Rng } from "./random-utils";
import {
  type CampaignGeneratorDefinition,
  type ContextProvenanceEntry,
  type GeneratedDraft,
  type GeneratorId,
  type GeneratorOutput,
  type GeneratorRunRequest,
  type GeneratorVaultContext,
  type VaultContextEntityExcerpt,
  SUPPORTED_GENERATOR_IDS,
  UnsupportedGeneratorError,
} from "./campaign-generator-types";
import { buildTovPromptInstructions } from "./tov-mechanics-prompt";
import { mapTovMechanicsToStatSheet } from "@codex/stat-sheet-engine";
import {
  generateRandomTableLocal,
  parseRandomTableResponse,
} from "./public-random-table";
import { generateShipLocal } from "./public-ship";
import {
  buildLanguagePrompt,
  generateLanguageLocal,
  languageConfig,
} from "./public-language";
import { renderLanguageProfilePrompt } from "./language-profile";
import { generateNewsSheetLocal, newsSheetConfig } from "./public-news-sheet";
import { NEWS_SHEET_REPORTING_RULES } from "./news-sheet-reporting-rules";
import {
  buildDungeonPrompt,
  generateDungeonLocal,
  dungeonConfig,
  type DungeonGeneratorOptions,
} from "./public-dungeon";
import { themeIdToLabel } from "./public-faction-constants";
import {
  isTitleBanned,
  bannedNamesInstruction,
  findOverusedNamePatterns,
  overusedPatternsInstruction,
  nameExamplesInstruction,
  cultureNamingInstruction,
  type OverusedNamePatterns,
} from "./naming-policy";
import {
  buildAdventurePrompt,
  generateAdventureLocal,
  adventureConfig,
  type AdventureGeneratorOptions,
} from "./public-adventure";
import {
  buildEncounterPrompt,
  generateEncounterLocal,
  encounterConfig,
  type EncounterGeneratorOptions,
} from "./public-encounter";
import {
  buildPlotTwistPrompt,
  generatePlotTwistLocal,
  plotTwistConfig,
  type PlotTwistGeneratorOptions,
} from "./public-plot-twist";
import {
  buildQuestPrompt,
  generateQuestLocal,
  questGenreForTheme,
  questConfig,
  type QuestGeneratorOptions,
} from "./public-quest";
import {
  buildRumourPrompt,
  generateRumourLocal,
  rumourConfig,
  type RumourGeneratorOptions,
} from "./public-rumour";
import {
  buildPuzzlePrompt,
  DEFAULT_PUZZLE_SYSTEM,
  generatePuzzleLocal,
  puzzleConfig,
  type PuzzleGeneratorOptions,
} from "./public-puzzle";
import {
  buildMinorMagicItemPrompt,
  generateMinorMagicItemLocal,
  minorMagicItemConfig,
  type MinorMagicItemGeneratorOptions,
} from "./public-minor-magic-item";
import {
  buildArtifactPrompt,
  generateArtifactLocal,
  artifactConfig,
  type ArtifactGeneratorOptions,
} from "./public-artifact";
import {
  buildVillainPrompt,
  generateVillainLocal,
  villainConfig,
  type VillainGeneratorOptions,
} from "./public-villain";
import {
  buildWorldPrompt,
  generateWorldLocal,
  type WorldGeneratorOptions,
  worldConfig,
} from "./public-world";
import {
  buildStarSystemPrompt,
  generateStarSystemLocal,
  type StarSystemGeneratorOptions,
  starSystemConfig,
} from "./public-star-system";
import {
  buildConstellationPrompt,
  generateConstellationLocal,
  buildNightSkyPrompt,
  generateNightSkyLocal,
  type ConstellationGeneratorOptions,
  constellationConfig,
} from "./public-constellation";
import {
  alienRaceConfig,
  buildAlienRacePrompt,
  generateAlienRaceLocal,
  GROUNDED_MODE,
  type AlienRaceGeneratorOptions,
} from "./public-alien-race";
import { templateGuidanceBlock, templateGuidanceInstruction } from "schema";
import {
  buildFactionRosterPrompt,
  generateFactionRosterLocal,
  factionRosterConfig,
  type FactionRosterGeneratorOptions,
} from "./public-faction-roster";
import {
  buildSecretSocietyPrompt,
  generateSecretSocietyLocal,
  secretSocietyConfig,
  type SecretSocietyGeneratorOptions,
} from "./public-secret-society";
import {
  buildHeistPrompt,
  generateHeistLocal,
  heistConfig,
  type HeistGeneratorOptions,
} from "./public-heist";
import {
  buildHolidayPrompt,
  generateHolidayLocal,
  parseHolidayResponse,
  holidayConfig,
  type HolidayGeneratorOptions,
} from "./public-holiday";
import {
  buildCreaturePrompt,
  generateCreatureLocal,
  creatureConfig,
  type CreatureGeneratorOptions,
} from "./public-creature";
import {
  buildTomePrompt,
  generateTomeLocal,
  tomeConfig,
  type TomeGeneratorOptions,
} from "./public-tome";
import {
  buildPointCrawlPrompt,
  generatePointCrawlLocal,
  pointCrawlConfig,
  type PointCrawlGeneratorOptions,
} from "./public-point-crawl";
import { businessConfig, businessStageMessage } from "./public-business";
import {
  generateBusinessLocal,
  resolveBusinessOptions,
} from "./business-local";
import { businessGeneratorOutput } from "./business-output";
import { businessOptionsFromRequest } from "./campaign-business-generation";
import {
  buildMysteryPrompt,
  generateMysteryLocal,
  mysteryConfig,
  type MysteryGeneratorOptions,
} from "./public-mystery";
import {
  buildMagicSystemPrompt,
  generateMagicSystemLocal,
  MAGIC_SYSTEM_DEFAULTS,
  magicSystemConfig,
  type MagicSystemGeneratorOptions,
} from "./public-magic-system";
import {
  generateOneShotLocal,
  oneShotConfig,
  resolveOneShot,
} from "./public-one-shot";
import { corePrompt } from "./one-shot-stage-prompts";
import {
  buildOneShotStageVaultBlocks,
  oneShotOptionsFromRequest,
} from "./one-shot-stage-context";

import {
  GENERATOR_ENTITY_TYPE,
  FALLBACK_CATEGORY,
  resolveEntityType,
} from "./generator-entity-types";

// Re-export them so we don't break existing imports
export { GENERATOR_ENTITY_TYPE, FALLBACK_CATEGORY, resolveEntityType };

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function optionString(
  request: GeneratorRunRequest,
  key: string,
  fallback: string,
): string {
  const value = request.options[key];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function optionBoundedInteger(
  request: GeneratorRunRequest,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = Number(request.options[key]);
  return Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

function dungeonOptions(request: GeneratorRunRequest): DungeonGeneratorOptions {
  return {
    themeId: request.themeId || optionString(request, "themeId", "fantasy"),
    purpose: optionString(request, "purpose", ""),
    currentState: optionString(
      request,
      "currentState",
      optionString(request, "status", ""),
    ),
    scale: optionString(request, "scale", ""),
    instruction: request.instructions,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

/**
 * Map raw generator output into a transient draft, applying the resolved vault
 * category and preserving template/relationship context and unmatched details.
 */
function mapOutputToDraft(
  generatorId: GeneratorId,
): CampaignGeneratorDefinition["mapOutputToDraft"] {
  return (output, request) =>
    mapGeneratedOutputToDraft(generatorId, output, request);
}

function mapGeneratedOutputToDraft(
  generatorId: GeneratorId,
  output: GeneratorOutput,
  request: GeneratorRunRequest,
): GeneratedDraft {
  const context = request.vaultContext;
  const mechanics = output.mechanics;

  return {
    title: output.title,
    entityType: resolveEntityType(
      generatorId,
      context?.categoryLabels?.map((c) => c.id),
    ),
    summary: output.summary,
    lore: output.lore,
    content: output.content,
    labels: [...output.labels],
    sourceGeneratorId: generatorId,
    sourceEntityId: request.sourceEntityId,
    relationshipLabel: request.relationshipLabel,
    ...optionalOutputFields(output),
    ...optionalContextFields(context),
    contextProvenance: collectContextProvenance(context),
    mechanics,
    systemId: resolveMechanicsSystemId(output, request),
    statSheet: mechanics
      ? (mapTovMechanicsToStatSheet(mechanics) ?? undefined)
      : undefined,
  };
}

function optionalOutputFields(output: GeneratorOutput) {
  return {
    connections: copyIfPresent(output.connections),
    unmappedDetails: output.unmappedDetails,
    languageProfile: output.languageProfile,
    languageProfileVersion: output.languageProfileVersion,
    bodies: copyIfPresent(output.bodies),
    starType: output.starType,
    observances: copyIfPresent(output.observances),
    pattern: output.pattern,
    interpretations: copyIfPresent(output.interpretations),
    nightSky: output.nightSky,
    pointCrawl: output.pointCrawl,
    mysteryGraph: output.mysteryGraph,
    business: output.business,
    magicSystem: output.magicSystem,
    oneShot: output.oneShot,
    oneShotMeta: output.oneShotMeta,
  };
}

function optionalContextFields(context: GeneratorRunRequest["vaultContext"]) {
  const language = context?.selectedLanguage;
  return {
    templateOutline: context?.templateOutline,
    templateApplied: Boolean(
      context?.applyTemplate && context?.templateOutline,
    ),
    primaryLanguageId: language?.id,
    primaryLanguageTitle: language?.title,
    primaryLanguageVisibility: language?.visibility,
  };
}

function copyIfPresent<T>(values: T[] | undefined): T[] | undefined {
  return values ? [...values] : undefined;
}

function collectContextProvenance(
  context: GeneratorRunRequest["vaultContext"],
): ContextProvenanceEntry[] | undefined {
  if (!context) return undefined;
  const provenance: ContextProvenanceEntry[] = [];
  const seenIds = new Set<string>();
  const pushEntry = (entity: VaultContextEntityExcerpt) => {
    if (seenIds.has(entity.id)) return;
    seenIds.add(entity.id);
    provenance.push({
      id: entity.id,
      title: entity.title,
      ...(entity.visibility ? { visibility: entity.visibility } : {}),
    });
  };
  if (context.sourceEntity) pushEntry(context.sourceEntity);
  for (const neighbor of context.neighbors ?? []) pushEntry(neighbor);
  return provenance.length ? provenance : undefined;
}

function resolveMechanicsSystemId(
  output: GeneratorOutput,
  request: GeneratorRunRequest,
): string | undefined {
  const mechanics = output.mechanics;
  if (output.systemId) return output.systemId;
  if (mechanics && "systemId" in mechanics) return mechanics.systemId as string;
  const requestedSystem = request.options?.gameSystem;
  return requestedSystem && requestedSystem !== "system-neutral"
    ? (requestedSystem as string)
    : undefined;
}

// ---------------------------------------------------------------------------
// Shared prompt helpers
// ---------------------------------------------------------------------------

const SYSTEM_INSTRUCTION =
  "You are a master tabletop RPG game master and worldbuilder. Generate campaign content, grounded in the provided world context, that a GM can use directly at the table. " +
  "Quality bar: write concrete, sensory, specific detail; show through action and example rather than abstract description; give every entity at least one secret or complication and one actionable hook the players can pursue. " +
  'Avoid clichés ("ancient evil", "the chosen one", "a shadowy figure"), purple prose, filler adjectives, modern idioms, and restating the prompt back to the user. ' +
  "Keep the result internally consistent: names, facts, dates, motivations, and relationships must agree across every field and section, with no self-contradictions. " +
  "Return ONLY valid JSON (a single object) with no markdown code fences. In string values, escape newlines as \\n.";

const OUTPUT_SCHEMA = `{
  "title": "string — the entity's name",
  "summary": "string — one vivid sentence",
  "lore": "string — markdown using the requested section headings",
  "labels": ["string — short thematic tags"],
  "connections": [
    { "targetTitle": "string — EXACT title of an entity from the world context above", "relationship": "string — short label, e.g. ally, rival, member of, located in, caused by" }
  ]
}`;

/**
 * The world's theme as the model sees it. A theme name alone ("Galactic
 * Holocron") says little, and the model's default is high fantasy, so state the
 * genre and the theme's own description and tell it not to slip back.
 */
function themeLine(ctx: GeneratorVaultContext): string {
  const description = ctx.themeDescription ? ` — ${ctx.themeDescription}` : "";
  const genre = themeIdToLabel[ctx.themeId ?? ""];
  const line = `World Theme: ${ctx.themeName}${description}`;
  if (!genre || genre === "Classic Fantasy") return line;
  return `${line}\nGenre: ${genre}. Keep names, species, factions, technology and tone in this genre. Do not default to fantasy tropes (elves, dwarves, wizards, taverns) unless this vault's own entities already use them.`;
}

function vaultContextBlock(request: GeneratorRunRequest): string {
  if (request.interaction) return "";
  const ctx = request.vaultContext;
  if (!ctx) return "";
  const lines: string[] = [];
  if (ctx.themeName && ctx.themeId !== "workspace") {
    lines.push(themeLine(ctx));
  }
  if (ctx.currentDate) {
    lines.push(
      `Current campaign date: ${ctx.currentDate}. Place the content at this point in the timeline — no anachronisms and no references to events that have not yet happened.`,
    );
  }
  if (ctx.sourceEntity) {
    const src = ctx.sourceEntity;
    lines.push(
      `\nSource Entity (generate something related to this):\n- ${src.title} (${src.type}): ${src.contentExcerpt || ""}`,
    );
    if (src.loreExcerpt) {
      lines.push(`  Lore: ${src.loreExcerpt}`);
    }
  }
  if (ctx.neighbors.length) {
    lines.push("\nConnected Entities (world context):");
    for (const n of ctx.neighbors) {
      lines.push(
        `- ${n.title} (${n.type}): ${n.contentExcerpt || n.loreExcerpt || ""}`,
      );
    }
  }
  if (ctx.selectedLanguage) {
    const language = ctx.selectedLanguage;
    lines.push(`\nPrimary Language — ${language.title}:`);
    if (language.languageProfile) {
      lines.push(renderLanguageProfilePrompt(language.languageProfile));
    } else {
      lines.push(
        `Legacy readable notes: ${language.loreExcerpt || language.contentExcerpt || ""}`,
      );
    }
    lines.push(
      "Generated names and terminology must visibly follow the supplied rules and examples. Do not invent missing language rules.",
    );
  }
  return lines.join("\n");
}

/**
 * Positive world grounding: a sample of existing vault entities so the model
 * matches the established tone and stays consistent with the campaign. Distinct
 * from the source/neighbor context and the name ban list.
 */
function worldBlock(request: GeneratorRunRequest): string {
  if (request.interaction) return "";
  const ctx = request.vaultContext;
  if (!ctx?.worldSample?.length) return "";
  const lines = [
    "\nExisting entities in this world (match their tone and stay consistent — do not duplicate or contradict them):",
  ];
  for (const e of ctx.worldSample) {
    lines.push(
      `- ${e.title} (${e.type}): ${e.contentExcerpt || e.loreExcerpt || ""}`,
    );
  }
  return lines.join("\n");
}

const SYNTHETIC_RACE_PATTERN =
  /\b(robot|android|synthetic|construct|automaton|drone|ai|artificial intelligence|cyborg|machine)\b/i;

/**
 * When the NPC's preferred race/species reads as non-biological, the default
 * (and any supplied template's) lore categories still assume a biological
 * character — homeworld, birth, lineage. Redirect those categories to their
 * synthetic equivalents instead of leaving the model to either invent
 * biology for a machine or ignore the section.
 */
function syntheticAdaptationNote(request: GeneratorRunRequest): string {
  const race = request.options?.race ?? request.options?.species;
  if (typeof race !== "string" || !SYNTHETIC_RACE_PATTERN.test(race)) {
    return "";
  }
  return `\nThis character is a synthetic/mechanical being (${race}), not a biological one. Wherever a lore section — template-supplied or built-in — would normally call for biological detail (homeworld, birth, family lineage, physiology), reinterpret it in synthetic terms instead: manufacturer/place of manufacture, chassis or frame model, firmware/software version and revision history, installed modules or peripherals, and service/maintenance history. Keep each section's original heading; only its content should be adapted.`;
}

function optionsBlock(request: GeneratorRunRequest): string {
  const entries = Object.entries(request.options).filter(([, v]) => v !== "");
  if (!entries.length) return "";
  return (
    "\nPreferences:\n" + entries.map(([k, v]) => `- ${k}: ${v}`).join("\n")
  );
}

function instructionsBlock(request: GeneratorRunRequest): string {
  const inst = request.instructions?.trim();
  if (!inst) return "";
  const src = request.vaultContext?.sourceEntity;
  const relationalNote = src
    ? ` When this instruction describes a relationship in general terms without naming who it is with (e.g. "its master", "its creator", "its rival", "its owner", "its enemy"), that relationship is with the Source Entity below, "${src.title}", unless a different, explicitly named entity is clearly intended instead.`
    : "";
  return `\n[HIGHEST PRIORITY — User instructions, override defaults]\n${inst}\nThe entity you generate MUST directly depict what this instruction describes. Use the world context below only as supporting background — never substitute a different, better-documented event or subject for the one requested.${relationalNote}\n`;
}

/**
 * Pattern and style-example guidance for a fresh generation. Refinement turns
 * keep the name the user already accepted, and a selected Primary Language owns
 * the names' shared sound, so neither gets guidance that pulls the other way.
 */
function overusedPatternsFor(
  ctx: GeneratorRunRequest["vaultContext"],
): OverusedNamePatterns {
  return (
    ctx?.overusedNamePatterns ??
    findOverusedNamePatterns(ctx?.existingTitles ?? [])
  );
}

function freshNamingGuidance(request: GeneratorRunRequest): {
  patterns: string;
  examples: string;
} {
  const ctx = request.vaultContext;
  if (request.interaction || ctx?.selectedLanguage) {
    return { patterns: "", examples: "" };
  }
  return {
    patterns: overusedPatternsInstruction(overusedPatternsFor(ctx)),
    examples: nameExamplesInstruction(ctx?.nameExamples ?? []),
  };
}

function bannedNamesBlock(request: GeneratorRunRequest): string {
  if (request.interaction) return "";
  const ctx = request.vaultContext;
  const all = [...(ctx?.bannedNames ?? []), ...(ctx?.existingTitles ?? [])];
  return [bannedNamesInstruction(all), freshNamingGuidance(request).patterns]
    .filter(Boolean)
    .map((t) => `\n${t}`)
    .join("");
}

// Re-exported for existing callers/tests that import isTitleBanned from this
// module — the implementation now lives in naming-policy.ts (see its header
// for why), shared with Oracle chat's /create command.
export { isTitleBanned };

/**
 * Instruct the model to keep the generated name culturally consistent with the
 * world — deriving its linguistic style from the example entities and source
 * context (e.g. Magyar-flavoured names for a Magyar-inspired culture) rather
 * than defaulting to generic, culture-neutral fantasy names.
 */
/** The pre-pass name, offered as the entity's name unless it clearly clashes with the concept. */
function nameSuggestionBlock(request: GeneratorRunRequest): string {
  const name = request.nameSuggestion;
  if (!name || request.interaction) return "";
  return `Use "${name}" as this entity's name (from this world's naming style). Change it only if it clearly clashes with the concept you write.`;
}

/** The vault's own recorded naming conventions for the entity's culture. Authoritative over a model's defaults. */
function cultureNamingBlock(request: GeneratorRunRequest): string {
  const ctx = request.vaultContext;
  if (request.interaction || ctx?.selectedLanguage) return "";
  return cultureNamingInstruction(ctx?.cultureNaming);
}

function namingBlock(request: GeneratorRunRequest): string {
  const ctx = request.vaultContext;
  const hasExamples =
    !!ctx?.sourceEntity || !!ctx?.neighbors.length || !!ctx?.worldSample.length;
  let basis = hasExamples
    ? "Infer the naming style from the example entities and source context above"
    : "Use a consistent naming style appropriate to the world theme";
  if (ctx?.selectedLanguage) {
    basis +=
      " and treat the explicitly selected Primary Language as authoritative for names and terminology";
  }
  return [
    `\nName the entity to match the established naming conventions and cultural/linguistic flavour of this world. ${basis}; do not default to generic, culture-neutral fantasy names.`,
    cultureNamingBlock(request),
    nameSuggestionBlock(request),
    freshNamingGuidance(request).examples,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * When a template outline is supplied, instruct the model to shape the "lore"
 * field to match it — mirroring the markdown template a manually-created entity
 * of this type would receive.
 */
function templateBlock(request: GeneratorRunRequest): string {
  if (request.interaction) return "";
  const ctx = request.vaultContext;
  if (!ctx?.applyTemplate || !ctx.templateOutline) return "";
  return `\nStructure the "lore" field using the template guidance below. ${templateGuidanceInstruction("lore")}\n${templateGuidanceBlock(ctx.templateOutline)}\n`;
}

/**
 * Require the model to weave the new entity into the world, and to fill the
 * "connections" array only with entities that actually appear in the context.
 * When a Source Entity is present (the "generate related entity" flow), the
 * relationship to it is mandatory, not merely encouraged — this is what makes
 * the new entity actually related to the thing the user asked to relate it
 * to, rather than a generic addition that happens to share a world.
 */
function groundingNote(request: GeneratorRunRequest): string {
  const ctx = request.vaultContext;
  const src = ctx?.sourceEntity;
  const hasWorld =
    !!src || !!ctx?.neighbors.length || !!ctx?.worldSample.length;
  if (!hasWorld) {
    return `\nThis world has no existing entities yet — leave "connections" as an empty array.`;
  }
  if (src) {
    return `\nGround the entity in the world, with a mandatory, concrete relationship to the Source Entity: mention "${src.title}" by its exact name at least once in "lore" (not just an oblique reference), and include an entry in "connections" with "targetTitle": "${src.title}" whose "relationship" names the specific relationship (e.g. "subordinate of", "created by", "rival of") — never omit this connection. Explain the concrete mechanism of that relationship (technical, social, legal, or otherwise) rather than merely asserting it exists. The new entity must still be clearly distinct from "${src.title}": its own function, personality, agenda, and complication — not a renamed copy or reskin of it. You may reference other entities from the context above too; in "connections", reference only entities that appear in the context above, using their exact titles (never invent a target).`;
  }
  return `\nGround the entity in the world: weave in at least one entity named in the context above, reusing its exact name and the world's established terminology. In "connections", reference only entities that appear in the context above, using their exact titles; omit anything uncertain (an empty array is fine — never invent a target).`;
}

/**
 * Lore guidance that defers to the resolved template when one is present (so the
 * model follows the template's sections rather than a competing generic
 * checklist), and otherwise supplies a per-generator checklist.
 */
function loreGuidance(request: GeneratorRunRequest, builtin: string): string {
  const ctx = request.vaultContext;
  if (ctx?.applyTemplate && ctx.templateOutline) {
    return `Fill every section of the template above with specific, evocative content; keep its exact markdown headings.`;
  }
  return `The "lore" field should include: ${builtin}. Use clear markdown headings.`;
}

/**
 * Compact, illustrative few-shot examples — one per generator — that set the
 * depth, tone, and JSON shape. Newlines inside "lore" are escaped so the model
 * is reinforced to emit valid JSON.
 */

/**
 * The stock exemplars above each hard-code their own "lore" markdown
 * headings, which actively conflict with a supplied template outline's
 * headings (e.g. the NPC exemplar's "## Who She Is" / "## Secret" / "## Hook"
 * next to a template demanding "## Background & Origin" / "## Augmentations
 * & Tech" / etc.) — a real cause of models blending or picking the wrong
 * heading set. When a template is active, show only the JSON shape (title/
 * summary/labels/connections), deferring "lore" entirely to the template
 * instruction so there is exactly one authoritative heading set in the
 * prompt, not two competing ones.
 */
function exemplarBlock(request: GeneratorRunRequest, id: GeneratorId): string {
  const ctx = request.vaultContext;
  if (ctx?.applyTemplate && ctx.templateOutline) {
    return `\nExample shape (illustrative only, for "title"/"summary"/"labels"/"connections" — do NOT reuse these names or details; "lore" must follow the template above, not any headings shown here):\n{"title":"...","summary":"...","lore":"(use the template's exact headings above)","labels":["...","..."],"connections":[{"targetTitle":"...","relationship":"..."}]}\n`;
  }
  return `\nExample (illustrative only — match the world context above and do NOT reuse these names or details):\n${EXEMPLARS[id]}\n`;
}

export { SYSTEM_INSTRUCTION };

// ---------------------------------------------------------------------------
// Generator-specific prompt builders
// ---------------------------------------------------------------------------

/**
 * Scenario generators whose context carries a rolled concept. The mystery adds
 * its own in `mystery-staged.ts` and `public-mystery.ts`, so it is left out.
 * Generators that make a thing or a person (NPC, item, creature) are left out
 * too: the dimensions describe a situation, so they would not fit.
 */
const CONCEPT_GENERATORS = new Set<GeneratorId>([
  "adventure",
  "heist",
  "tome",
  "quest",
  "plot-twist",
  "event",
  "encounter",
  "secret-society",
  "faction",
  "puzzle",
  "rumour",
  "news-sheet",
]);

/**
 * Generators that write several separate items. One concept for the whole run
 * would make every item about the same thing, so the model is asked to spread it.
 */
const MULTI_ITEM_GENERATORS = new Set<GeneratorId>(["rumour", "news-sheet"]);
const SPREAD_NOTE =
  "This output has several separate items. Spread these choices across them instead of building every item around all of them.";

/** One concept per request, so every part of a run sees the same choices. */
const conceptByRequest = new WeakMap<GeneratorRunRequest, string>();

/** The genre and tone a request asks for, or empty when none is set. */
function conceptInputs(request: GeneratorRunRequest): {
  genre: string;
  tone: string;
} {
  return {
    genre: String(
      request.options?.genre ??
        request.vaultContext?.themeName ??
        themeIdToLabel[request.themeId ?? ""] ??
        "",
    ),
    tone: String(request.options?.tone ?? ""),
  };
}

function rollConceptBlock(request: GeneratorRunRequest, rng: Rng): string {
  const { genre, tone } = conceptInputs(request);
  const block = formatConceptBlock(rollConcept(genre, tone, rng));
  if (!block) return "";
  const spread = MULTI_ITEM_GENERATORS.has(request.generatorId)
    ? `\n${SPREAD_NOTE}`
    : "";
  return `\n${block}${spread}\n`;
}

function conceptBlock(request: GeneratorRunRequest, rng: Rng): string {
  if (request.interaction || !CONCEPT_GENERATORS.has(request.generatorId)) {
    return "";
  }
  let block = conceptByRequest.get(request);
  if (block === undefined) {
    block = rollConceptBlock(request, rng);
    conceptByRequest.set(request, block);
  }
  return block;
}

/** Shared prompt context chain (everything before the task instruction). */
export function contextChain(
  request: GeneratorRunRequest,
  rng: Rng = defaultRng,
): string {
  // Preferences (the form's explicit dropdown selections, e.g. race/role) are
  // direct user choices like the free-text instructions above them — surface
  // them right after, ahead of the generic world context, rather than buried
  // several paragraphs down where a model can lose track of them.
  return `${instructionsBlock(request)}${optionsBlock(request)}${conceptBlock(request, rng)}${vaultContextBlock(request)}${worldBlock(request)}${bannedNamesBlock(request)}${namingBlock(request)}${templateBlock(request)}`;
}

function effectiveNpcRequest(
  request: GeneratorRunRequest,
): GeneratorRunRequest {
  const themeId = request.themeId || "workspace";
  if (request.generatorId !== "npc" || !isHumanOnlyNpcThemeId(themeId)) {
    return request;
  }
  const rest = Object.fromEntries(
    Object.entries(request.options ?? {}).filter(
      ([k]) => k !== "race" && k !== "species",
    ),
  );
  return { ...request, options: rest };
}

function npcPrompt(request: GeneratorRunRequest): string {
  const effective = effectiveNpcRequest(request);
  const gameSystem = effective.options?.gameSystem;
  let tovInstructions = "";
  if (gameSystem === "tales-of-the-valiant") {
    const detail =
      effective.options?.npcDetail === "leveled" ? "npc-leveled" : "npc-quick";
    tovInstructions = `\n\n${buildTovPromptInstructions(detail)}`;
  }

  return `${contextChain(effective)}

Generate a campaign NPC. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(effective, "npc")}${groundingNote(effective)}
${syntheticAdaptationNote(effective)}
${loreGuidance(effective, "who they are, what they want, a secret, and a first-scene hook")}${tovInstructions}`;
}

function factionPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate a campaign faction, guild, or organisation. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "faction")}${groundingNote(request)}
${loreGuidance(request, "what they control, what they want, internal conflict, and an adventure hook")}`;
}

function settlementPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate a campaign settlement or location. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "settlement")}${groundingNote(request)}
${loreGuidance(request, "points of interest, power structure, notable rumours, and a hook for the players")}`;
}

function magicItemPrompt(request: GeneratorRunRequest): string {
  const gameSystem = request.options?.gameSystem;
  let tovInstructions = "";
  if (gameSystem === "tales-of-the-valiant") {
    tovInstructions = `\n\n${buildTovPromptInstructions("magic-item")}`;
  }

  return `${contextChain(request)}

Generate a campaign magic item or artefact. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "magic-item")}${groundingNote(request)}
${loreGuidance(request, "item history, its power/effect, a side effect or curse, and how it might enter play")}${tovInstructions}`;
}

function eventPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate a campaign event — a historical or unfolding occurrence in the world. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "event")}${groundingNote(request)}
Place it correctly within the world's timeline (consistent with any campaign date and existing events).
${loreGuidance(request, "what happened, its causes, who and what was involved, its consequences, and a hook for the players")}`;
}

function shipPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate a campaign ship — a traversable vehicle that functions as location, faction asset, and adventure seed. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "ship")}${groundingNote(request)}
${loreGuidance(request, "the ship's role and condition, its owner and current mission, its dominant complication, its secret, its key zones, and at least two adventure hooks")}`;
}

function newsSheetPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate an in-world news sheet — a printable player handout of in-world headlines, short articles, rumours, classifieds, notices, and adverts, written in an in-world editorial voice and grounded in the world context. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "news-sheet")}${groundingNote(request)}
The "title" is the publication name plus issue number or in-world date. Everything before the GM Notes section must be player-safe: report events the way the publication's owner and censor would allow, not the way they actually happened.
${NEWS_SHEET_REPORTING_RULES}
${loreGuidance(request, "a masthead line with publication name, tagline, and issue metadata; a lead story under a specific headline (4-7 sentences in 2-4 short paragraphs); 2-4 short secondary articles; a 'Notices & Classifieds' bullet list; a 'Word on the Street' rumour list; one advert or piece of propaganda; and a final '## GM Notes' section with the truth behind the stories and 1-4 adventure hooks")}`;
}

function languagePrompt(request: GeneratorRunRequest): string {
  const result = buildLanguagePrompt({
    genre: optionString(request, "genre", "Classic Fantasy"),
    tone: optionString(request, "tone", "Lyrical & Vowel-rich"),
    role: optionString(request, "role", "Common Speech"),
    structure: optionString(request, "structure", "Compound Words"),
    context:
      instructionsBlock(request) +
      "\n" +
      vaultContextBlock(request) +
      "\n" +
      optionsBlock(request),
    bannedNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  });
  return result.userMessage;
}

function randomTablePrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

Generate a campaign random table — a numbered list of thematic encounters, occurrences, or findings. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "random-table")}${groundingNote(request)}
${syntheticAdaptationNote(request)}
${loreGuidance(request, "a numbered list of distinct thematic entries with details and hooks")}`;
}

// ---------------------------------------------------------------------------
// Local table-based generators
// ---------------------------------------------------------------------------

/**
 * Race ("ancestry") and role choices for the NPC generator, reusing the
 * same genre-keyed tables the public RPG NPC generator already offers
 * (`npcThemeConfig`) so the two tools agree — a Western game shouldn't
 * offer "Elf" here any more than it does there.
 */
import {
  isHumanOnlyNpcThemeId,
  npcRacesForTheme,
  npcBackgroundsForTheme,
  npcRolesForTheme,
  adventureArchetypesForTheme,
  adventureTonesForTheme,
  NPC_RACES,
  NPC_BACKGROUNDS,
  NPC_ROLES,
  NPC_TRAITS,
  factionTypesForTheme,
  FACTION_TYPES,
  FACTION_GOALS,
  settlementTypesForTheme,
  SETTLEMENT_TYPES,
  SETTLEMENT_FEATURES,
  ITEM_RARITIES,
  ITEM_KINDS,
  ITEM_EFFECTS,
  EVENT_TYPES,
  EVENT_OUTCOMES,
  COUNCIL_VOTE_BODY_TYPES,
  COUNCIL_VOTE_SIZES,
  COUNCIL_VOTE_RULES,
  COUNCIL_VOTE_SCOPES,
  COUNCIL_VOTE_TONES,
  COUNCIL_VOTE_ANTAGONIST_INFLUENCE,
  COUNCIL_VOTE_ARCHETYPES,
  COUNCIL_VOTE_STANCES,
} from "./campaign-generator-local-constants";

export {
  isHumanOnlyNpcThemeId,
  npcRacesForTheme,
  npcBackgroundsForTheme,
  npcRolesForTheme,
  adventureArchetypesForTheme,
  adventureTonesForTheme,
  factionTypesForTheme,
  settlementTypesForTheme,
};

function generateName(): string {
  const prefixes = [
    "Ael",
    "Bran",
    "Cael",
    "Dax",
    "Kael",
    "Morg",
    "Thor",
    "Vael",
  ];
  const suffixes = ["dar", "wen", "ric", "mar", "thas", "gar", "rin", "on"];
  return `${pick(prefixes)}${pick(suffixes)}`;
}

function generateNpc(request: GeneratorRunRequest): GeneratorOutput {
  const name = generateName();
  const themeId = request.themeId || "workspace";
  const isHumanOnly = isHumanOnlyNpcThemeId(themeId);
  const race = isHumanOnly
    ? undefined
    : optionString(request, "race", pick(npcRacesForTheme(themeId)));
  const background = optionString(
    request,
    "background",
    pick(npcBackgroundsForTheme(themeId)),
  );
  const role = optionString(request, "role", pick(npcRolesForTheme(themeId)));
  const trait = pick(NPC_TRAITS);
  if (isHumanOnly) {
    return {
      title: name,
      summary: `${name}, a ${role.toLowerCase()} with a ${background.toLowerCase()} background.`,
      lore: `${name} is a ${role} with a ${background} background who ${trait}.`,
      labels: [role, background],
    };
  }
  return {
    title: name,
    summary: `${name}, a ${race!.toLowerCase()} ${role.toLowerCase()} with a ${background.toLowerCase()} background.`,
    lore: `${name} is a ${race} ${role} with a ${background} background who ${trait}.`,
    labels: [race!, role, background],
  };
}

function generateFaction(request: GeneratorRunRequest): GeneratorOutput {
  const themeId = request.themeId || "workspace";
  const type = optionString(
    request,
    "type",
    pick(factionTypesForTheme(themeId)),
  );
  const name = `The ${generateName()} ${type}`;
  const goal = pick(FACTION_GOALS);
  return {
    title: name,
    summary: `${name}, a ${type.toLowerCase()} seeking to ${goal}.`,
    lore: `${name} is a ${type.toLowerCase()} whose chief aim is to ${goal}.`,
    labels: [type],
  };
}

function generateSettlement(request: GeneratorRunRequest): GeneratorOutput {
  const themeId = request.themeId || "workspace";
  const type = optionString(
    request,
    "type",
    pick(settlementTypesForTheme(themeId)),
  );
  const name = generateName();
  const feature = pick(SETTLEMENT_FEATURES);
  return {
    title: name,
    summary: `${name}, a ${type.toLowerCase()} known for ${feature}.`,
    lore: `${name} is a ${type.toLowerCase()}. Its most notable feature is ${feature}.`,
    labels: [type],
  };
}

function generateMagicItem(request: GeneratorRunRequest): GeneratorOutput {
  const rarity = optionString(request, "rarity", pick(ITEM_RARITIES));
  const kind = optionString(request, "kind", pick(ITEM_KINDS));
  const name = `${kind} of ${generateName()}`;
  const effect = pick(ITEM_EFFECTS);
  return {
    title: name,
    summary: `${name}, a ${rarity.toLowerCase()} ${kind.toLowerCase()} that ${effect}.`,
    lore: `${name} is a ${rarity} ${kind.toLowerCase()}. It ${effect}.`,
    labels: [rarity, kind],
  };
}

function generateEvent(request: GeneratorRunRequest): GeneratorOutput {
  const type = optionString(request, "type", pick(EVENT_TYPES));
  const name = `The ${type} of ${generateName()}`;
  const outcome = pick(EVENT_OUTCOMES);
  return {
    title: name,
    summary: `${name}, a ${type.toLowerCase()} that ${outcome}.`,
    lore: `${name} was a ${type.toLowerCase()} that ${outcome}.`,
    labels: [type],
  };
}

function generateShip(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateShipLocal({
    genre: optionString(request, "genre", "Sci-Fi"),
    role: optionString(request, "role", ""),
    scale: optionString(request, "scale", ""),
    condition: optionString(request, "condition", ""),
    tone: optionString(request, "tone", ""),
  });
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function generateNewsSheet(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateNewsSheetLocal({
    genre: optionString(request, "genre", "Fantasy"),
    tone: optionString(request, "tone", ""),
    bias: optionString(request, "bias", ""),
    hookDensity: optionString(request, "hookDensity", ""),
    placeName: optionString(request, "placeName", ""),
    headlineEvent: optionString(request, "headlineEvent", ""),
  });
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function generateLanguage(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateLanguageLocal({
    genre: optionString(request, "genre", "Classic Fantasy"),
    tone: optionString(request, "tone", "Lyrical & Vowel-rich"),
    role: optionString(request, "role", "Common Speech"),
    structure: optionString(request, "structure", "Compound Words"),
    context: optionString(request, "context", ""),
  });
  return {
    title: result.title,
    summary: result.summary || "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
    languageProfile: result.languageProfile,
    languageProfileVersion: result.languageProfileVersion,
  };
}

function generateDungeon(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateDungeonLocal(dungeonOptions(request));
  return {
    title: result.title,
    summary: result.summary || "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

export function buildCampaignDungeonPrompt(request: GeneratorRunRequest) {
  const options = dungeonOptions(request);
  const prompt = buildDungeonPrompt(options);
  const contextPrefix = contextChain(request);
  return {
    ...prompt,
    options,
    /** The vault/naming/instructions chain, for staged stages to carry too. */
    contextPrefix,
    userMessage: `${contextPrefix}

${prompt.userMessage}`,
  };
}

function dungeonPrompt(request: GeneratorRunRequest): string {
  return buildCampaignDungeonPrompt(request).userMessage;
}

// ---------------------------------------------------------------------------
// Adventure generator helpers
// ---------------------------------------------------------------------------

function adventureOptions(
  request: GeneratorRunRequest,
): AdventureGeneratorOptions {
  return {
    themeId: request.themeId || optionString(request, "themeId", "fantasy"),
    archetype: optionString(request, "archetype", ""),
    scale: optionString(request, "scale", ""),
    tone: optionString(request, "tone", ""),
    seed: optionString(request, "seed", ""),
    instruction: request.instructions,
    angles: request.adventureAngles,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateAdventure(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateAdventureLocal(adventureOptions(request));
  return {
    title: result.title,
    summary: result.summary || "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

export function buildCampaignAdventurePrompt(request: GeneratorRunRequest) {
  const options = adventureOptions(request);
  const prompt = buildAdventurePrompt(options);
  const contextPrefix = contextChain(request);
  return {
    ...prompt,
    options,
    /** The vault/naming/instructions chain, for staged stages to carry too. */
    contextPrefix,
    userMessage: `${contextPrefix}

${prompt.userMessage}`,
  };
}

function adventurePrompt(request: GeneratorRunRequest): string {
  return buildCampaignAdventurePrompt(request).userMessage;
}

// ---------------------------------------------------------------------------
// Encounter generator helpers
// ---------------------------------------------------------------------------

function encounterOptions(
  request: GeneratorRunRequest,
): EncounterGeneratorOptions {
  return {
    genre: themeIdToLabel[request.themeId || "fantasy"] || "Classic Fantasy",
    encounterType: optionString(request, "encounterType", ""),
    environment: optionString(request, "environment", ""),
    threat: optionString(request, "threat", ""),
    tone: optionString(request, "tone", ""),
    context: optionString(request, "context", ""),
    gameSystem: optionString(request, "gameSystem", "system-neutral"),
    partySize: optionBoundedInteger(request, "partySize", 4, 1, 8),
    partyLevel: optionBoundedInteger(request, "partyLevel", 3, 1, 20),
  };
}

function generateEncounter(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateEncounterLocal(encounterOptions(request));
  return {
    title: result.title,
    summary: result.summary || "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

export function buildCampaignEncounterPrompt(request: GeneratorRunRequest) {
  const options = encounterOptions(request);
  const prompt = buildEncounterPrompt(options);
  return {
    ...prompt,
    options,
    userMessage: `${contextChain(request)}

${prompt.userMessage}`,
  };
}

function encounterPrompt(request: GeneratorRunRequest): string {
  return buildCampaignEncounterPrompt(request).userMessage;
}

// Holiday shares its prompt and local fallback with the public generator; this
// adapter adds only the campaign theme and bounded vault context.
function holidayOptions(request: GeneratorRunRequest): HolidayGeneratorOptions {
  const ctx = request.vaultContext;
  return {
    genre:
      ctx?.themeName ?? themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    scope: optionString(request, "scope", "A culture"),
    culture: optionString(request, "culture", ""),
    climate: optionString(request, "climate", ""),
    religion: optionString(request, "religion", ""),
    history: optionString(request, "history", ""),
    importantPeople: optionString(request, "importantPeople", ""),
    importantEvents: optionString(request, "importantEvents", ""),
    tone: optionString(request, "tone", "Mixed"),
    setSize: optionString(request, "setSize", "A calendar of 6 observances"),
    includeControversial: request.options.includeControversial === true,
    avoidNames: [...(ctx?.bannedNames ?? []), ...(ctx?.existingTitles ?? [])],
  };
}

function generateHoliday(
  request: GeneratorRunRequest,
  rawText?: string,
): GeneratorOutput {
  const options = holidayOptions(request);
  const result = rawText
    ? parseHolidayResponse(rawText, buildHolidayPrompt(options).resolved)
    : generateHolidayLocal(options);
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
    observances: result.observances,
  };
}

function holidayPrompt(request: GeneratorRunRequest): string {
  const prompt = buildHolidayPrompt(holidayOptions(request));
  const context = contextChain(request);
  return `${context}\n\n${prompt.userMessage}`;
}

// Heist reuses the public generator's prompt and local fallback wholesale
// (the encounter/adventure pattern), so its score, security rings, alarm track,
// complications, compromised getaway, and flashbacks stay defined once for
// both surfaces. Only the vault-grounding context chain is added here.
function heistOptions(request: GeneratorRunRequest): HeistGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    ),
    heistType: optionString(request, "heistType", ""),
    targetScale: optionString(request, "targetScale", ""),
    targetType: optionString(request, "targetType", ""),
    prize: optionString(request, "prize", ""),
    campaignContext: request.instructions?.trim() || undefined,
  };
}

function generateHeist(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateHeistLocal(heistOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

export function buildCampaignHeistPrompt(request: GeneratorRunRequest) {
  const options = heistOptions(request);
  const prompt = buildHeistPrompt(options);
  const context = contextChain(request);
  return {
    ...prompt,
    options,
    contextPrefix: context,
    userMessage: `${context}\n\n${prompt.userMessage}`,
    // contextChain already includes the request instructions. Repeat the same
    // bounded grounding for the independent reviewer without duplicating it.
    reviewContext: context,
  };
}

function heistPrompt(request: GeneratorRunRequest): string {
  return buildCampaignHeistPrompt(request).userMessage;
}

function tomeOptions(request: GeneratorRunRequest): TomeGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Cosmic Horror",
    ),
    tomeType: optionString(request, "tomeType", ""),
    format: optionString(request, "format", ""),
    rarity: optionString(request, "rarity", ""),
    custodian: optionString(request, "custodian", ""),
    primaryHazard: optionString(request, "primaryHazard", ""),
    language: optionString(request, "language", ""),
    concept: request.instructions?.trim() || undefined,
    campaignContext: contextChain(request),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateTome(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateTomeLocal(tomeOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
    connections: result.connections,
  };
}

export function buildCampaignTomePrompt(request: GeneratorRunRequest) {
  const options = tomeOptions(request);
  const prompt = buildTomePrompt(options);
  const context = contextChain(request);
  return {
    ...prompt,
    options,
    contextPrefix: context,
    userMessage: `${context}\n\n${prompt.userMessage}`,
    reviewContext: context,
  };
}

function tomePrompt(request: GeneratorRunRequest): string {
  return buildCampaignTomePrompt(request).userMessage;
}

function questOptions(request: GeneratorRunRequest): QuestGeneratorOptions {
  return {
    genre: questGenreForTheme(
      optionString(
        request,
        "genre",
        themeIdToLabel[request.themeId] ?? "Classic Fantasy",
      ),
    ),
    tone: optionString(request, "tone", ""),
    scope: optionString(request, "scope", ""),
    locationType: optionString(request, "locationType", ""),
    threat: optionString(request, "threat", ""),
    twist: optionString(request, "twist", ""),
    reward: optionString(request, "reward", ""),
    campaignContext: request.instructions?.trim() || undefined,
  };
}

function generateQuest(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateQuestLocal(questOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function questPrompt(request: GeneratorRunRequest): string {
  const prompt = buildQuestPrompt(questOptions(request), contextChain(request));
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}`;
}

function rumourOptions(request: GeneratorRunRequest): RumourGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    ),
    tone: optionString(request, "tone", ""),
    dangerLevel: optionString(request, "dangerLevel", ""),
    subjectFocus: optionString(request, "subjectFocus", ""),
    locationContext: optionString(request, "locationContext", ""),
    campaignContext: request.instructions?.trim() || undefined,
  };
}

function generateRumour(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateRumourLocal(rumourOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

/**
 * Hard grounding rule for rumours: leads must come from the vault, not from a
 * generic settlement. Sent even in interaction mode, where the lore itself
 * travels separately, so the rule never depends on the soft world block.
 */
export function rumourGroundingRule(request: GeneratorRunRequest): string {
  const ctx = request.vaultContext;
  if (!ctx) return "";
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const record of [
    ctx.sourceEntity,
    ...ctx.neighbors,
    ...ctx.worldSample,
  ]) {
    if (!record || seen.has(record.id)) continue;
    seen.add(record.id);
    lines.push(`- ${record.title} (${record.type})`);
  }
  if (!lines.length) return "";
  return `\n[WORLD GROUNDING — overrides the scenario concept above]\nThese places, people and factions already exist in this world:\n${lines.join("\n")}\nAt least ${Math.min(4, lines.length)} of the six rumours must have a Lead that is one of these named entities, using the exact name, and no single entity may be the Lead of more than two rumours. The others may introduce new named leads, but each must connect to something listed above. Set every rumour in this world; do not invent a generic settlement.\n`;
}

function rumourPrompt(request: GeneratorRunRequest): string {
  const prompt = buildRumourPrompt(
    rumourOptions(request),
    `${contextChain(request)}${rumourGroundingRule(request)}`,
  );
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}`;
}

function puzzleOptions(request: GeneratorRunRequest): PuzzleGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? puzzleConfig.genres[0],
    ),
    purpose: optionString(request, "purpose", ""),
    complexity: optionString(request, "complexity", ""),
    style: optionString(request, "style", ""),
    partyLevel: optionString(request, "partyLevel", ""),
    playerCount: optionString(request, "playerCount", ""),
    capabilities: optionString(request, "capabilities", ""),
    participationStyle: optionString(request, "participationStyle", ""),
    failurePressure: optionString(request, "failurePressure", ""),
    system: optionString(request, "system", ""),
    downstreamConsequence: optionString(request, "downstreamConsequence", ""),
    campaignContext: request.instructions?.trim() || undefined,
  };
}

function generatePuzzle(request: GeneratorRunRequest): GeneratorOutput {
  const result = generatePuzzleLocal(puzzleOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function puzzlePrompt(request: GeneratorRunRequest): string {
  const prompt = buildPuzzlePrompt(
    puzzleOptions(request),
    contextChain(request),
  );
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}`;
}

function villainOptions(request: GeneratorRunRequest): VillainGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    ),
    tone: optionString(request, "tone", ""),
    threatScale: optionString(request, "threatScale", ""),
    archetype: optionString(request, "archetype", ""),
    sympathy: optionString(request, "sympathy", ""),
    worldRelation: optionString(request, "worldRelation", ""),
    campaignContext: request.instructions?.trim() || undefined,
  };
}

function generateVillain(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateVillainLocal(villainOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

/**
 * The villain prompt with its options resolved once, so a staged run and a
 * fall back to the one-pass route use the same villain.
 */
export function buildCampaignVillainPrompt(request: GeneratorRunRequest) {
  const context = contextChain(request);
  return {
    ...buildVillainPrompt(villainOptions(request), context),
    contextPrefix: context,
  };
}

function villainPrompt(request: GeneratorRunRequest): string {
  const prompt = buildVillainPrompt(
    villainOptions(request),
    contextChain(request),
  );
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}`;
}

function minorMagicItemOptions(
  request: GeneratorRunRequest,
): MinorMagicItemGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    ),
    form: optionString(request, "form", ""),
    usageLimit: optionString(request, "usageLimit", ""),
    utility: optionString(request, "utility", ""),
    activation: optionString(request, "activation", ""),
    quirkSeverity: optionString(request, "quirkSeverity", ""),
    campaignContext: request.instructions?.trim() || undefined,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateMinorMagicItem(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateMinorMagicItemLocal(minorMagicItemOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function minorMagicItemPrompt(request: GeneratorRunRequest): string {
  const prompt = buildMinorMagicItemPrompt(
    minorMagicItemOptions(request),
    contextChain(request),
  );
  const gameSystem = request.options?.gameSystem;
  let tovInstructions = "";
  if (gameSystem === "tales-of-the-valiant") {
    tovInstructions = `\n\n${buildTovPromptInstructions("magic-item")}`;
  }
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}${tovInstructions}`;
}

function artifactOptions(
  request: GeneratorRunRequest,
): ArtifactGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      themeIdToLabel[request.themeId] ?? "Classic Fantasy",
    ),
    form: optionString(request, "form", ""),
    originEra: optionString(request, "originEra", ""),
    powerTier: optionString(request, "powerTier", ""),
    currentStatus: optionString(request, "currentStatus", ""),
    curseCost: optionString(request, "curseCost", ""),
    campaignContext: request.instructions?.trim() || undefined,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateArtifact(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateArtifactLocal(artifactOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function artifactPrompt(request: GeneratorRunRequest): string {
  const prompt = buildArtifactPrompt(
    artifactOptions(request),
    contextChain(request),
  );
  return `${prompt.systemInstruction}\n\n${prompt.userMessage}`;
}

function plotTwistOptions(
  request: GeneratorRunRequest,
): PlotTwistGeneratorOptions {
  const sourceEntity = request.vaultContext?.sourceEntity;
  const sourcePremise = sourceEntity
    ? [sourceEntity.title, sourceEntity.contentExcerpt.slice(0, 600).trim()]
        .filter(Boolean)
        .join(": ")
    : "";
  return {
    premise: optionString(
      request,
      "premise",
      sourcePremise || request.instructions || "",
    ),
    themeId: request.themeId || optionString(request, "themeId", "workspace"),
    twistType: optionString(request, "twistType", "Random"),
    impact: optionString(request, "impact", "Significant"),
    timing: optionString(request, "timing", "Any"),
    foreshadowing: optionString(request, "foreshadowing", "Surprise me"),
    constraints: optionString(request, "constraints", ""),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generatePlotTwist(request: GeneratorRunRequest): GeneratorOutput {
  const result = generatePlotTwistLocal(plotTwistOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    lore: result.lore,
    content: result.content,
    labels: result.labels,
  };
}

function plotTwistPrompt(request: GeneratorRunRequest): string {
  const options = plotTwistOptions(request);
  const prompt = buildPlotTwistPrompt(options);
  return `${contextChain(request)}

${prompt.systemInstruction}

Generate a campaign plot twist or complication. Return ONLY a JSON object matching this schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "plot-twist")}${groundingNote(request)}
${loreGuidance(request, "the reveal, the overturned assumption, why it makes sense, foreshadowing, immediate consequences, and new player choices")}
The complete six-section player-facing document belongs in the "content" field; keep "lore" concise and GM-facing.
${prompt.userMessage}`;
}

function worldOptions(request: GeneratorRunRequest): WorldGeneratorOptions {
  return {
    worldType: optionString(request, "worldType", ""),
    habitability: optionString(request, "habitability", ""),
    civilisation: optionString(request, "civilisation", ""),
    societalModel: optionString(request, "societalModel", ""),
    worldTagOne: optionString(request, "worldTagOne", ""),
    worldTagTwo: optionString(request, "worldTagTwo", ""),
    genre: optionString(request, "genre", ""),
    lancerWorldFrame: optionString(request, "lancerWorldFrame", ""),
    campaignPressure: optionString(request, "campaignPressure", ""),
    dominantFeature: optionString(request, "dominantFeature", ""),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateWorld(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateWorldLocal(worldOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    content: result.content,
    lore: result.lore,
    labels: result.labels,
  };
}

function worldPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

${buildWorldPrompt(worldOptions(request)).userMessage}

Return ONLY a JSON object matching this shared schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "world")}${groundingNote(request)}
${loreGuidance(
  request,
  "the world profile; climate, geography, gravity, atmosphere, and biosphere; settlements, cultures, factions, economy, resources, technology, hazards, history, notable locations, mysteries, conflicts, and adventure hooks",
)}`;
}

// ---------------------------------------------------------------------------
// Star System generator helpers
// ---------------------------------------------------------------------------

function starSystemOptions(
  request: GeneratorRunRequest,
): StarSystemGeneratorOptions {
  return {
    systemType: optionString(request, "systemType", ""),
    genre: optionString(request, "genre", ""),
    civilisationLevel: optionString(request, "civilisationLevel", ""),
    systemCharacter: optionString(request, "systemCharacter", ""),
    scientificRealism: optionString(request, "scientificRealism", ""),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateStarSystem(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateStarSystemLocal(starSystemOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    content: result.content,
    lore: result.lore,
    labels: result.labels,
    bodies: result.bodies,
    starType: result.starType,
  };
}

// ---------------------------------------------------------------------------
// Alien Race generator helpers
// ---------------------------------------------------------------------------

function alienRaceOptions(
  request: GeneratorRunRequest,
): AlienRaceGeneratorOptions {
  return {
    genre: optionString(request, "genre", ""),
    generationMode: optionString(request, "generationMode", ""),
    homeEnvironment: optionString(request, "homeEnvironment", ""),
    bodyPlan: optionString(request, "bodyPlan", ""),
    psychology: optionString(request, "psychology", ""),
    socialOrganisation: optionString(request, "socialOrganisation", ""),
    technologyLevel: optionString(request, "technologyLevel", ""),
    relationToOutsiders: optionString(request, "relationToOutsiders", ""),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateAlienRace(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateAlienRaceLocal(alienRaceOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    content: result.content,
    lore: result.lore,
    labels: result.labels,
  };
}

function alienRacePrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

${buildAlienRacePrompt(alienRaceOptions(request)).userMessage}

Return ONLY a JSON object matching this shared schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "alien-race")}${groundingNote(request)}
${loreGuidance(
  request,
  "the species overview; its evolutionary origin; homeworld and environment; biology and lifecycle; senses, communication and psychology; culture and social structure; technology; beliefs; relations with outsiders; internal factions; weaknesses and constraints; naming conventions; typical archetypes; and adventure hooks",
)}`;
}

function starSystemPrompt(request: GeneratorRunRequest): string {
  return `${contextChain(request)}

${buildStarSystemPrompt(starSystemOptions(request)).userMessage}

Return ONLY a JSON object matching this shared schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "star-system")}${groundingNote(request)}
${loreGuidance(
  request,
  "the core concept; the star(s); 3-12 major bodies; settlements and factions; resources and strategic importance; travel hazards; history; the system-wide conflict or mystery; and adventure hooks",
)}`;
}

// ---------------------------------------------------------------------------
// Constellation generator helpers
// ---------------------------------------------------------------------------

function constellationOptions(
  request: GeneratorRunRequest,
): ConstellationGeneratorOptions {
  return {
    mode:
      optionString(request, "mode", "single") === "night-sky"
        ? "night-sky"
        : "single",
    genre: optionString(request, "genre", ""),
    visualImpression: optionString(request, "visualImpression", ""),
    practicalUse: optionString(request, "practicalUse", ""),
    culturalMeaning: optionString(request, "culturalMeaning", ""),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateConstellation(request: GeneratorRunRequest): GeneratorOutput {
  const options = constellationOptions(request);
  const result =
    options.mode === "night-sky"
      ? generateNightSkyLocal(options)
      : generateConstellationLocal(options);
  return {
    title: result.title,
    summary: result.summary ?? "",
    content: result.content,
    lore: result.lore,
    labels: result.labels,
    pattern: result.pattern,
    interpretations: result.interpretations,
    nightSky: result.nightSky,
  };
}

function constellationPrompt(request: GeneratorRunRequest): string {
  const options = constellationOptions(request);
  const brief =
    options.mode === "night-sky"
      ? buildNightSkyPrompt(options).userMessage
      : buildConstellationPrompt(options).userMessage;
  return `${contextChain(request)}

${brief}

Return ONLY a JSON object matching this shared schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "constellation")}${groundingNote(request)}
${loreGuidance(
  request,
  options.mode === "night-sky"
    ? "every named constellation, grouped by season, each with its practical use, cultural meaning, omen and an adventure hook"
    : "seasonal visibility; practical use; cultural and religious meaning; omens; and an adventure hook",
)}`;
}

function creatureOptions(
  request: GeneratorRunRequest,
): CreatureGeneratorOptions {
  return {
    genre:
      request.vaultContext?.themeName ||
      optionString(request, "genre", "Classic Fantasy"),
    category: optionString(request, "category", creatureConfig.categories[0]),
    threatLevel: optionString(
      request,
      "threatLevel",
      creatureConfig.threatLevels[0],
    ),
    size: optionString(request, "size", creatureConfig.sizes[0]),
    temperament: optionString(
      request,
      "temperament",
      creatureConfig.temperaments[0],
    ),
    habitat: optionString(request, "habitat", creatureConfig.habitats[0]),
    ecologicalRole: optionString(
      request,
      "ecologicalRole",
      creatureConfig.ecologicalRoles[0],
    ),
    campaignContext: request.instructions,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateCreature(request: GeneratorRunRequest): GeneratorOutput {
  const result = generateCreatureLocal(creatureOptions(request));
  return {
    title: result.title,
    summary: result.summary ?? "",
    content: result.content,
    lore: result.lore,
    labels: result.labels,
  };
}

function creaturePrompt(request: GeneratorRunRequest): string {
  const gameSystem = request.options?.gameSystem;
  let tovInstructions = "";
  if (gameSystem === "tales-of-the-valiant") {
    tovInstructions = `\n\n${buildTovPromptInstructions("creature")}`;
  }

  return `${contextChain(request)}

${buildCreaturePrompt(creatureOptions(request)).userMessage}

Return ONLY a JSON object matching this shared schema:
${OUTPUT_SCHEMA}
${exemplarBlock(request, "creature")}${groundingNote(request)}
${loreGuidance(
  request,
  "the true origin & hidden ecology; hidden abilities & surprises; secret weaknesses; tactical notes & ambush strategies; truth behind rumours; adventure & encounter hooks; and secret motives if sapient",
)}${tovInstructions}`;
}

// ---------------------------------------------------------------------------
// Council Vote generator helpers
// ---------------------------------------------------------------------------

function councilVoteSize(request: GeneratorRunRequest): number {
  const raw = optionString(request, "councilSize", "5");
  return COUNCIL_VOTE_SIZES.includes(raw) ? Number(raw) : 5;
}

function generateCouncilVote(request: GeneratorRunRequest): GeneratorOutput {
  const bodyType = optionString(
    request,
    "governingBodyType",
    pick(COUNCIL_VOTE_BODY_TYPES),
  );
  const size = councilVoteSize(request);
  const rule = optionString(request, "votingRule", pick(COUNCIL_VOTE_RULES));
  const deadline = optionString(request, "deadline", "before the week is out");
  const proposal = optionString(
    request,
    "proposal",
    "a contested proposal that will reshape the region",
  );
  const antagonistInfluence = optionString(
    request,
    "antagonistInfluence",
    pick(COUNCIL_VOTE_ANTAGONIST_INFLUENCE),
  );
  const scope = optionString(request, "scope", pick(COUNCIL_VOTE_SCOPES));
  const tone = optionString(request, "tone", pick(COUNCIL_VOTE_TONES));

  const members = Array.from({ length: size }, () => ({
    name: generateName(),
    archetype: pick(COUNCIL_VOTE_ARCHETYPES),
    stance: pick(COUNCIL_VOTE_STANCES),
  }));
  const memberLines = members
    .map(
      (m) => `- **${m.name}** (${m.archetype}) — Initial stance: ${m.stance}.`,
    )
    .join("\n");

  const title = `The Vote of the ${bodyType}`;
  const summary = `A ${tone.toLowerCase()} ${size}-seat ${bodyType.toLowerCase()} must decide on ${proposal} ${deadline}.`;
  const lore = `## The Proposal
${proposal}
## Deadline & Stakes
The vote must be called ${deadline}. Failure leaves the party's aims unresolved and cedes ground to their rivals.
## Voting Rule
${rule}, ${size} seats.
## Scope
${scope}.
## Council Members
${memberLines}
## Antagonist Influence
${
  antagonistInfluence === "None"
    ? "No hostile hand is on the scale — yet."
    : `Antagonist influence over the council is ${antagonistInfluence.toLowerCase()}.`
}
## Investigation Leads
Each councillor's public reputation hides a private agenda; asking around the ${bodyType.toLowerCase()}'s usual haunts is the fastest way to learn who can be swayed and how.
## Possible Paths
At least two coalitions of votes can carry the proposal — persuasion and evidence for the cautious, leverage and favours for the desperate. The costly best solution: win every seat outright, but only by spending every favour and secret in hand — the vote passes clean, and the party leaves owing debts, and making enemies, they cannot yet see the price of.`;

  return {
    title,
    summary,
    lore,
    labels: [bodyType, rule, `${size}-seat`, tone],
  };
}

// Four-pass AI generation (#2033/#2034): foundation, foundation-repair,
// paths, paths-repair — each a turn on the same chat session. The two repair
// turns exist because two different real samples caught defects a later
// pass couldn't see coming: pass 1 once established a persuasion condition
// that was itself an amendment for an objective requiring the proposal
// unchanged, and pass 2 (correctly, per its own rules) used that exact
// condition and inherited the defect; separately, pass 2 once invented a
// dependency link between two councillors that was never established. Each
// repair proofreads the pass immediately before it, before the next pass
// ever builds on it — fixing after the fact would let the next pass inherit
// whatever the repair fixed. See generateCouncilVoteWithAI() in
// campaign-generator-service.ts for the orchestration and
// public-council-vote.ts for the sibling public-surface version this
// mirrors.

const COUNCIL_VOTE_FOUNDATION_SCHEMA = `{
  "title": "string — the entity's name",
  "summary": "string — one vivid sentence",
  "lore": "string — markdown using EXACTLY the section headings requested below, in that order, and no others",
  "labels": ["string — short thematic tags"],
  "connections": [
    { "targetTitle": "string — EXACT title of an entity from the world context above", "relationship": "string — short label, e.g. ally, rival, member of, located in, caused by" }
  ]
}`;

export function councilVoteFoundationPrompt(
  request: GeneratorRunRequest,
): string {
  const size = councilVoteSize(request);
  return `${contextChain(request)}

Generate the FOUNDATION of a Council Vote political quest: the party must secure enough votes on a council before an urgent decision is made. Instead of persuading a single ruler, the objective is divided among ${size} named voters with different motives, alliances, secrets, and demands. This is step one of two — a second step will build the possible paths to victory afterward, treating everything you establish here as fixed, unchangeable fact. Do NOT write "Possible Paths" or "Follow-Up Hooks" yet; those come later. Return ONLY a JSON object matching this schema:
${COUNCIL_VOTE_FOUNDATION_SCHEMA}
${exemplarBlock(request, "council-vote")}${groundingNote(request)}
${loreGuidance(
  request,
  `these sections, in this order, and no others: the proposal being voted on and why the party needs it to pass; the deadline and reason for urgency; the voting procedure, threshold, and any exploitable procedural rules (if a veto, recusal, abstention, verification, or amendment mechanism exists, state it explicitly); the current best estimate of the vote, arithmetically consistent with the stances given below; exactly ${size} named council members — each with a role, personality, and public reputation; their public position on the proposal; their true priorities, fears, and political agenda; an initial voting stance (support, oppose, leaning, or unknown) identical everywhere it appears; relationships and dependencies with other councillors, each naming a real fellow councillor and stated in only one direction; what could genuinely persuade them; a related investigation, favour, quest, or problem; secrets, leverage, or corruption that may be uncovered; the moral or political cost of securing their vote; initial leads for learning how each councillor may vote; any faction actively bribing, coercing, monitoring, or retaliating against the party (only say there is no antagonist if none is described anywhere else in this content). The archetype implied by each councillor's role must be consistent with their actual described behavior — do not describe a councillor who follows no one and has no dependency as a loyal follower type. This is a political puzzle, not a sequence of mandatory fetch quests: give most voters multiple viable approaches with different costs, and never let the roster alone guarantee a majority.`,
)}
Before drafting anything else, fix the party's exact objective — the specific proposal outcome that would satisfy the party — and hold it immutable: state it clearly, since step two must never contradict it or introduce an amendment if it requires the proposal to pass unchanged.
Write every section as scene-appropriate prose. Do not restate the wording of these instructions verbatim in the output, and never include prompt instructions, placeholder-name mapping notes, or any other meta-commentary about how the piece was generated.
Before returning, double-check: every councillor's stance is identical everywhere it appears; the vote estimate tally is arithmetically correct for ${size} seats; every dependency names a real councillor from this same roster in only one direction; and the antagonist section does not contradict any antagonist action described elsewhere in this content. Fix any mismatch before responding.`;
}

export function councilVoteFoundationRepairPrompt(): string {
  return `Before continuing, proofread and repair the scenario you just wrote above — do not write a new one, only fix what's broken, and return the complete corrected JSON object in the exact same schema, with every field present, not just the parts you changed.
Check specifically:
1. If the objective established above requires the proposal to pass strictly unchanged, no councillor's persuasion condition may itself function as an amendment, exemption, rider, sunset clause, or substitute proposal. If any councillor's persuasion condition is shaped this way (grants an exemption, alters an implementation term, carves out a special treatment), rewrite it to something that persuades without altering the proposal's terms — a bribe, evidence, a favour, a threat, a service, or exposing a secret.
2. The antagonist section must name any faction actively bribing, coercing, monitoring, or retaliating against the party that is described anywhere else in this content — including inside a councillor's true agenda or secret/leverage. If such a faction exists and the antagonist section says "None" or doesn't name it, correct that section to name it.
3. Re-confirm every councillor's stance is identical everywhere it appears, the vote estimate tally is arithmetically correct, and every dependency names a real councillor from the roster in only one direction.
4. If the voting procedure establishes an absence or recusal mechanism that lowers the threshold, verify the resulting threshold is stated and mathematically correct. Explicitly define whether ballots are secret, public, or convert to a recorded division under a stated procedure — do not leave the ballot type ambiguous.
5. Ensure every persuasion condition that requires evidence has a corresponding investigation lead describing how to obtain it. Ensure the stated objective does not claim to resolve a harm that is inherent to the proposal itself passing unchanged — if the proposal still causes that harm even when it passes exactly as written, the objective must not claim the harm is resolved.
6. Every councillor's name must fit this world's established genre and setting — do not use a name whose style clashes with it (e.g. a modern surname in a fantasy world, or a medieval-fantasy name in a sci-fi or cyberpunk world). If any name doesn't fit, rename that entity, keeping the change consistent everywhere the name appears in this content.
If nothing needs fixing, return the scenario exactly as it was.
Return ONLY the JSON object.`;
}

const COUNCIL_VOTE_PATHS_SCHEMA = `{
  "possiblePaths": "string — '### Possible Paths' markdown, ordered smallest to largest: the smallest viable coalition that clears the threshold, then at least one broader or riskier alternative, then a distinct costly best solution last.",
  "followUpHooks": "string — '### Follow-Up Hooks' markdown."
}`;

export function councilVotePathsPrompt(): string {
  return `Now write ONLY the "### Possible Paths" and "### Follow-Up Hooks" sections that build on the Council Vote scenario you generated above. Treat everything already established there — the objective, the voting procedure, every councillor's stance, motive, secret, and dependency, the current vote estimate, and the antagonist influence — as fixed, unchangeable fact. Do not invent a new roster, restate the scenario, or write anything else. Return ONLY a JSON object matching this schema:
${COUNCIL_VOTE_PATHS_SCHEMA}
Follow these rules when writing the paths:
1. Treat each councillor's initial stance, motive, and dependency exactly as established above — do not alter, invent, or omit any of it. Every path must explain exactly how a specific councillor's vote changes from that stance, and the tally must be recalculated from those changes under the established voting procedure. Never describe the party spending effort on, or in any way endangering or risking, a councillor whose vote is already secured. If the current vote estimate already projects enough votes to clear the threshold, the smallest viable coalition must stabilize the fragile or leaning supporters already in place, or secure one backup vote against defection — not construct an entirely new coalition or target councillors whose support isn't needed to win. Within every path, clearly distinguish the votes actually required to clear the threshold from any extra "insurance" vote pursued purely as a hedge against defection — never present an insurance vote as required.
2. No path may describe a veto-holder as simply outvoted, and no path may invent or use a recusal, abstention, verification, amendment, threshold, removal, arrest, or absence mechanism that the established voting procedure does not itself explicitly define.
3. Account for ballot secrecy: persuasion, bribery, or coercion yields only an expected vote unless the voting procedure states an explicit verification mechanism — under a secret or unverified ballot, present every path's outcome as a projection, distinct from the actual final ballot, in every path equally, not only some, and never describe a projected vote as "locked in."
4. If the established objective requires the proposal to pass unchanged, no path — including the costly best solution — may introduce an amendment, sunset clause, substitute proposal, rider, exemption, or altered implementation term, even one framed as a separate programme that functionally changes how the proposal applies. Any councillor whose demand requires such a change stays unavailable for genuine persuasion in every path.
5. Only use dependencies exactly as established above — never invent a dependency link between councillors that wasn't stated, never reverse the direction of one that was, and never let its effect exceed exactly what it describes (a dependency that says a councillor's price or stance "shifts" is not license to assume they copy another councillor's vote outright). If a path changes the vote of a councillor another one depends on, it must state what that dependent councillor does as a result — none left dangling. If any investigation lead described in a path could plausibly trigger a procedural rule from the established voting procedure (such as a delay or a point of order), account for that risk explicitly.
6. The costly best solution is the least harmful viable route that fully resolves the central dilemma — not simply the largest coalition or the most votes. It must persuade each targeted councillor only through the exact condition already established for them (never a substitute condition or unrelated evidence), and its cost must be a genuine, lasting political, moral, financial, or strategic consequence required to fully resolve the dilemma — not a manufactured one and not merely time or resources spent investigating. Do not sacrifice an uninvolved party's interests, force unanimity, or endanger an already-secured vote beyond what the objective actually requires.
7. Coalition diversity: The three paths must construct genuinely distinct valid coalitions representing different political approaches: the smallest viable coalition via direct transactional logrolling or targeted favours; the broader/riskier alternative via procedural mechanisms, recusal rules, committee bylaws, or exposing secrets/kompromat; and the costly best solution via durable moral or structural resolution of the core dilemma. Account for both councillor dependencies and persuasion conditions to target different voting blocs rather than minor tweaks to the same core bloc.
8. Concise operational narrative: Keep full motivations, personal histories, and worldviews with the councillors in the foundation pass. Do not re-narrate a councillor's biography or emotional justification in the paths section. Make the coalition paths concise, highlighting only their distinct political strategy, the specific action/leverage applied per targeted councillor, any triggered dependency cascade, immediate operational risks, lasting consequences, and the resulting vote tally.
9. Write every section as scene-appropriate prose. Do not restate the wording of these rules verbatim in the output, and never include prompt instructions, placeholder-name mapping notes, or any other meta-commentary about how the piece was generated.
Before returning, simulate the vote from start to finish and check every path against the rules above: list the final vote of every councillor per path, seat by seat, including councillors the path did not target — an untargeted councillor's vote carries over unchanged from their established stance unless the path explains why it moved — then recalculate the tally against the established threshold and double-check the arithmetic; confirm no path relies on an unexplained vote change, ignores an opposing or abstaining councillor, endangers an already-secured vote, violates ballot secrecy in any path, or invents or uses a procedural mechanism not established above; confirm every dependency used is one that was actually established above, in the direction it was defined, with an effect no larger than what it describes; confirm the smallest viable coalition targets only councillors whose support is actually needed to clear the threshold, and that any extra vote is clearly marked as insurance, not required; confirm no path — including the costly best solution — alters the proposal itself if the objective requires it to pass unchanged; confirm the costly best solution persuades each targeted councillor only through their exact established condition and that its cost is a lasting consequence, not merely time or resources spent; confirm "Possible Paths" is ordered smallest viable coalition, then broader/riskier alternative, then the costly best solution, each using a distinct political approach; confirm the narrative stays concise without repeating councillor biographies; confirm "Antagonist Influence" is not contradicted by anything described in these new sections; and confirm the output contains no prompt instructions, placeholder-name notes, or generation commentary. Fix any mismatch before responding.`;
}

export function councilVotePathsRepairPrompt(): string {
  return `Before continuing, proofread and repair the "Possible Paths" and "Follow-Up Hooks" you just wrote above — do not write new paths, only fix what's broken, and return the complete corrected JSON object in the exact same schema, with every field present, not just the parts you changed.
Check specifically across these core invariants and style requirements:
1. Every dependency used across the paths is one that was actually established in the scenario above, used in the direction it was defined, with an effect no larger than what it describes. If any path invented a dependency link that was never stated, or reversed one that was, remove or correct it — including removing any vote change that only happened because of the invented dependency. If a councillor has their own specific persuasion condition stated in the scenario above, a path must use that condition directly to flip their vote rather than defaulting to a looser dependency-based trigger — a dependency may substitute for a councillor's own condition only if the path explains why their own condition is unavailable or impractical in that path. If a path changes the vote of a councillor whom another councillor depends upon, verify that the dependent councillor's reaction is resolved consistently and not left contradictory or dangling.
2. No path uses a recusal, abstention, verification, amendment, threshold, removal, arrest, or absence mechanism that the established voting procedure does not itself explicitly define — including a hedge like "or abstains" presented as a live possibility.
3. Each targeted councillor is persuaded only through their exact established condition or their established secret/leverage — never a substitute condition or unrelated evidence.
4. No path — including the costly best solution — alters the proposal itself if the objective established above requires it to pass unchanged. No path may introduce an amendment, sunset clause, substitute proposal, rider, exemption, or altered implementation term, even one framed as a separate programme.
5. Recount exactly how many additional votes are needed beyond the current baseline to clear the threshold (threshold minus the votes already secured on the required side of the estimate). The smallest viable coalition must target exactly that many councillors — no more. Delete any additional target beyond that count, and delete all insurance votes from the smallest viable coalition entirely; an insurance/backup vote belongs only in the broader alternative, never the smallest coalition.
6. The costly best solution must pursue the least coercive coalition sufficient to fully resolve the dilemma, not the largest, most coercive, or most unanimous one available — it may not seek unanimity unless unanimity itself produces a concrete benefit unavailable from a simple majority (state that benefit explicitly if unanimity is used). It may not target more councillors than the recounted minimum from rule 5 without a stated reason specific to fully resolving the dilemma (not just "extra margin," which belongs in the broader alternative instead) — and it specifically may not target a councillor whose vote is already secured just to manufacture the appearance of a cost; padding an otherwise-identical coalition with a needless action on an already-secured councillor is exactly the "manufactured" cost this rule already forbids. If removing such padding would leave this path identical to another path in targets and outcome, delete the padding rather than keep it as filler, and see rule 8. If the proposal itself causes an unavoidable harm even when it passes exactly as written, the best solution must mitigate that harm through a separate, lawful action described in the path — not by implying the vote itself resolves it.
7. Every path's stated tally summary (however many are Support/Oppose/Abstain/etc.) must exactly equal the literal sum of that same path's own seat-by-seat breakdown — recount the breakdown digit by digit and correct the summary line if it doesn't match, even if the mismatch is just a stale total left over from a different path. Separately, no path may count an "Unknown" or otherwise unconfirmed councillor toward the required total, even if a dependency nudges their disposition — a dependency altering someone's mood is not the same as securing their vote. If a path's own recounted breakdown doesn't actually clear the threshold, either add a direct action that secures the additional vote or rewrite the path's conclusion to match what the breakdown actually shows.
8. The three paths must be materially different from each other in their targeted councillors or their methodology. If the costly best solution (or any other path) targets the identical councillors through identical actions as another path, with only a cost paragraph appended, rewrite it with a genuinely distinct approach or targets — or, if the same targets truly are the least coercive option available, make the cost and methodology description reflect something the smallest coalition's own narration doesn't already say. Ensure the paths explore different political methodologies (such as direct logrolling, procedural leverage, or structural resolution).
9. Keep full councillor motivations and backstories in the foundation pass. Prune repetitive biographical summaries or re-explanations of a councillor's worldview from the paths; keep each path concise, operational, and focused on strategy, leverage, cascade, and tally.
If nothing needs fixing, return the paths exactly as they were.
Return ONLY the JSON object.`;
}

function generateFactionRoster(request: GeneratorRunRequest): GeneratorOutput {
  const output = generateFactionRosterLocal(
    request.options as FactionRosterGeneratorOptions,
  );
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
  };
}

function factionRosterPrompt(request: GeneratorRunRequest): string {
  const { systemInstruction, userMessage } = buildFactionRosterPrompt(
    request.options as FactionRosterGeneratorOptions,
    contextChain(request),
  );
  return `${systemInstruction}\n\n${userMessage}`;
}

function generateSecretSociety(request: GeneratorRunRequest): GeneratorOutput {
  const output = generateSecretSocietyLocal(
    request.options as SecretSocietyGeneratorOptions,
  );
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
  };
}

function secretSocietyPrompt(request: GeneratorRunRequest): string {
  const { systemInstruction, userMessage } = buildSecretSocietyPrompt(
    request.options as SecretSocietyGeneratorOptions,
    contextChain(request),
  );
  return `${systemInstruction}\n\n${userMessage}`;
}

export function pointCrawlOptions(
  request: GeneratorRunRequest,
): PointCrawlGeneratorOptions {
  const rawCount = Number(request.options.pointCount);
  return {
    genre:
      optionString(request, "genre", "") ||
      themeIdToLabel[request.themeId] ||
      request.vaultContext?.themeName ||
      "Classic Fantasy",
    scale: optionString(request, "scale", "Wilderness"),
    pointCount: Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 8,
    density: optionString(request, "density", "Balanced branching"),
    dangerLevel: optionString(request, "dangerLevel", "Moderate / Hazardous"),
    secretFrequency: optionString(
      request,
      "secretFrequency",
      "Standard (1-2 secret routes)",
    ),
    campaignContext: request.instructions,
    instruction: request.instructions,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generatePointCrawl(request: GeneratorRunRequest): GeneratorOutput {
  const output = generatePointCrawlLocal(pointCrawlOptions(request));
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
    pointCrawl: output.pointCrawl,
  };
}

function pointCrawlPrompt(request: GeneratorRunRequest): string {
  const { systemInstruction, userMessage } = buildPointCrawlPrompt(
    pointCrawlOptions(request),
    contextChain(request),
  );
  return `${systemInstruction}\n\n${userMessage}`;
}

function mysteryOptions(request: GeneratorRunRequest): MysteryGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      request.vaultContext?.themeName || "Fantasy",
    ),
    tone: optionString(request, "tone", "Eerie"),
    mysteryType: optionString(request, "mysteryType", "Disappearance"),
    scope: optionString(request, "scope", "One-shot case"),
    complexity: optionString(request, "complexity", "Standard (4 suspects)"),
    clueDensity: optionString(request, "clueDensity", "Balanced"),
    pressure: optionString(request, "pressure", "Moderate"),
    campaignContext: request.instructions,
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

function generateMysteryCampaign(
  request: GeneratorRunRequest,
): GeneratorOutput {
  const output = generateMysteryLocal(mysteryOptions(request));
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
  };
}

function mysteryPrompt(request: GeneratorRunRequest): string {
  const { systemInstruction, userMessage } = buildMysteryPrompt(
    mysteryOptions(request),
    contextChain(request),
  );
  return `${systemInstruction}\n\n${userMessage}`;
}

function magicSystemOptions(
  request: GeneratorRunRequest,
): MagicSystemGeneratorOptions {
  return {
    genre: optionString(
      request,
      "genre",
      request.vaultContext?.themeName ||
        themeIdToLabel[request.themeId] ||
        magicSystemConfig.genres[0],
    ),
    designApproach: optionString(
      request,
      "designApproach",
      magicSystemConfig.designApproaches[0],
    ),
    tone: optionString(request, "tone", magicSystemConfig.tones[0]),
    source: optionString(request, "source", magicSystemConfig.sources[0]),
    capabilities: optionString(
      request,
      "capabilities",
      magicSystemConfig.capabilityFocuses[0],
    ),
    limitsAndCosts: optionString(request, "limitsAndCosts", ""),
    failureBehaviour: optionString(
      request,
      "failureBehaviour",
      magicSystemConfig.failureBehaviours[0],
    ),
    learningProgression: optionString(
      request,
      "learningProgression",
      magicSystemConfig.learningPaths[0],
    ),
    worldImpact: optionString(
      request,
      "worldImpact",
      magicSystemConfig.worldImpacts[0],
    ),
    campaignContext: magicSystemCampaignContext(request),
    avoidNames: [
      ...(request.vaultContext?.bannedNames ?? []),
      ...(request.vaultContext?.existingTitles ?? []),
    ],
  };
}

/**
 * The user's own instructions, if any. An empty box arrives filled with the
 * default brief, which is not setting context and must not reach the draft.
 */
export function magicSystemCampaignContext(
  request: GeneratorRunRequest,
): string | undefined {
  const instructions = request.instructions?.trim();
  if (!instructions || instructions === getDefaultInstruction("magic-system")) {
    return undefined;
  }
  return instructions;
}

function generateMagicSystemCampaign(
  request: GeneratorRunRequest,
): GeneratorOutput {
  const output = generateMagicSystemLocal(magicSystemOptions(request));
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
    magicSystem: output.magicSystem,
  };
}

function magicSystemPrompt(request: GeneratorRunRequest): string {
  const { systemInstruction, userMessage } = buildMagicSystemPrompt(
    magicSystemOptions(request),
    contextChain(request),
  );
  return `${systemInstruction}\n\n${userMessage}`;
}

const REGISTRY: Record<GeneratorId, CampaignGeneratorDefinition> = {
  business: {
    id: "business",
    label: "Business",
    description:
      "Generate one commercial organisation with its people, dependencies, rivals, pressure and adventure hooks.",
    entityType: GENERATOR_ENTITY_TYPE.business,
    defaultInstruction:
      "One business as a living organisation: who runs it, who works there, who depends on it, who it competes with, its current pressure and the hooks that bring the party in.",
    icon: "lucide:store",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: businessConfig.genres.map((g) => ({ value: g, label: g })),
      },
      {
        id: "businessType",
        label: "Business type",
        description: "Leave blank to pick a type that fits the genre.",
        control: "text",
      },
      {
        id: "scale",
        label: "Scale",
        control: "select",
        choices: businessConfig.scales.map((s) => ({ value: s, label: s })),
      },
      {
        id: "legitimacy",
        label: "Legitimacy",
        control: "select",
        choices: businessConfig.legitimacies.map((l) => ({
          value: l,
          label: l,
        })),
      },
      {
        id: "wealth",
        label: "Wealth",
        control: "select",
        choices: businessConfig.wealth.map((w) => ({ value: w, label: w })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: businessConfig.tones.map((t) => ({ value: t, label: t })),
      },
      { id: "location", label: "Location", control: "text" },
      { id: "clientele", label: "Clientele", control: "text" },
      {
        id: "playersOwn",
        label: "Players own this business",
        control: "checkbox",
      },
    ],
    defaults: {
      genre: "Classic Fantasy",
      scale: "small",
      legitimacy: "legitimate",
      wealth: "modest",
      tone: "grounded",
      playersOwn: false,
    },
    generate: generateBusinessCampaign,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("business")(output, request),
      lore: output.lore,
    }),
    buildPrompt: businessPrompt,
  },
  "mystery-investigation": {
    id: "mystery-investigation",
    label: "Mystery & Investigation",
    description:
      "Build a fair, fixed-truth case with suspects, locations, a linked clue network, pressure, and multiple outcomes.",
    entityType: GENERATOR_ENTITY_TYPE["mystery-investigation"],
    defaultInstruction:
      "Create a coherent system-neutral investigation with a stable GM-only truth, distinct suspects, testable clues, multiple independent routes to essential revelations, and fair outcomes.",
    icon: "lucide:search",
    options: [
      {
        id: "genre",
        label: "Genre / setting",
        control: "select",
        choices: mysteryConfig.genres.map((value) => ({ value, label: value })),
        defaultValue: "Fantasy",
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: mysteryConfig.tones.map((value) => ({ value, label: value })),
        defaultValue: "Eerie",
      },
      {
        id: "mysteryType",
        label: "Mystery type",
        control: "select",
        choices: mysteryConfig.types.map((value) => ({ value, label: value })),
        defaultValue: "Disappearance",
      },
      {
        id: "scope",
        label: "Scope",
        control: "select",
        choices: mysteryConfig.scopes.map((value) => ({ value, label: value })),
        defaultValue: "One-shot case",
      },
      {
        id: "complexity",
        label: "Complexity",
        control: "select",
        choices: mysteryConfig.complexities.map((value) => ({
          value,
          label: value,
        })),
        defaultValue: "Standard (4 suspects)",
      },
      {
        id: "clueDensity",
        label: "Clue density",
        control: "select",
        choices: mysteryConfig.clueDensities.map((value) => ({
          value,
          label: value,
        })),
        defaultValue: "Balanced",
      },
      {
        id: "pressure",
        label: "Danger / pressure",
        control: "select",
        choices: mysteryConfig.pressures.map((value) => ({
          value,
          label: value,
        })),
        defaultValue: "Moderate",
      },
    ],
    defaults: {
      genre: "Fantasy",
      tone: "Eerie",
      mysteryType: "Disappearance",
      scope: "One-shot case",
      complexity: "Standard (4 suspects)",
      clueDensity: "Balanced",
      pressure: "Moderate",
    },
    generate: generateMysteryCampaign,
    mapOutputToDraft: mapOutputToDraft("mystery-investigation"),
    buildPrompt: mysteryPrompt,
  },
  npc: {
    id: "npc",
    label: "NPC",
    description: "Generate a non-player character for your campaign.",
    entityType: GENERATOR_ENTITY_TYPE.npc,
    defaultInstruction:
      "A distinctive supporting character with a clear motivation, a memorable quirk, and a secret the party could uncover.",
    icon: "lucide:user",
    options: [
      {
        id: "race",
        label: "Race",
        control: "select",
        choices: [
          { value: "", label: "Random / Any" },
          ...NPC_RACES.map((r) => ({ value: r, label: r })),
        ],
      },
      {
        id: "background",
        label: "Background",
        control: "select",
        choices: [
          { value: "", label: "Random / Any" },
          ...NPC_BACKGROUNDS.map((b) => ({ value: b, label: b })),
        ],
      },
      {
        id: "role",
        label: "Role",
        control: "select",
        choices: [
          { value: "", label: "Random / Any" },
          ...NPC_ROLES.map((r) => ({ value: r, label: r })),
        ],
      },
      {
        id: "gameSystem",
        label: "Game System",
        control: "select",
        choices: [
          { value: "system-neutral", label: "System Neutral" },
          { value: "tales-of-the-valiant", label: "Tales of the Valiant" },
        ],
        defaultValue: "system-neutral",
      },
      {
        id: "npcDetail",
        label: "NPC Format",
        control: "select",
        choices: [
          { value: "quick", label: "Quick NPC (CR-based)" },
          { value: "leveled", label: "Leveled Character (Hero / Companion)" },
        ],
        defaultValue: "quick",
        visibleWhen: {
          optionId: "gameSystem",
          values: ["tales-of-the-valiant"],
        },
      },
    ],
    defaults: {
      race: "",
      background: "",
      role: "",
      gameSystem: "system-neutral",
      npcDetail: "quick",
    },
    generate: generateNpc,
    mapOutputToDraft: mapOutputToDraft("npc"),
    buildPrompt: npcPrompt,
  },
  faction: {
    id: "faction",
    label: "Faction",
    description: "Generate a faction, guild, or organization.",
    entityType: GENERATOR_ENTITY_TYPE.faction,
    defaultInstruction:
      "An organisation with a clear agenda, an internal tension, and a reason the party might ally with or oppose it.",
    icon: "lucide:users",
    options: [
      {
        id: "type",
        label: "Type",
        control: "select",
        choices: FACTION_TYPES.map((t) => ({ value: t, label: t })),
      },
    ],
    defaults: { type: "" },
    generate: generateFaction,
    mapOutputToDraft: mapOutputToDraft("faction"),
    buildPrompt: factionPrompt,
  },
  "faction-roster": {
    id: "faction-roster",
    label: "Faction Roster",
    description: "Generate notable members of an existing faction.",
    entityType: GENERATOR_ENTITY_TYPE["faction-roster"],
    defaultInstruction:
      "3-6 notable members of the faction, each with a personal motive, a stance toward the faction, and a connection to another member on the roster.",
    icon: "lucide:users-round",
    options: [
      {
        id: "size",
        label: "Roster Size",
        control: "select",
        choices: factionRosterConfig.sizes.map((s) => ({
          value: s,
          label: `${s} members`,
        })),
      },
      {
        id: "structure",
        label: "Structure",
        control: "select",
        choices: factionRosterConfig.structures.map((s) => ({
          value: s,
          label: s,
        })),
      },
      {
        id: "emphasis",
        label: "Emphasis",
        control: "select",
        choices: factionRosterConfig.emphases.map((e) => ({
          value: e,
          label: e,
        })),
      },
    ],
    defaults: {
      size: factionRosterConfig.sizes[1],
      structure: factionRosterConfig.structures[0],
      emphasis: factionRosterConfig.emphases[0],
    },
    generate: generateFactionRoster,
    mapOutputToDraft: mapOutputToDraft("faction-roster"),
    buildPrompt: factionRosterPrompt,
  },
  settlement: {
    id: "settlement",
    label: "Settlement",
    description: "Generate a settlement or location.",
    entityType: GENERATOR_ENTITY_TYPE.settlement,
    defaultInstruction:
      "A place the party can visit, with notable locations, a local power, and simmering tension or a rumour to investigate.",
    icon: "lucide:map-pin",
    options: [
      {
        id: "type",
        label: "Type",
        control: "select",
        choices: SETTLEMENT_TYPES.map((t) => ({ value: t, label: t })),
      },
    ],
    defaults: { type: "" },
    generate: generateSettlement,
    mapOutputToDraft: mapOutputToDraft("settlement"),
    buildPrompt: settlementPrompt,
  },
  "magic-item": {
    id: "magic-item",
    label: "Magic Item",
    description: "Generate a magic item or artifact.",
    entityType: GENERATOR_ENTITY_TYPE["magic-item"],
    defaultInstruction:
      "An evocative item with a clear benefit, a meaningful drawback or cost, and a hook tying it into the world.",
    icon: "lucide:package",
    options: [
      {
        id: "rarity",
        label: "Rarity",
        control: "select",
        choices: ITEM_RARITIES.map((r) => ({ value: r, label: r })),
      },
      {
        id: "kind",
        label: "Kind",
        control: "select",
        choices: ITEM_KINDS.map((k) => ({ value: k, label: k })),
      },
      {
        id: "gameSystem",
        label: "Rules System",
        control: "select",
        choices: [
          { value: "system-neutral", label: "System Neutral" },
          { value: "tales-of-the-valiant", label: "Tales of the Valiant" },
        ],
      },
    ],
    defaults: { rarity: "", kind: "", gameSystem: "system-neutral" },
    generate: generateMagicItem,
    mapOutputToDraft: mapOutputToDraft("magic-item"),
    buildPrompt: magicItemPrompt,
  },
  "magic-system": {
    id: "magic-system",
    label: "Magic System",
    description:
      "Design a coherent hard, soft, or hybrid magic tradition with linked institutions, resources, and world impact.",
    entityType: GENERATOR_ENTITY_TYPE["magic-system"],
    defaultInstruction:
      "Design a cohesive system-neutral magic tradition shaped by its chosen rigidity, source, capabilities, optional limits or costs, failure behaviour, learning path, and institutional world impact.",
    icon: "lucide:wand-sparkles",
    options: [
      {
        id: "genre",
        label: "Genre / Setting",
        control: "select",
        choices: magicSystemConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "designApproach",
        label: "System Design",
        control: "select",
        choices: magicSystemConfig.designApproaches.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: magicSystemConfig.tones.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "source",
        label: "Source & Access",
        control: "select",
        choices: magicSystemConfig.sources.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "capabilities",
        label: "Primary Capabilities",
        control: "select",
        choices: magicSystemConfig.capabilityFocuses.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "limitsAndCosts",
        label: "Limits & Costs (Optional)",
        control: "select",
        choices: magicSystemConfig.limitStyles.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "failureBehaviour",
        label: "Failure Behaviour",
        control: "select",
        choices: magicSystemConfig.failureBehaviours.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "learningProgression",
        label: "Learning & Progression",
        control: "select",
        choices: magicSystemConfig.learningPaths.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "worldImpact",
        label: "World Impact Focus",
        control: "select",
        choices: magicSystemConfig.worldImpacts.map((value) => ({
          value,
          label: value,
        })),
      },
    ],
    defaults: { ...MAGIC_SYSTEM_DEFAULTS },
    generate: generateMagicSystemCampaign,
    mapOutputToDraft: mapOutputToDraft("magic-system"),
    buildPrompt: magicSystemPrompt,
  },
  "minor-magic-item": {
    id: "minor-magic-item",
    label: "Minor Magic Item / Trinket",
    description:
      "Generate a flavourful, low-impact, single-use, or consumable magic item or gadget.",
    entityType: GENERATOR_ENTITY_TYPE["minor-magic-item"],
    defaultInstruction:
      "A creative, small-scale magic item or single-use curiosity with memorable utility, clear usage limits, a minor quirk, and tactile details.",
    icon: "lucide:sparkles",
    options: [
      {
        id: "genre",
        label: "Theme / Genre",
        control: "select",
        choices: minorMagicItemConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "usageLimit",
        label: "Usage Limit / Charges",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...minorMagicItemConfig.usageLimits.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "utility",
        label: "Focus / Primary Utility",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...minorMagicItemConfig.utilities.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "activation",
        label: "Activation Method",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...minorMagicItemConfig.activations.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "quirkSeverity",
        label: "Quirk or Side Effect",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...minorMagicItemConfig.quirkSeverities.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "gameSystem",
        label: "Rules System",
        control: "select",
        choices: [
          { value: "system-neutral", label: "System Neutral" },
          { value: "tales-of-the-valiant", label: "Tales of the Valiant" },
        ],
      },
    ],
    defaults: {
      genre: "",
      usageLimit: "",
      utility: "",
      activation: "",
      quirkSeverity: "",
      gameSystem: "system-neutral",
    },
    generate: generateMinorMagicItem,
    mapOutputToDraft: mapOutputToDraft("minor-magic-item"),
    buildPrompt: minorMagicItemPrompt,
  },
  artifact: {
    id: "artifact",
    label: "Artifact / Relic",
    description:
      "Generate a unique, named, lore-heavy major artifact or ancient relic with tiered powers, consequential costs, and campaign hooks.",
    entityType: GENERATOR_ENTITY_TYPE.artifact,
    defaultInstruction:
      "A campaign-shaping major artifact or ancient relic with profound history, dormant/awakened/ascendant powers, attunement criteria, a consequential cost or curse, pursuing factions, and destruction conditions.",
    icon: "lucide:sparkles",
    options: [
      {
        id: "genre",
        label: "Theme / Genre",
        control: "select",
        choices: artifactConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "form",
        label: "Item Form",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...artifactConfig.forms.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "originEra",
        label: "Origin Era",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...artifactConfig.originEras.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "powerTier",
        label: "Power Tier / Scope",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...artifactConfig.powerTiers.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "currentStatus",
        label: "Current Status",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...artifactConfig.currentStatuses.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
      {
        id: "curseCost",
        label: "Curse / Cost / Drawback",
        control: "select",
        choices: [
          { value: "", label: "Random" },
          ...artifactConfig.curseCosts.map((value) => ({
            value,
            label: value,
          })),
        ],
      },
    ],
    defaults: {
      genre: "",
      form: "",
      originEra: "",
      powerTier: "",
      currentStatus: "",
      curseCost: "",
    },
    generate: generateArtifact,
    mapOutputToDraft: mapOutputToDraft("artifact"),
    buildPrompt: artifactPrompt,
  },
  event: {
    id: "event",
    label: "Event",
    description: "Generate a historical or unfolding event for your campaign.",
    entityType: GENERATOR_ENTITY_TYPE.event,
    defaultInstruction:
      "A pivotal occurrence with clear causes, the key figures and places involved, lasting consequences, and a thread the party can pull on.",
    icon: "lucide:calendar",
    options: [
      {
        id: "type",
        label: "Type",
        control: "select",
        choices: EVENT_TYPES.map((t) => ({ value: t, label: t })),
      },
    ],
    defaults: { type: "" },
    generate: generateEvent,
    mapOutputToDraft: mapOutputToDraft("event"),
    buildPrompt: eventPrompt,
  },
  ship: {
    id: "ship",
    label: "Ship",
    description:
      "Generate a ship for your campaign — location, faction asset, and adventure seed.",
    entityType: GENERATOR_ENTITY_TYPE.ship,
    defaultInstruction:
      "A vessel with a clear role, a complication the crew is managing, and a secret discoverable through investigation — all woven into the world.",
    icon: "lucide:rocket",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: [
          "Sci-Fi",
          "Space Opera",
          "Cyberpunk",
          "Optimistic Exploration Sci-Fi",
          "Space Opera Resistance",
          "Space Western",
          "Lancer",
          "Post-Apocalyptic",
        ].map((g) => ({ value: g, label: g })),
      },
      {
        id: "role",
        label: "Role",
        control: "select",
        choices: [
          "Freighter",
          "Warship",
          "Scout",
          "Research Vessel",
          "Colony Ship",
          "Pirate Vessel",
        ].map((r) => ({ value: r, label: r })),
      },
    ],
    defaults: { genre: "Sci-Fi", role: "" },
    generate: generateShip,
    mapOutputToDraft: mapOutputToDraft("ship"),
    buildPrompt: shipPrompt,
  },
  language: {
    id: "language",
    label: "Language",
    description:
      "Generate a fictional language profile for your world, culture, or species.",
    entityType: GENERATOR_ENTITY_TYPE.language,
    defaultInstruction:
      "A campaign-ready language profile detailing pronunciation guidelines, naming conventions, example names, and a basic vocabulary glossary.",
    icon: "lucide:message-square",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: languageConfig.genres.map((g) => ({ value: g, label: g })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: languageConfig.tones.map((t) => ({ value: t, label: t })),
      },
      {
        id: "role",
        label: "Role",
        control: "select",
        choices: languageConfig.roles.map((r) => ({ value: r, label: r })),
      },
      {
        id: "structure",
        label: "Name Structure",
        control: "select",
        choices: languageConfig.structures.map((s) => ({ value: s, label: s })),
      },
    ],
    defaults: {
      genre: "Classic Fantasy",
      tone: "Lyrical & Vowel-rich",
      role: "Common Speech",
      structure: "Compound Words",
    },
    generate: generateLanguage,
    // The language prompt splits the profile into narrative `content` and a
    // compact GM-reference `lore`; the vault entity body (draft.lore) needs
    // both, so merge them back together here.
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("language")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
    }),
    buildPrompt: languagePrompt,
  },
  "news-sheet": {
    id: "news-sheet",
    label: "News Sheet",
    description:
      "Generate an in-world news sheet (a cyberpunk-style screamsheet, fantasy broadsheet, or station newsfeed) — headlines, rumours, adverts, and hooks as a player handout.",
    entityType: GENERATOR_ENTITY_TYPE["news-sheet"],
    defaultInstruction:
      "An in-world news sheet whose stories, rumours, and classifieds report recent events in the world's own voice — shaped by who owns the press — with a GM-only section holding the truth and the hooks.",
    icon: "lucide:newspaper",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: newsSheetConfig.genres.map((g) => ({ value: g, label: g })),
      },
      {
        id: "tone",
        label: "Editorial Tone",
        control: "select",
        choices: newsSheetConfig.tones.map((t) => ({ value: t, label: t })),
      },
      {
        id: "bias",
        label: "Ownership / Bias",
        control: "select",
        choices: newsSheetConfig.biases.map((b) => ({ value: b, label: b })),
      },
      {
        id: "hookDensity",
        label: "Hook Density",
        control: "select",
        choices: newsSheetConfig.hookDensities.map((h) => ({
          value: h,
          label: h,
        })),
      },
      {
        id: "placeName",
        label: "Settlement or Publication Name",
        description: "Anchor the sheet to a place or name the publication.",
        control: "text",
      },
      {
        id: "headlineEvent",
        label: "Headline Event",
        description: "A current crisis or event the lead story should cover.",
        control: "text",
      },
    ],
    defaults: {
      genre: "",
      tone: "",
      bias: "",
      hookDensity: "",
      placeName: "",
      headlineEvent: "",
    },
    generate: generateNewsSheet,
    // The local generator splits the issue into a player-safe handout
    // (`content`) and GM notes (`lore`); the vault entity body needs both, so
    // merge them — mirroring the language generator above.
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("news-sheet")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
    }),
    buildPrompt: newsSheetPrompt,
  },
  dungeon: {
    id: "dungeon",
    label: "Dungeon / Delve",
    description:
      "Generate a multi-sector subterranean complex, ancient ruin, precursor vault, or monster lair with layout, factions, secret boss lore, hazards, and adventure hooks.",
    entityType: GENERATOR_ENTITY_TYPE.dungeon,
    defaultInstruction:
      "A thematic, multi-sector dungeon complex complete with architectural atmosphere, key sectors, inhabitant factions, central secret, hazards, loot, and adventure hooks.",
    icon: "lucide:castle",
    options: [
      {
        id: "purpose",
        label: "Original Purpose",
        control: "select",
        choices: dungeonConfig.purposes.map((p) => ({ value: p, label: p })),
      },
      {
        id: "currentState",
        label: "Current State",
        control: "select",
        choices: dungeonConfig.currentStates.map((s) => ({
          value: s,
          label: s,
        })),
      },
      {
        id: "scale",
        label: "Scale",
        control: "select",
        choices: dungeonConfig.scales.map((sc) => ({ value: sc, label: sc })),
      },
    ],
    defaults: {
      purpose: "Temple & Shrine",
      currentState: "Active Monster Lair",
      scale: "Medium Complex (3-4 Sectors)",
    },
    generate: generateDungeon,
    mapOutputToDraft: mapOutputToDraft("dungeon"),
    buildPrompt: dungeonPrompt,
  },
  adventure: {
    id: "adventure",
    label: "Adventure Idea",
    description:
      "Generate a campaign-ready adventure concept with dramatic ingredients, key actors, and multiple possible outcomes — a situation, not a plot.",
    entityType: GENERATOR_ENTITY_TYPE.adventure,
    defaultInstruction:
      "A thematic adventure concept complete with initial situation, primary objective, key locations, important NPCs, threats, clues, complications, possible outcomes, and adventure hooks.",
    icon: "lucide:map",
    options: [
      {
        id: "archetype",
        label: "Adventure Type",
        control: "select",
        choices: adventureConfig.archetypes.map((a) => ({
          value: a,
          label: a,
        })),
      },
      {
        id: "scale",
        label: "Scale",
        control: "select",
        choices: adventureConfig.scales.map((s) => ({ value: s, label: s })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: adventureConfig.tones.map((t) => ({ value: t, label: t })),
      },
      {
        id: "seed",
        label: "Starting Seed / Situation",
        description:
          "Optional: describe or paste a starting scenario, NPC, or hook to anchor the adventure. Names are kept as written, and a deadline you state becomes the adventure's clock.",
        control: "textarea",
      },
    ],
    defaults: {
      archetype: "Investigation & Mystery",
      scale: "Short Arc (2-3 Sessions)",
      tone: "",
      seed: "",
    },
    generate: generateAdventure,
    mapOutputToDraft: mapOutputToDraft("adventure"),
    buildPrompt: adventurePrompt,
  },
  encounter: {
    id: "encounter",
    label: "Encounter",
    description:
      "Generate a playable encounter — combat, social, exploration, environmental, or mixed — with participants, environment, goals, a complication, and outcomes.",
    entityType: GENERATOR_ENTITY_TYPE.encounter,
    defaultInstruction:
      "A playable encounter situation complete with an at-a-glance summary, participants and their motives, environment, non-combat approaches, a complication, and outcomes/rewards.",
    icon: "lucide:swords",
    options: [
      {
        id: "encounterType",
        label: "Encounter Type",
        control: "select",
        choices: encounterConfig.encounterTypes.map((t) => ({
          value: t,
          label: t,
        })),
      },
      {
        id: "environment",
        label: "Environment",
        control: "select",
        choices: encounterConfig.environments.map((e) => ({
          value: e,
          label: e,
        })),
      },
      {
        id: "threat",
        label: "Threat",
        control: "select",
        choices: encounterConfig.threats.map((t) => ({ value: t, label: t })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: encounterConfig.tones.map((t) => ({ value: t, label: t })),
      },
      {
        id: "context",
        label: "Additional Context",
        description:
          "Optional: describe an existing situation, location, or NPC to anchor the encounter.",
        control: "textarea",
      },
      {
        id: "gameSystem",
        label: "Game System",
        control: "select",
        choices: [
          { value: "system-neutral", label: "System Neutral" },
          { value: "tales-of-the-valiant", label: "Tales of the Valiant" },
        ],
      },
      {
        id: "partySize",
        label: "Party Size",
        description: "Number of active player characters (1–8).",
        control: "number",
        defaultValue: 4,
        min: 1,
        max: 8,
        step: 1,
        visibleWhen: {
          optionId: "gameSystem",
          values: ["tales-of-the-valiant"],
        },
      },
      {
        id: "partyLevel",
        label: "Average Party Level",
        description: "Average character level (1–20).",
        control: "number",
        defaultValue: 3,
        min: 1,
        max: 20,
        step: 1,
        visibleWhen: {
          optionId: "gameSystem",
          values: ["tales-of-the-valiant"],
        },
      },
    ],
    defaults: {
      encounterType: "Random",
      environment: "",
      threat: "Moderate",
      tone: "",
      context: "",
      gameSystem: "system-neutral",
      partySize: 4,
      partyLevel: 3,
    },
    generate: generateEncounter,
    mapOutputToDraft: mapOutputToDraft("encounter"),
    buildPrompt: encounterPrompt,
  },
  quest: {
    id: "quest",
    label: "Quest Hook",
    description:
      "Generate a campaign-ready quest hook with a threat, complication, twist, and reward.",
    entityType: GENERATOR_ENTITY_TYPE.quest,
    defaultInstruction:
      "A playable quest hook grounded in the campaign, with a clear patron or inciting event, a concrete threat, a complication, and a meaningful reward.",
    icon: "lucide:scroll-text",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: questConfig.genres.map((value) => ({ value, label: value })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: questConfig.tones.map((value) => ({ value, label: value })),
      },
      {
        id: "scope",
        label: "Scope",
        control: "select",
        choices: questConfig.scopes.map((value) => ({ value, label: value })),
      },
      {
        id: "locationType",
        label: "Location",
        control: "select",
        choices: questConfig.locationTypes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "threat",
        label: "Threat",
        control: "select",
        choices: questConfig.threats.map((value) => ({ value, label: value })),
      },
      {
        id: "twist",
        label: "Initial Twist",
        control: "select",
        choices: questConfig.twists.map((value) => ({ value, label: value })),
      },
      {
        id: "reward",
        label: "Reward",
        control: "select",
        choices: questConfig.rewards.map((value) => ({ value, label: value })),
      },
    ],
    defaults: {
      genre: "",
      tone: "",
      scope: "",
      locationType: "",
      threat: "",
      twist: "",
      reward: "",
    },
    generate: generateQuest,
    mapOutputToDraft: mapOutputToDraft("quest"),
    buildPrompt: questPrompt,
  },
  rumour: {
    id: "rumour",
    label: "Rumour",
    description:
      "Generate a d6 table of 6 local rumours — lighter than a quest hook, each with a concrete lead the players can pursue.",
    entityType: GENERATOR_ENTITY_TYPE.rumour,
    defaultInstruction:
      "A d6 table of six local rumours grounded in the campaign, each naming a specific site, NPC, faction, or item the players can pursue, with GM-only truth notes kept separate from the player-facing text.",
    icon: "lucide:ear",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: rumourConfig.genres.map((value) => ({ value, label: value })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: rumourConfig.tones.map((value) => ({ value, label: value })),
      },
      {
        id: "dangerLevel",
        label: "Danger Level",
        control: "select",
        choices: rumourConfig.dangerLevels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "subjectFocus",
        label: "Subject Focus",
        control: "select",
        choices: rumourConfig.subjects.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "locationContext",
        label: "Settlement / Location",
        control: "text",
      },
    ],
    defaults: {
      genre: "",
      tone: "",
      dangerLevel: "",
      subjectFocus: "",
      locationContext: "",
    },
    generate: generateRumour,
    mapOutputToDraft: mapOutputToDraft("rumour"),
    buildPrompt: rumourPrompt,
  },
  puzzle: {
    id: "puzzle",
    label: "Puzzle",
    description:
      "Generate a flexible, table-ready encounter puzzle with layered clues and multiple viable solutions.",
    entityType: GENERATOR_ENTITY_TYPE.puzzle,
    defaultInstruction:
      "A thematic encounter puzzle with clear player-facing setup, GM-only solution details, layered clues, alternate approaches, and fail-forward consequences.",
    icon: "lucide:puzzle",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: puzzleConfig.genres.map((value) => ({ value, label: value })),
      },
      {
        id: "purpose",
        label: "Puzzle Purpose",
        control: "select",
        choices: puzzleConfig.purposes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "complexity",
        label: "Complexity",
        control: "select",
        choices: puzzleConfig.complexities.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "style",
        label: "Puzzle Style",
        control: "select",
        choices: puzzleConfig.styles.map((value) => ({ value, label: value })),
      },
      {
        id: "partyLevel",
        label: "Advanced: Party Level or Competence",
        control: "text",
        visibleWhen: { optionId: "system", notValues: [DEFAULT_PUZZLE_SYSTEM] },
      },
      {
        id: "playerCount",
        label: "Advanced: Exact Player Count",
        control: "number",
        visibleWhen: { optionId: "system", notValues: [DEFAULT_PUZZLE_SYSTEM] },
      },
      {
        id: "capabilities",
        label: "PC Capabilities to Make Matter",
        description:
          "Add character concepts, abilities, spells, or skills. They create opportunities, never requirements.",
        control: "textarea",
      },
      {
        id: "participationStyle",
        label: "Participation Style",
        control: "select",
        choices: puzzleConfig.participationStyles.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "failurePressure",
        label: "Failure Pressure",
        control: "select",
        choices: puzzleConfig.failurePressures.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "system",
        label: "System Tailoring",
        control: "select",
        choices: puzzleConfig.systems.map((value) => ({ value, label: value })),
      },
      {
        id: "downstreamConsequence",
        label: "Optional Downstream Consequence",
        control: "textarea",
      },
    ],
    defaults: {
      genre: "",
      purpose: "",
      complexity: "",
      style: "",
      partyLevel: "",
      playerCount: "",
      capabilities: "",
      participationStyle: "",
      failurePressure: "",
      system: DEFAULT_PUZZLE_SYSTEM,
      downstreamConsequence: "",
    },
    generate: generatePuzzle,
    mapOutputToDraft: mapOutputToDraft("puzzle"),
    buildPrompt: puzzlePrompt,
  },
  "plot-twist": {
    id: "plot-twist",
    label: "Plot Twist & Complication",
    description:
      "Reinterpret an established situation into a coherent twist, complication, and new player choices.",
    entityType: GENERATOR_ENTITY_TYPE["plot-twist"],
    defaultInstruction:
      "A coherent plot twist or complication that preserves established facts, overturns an assumption, and creates meaningful player-facing choices.",
    icon: "lucide:shuffle",
    options: [
      {
        id: "premise",
        label: "Current Situation / Premise",
        description:
          "Describe the adventure, conflict, scene, or campaign situation to reinterpret.",
        control: "textarea",
        required: true,
      },
      {
        id: "twistType",
        label: "Twist Type",
        control: "select",
        choices: plotTwistConfig.twistTypes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "impact",
        label: "Impact",
        control: "select",
        choices: plotTwistConfig.impacts.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "timing",
        label: "When It Hits",
        control: "select",
        choices: plotTwistConfig.timings.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "foreshadowing",
        label: "Fairness / Foreshadowing",
        control: "select",
        choices: plotTwistConfig.foreshadowing.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "constraints",
        label: "Avoid / Constraints",
        description:
          "Optional tropes, facts, or boundaries the result must avoid.",
        control: "textarea",
      },
    ],
    defaults: {
      premise: "",
      twistType: "Random",
      impact: "Significant",
      timing: "Any",
      foreshadowing: "Surprise me",
      constraints: "",
    },
    generate: generatePlotTwist,
    mapOutputToDraft: mapOutputToDraft("plot-twist"),
    buildPrompt: plotTwistPrompt,
  },
  villain: {
    id: "villain",
    label: "BBEG / Campaign Villain",
    description:
      "Generate a campaign-scale antagonist — goal, methods, lieutenants, an escalating plan, and consequences — not just a biography.",
    entityType: GENERATOR_ENTITY_TYPE.villain,
    defaultInstruction:
      "A campaign villain who functions as a campaign engine: a concrete goal, coherent motivation, an escalating multi-stage plan the party can discover and disrupt, and consequences whether they act or not.",
    icon: "lucide:skull",
    options: [
      {
        id: "genre",
        label: "Genre / Theme",
        control: "select",
        choices: villainConfig.genres.map((value) => ({ value, label: value })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: villainConfig.tones.map((value) => ({ value, label: value })),
      },
      {
        id: "threatScale",
        label: "Threat Scale",
        control: "select",
        choices: villainConfig.threatScales.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "archetype",
        label: "Villain Archetype",
        control: "select",
        choices: villainConfig.archetypes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "sympathy",
        label: "Degree of Sympathy / Redeemability",
        control: "select",
        choices: villainConfig.sympathyLevels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "worldRelation",
        label: "World Relation",
        control: "select",
        choices: villainConfig.worldRelations.map((value) => ({
          value,
          label: value,
        })),
      },
    ],
    defaults: {
      genre: "",
      tone: "",
      threatScale: "",
      archetype: "Random",
      sympathy: "",
      worldRelation: "Random",
    },
    generate: generateVillain,
    mapOutputToDraft: mapOutputToDraft("villain"),
    buildPrompt: villainPrompt,
  },
  world: {
    id: "world",
    label: "World",
    description:
      "Generate a detailed sci-fi planet, moon, or artificial world with places, people, tensions, and adventure hooks.",
    entityType: GENERATOR_ENTITY_TYPE.world,
    defaultInstruction:
      "A sci-fi world with a clear environmental identity, societies shaped by that environment, active conflicts, notable locations, and playable adventure hooks.",
    icon: "lucide:earth",
    options: [
      {
        id: "worldType",
        label: "World Type",
        control: "select",
        choices: worldConfig.worldTypes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "habitability",
        label: "Habitability",
        control: "select",
        choices: worldConfig.habitability.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "civilisation",
        label: "Civilisation",
        control: "select",
        choices: worldConfig.civilisations.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "societalModel",
        label: "Primary Societal Model",
        control: "select",
        visibleWhen: {
          optionId: "genre",
          notValues: ["Lancer"],
        },
        choices: worldConfig.societalModels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "worldTagOne",
        label: "World Tag 1",
        description:
          "First Stars Without Number world tag shaping the setting.",
        control: "select",
        choices: worldConfig.worldTags.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "worldTagTwo",
        label: "World Tag 2",
        description:
          "Second tag to combine with the first; choose a different pressure.",
        control: "select",
        choices: worldConfig.worldTags.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "genre",
        label: "Genre / Tone",
        control: "select",
        choices: worldConfig.genres.map((value) => ({ value, label: value })),
      },
      {
        id: "lancerWorldFrame",
        label: "Lancer World Frame",
        description:
          "Political and geographic frame for a Lancer campaign world.",
        control: "select",
        visibleWhen: { optionId: "genre", values: ["Lancer"] },
        choices: worldConfig.lancerWorldFrames.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "campaignPressure",
        label: "Campaign Pressure",
        description: "The central political or social conflict for the world.",
        control: "select",
        choices: worldConfig.campaignPressures.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "dominantFeature",
        label: "Dominant Feature",
        description:
          "Optional: a defining physical feature, mystery, or condition.",
        control: "text",
      },
    ],
    defaults: {
      worldType: "Terrestrial World",
      habitability: "Earthlike",
      civilisation: "Colony",
      societalModel: "Scientific Expedition",
      worldTagOne: "Colonized Population",
      worldTagTwo: "Local Specialty",
      genre: "Hard Sci-Fi",
      lancerWorldFrame: "Union Core World",
      campaignPressure: "Resource Access and Rationing",
      dominantFeature: "",
    },
    generate: generateWorld,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("world")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
    }),
    buildPrompt: worldPrompt,
  },
  "star-system": {
    id: "star-system",
    label: "Star System",
    description:
      "Generate a coherent sci-fi star system: star(s), major bodies, factions, resources, hazards, and a system-wide conflict or mystery.",
    entityType: GENERATOR_ENTITY_TYPE["star-system"],
    defaultInstruction:
      "A sci-fi star system that answers why anyone cares about it — clear stakes, competing factions, a strategic resource, and a system-wide conflict or mystery with playable hooks.",
    icon: "lucide:orbit",
    options: [
      {
        id: "systemType",
        label: "System Type",
        control: "select",
        choices: starSystemConfig.systemTypes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: starSystemConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "civilisationLevel",
        label: "Civilisation Level",
        control: "select",
        choices: starSystemConfig.civilisationLevels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "systemCharacter",
        label: "System Character",
        control: "select",
        choices: starSystemConfig.systemCharacters.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "scientificRealism",
        label: "Scientific Realism",
        control: "select",
        choices: starSystemConfig.scientificRealism.map((value) => ({
          value,
          label: value,
        })),
      },
    ],
    defaults: {
      systemType: "Single Star",
      genre: "Hard Sci-Fi",
      civilisationLevel: "Frontier",
      systemCharacter: "Contested",
      scientificRealism: "Grounded",
    },
    generate: generateStarSystem,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("star-system")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
      bodies: output.bodies,
      starType: output.starType,
    }),
    buildPrompt: starSystemPrompt,
  },
  constellation: {
    id: "constellation",
    label: "Constellation",
    description:
      "Generate a culturally meaningful constellation: a star pattern, an origin myth, seasonal visibility, practical use, cultural meaning, an omen, and an adventure hook.",
    entityType: GENERATOR_ENTITY_TYPE["constellation"],
    defaultInstruction:
      "A constellation a specific culture reads a clear meaning into — a shape, a myth explaining it, a mundane use (navigation, planting, migration, timekeeping), and one concrete adventure hook.",
    icon: "lucide:stars",
    options: [
      {
        id: "mode",
        label: "Mode",
        control: "select",
        choices: [
          { value: "single", label: "Single Constellation" },
          { value: "night-sky", label: "Full Night Sky (8-15)" },
        ],
      },
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: constellationConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "visualImpression",
        label: "Visual Impression",
        control: "select",
        choices: constellationConfig.visualImpressions.map((value) => ({
          value,
          label: value,
        })),
        visibleWhen: { optionId: "mode", notValues: ["night-sky"] },
      },
      {
        id: "practicalUse",
        label: "Practical Use",
        control: "select",
        choices: constellationConfig.practicalUses.map((value) => ({
          value,
          label: value,
        })),
        visibleWhen: { optionId: "mode", notValues: ["night-sky"] },
      },
      {
        id: "culturalMeaning",
        label: "Cultural Meaning",
        control: "select",
        choices: constellationConfig.culturalMeanings.map((value) => ({
          value,
          label: value,
        })),
        visibleWhen: { optionId: "mode", notValues: ["night-sky"] },
      },
    ],
    defaults: {
      mode: "single",
      genre: "Classic Fantasy",
      visualImpression: "Beast",
      practicalUse: "Navigation",
      culturalMeaning: "A deity or divine figure",
    },
    generate: generateConstellation,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("constellation")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
      pattern: output.pattern,
      interpretations: output.interpretations,
      nightSky: output.nightSky,
    }),
    buildPrompt: constellationPrompt,
  },
  "alien-race": {
    id: "alien-race",
    label: "Alien Race",
    description:
      "Generate a coherent alien species where biology, environment, psychology, society and technology visibly shape one another.",
    entityType: GENERATOR_ENTITY_TYPE["alien-race"],
    defaultInstruction:
      "An alien species that is genuinely non-human — every major biological or environmental trait should change something else about how they live, build, and deal with outsiders.",
    icon: "lucide:dna",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: alienRaceConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "generationMode",
        label: "Generation Mode",
        description:
          "Grounded keeps the species biologically plausible; Freeform unlocks crystalline, colonial, plasma and machine life.",
        control: "select",
        choices: alienRaceConfig.generationModes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "homeEnvironment",
        label: "Home Environment",
        control: "select",
        choices: alienRaceConfig.homeEnvironments.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "bodyPlan",
        label: "Body Plan",
        control: "select",
        choices: alienRaceConfig.bodyPlans.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "psychology",
        label: "Psychology",
        control: "select",
        choices: alienRaceConfig.psychologies.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "socialOrganisation",
        label: "Social Organisation",
        control: "select",
        choices: alienRaceConfig.socialOrganisations.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "technologyLevel",
        label: "Technology Level",
        control: "select",
        choices: alienRaceConfig.technologyLevels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "relationToOutsiders",
        label: "Relationship to Other Species",
        control: "select",
        choices: alienRaceConfig.relationsToOutsiders.map((value) => ({
          value,
          label: value,
        })),
      },
    ],
    defaults: {
      genre: "Hard Sci-Fi",
      generationMode: GROUNDED_MODE,
      homeEnvironment: "High-gravity world",
      bodyPlan: "Hexapodal",
      psychology: "Consensus-seeking",
      socialOrganisation: "Clan lineages",
      technologyLevel: "Interplanetary",
      relationToOutsiders: "First contact pending",
    },
    generate: generateAlienRace,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("alien-race")(output, request),
      // The species reads as one document, so both halves land in lore
      // rather than splitting across the entity's summary field.
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
    }),
    buildPrompt: alienRacePrompt,
  },
  "secret-society": {
    id: "secret-society",
    label: "Secret Society",
    description:
      "Generate a cult, sect, conspiracy, or mystery order with a public face and a campaign-changing secret.",
    entityType: GENERATOR_ENTITY_TYPE["secret-society"],
    defaultInstruction:
      "A campaign-ready secret society with doctrine, ritual, public face, hidden truth, and usable adventure hooks.",
    icon: "lucide:eye",
    options: [
      {
        id: "theme",
        label: "Theme",
        control: "select",
        choices: secretSocietyConfig.themes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: secretSocietyConfig.tones.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "scale",
        label: "Scale",
        control: "select",
        choices: secretSocietyConfig.scales.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "publicFace",
        label: "Public Face",
        control: "select",
        choices: secretSocietyConfig.publicFaces.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "dangerLevel",
        label: "Danger Level",
        control: "select",
        choices: secretSocietyConfig.dangers.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "truthRelationship",
        label: "Relationship to Truth",
        control: "select",
        choices: secretSocietyConfig.truths.map((value) => ({
          value,
          label: value,
        })),
      },
    ],
    defaults: {
      theme: "Classic Fantasy",
      tone: "Sinister",
      scale: "Local cell",
      publicFace: "Charity",
      dangerLevel: "Socially disruptive",
      truthRelationship: "Partial truth",
    },
    generate: generateSecretSociety,
    mapOutputToDraft: mapOutputToDraft("secret-society"),
    buildPrompt: secretSocietyPrompt,
  },
  "council-vote": {
    id: "council-vote",
    label: "Council Vote",
    description:
      "Generate a political vote quest: a council of named voters, each with a distinct agenda, that the party must sway before a deadline decision.",
    entityType: GENERATOR_ENTITY_TYPE["council-vote"],
    defaultInstruction:
      "A council-vote adventure with a clear proposal, deadline, voting threshold, and a named council of voters with individual stances, leverage, and investigation hooks — a political puzzle, not a fetch-quest chain.",
    icon: "lucide:gavel",
    options: [
      {
        id: "proposal",
        label: "Proposal / Desired Outcome",
        description:
          "What is being voted on, e.g. raise an army, appoint an official, open a vault, declare war.",
        control: "textarea",
      },
      {
        id: "governingBodyType",
        label: "Governing Body",
        control: "select",
        choices: COUNCIL_VOTE_BODY_TYPES.map((t) => ({ value: t, label: t })),
      },
      {
        id: "councilSize",
        label: "Council Size",
        control: "select",
        choices: COUNCIL_VOTE_SIZES.map((s) => ({
          value: s,
          label: `${s} seats`,
        })),
      },
      {
        id: "votingRule",
        label: "Voting Rule",
        control: "select",
        choices: COUNCIL_VOTE_RULES.map((r) => ({ value: r, label: r })),
      },
      {
        id: "deadline",
        label: "Deadline / Time Pressure",
        description: "Optional: when the vote is called and why it can't wait.",
        control: "text",
      },
      {
        id: "scope",
        label: "Scope",
        control: "radio",
        choices: COUNCIL_VOTE_SCOPES.map((s) => ({ value: s, label: s })),
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: COUNCIL_VOTE_TONES.map((t) => ({ value: t, label: t })),
      },
      {
        id: "antagonistInfluence",
        label: "Antagonist Influence",
        description: "How much a hostile power already controls the vote.",
        control: "select",
        choices: COUNCIL_VOTE_ANTAGONIST_INFLUENCE.map((a) => ({
          value: a,
          label: a,
        })),
      },
    ],
    defaults: {
      proposal: "",
      governingBodyType: "",
      councilSize: "5",
      votingRule: "",
      deadline: "",
      scope: "",
      tone: "",
      antagonistInfluence: "",
    },
    generate: generateCouncilVote,
    mapOutputToDraft: mapOutputToDraft("council-vote"),
    buildPrompt: councilVoteFoundationPrompt,
  },
  holiday: {
    id: "holiday",
    label: "Holiday & Festival",
    description:
      "Create a culturally grounded holiday, memorial, festival, or coherent calendar of observances.",
    entityType: GENERATOR_ENTITY_TYPE.holiday,
    defaultInstruction:
      "Create culturally grounded observances with specific traditions, social significance, and table-useful consequences.",
    icon: "lucide:calendar-heart",
    options: [
      {
        id: "scope",
        label: "Scope",
        control: "select",
        choices: holidayConfig.scopes.map((value) => ({ value, label: value })),
        defaultValue: "A culture",
      },
      {
        id: "setSize",
        label: "Calendar size",
        control: "select",
        choices: holidayConfig.setSizes.map((value) => ({
          value,
          label: value,
        })),
        defaultValue: "A calendar of 6 observances",
      },
      {
        id: "culture",
        label: "Culture or society",
        control: "textarea",
        defaultValue: "",
      },
      {
        id: "climate",
        label: "Climate and seasons",
        control: "text",
        defaultValue: "",
      },
      {
        id: "religion",
        label: "Religion or cosmology",
        control: "text",
        defaultValue: "",
      },
      {
        id: "history",
        label: "Political or historical background",
        control: "textarea",
        defaultValue: "",
      },
      {
        id: "importantPeople",
        label: "Important people",
        control: "textarea",
        defaultValue: "",
      },
      {
        id: "importantEvents",
        label: "Important events",
        control: "textarea",
        defaultValue: "",
      },
      {
        id: "tone",
        label: "Tone",
        control: "select",
        choices: holidayConfig.tones.map((value) => ({ value, label: value })),
        defaultValue: "Mixed",
      },
      {
        id: "includeControversial",
        label: "Include a controversial or secret observance",
        control: "checkbox",
        defaultValue: false,
      },
    ],
    defaults: { ...holidayConfig },
    generate: generateHoliday,
    mapOutputToDraft: mapOutputToDraft("holiday"),
    buildPrompt: holidayPrompt,
  },
  heist: {
    id: "heist",
    label: "Heist",
    description:
      "Generate a playable score: a prize with a practical catch, three layered security rings, an escalating alarm track, and a getaway whose original plan has already failed.",
    entityType: GENERATOR_ENTITY_TYPE.heist,
    defaultInstruction:
      "A table-ready heist with a concrete objective, actionable casing intel, three security rings that each allow multiple approaches, a five-state alarm track, three complications with a trigger, a compromised getaway, and flashback opportunities the players may establish.",
    icon: "lucide:key-round",
    options: [
      {
        id: "heistType",
        label: "Heist Type",
        control: "select",
        choices: heistConfig.heistTypes.map((t) => ({ value: t, label: t })),
      },
      {
        id: "targetScale",
        label: "Target Scale",
        description:
          "How well defended the target is — a single building, a funded institution, or somewhere nobody has ever robbed.",
        control: "radio",
        choices: heistConfig.targetScales.map((s) => ({ value: s, label: s })),
      },
      {
        id: "targetType",
        label: "Target",
        description: "Optional: the kind of place being hit.",
        control: "text",
      },
      {
        id: "prize",
        label: "The Prize",
        description:
          "Optional: what the crew is after. Left blank, the generator picks something that fits the target.",
        control: "textarea",
      },
    ],
    defaults: {
      heistType: "",
      targetScale: "",
      targetType: "",
      prize: "",
    },
    generate: generateHeist,
    mapOutputToDraft: mapOutputToDraft("heist"),
    buildPrompt: heistPrompt,
  },
  creature: {
    id: "creature",
    label: "Creature",
    description:
      "Generate memorable beasts, monsters, alien fauna, constructs, spirits, or mounts with ecology, signs, tactics, and adventure hooks.",
    entityType: GENERATOR_ENTITY_TYPE["creature"],
    defaultInstruction:
      "A distinctive creature or monster grounded in the setting's ecology — with concrete appearance, signs, abilities, weaknesses, encounter behaviour, and adventure hooks beyond just fighting it.",
    icon: "lucide:paw-print",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: creatureConfig.genres.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "category",
        label: "Category / Origin",
        control: "select",
        choices: creatureConfig.categories.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "threatLevel",
        label: "Threat Level",
        control: "select",
        choices: creatureConfig.threatLevels.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "size",
        label: "Size",
        control: "select",
        choices: creatureConfig.sizes.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "temperament",
        label: "Intelligence / Temperament",
        control: "select",
        choices: creatureConfig.temperaments.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "habitat",
        label: "Habitat",
        control: "select",
        choices: creatureConfig.habitats.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "ecologicalRole",
        label: "Ecological Role",
        control: "select",
        choices: creatureConfig.ecologicalRoles.map((value) => ({
          value,
          label: value,
        })),
      },
      {
        id: "gameSystem",
        label: "Game System",
        control: "select",
        choices: [
          { value: "system-neutral", label: "System Neutral" },
          { value: "tales-of-the-valiant", label: "Tales of the Valiant" },
        ],
        defaultValue: "system-neutral",
      },
    ],
    defaults: {
      genre: "Classic Fantasy",
      category: creatureConfig.categories[0],
      threatLevel: creatureConfig.threatLevels[0],
      size: creatureConfig.sizes[0],
      temperament: creatureConfig.temperaments[0],
      habitat: creatureConfig.habitats[0],
      ecologicalRole: creatureConfig.ecologicalRoles[0],
      gameSystem: "system-neutral",
    },
    generate: generateCreature,
    mapOutputToDraft: mapOutputToDraft("creature"),
    buildPrompt: creaturePrompt,
  },
  "random-table": {
    id: "random-table",
    label: "Random Roll Table",
    description:
      "Generate an atmospheric, world-grounded random roll table populated with your vault's lore and nested table references.",
    entityType: GENERATOR_ENTITY_TYPE["random-table"],
    defaultInstruction:
      "A thematic random roll table with specific, evocative entries grounded in the world's factions, locations, and characters.",
    icon: "lucide:dices",
    options: [
      {
        id: "topic",
        label: "Table Topic / Purpose",
        description:
          "What happens when someone rolls this table (e.g. Docklands Encounters, Dungeon Rumors)",
        control: "text",
        required: true,
      },
      {
        id: "count",
        label: "Entry Count",
        control: "number",
        defaultValue: 10,
      },
    ],
    defaults: {
      topic: "",
      count: 10,
    },
    generate: (
      request: GeneratorRunRequest,
      rawText?: string,
    ): GeneratorOutput => {
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as Partial<GeneratorOutput>;
          if (
            typeof parsed.title === "string" &&
            typeof parsed.summary === "string" &&
            typeof parsed.lore === "string"
          ) {
            return {
              title: parsed.title,
              summary: parsed.summary,
              lore: parsed.lore,
              content:
                typeof parsed.content === "string"
                  ? parsed.content
                  : parsed.lore,
              labels: Array.isArray(parsed.labels)
                ? parsed.labels
                : ["random-table", "table"],
              connections: parsed.connections ?? [],
            };
          }
        } catch {
          // Fall through to parseRandomTableResponse
        }
        const parsedTable = parseRandomTableResponse(rawText);
        return {
          title: parsedTable.title,
          summary:
            parsedTable.description ??
            `Random table for ${optionString(request, "topic", "encounters")}.`,
          lore: parsedTable.entries
            .map((e, idx) => `${idx + 1}. ${e.text}`)
            .join("\n"),
          content: parsedTable.entries
            .map((e, idx) => `${idx + 1}. ${e.text}`)
            .join("\n"),
          labels: ["random-table", "table"],
        };
      }
      const fallback = generateRandomTableLocal({
        topic: optionString(request, "topic", "Random Events & Encounters"),
        count:
          typeof request.options.count === "number"
            ? request.options.count
            : 10,
        theme: request.themeId,
      });
      return {
        title: fallback.title,
        summary: fallback.description ?? `Random table for ${fallback.title}.`,
        lore: fallback.entries
          .map((e, idx) => `${idx + 1}. ${e.text}`)
          .join("\n"),
        content: fallback.entries
          .map((e, idx) => `${idx + 1}. ${e.text}`)
          .join("\n"),
        labels: ["random-table", "table"],
      };
    },
    mapOutputToDraft: mapOutputToDraft("random-table"),
    buildPrompt: randomTablePrompt,
  },
  tome: {
    id: "tome",
    label: "Tome & Forbidden Book",
    description:
      "Generate grimoires, occult treatises, heretical chronicles, research logs, and dangerous manuscripts with physical provenance, hazardous study costs, and adventure hooks.",
    entityType: GENERATOR_ENTITY_TYPE.tome,
    defaultInstruction:
      "An evocative, historically grounded tome or forbidden manuscript with binding and physical condition, provenance, translated excerpt, actionable revelations, study hazards, and adventure hooks.",
    icon: "lucide:book-marked",
    options: [
      {
        id: "tomeType",
        label: "Type of Book",
        control: "select",
        choices: tomeConfig.tomeTypes.map((t) => ({ value: t, label: t })),
      },
      {
        id: "format",
        label: "Format & Binding",
        control: "select",
        choices: tomeConfig.formats.map((f) => ({ value: f, label: f })),
      },
      {
        id: "rarity",
        label: "Rarity / Edition",
        control: "select",
        choices: tomeConfig.rarities.map((r) => ({ value: r, label: r })),
      },
      {
        id: "custodian",
        label: "Current Custodian",
        control: "select",
        choices: tomeConfig.custodians.map((c) => ({ value: c, label: c })),
      },
      {
        id: "primaryHazard",
        label: "Primary Hazard / Cost",
        control: "select",
        choices: tomeConfig.primaryHazards.map((h) => ({ value: h, label: h })),
      },
      {
        id: "language",
        label: "Language / Script",
        control: "select",
        choices: tomeConfig.languages.map((l) => ({ value: l, label: l })),
      },
    ],
    defaults: {
      tomeType: "",
      format: "",
      rarity: "",
      custodian: "",
      primaryHazard: "",
      language: "",
    },
    generate: generateTome,
    mapOutputToDraft: mapOutputToDraft("tome"),
    buildPrompt: tomePrompt,
  },
  "point-crawl": {
    id: "point-crawl",
    label: "Point Crawl",
    description:
      "Generate an interconnected point-of-interest network with branching routes, loops, secret shortcuts, and key-before-lock gates.",
    entityType: GENERATOR_ENTITY_TYPE["point-crawl"],
    defaultInstruction:
      "An interconnected point crawl network of 6-15 locations with distinct travel routes, terrain hazards, signposts, loops, secret shortcuts, and key-before-lock progression.",
    icon: "lucide:waypoints",
    options: [
      {
        id: "scale",
        label: "Scale",
        control: "select",
        choices: pointCrawlConfig.scales.map((s) => ({ value: s, label: s })),
      },
      {
        id: "pointCount",
        label: "Number of Locations",
        control: "select",
        choices: pointCrawlConfig.pointCounts.map((count) => ({
          value: String(count),
          label: `${count} Locations`,
        })),
      },
      {
        id: "density",
        label: "Route Interconnection",
        control: "select",
        choices: pointCrawlConfig.densities.map((density) => ({
          value: density,
          label: density,
        })),
      },
      {
        id: "dangerLevel",
        label: "Danger Level",
        control: "select",
        choices: pointCrawlConfig.dangerLevels.map((level) => ({
          value: level,
          label: level,
        })),
      },
      {
        id: "secretFrequency",
        label: "Secret Routes & Shortcuts",
        control: "select",
        choices: pointCrawlConfig.secretFrequencies.map((frequency) => ({
          value: frequency,
          label: frequency,
        })),
      },
    ],
    defaults: {
      scale: "Wilderness",
      pointCount: "8",
      density: "Balanced branching",
      dangerLevel: "Moderate / Hazardous",
      secretFrequency: "Standard (1-2 secret routes)",
    },
    generate: generatePointCrawl,
    mapOutputToDraft: (output, request) => ({
      ...mapOutputToDraft("point-crawl")(output, request),
      lore: [output.content, output.lore].filter(Boolean).join("\n\n"),
    }),
    buildPrompt: pointCrawlPrompt,
  },
  "one-shot": {
    id: "one-shot",
    label: "One-Shot Adventure Builder",
    description:
      "Build a run-ready, timed one-shot: scenes with minute budgets, NPCs, clues with multiple routes, endings and a one-page GM cheat sheet.",
    entityType: GENERATOR_ENTITY_TYPE["one-shot"],
    defaultInstruction:
      "A run-ready, single-session one-shot adventure with a timed scene budget, multiple clue routes, clear GM adjudication notes, and a central hidden truth.",
    icon: "lucide:hourglass",
    options: [
      {
        id: "genre",
        label: "Genre",
        control: "select",
        choices: [
          { value: "", label: "Match campaign theme" },
          ...oneShotConfig.genres.map((g) => ({ value: g, label: g })),
        ],
        defaultValue: "",
      },
      {
        id: "durationHours",
        label: "Session length",
        control: "select",
        choices: oneShotConfig.durations.map((hours) => ({
          value: String(hours),
          label: `${hours} hours`,
        })),
        defaultValue: "3",
      },
      {
        id: "partySize",
        label: "Players",
        control: "select",
        choices: oneShotConfig.partySizes.map((size) => ({
          value: String(size),
          label: `${size} players`,
        })),
        defaultValue: "4",
      },
      {
        id: "emphasis",
        label: "Adventure emphasis",
        control: "select",
        choices: oneShotConfig.emphases.map((e) => ({ value: e, label: e })),
        defaultValue: "Investigation / mystery",
      },
      {
        id: "structure",
        label: "Structure",
        control: "select",
        choices: oneShotConfig.structures.map((s) => ({ value: s, label: s })),
        defaultValue: "Three-act",
      },
      {
        id: "system",
        label: "System",
        description:
          "The adventure never includes stat blocks, DCs or rules text. You add the mechanics for your system.",
        control: "select",
        choices: oneShotConfig.systems.map((s) => ({ value: s, label: s })),
        defaultValue: "System-neutral",
      },
      {
        id: "partyLevel",
        label: "Level or tier",
        control: "text",
        defaultValue: "",
        visibleWhen: {
          optionId: "system",
          notValues: ["System-neutral"],
        },
      },
      {
        id: "tone",
        label: "Tone",
        control: "text",
        defaultValue: "",
      },
      {
        id: "premise",
        label: "Starting premise",
        control: "textarea",
        defaultValue: "",
      },
      {
        id: "boundaries",
        label: "Content boundaries",
        control: "textarea",
        defaultValue: "",
      },
    ],
    defaults: {
      genre: "",
      durationHours: "3",
      partySize: "4",
      emphasis: "Investigation / mystery",
      structure: "Three-act",
      system: "System-neutral",
      partyLevel: "",
      tone: "",
      premise: "",
      boundaries: "",
    },
    generate: generateOneShotCampaign,
    mapOutputToDraft: mapOutputToDraft("one-shot"),
    buildPrompt: oneShotPrompt,
  },
};

function generateOneShotCampaign(
  request: GeneratorRunRequest,
): GeneratorOutput {
  const output = generateOneShotLocal(oneShotOptionsFromRequest(request));
  return {
    title: output.title,
    summary: output.summary ?? "",
    content: output.content,
    lore: output.lore,
    labels: output.labels,
    oneShot: output.oneShot,
    oneShotMeta: { aiFallback: Boolean(request.useAI) },
  };
}

function oneShotPrompt(request: GeneratorRunRequest): string {
  const resolved = resolveOneShot(oneShotOptionsFromRequest(request));
  const vault = buildOneShotStageVaultBlocks(request);
  return corePrompt(resolved, "", vault.core).userMessage;
}

function generateBusinessCampaign(
  request: GeneratorRunRequest,
): GeneratorOutput {
  return businessGeneratorOutput(
    generateBusinessLocal(businessOptionsFromRequest(request)),
  );
}

function businessPrompt(request: GeneratorRunRequest): string {
  return businessStageMessage(
    "identity",
    resolveBusinessOptions(businessOptionsFromRequest(request)),
  );
}

/** Look up a generator definition, throwing for unknown ids. */
export function getGenerator(id: string): CampaignGeneratorDefinition {
  if (!isSupportedGenerator(id)) throw new UnsupportedGeneratorError(id);
  return REGISTRY[id];
}

export function isSupportedGenerator(id: string): id is GeneratorId {
  return (SUPPORTED_GENERATOR_IDS as readonly string[]).includes(id);
}

/** The fallback generation brief for a generator (used when no user input). */
export function getDefaultInstruction(id: GeneratorId): string {
  return REGISTRY[id].defaultInstruction;
}

/** All supported generator definitions, in display order. */
export function listGenerators(): CampaignGeneratorDefinition[] {
  return SUPPORTED_GENERATOR_IDS.map((id) => REGISTRY[id]);
}
