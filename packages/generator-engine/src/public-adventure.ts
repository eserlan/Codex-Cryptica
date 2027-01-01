import { withPublicCreativeCue } from "./public-creative-diversity";
/**
 * Public Adventure Idea Generator — framework-free, theme-aware.
 *
 * Generates structured, situation-based adventure concepts with dramatic
 * ingredients, key actors, and multiple possible outcomes using Codex
 * Cryptica's world theme system.
 *
 * Mirrors the dungeon generator's product boundary: the generator owns the
 * adventure concept and dramatic ingredients; a later Adventure Builder
 * owns the playable graph/structure.
 *
 * The generator answers:
 *   What is this adventure about, who is involved, what is happening,
 *   and why should the players care?
 *
 * It does not generate a fixed scene-by-scene plot or railroaded sequence.
 * Output describes a situation with multiple avenues of action.
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
import { NAME_BAN_PROMPT } from "./public-npc";
import { collectBannedOrReusedNameProblems } from "./adventure-name";
import {
  castNameEntries,
  similarCastNameProblems,
} from "./adventure/adventure-cast-names";
import { type Rng, defaultRng } from "./random-utils";
import { asArray, asRecord, parseFencedJson } from "./llm-response-utils";
import { themeIdToLabel } from "./public-faction-constants";
import {
  adventureConfig,
  forAdventureGenre,
  adventureGenreKey,
  forAdventureGenreTables,
} from "./public-adventure-constants";
import {
  avoidNamesExcludingContext,
  extractProperNouns,
  formatCampaignContextBlock,
  rulesOutDeadline,
  statesDeadline,
} from "./campaign-context";
import {
  type AdventureScaleId,
  type AdventureScaleProfile,
  beatActOrderProblem,
  withoutRepeatedActInLine,
  withoutRepeatedActLabel,
  buildActFraming,
  buildPremiseAmbitionDirectives,
  isAssetCentricPremise,
  MAX_CAST_DILEMMAS,
  resolveAdventurePrepMode,
  resolveAdventureScaleProfile,
} from "./adventure/adventure-scale";
import { buildHorizonModeDirective } from "./adventure/adventure-horizon-prompts";
import { isPartyName } from "./adventure/adventure-staged-route-hints";
import { findMetaTermProblems } from "./adventure/adventure-status-labels";
import { buildScenarioDocumentFromStages } from "./adventure/adventure-scenario-doc";
import {
  type LocalAdventurePlan,
  buildLocalAdventurePlan,
  renderLocalAdventurePlan,
} from "./adventure/adventure-local-builder";
import {
  renderAdventureOutput,
  type RenderAdventureDocumentInput,
  type RenderedClimaxSetPiece,
  type RenderedEscalationBeat,
  type RenderedLocationInput,
  type RenderedNpcInput,
} from "./adventure/adventure-local-renderer";
import { renderAdventureScenarioToOutput } from "./adventure/adventure-scenario-renderer";
import {
  ADVENTURE_WRITING_RULES,
  COLD_OPEN_RULE,
  THREAT_DETAIL_RULE,
  drawVillainDrivers,
  villainDriversLine,
} from "./adventure/adventure-writing-rules";
import {
  type AdventureVariety,
  adventureVarietyBlock,
  drawAdventureVariety,
} from "./adventure/adventure-variety";
import type { AdventureAngles } from "./adventure/adventure-angle-draw";
import {
  ADVENTURE_CONTENT_RULES,
  secretRepeatsClueProblems,
} from "./adventure/adventure-content-rules";
import {
  ONE_PASS_SLOT_FIELD,
  ONE_PASS_STRUCTURE_FIELD,
  applyOnePassStructure,
  buildOnePassSkeleton,
  onePassStructureBlock,
} from "./adventure/adventure-one-pass-structure";
import {
  buildClockSpec,
  buildRouteSummary,
  clockLine,
  routesLine,
  slotNames,
} from "./adventure/adventure-structure-slots";
import { readDiscoveryClauses } from "./adventure/adventure-discovery-line";
import type { DiscoveryTableRow } from "./adventure/adventure-topology-tables";
import type {
  AdventureClockSpec,
  AdventurePrepMode,
  AdventureRouteSummary,
} from "./adventure/adventure-scenario-types";
import type { Skeleton } from "./adventure/adventure-skeleton";
import {
  type AdventureScenarioGraph,
  type StageStructure,
  analyzeScenarioGraph,
  buildScenarioGraphFromMarkdown,
  buildScenarioGraphFromStages,
} from "./adventure/adventure-scenario-graph";

export { adventureConfig, forAdventureGenre };
export { loadAdventureAngles } from "./adventure/adventure-angle-draw";

export interface AdventureGeneratorOptions {
  themeId?: string;
  genre?: string;
  archetype?: string;
  scale?: string;
  tone?: string;
  seed?: string;
  instruction?: string;
  /**
   * Free-text world/campaign background from the form's context field.
   * Background, not subject: the seed says what the adventure is about, this
   * says what world it sits in.
   */
  campaignContext?: string;
  /** Names already used elsewhere in this session. */
  avoidNames?: string[];
  /** Story ideas to draw from, from `loadAdventureAngles`; without them the prompt has none. */
  angles?: AdventureAngles;
  /** Keys of the story ideas used before (`variety.angleKey`), most recent first. */
  usedAngles?: string[];
  /** Full upfront prep vs Act I detailed + Acts II-IV Horizon sketches. */
  prepMode?: AdventurePrepMode;
}

export interface ResolvedAdventure {
  themeId: string;
  genre: string;
  archetype: string;
  scale: string;
  scaleId?: AdventureScaleId;
  tone: string;
  title: string;
  premise: string;
  initialSituation: string;
  primaryObjective: string;
  pressure: string;
  primaryPressure: string;
  secondaryPressure?: string;
  keyLocations: string[];
  npcRoles: string[];
  threats: string[];
  discoveries: string[];
  complications: string[];
  rewards: string[];
  outcomes: string[];
  hooks: string[];
  localPlan?: LocalAdventurePlan;
}

export interface AdventurePrompt {
  systemInstruction: string;
  userMessage: string;
  /**
   * The setting, given situation and seeds: `userMessage` without the JSON
   * schema. The staged route reuses it in every stage.
   */
  briefing: string;
  resolved: ResolvedAdventure;
  /**
   * The structure the one-pass `userMessage` fixes as slots (#6099). Pass it
   * to `parseAdventureResponseDetailed` so the reply is checked against it.
   */
  skeleton: Skeleton;
  /** Candidate villain drivers drawn for Stage 1 and one-pass (#6217). */
  villainDrivers?: string[];
  /** The story angle and names drawn for this adventure (#6227). */
  variety?: AdventureVariety;
}

/**
 * Coerce a narrative field to a string, accepting an array of strings.
 * Mirrors the dungeon generator's narrativeText() helper.
 */
function narrativeText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    return value
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .join(" ");
  }
  return "";
}

/**
 * Coerce a list-shaped field, accepting strings or `{ title, text }` objects.
 */
function narrativeList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => {
        if (typeof v === "string") return v.trim();
        if (v && typeof v === "object") {
          const obj = v as Record<string, unknown>;
          const t = typeof obj.title === "string" ? obj.title.trim() : "";
          const body = typeof obj.text === "string" ? obj.text.trim() : "";
          if (t && body) return `**${t.replace(/\*\*/g, "")}**: ${body}`;
          return t || body;
        }
        return "";
      })
      .filter((v) => v.length > 0);
  }
  const text = narrativeText(value);
  return text ? [text] : [];
}

function resolveAdventure(
  options: AdventureGeneratorOptions,
  rng: Rng = defaultRng,
): ResolvedAdventure {
  const themeId = options.themeId || "fantasy";
  const genre = options.genre || themeIdToLabel[themeId] || "Classic Fantasy";

  const archetype =
    options.archetype ||
    forAdventureGenre(adventureConfig.archetypesByGenre, genre)[
      Math.floor(
        rng() *
          forAdventureGenre(adventureConfig.archetypesByGenre, genre).length,
      )
    ] ||
    "Investigation & Mystery";
  const scale =
    options.scale ||
    adventureConfig.scales[Math.floor(rng() * adventureConfig.scales.length)] ||
    adventureConfig.scales[0]!;
  const tone =
    options.tone ||
    forAdventureGenre(adventureConfig.tonesByGenre, genre)[
      Math.floor(
        rng() * forAdventureGenre(adventureConfig.tonesByGenre, genre).length,
      )
    ] ||
    "Heroic & High Stakes";

  const profile = resolveAdventureScaleProfile(scale);
  const prepMode = resolveAdventurePrepMode(profile.label, options.prepMode);
  const localPlan = buildLocalAdventurePlan(
    {
      themeId,
      genre,
      archetype,
      scale: profile.label,
      tone,
      seed: options.seed,
      prepMode,
    },
    rng,
  );

  return {
    themeId,
    genre,
    archetype,
    scale: profile.label,
    scaleId: profile.id,
    tone,
    title: localPlan.title,
    premise: localPlan.premise,
    initialSituation: localPlan.initialSituation,
    primaryObjective: localPlan.primaryObjective,
    pressure: localPlan.pressure,
    primaryPressure: localPlan.primaryPressure,
    secondaryPressure: localPlan.secondaryPressure,
    keyLocations: localPlan.keyLocationSummaries,
    npcRoles: localPlan.npcSummaries,
    threats: localPlan.threats,
    discoveries: localPlan.discoveries,
    complications: localPlan.complications,
    rewards: localPlan.rewards,
    outcomes: localPlan.outcomes,
    hooks: localPlan.hooks,
    localPlan,
  };
}

/**
 * Render an already-resolved adventure as the public document.
 *
 * Split out from generateAdventureLocal so a rejected AI response can fall
 * back to the exact foundation the prompt was built from.
 */
function renderResolvedAdventure(
  adventure: ResolvedAdventure,
): PublicGeneratorOutput {
  if (adventure.localPlan) {
    return renderLocalAdventurePlan(adventure.localPlan, {
      genre: adventure.genre,
      archetype: adventure.archetype,
    });
  }
  const output = renderAdventureOutput({
    title: adventure.title,
    summary: adventure.premise,
    genre: adventure.genre,
    archetype: adventure.archetype,
    initialSituation: adventure.initialSituation,
    primaryObjective: adventure.primaryObjective,
    keyLocations: adventure.keyLocations,
    npcs: adventure.npcRoles,
    threats: adventure.threats,
    discoveries: adventure.discoveries,
    complications: adventure.complications,
    rewards: adventure.rewards,
    outcomes: adventure.outcomes,
    hooks: adventure.hooks,
  });
  return {
    ...output,
    adventureGraph: buildScenarioGraphFromMarkdown(output),
  };
}

/**
 * Generate a local, offline adventure concept without network or LLM calls.
 */
export function generateAdventureLocal(
  options: AdventureGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  return renderResolvedAdventure(resolveAdventure(options, rng));
}

/**
 * Terms that signal a trackable clock. Shared between the prompt-side
 * expectations and the response validation below.
 */
const CLOCK_TERMS = [
  "hour",
  "dawn",
  "dusk",
  "solstice",
  "equinox",
  "midnight",
  "eclipse",
  "day",
  "clock",
  "timer",
  "deadline",
  "expire",
];

/**
 * Broader pressure vocabulary. A primary objective that adopted a seed's
 * deadline will almost always contain one of these, even when it phrases the
 * clock in the seed's own words ("before the food riot") rather than in
 * calendar terms. Kept deliberately wide — this backs a validation check that
 * triggers a retry, so false positives cost a round-trip.
 */
const PRESSURE_SIGNAL_TERMS = [
  ...CLOCK_TERMS,
  "before",
  "unless",
  "until",
  "within",
  "race",
  "escalat",
  "spread",
  "collapse",
  "riot",
  "starv",
  "sabotage",
  "pressure",
  "window",
];

/**
 * The free text the user supplied, seed and campaign context together.
 * Both pin the names they introduce, so both must be excluded from the
 * session avoid-list — otherwise the prompt says "keep this name" and
 * "pick a different name" about the same word.
 */
export function userSuppliedText(options: AdventureGeneratorOptions): string {
  return [options.seed, options.campaignContext]
    .filter((text): text is string => Boolean(text?.trim()))
    .join("\n");
}

/**
 * Format a user-supplied seed as binding fact.
 *
 * The mechanical seeds below are explicitly disposable — the prompt tells the
 * model to interpret them and not quote them back. A seed the user typed or
 * handed over from another generator is the opposite: its proper nouns and its
 * stated deadline are the whole reason they chose it, so they get their own
 * block that overrides the reinterpretation licence.
 */
function formatUserSeedBlock(seed: string): string {
  const trimmed = seed.trim();
  const properNouns = extractProperNouns(trimmed);
  return [
    `GIVEN SITUATION — supplied by the user. This is NOT a creative seed to`,
    `reinterpret. Treat every detail below as established fact:`,
    `"""`,
    trimmed,
    `"""`,
    `- The adventure must be ABOUT this situation. Build outward from it; do not`,
    `  replace it with a different premise that merely shares a genre.`,
    ...(properNouns.length > 0
      ? [
          `- These names are fixed. Use each one spelled exactly as written, and do`,
          `  not rename, translate, or substitute them. The name restrictions and`,
          `  "already used elsewhere" list do NOT apply to them:`,
          ...properNouns.map((n) => `  - ${n}`),
        ]
      : []),
    ...(statesDeadline(trimmed)
      ? [
          `- This situation states its own deadline or consequence. That IS the`,
          `  adventure's primary pressure — do not invent a different one. Carry it`,
          `  into primaryObjective as the trackable clock, in the situation's own`,
          `  terms, and let it drive the threats and complications.`,
        ]
      : []),
    ...(rulesOutDeadline(trimmed)
      ? [
          `- This situation says there is no deadline. Do not add one: no countdown`,
          `  and no time limit. Let what the situation puts at risk be the`,
          `  pressure in primaryObjective.`,
        ]
      : []),
  ].join("\n");
}

/**
 * Format the mechanical seeds for the AI prompt.
 * Deliberately withholds locally-generated prose — seeds are starting points
 * to interpret; the structure is the part that must not move.
 */
function formatAdventureSeeds(
  adventure: ResolvedAdventure,
  avoidNames: string[] = [],
  pressureComesFromSeed = false,
  seedText?: string,
): string {
  const profile = resolveAdventureScaleProfile(adventure.scale);
  const assetCentric = isAssetCentricPremise(adventure.archetype, seedText);

  return [
    `Creative seeds — starting points to interpret. Write your own prose from these;`,
    `do NOT quote them back or treat them as finished text.`,
    `- Archetype: ${adventure.archetype}`,
    `- Tone: ${adventure.tone}`,
    `- ${buildPremiseAmbitionDirectives(profile, {
      genre: adventure.genre,
      archetype: adventure.archetype,
      seed: seedText,
    })}`,
    `- ${buildActFraming(profile)}`,
    `- Premise Mode: ${
      assetCentric
        ? "Asset-centric custody stakes (track Essential/Expendable/Optional/Secretly Critical assets)."
        : "Non-asset dramatic premise (do NOT force split-MacGuffin cargo fetch quests unless the seed demands it)."
    }`,
    // A randomly drawn pressure would contradict the deadline the user's own
    // situation already states — and some draws say so outright ("No immediate
    // deadline..."). The given situation wins.
    ...(pressureComesFromSeed
      ? [
          `- Pressure: taken from the GIVEN SITUATION above. Ignore any other`,
          `  pressure source; do not soften or replace it.`,
        ]
      : [
          `- Primary Pressure: ${adventure.primaryPressure}`,
          ...(adventure.secondaryPressure
            ? [
                `- Secondary Interacting Pressure: ${adventure.secondaryPressure}`,
              ]
            : []),
        ]),
    `- ${profile.keyLocations.min}-${profile.keyLocations.max} key locations. One could be: ${adventure.keyLocations[0]}`,
    ``,
    `Structure — fixed. Honour these exactly for ${profile.label}.`,
    `- EXACTLY one in-medias-res Cold Open + Initial Situation.`,
    `- EXACTLY one primary objective with a clear pressure source (<= 550 chars).`,
    `- ${profile.keyLocations.min}-${profile.keyLocations.max} key locations with explicit connectsTo routes (at least 1 unlocked entry, >= 2 converging paths into the Crucible).`,
    `- ${profile.npcs.min}-${profile.npcs.max} important NPCs or factions with at least ${profile.minDistinctAgendas} distinct agendas and opposing links.`,
    `- ${profile.threats.min}-${profile.threats.max} threats or antagonists.`,
    `- ${profile.discoveries.min}-${profile.discoveries.max} clues, secrets, or discoveries (any unlocking clue must be reachable BEFORE the gate it opens).`,
    `- ${profile.escalationBeats.min}-${profile.escalationBeats.max} escalation beats across the adventure's acts.`,
    `- ${profile.climaxSetPieces.target} climax crucible set-piece(s).`,
    `- ${profile.complications.min}-${profile.complications.max} complications or escalating pressures.`,
    `- ${profile.outcomes.min}-${profile.outcomes.max} possible outcomes (non-linear world end-states).`,
    `- ${profile.hooks.min}-${profile.hooks.max} adventure hooks.`,
    ...(avoidNames.length > 0
      ? [
          ``,
          `Already used elsewhere in this session — pick different names:`,
          ...avoidNames.map((n) => `- ${n}`),
        ]
      : []),
  ].join("\n");
}

/**
 * Build the AI prompt for generating an Adventure concept via LLM.
 */
export function buildAdventurePrompt(
  options: AdventureGeneratorOptions,
  rng: Rng = defaultRng,
): AdventurePrompt {
  const adventure = resolveAdventure(options, rng);
  const profile = resolveAdventureScaleProfile(adventure.scale);
  const prepMode = resolveAdventurePrepMode(profile.label, options.prepMode);
  const genreHint = forAdventureGenreTables(adventure.genre).hint;

  const systemInstruction = `You are a master worldbuilder and TTRPG adventure designer. You write original ${adventure.genre} adventure concepts that a GM can run at the table.

You will be given creative seeds and a fixed structure. The seeds are raw material — interpret them, build on them, and write your own prose. Do not quote them back. The structure (one initial situation, one primary objective, scale-matched counts of locations, NPCs, threats, discoveries, escalation beats, climax crucible, complications, outcomes, hooks) is fixed and must be honoured precisely.

A "GIVEN SITUATION" block, when one is present, is the exception to that licence: it is user-supplied fact, not raw material. Its named people, places, and organisations must survive into the adventure exactly as written, and any deadline it states is the adventure's pressure. Follow the instructions inside that block over any general guidance here that conflicts with them.

Everything else is yours to invent: the adventure's title, specific names for locations and NPCs, the exact nature of the clues and complications, and the texture of the possible outcomes. Make them specific to this adventure rather than generic to the genre, and make the whole document internally consistent — the initial situation should explain why the objective is urgent, the threats should explain why it is dangerous, and the discoveries should reward the players for engaging with the world.

Write the "throughline" field first and let it govern everything else. It is ONE sentence covering what or who set events in motion, what is at stake, and how that leads to the initial situation, primary objective, and outcomes. Every later field must be consistent with it.

Critical Structural Guidelines for Playability & Global Causal Coherence:
1. SCENARIO-PATH GLOBAL CONSISTENCY PASS (The Primary Rule): After generating all elements, perform a scenario-path consistency pass. Trace where the objective physically is, how the players can reach it, which locations provide prerequisites or alternate routes, and how they escape. Every required transition between locations must be explicit in connectsTo. Lock-before-key invariant: any gated location L must have its unlocking clue or ally reachable without entering L first. Any essential place mentioned in another element — especially the objective location, climax, or target — MUST exist explicitly as its own key location card.
2. PRIORITISE CAUSAL COHERENCE OVER IDEA CONFETTI: Every major element (locations, NPCs, threats, clues, complications, rewards) must EARN its place through causal relationships. Prefer fewer, deeply interconnected ideas over many unrelated clever details. Avoid isolated flavour details that do not affect play.
3. IN-MEDIAS-RES COLD OPEN & 4-BEAT TABLE CRAFT: Open with a vivid, playable Cold Open scene (no third-person executive summaries). Give every Location a concrete Set-Piece / Hazard, Connections and Leverage; give every NPC/Faction a Drive & Faction, Active Move, and Secret & Leverage. Give a Dilemma to at most ${MAX_CAST_DILEMMAS} locations or NPCs in total, where the choice matters most, and leave the rest empty.
4. LEGITIMATE DILEMMAS BETWEEN COMPETING PRIORITIES: Prefer dilemmas between two legitimate priorities, costs, risks, or opportunities (e.g. save time vs. preserve secret, help oppressed locals vs. secure patron payout, save the artifact vs. save an innocent life). Avoid manufacturing dilemmas by making one option gratuitously cruel or merely offering two tactical methods for solving the same obstacle.
5. ACTIONABLE CLUES & SECRETS: Clues and secrets MUST change the players' available actions, understanding of a decision, or consequences. Do not include revelations solely for flavour.
6. SITUATION NETWORK, NOT A PLOT SEQUENCE: Provide multiple viable routes to make progress. At least two distinct routes or clue unlocks must converge on the Climax Crucible so no single point of failure creates a chokepoint softlock.
7. TITLE & ENVIRONMENT CONSISTENCY: Ensure the title matches the environment and premise (e.g. do not call an adventure 'The Drowned Heir' if it takes place in a frozen mountain pass with no water, unless the prose explicitly justifies the title).
8. DYNAMIC PRESSURE & STAKES (Primary + Secondary Pressure):
   - Pressure answers 'What makes inaction, delay, or a bad choice costly?' using clear pressure sources (e.g. Countdown/Deadline, Rival Race, Dwindling Resource, Active Pursuit/Hunt, Cover-Up/Evidence Decay, Escalating Crisis, Institutional Crackdown, Fragile Relationship, Opportunity Window, Accumulating Consequences).
   - Deadlines and countdown clocks are NOT mandatory. Pursuits, evidence decay, fragile relationships, or accumulating consequences provide urgency without artificial clocks.
   - When a secondary pressure is specified in the seeds, it MUST interact directly with the primary pressure.
   - Complications should introduce new decisions, costs, or relationships rather than merely increasing numeric difficulty.
   - Outcomes must describe distinct WORLD END-STATES (permanent consequences), not player tactics or mid-scene events.
9. ANTAGONIST & FACTION DIVERSITY: Invent original, distinct opposing forces and factions tailored to the scenario in a multi-sided powderkeg (${profile.minDistinctAgendas}+ distinct agendas with active moves and opposes links).
10. CLUE & DISCOVERY DIVERSITY: Vary clue and item types across scenarios. Avoid defaulting to mundane accounting ledgers unless the user's seed asks for one.
11. MULTI-ASSET CLASSIFICATION & PRESERVATION DILEMMAS:
   - When an adventure is asset-centric and involves transporting, protecting, recovering, or managing multiple assets or objectives (e.g. convoy cargo, hostages, relics, VIPs, or supply caches), explicitly distinguish which assets are **Essential** (mission critical), **Expendable** (can be sacrificed to buy time or solve obstacles), **Optional** (bonus payout/leverage), or **Secretly Critical** (holds far greater hidden importance or revelation than first appears).
   - Construct key dilemmas, complications, and world outcomes directly around what the players choose to preserve, trade, or sacrifice during the scenario.
12. CONSISTENT OBJECTIVE ASSET TRACKING & SPLIT ASSET ALLOCATION:
   - Only when the scenario involves physical custody or split assets, track them consistently across initialSituation, primaryObjective, keyLocations, and outcomes. Do NOT invent split-item fetch quests for mysteries, rebellions, sieges, or diplomatic crises without custody stakes.
13. ${ADVENTURE_WRITING_RULES}
14. ${ADVENTURE_CONTENT_RULES}
15. THE PARTY IS NOT AN NPC: The players' own group ("The Party", "the PCs", "the adventurers") is never an npcs entry. Every npcs entry is someone the party meets.

Return ONLY a single valid JSON object matching the requested schema. ${NAME_BAN_PROMPT}`;

  const briefingText = `Write an original ${adventure.genre} adventure concept.

Setting Context:
- Active Theme / Genre: ${adventure.genre} (${genreHint})
- Archetype: ${adventure.archetype}
- Scale: ${adventure.scale}
- Tone: ${adventure.tone}
${formatCampaignContextBlock(options.campaignContext)}
${options.instruction ? `- Special Instructions: ${options.instruction}` : ""}
${options.seed?.trim() ? `\n${formatUserSeedBlock(options.seed)}\n` : ""}

${formatAdventureSeeds(
  adventure,
  avoidNamesExcludingContext(
    options.avoidNames ?? [],
    userSuppliedText(options),
  ),
  Boolean(
    options.seed &&
    (statesDeadline(options.seed) || rulesOutDeadline(options.seed)),
  ),
  options.seed,
)}`;

  const briefing = withPublicCreativeCue(briefingText, "event", rng);
  const horizonDirective =
    prepMode === "horizon" && profile.id !== "one-shot"
      ? `\n${buildHorizonModeDirective(profile)}\n`
      : "";

  const skeleton = buildOnePassSkeleton(
    profile,
    adventure.keyLocations.length,
    rng,
  );
  const villainDrivers = drawVillainDrivers(rng);
  const driversLine = villainDriversLine(villainDrivers);
  const variety = drawAdventureVariety(
    {
      genre: adventure.genre,
      tone: adventure.tone,
      seed: options.seed,
      angles: options.angles?.[adventureGenreKey(adventure.genre)],
      usedAngles: options.usedAngles,
    },
    rng,
  );
  const userMessage = `${briefing}${horizonDirective}

${onePassStructureBlock(skeleton)}${driversLine ? `\n\n${driversLine}` : ""}

${adventureVarietyBlock(variety)}

Required JSON schema:
{
  "title": "Evocative, specific title for this adventure.",
  "summary": "1-2 sentence premise: what is this adventure about and why should players care?",
  "throughline": "ONE sentence: what or who set events in motion, what is at stake, and how that leads to the initial situation and primary objective. Write this before the fields below and keep them all consistent with it.",
  "villainMotive": "Optional (GM-only): when a person leads the threat, one sentence in the villain's own terms before writing coldOpen, initialSituation and primaryObjective (not necessarily sympathetic; greedy, cruel and monstrous remain valid), or empty/omitted for a flood, beast or machine.",
  "coldOpen": "2 sentences in-medias-res Cold Open putting the party in the middle of immediate tension: ${COLD_OPEN_RULE}.",
  "initialSituation": "1-2 sentences establishing what or who set events in motion, why action is urgent now, and the party's stake.",
  "primaryObjective": "One clear objective with explicit success conditions and the pressure/deadline that makes inaction costly (<= 550 chars).",
  "hiddenTruth": "GM-only truth beneath the surface crisis that reframes what is really happening (and who, if anyone, is behind it).",
  "midpointTurn": "What flips or escalates irreversibly once the party commits past the opening act.",
  ${ONE_PASS_STRUCTURE_FIELD}
  "keyLocations": [
    {
      ${ONE_PASS_SLOT_FIELD}
      "name": "Specific location name",
      "isEntry": true,
      "connectsTo": ["Connected location name"],
      "gatedBy": "Optional lock/prerequisite name if gated, or empty string",
      "description": "1-2 vivid active-scene sentences.",
      "hazard": "Interactive set-piece or environmental hazard at this site",
      "leverage": "What players can discover, leverage, or seize here",
      "dilemma": "Only where this place forces a real choice tied to the primary objective (at most ${MAX_CAST_DILEMMAS} across all locations and NPCs); otherwise empty string"
    }
  ],
  "npcs": [
    {
      "name": "NPC or faction name",
      "operatesAt": "Exact keyLocations name where they operate",
      "opposes": "Exact name of another NPC/faction they are in real conflict with, or empty string",
      "role": "Their role and telling visual/behavioural detail",
      "agenda": "Their distinct faction/personal agenda",
      "tactic": "Active move they are making right now",
      "goal": "What they want — specific and actionable",
      "secret": "What they are hiding",
      "leverage": "What players can bargain with, expose, or use against them",
      "dilemma": "Only where this NPC forces a real choice tied to the primary objective (at most ${MAX_CAST_DILEMMAS} across all locations and NPCs); otherwise empty string"
    }
  ],
  "threats": ["Format as '- **Evocative Threat Title**: 1-2 sentences describing who or what opposes the party, with ${THREAT_DETAIL_RULE}'"],
  "discoveries": ["Format as '- **Evocative Clue Title**: 1-2 sentences describing the actionable revelation as observable evidence (place links belong in structure.discoveries)'"],
  "escalationBeats": [
    { "phase": "Act / Beat label", "trigger": "What triggers escalation", "consequence": "How the situation worsens or shifts" }
  ],
  "climaxSetPieces": [
    { "title": "Crucible set-piece title", "location": "Exact keyLocations name", "situation": "What erupts here", "dynamicElements": "Interactive terrain/timers", "stakes": "What is decided" }
  ],
  "complications": ["Format as '- **Evocative Complication Title**: 1-2 sentences describing new decisions, costs, or shifting relationships'"],
  "rewards": ["Format as '- **Evocative Reward Title**: 1 sentence proportionate to the stakes'"],
  "outcomes": ["Format as '- **Evocative Outcome Title**: 2-3 sentences describing a genuinely different WORLD END-STATE'"],
  "hooks": ["Format as '- **Evocative Hook Title**: 1-2 sentences describing why a party engages'"]
}`;

  return {
    systemInstruction,
    userMessage,
    briefing,
    resolved: adventure,
    skeleton,
    villainDrivers,
    variety,
  };
}

// ---------------------------------------------------------------------------
// AI response parsing
// ---------------------------------------------------------------------------

/**
 * Whether a user-supplied seed survived: the model must keep its names and
 * adopt its stated deadline rather than paraphrasing both away. Both checks
 * are deliberately lenient. They fire only when the seed was clearly
 * discarded, since each failure costs a retry.
 *
 * @param wholeOutput every field the model wrote, as text
 * @param objectiveText where the adopted deadline should show up
 */
export function seedFidelityProblems(
  seed: string | undefined,
  wholeOutput: string,
  objectiveText: string,
): string[] {
  const seedText = seed?.trim();
  if (!seedText) return [];
  const problems: string[] = [];
  const seedNouns = extractProperNouns(seedText);
  const output = wholeOutput.toLowerCase();
  const missingSeedNouns = seedNouns.filter(
    (noun) => !output.includes(noun.toLowerCase()),
  );
  if (missingSeedNouns.length > 0) {
    problems.push(
      `drops these names from the given situation: ${missingSeedNouns.join(", ")} — these are fixed and must appear in the adventure as written.`,
    );
  }
  if (statesDeadline(seedText)) {
    const objective = objectiveText.toLowerCase();
    if (!PRESSURE_SIGNAL_TERMS.some((term) => objective.includes(term))) {
      problems.push(
        "the given situation states its own deadline, but primaryObjective carries no pressure — adopt that deadline as the adventure's clock.",
      );
    }
  }
  return problems;
}

export interface AdventureParseResult {
  output: PublicGeneratorOutput;
  /**
   * True when the response was structurally unusable and `output` is the
   * local foundation. False means `output` is the model's work.
   */
  rejected: boolean;
  /** Why the response was rejected, empty when it was used. */
  problems: string[];
}

/**
 * Build a corrective follow-up prompt for a rejected adventure response.
 */
export function buildAdventureRetryMessage(
  userMessage: string,
  problems: string[],
): string {
  return [
    userMessage,
    ``,
    `Your previous response was rejected for these reasons:`,
    ...problems.map((p) => `- ${p}`),
    ``,
    `Return a corrected JSON object that fixes every point above. Keep whatever`,
    `was already good; change only what the list requires.`,
  ].join("\n");
}

function parseLocationInputs(
  rawLocations: unknown[],
  fallback: string[],
): (RenderedLocationInput | string)[] {
  const mapped = rawLocations
    .map((loc): RenderedLocationInput | string => {
      if (typeof loc === "string") return loc.trim();
      if (!loc || typeof loc !== "object") return "";
      const l = loc as Record<string, unknown>;
      const connectsTo = Array.isArray(l.connectsTo)
        ? l.connectsTo
            .filter((c): c is string => typeof c === "string")
            .map((c) => c.trim())
            .filter(Boolean)
        : undefined;
      return {
        name: narrativeText(l.name),
        description: narrativeText(l.description),
        hazard: narrativeText(l.hazard) || undefined,
        connectsTo,
        gatedBy: narrativeText(l.gatedBy) || undefined,
        role: narrativeText(l.role || l.roleInScenario) || undefined,
        relation: narrativeText(l.relation) || undefined,
        leverage: narrativeText(l.leverage) || undefined,
        dilemma: narrativeText(l.dilemma) || undefined,
      };
    })
    .filter((x) =>
      typeof x === "string" ? Boolean(x) : Boolean(x.name || x.description),
    );
  return mapped.length > 0 ? mapped : fallback;
}

function parseNpcInputs(
  rawNpcs: unknown[],
  fallback: string[],
): (RenderedNpcInput | string)[] {
  const mapped = rawNpcs
    .map((npc): RenderedNpcInput | string => {
      if (typeof npc === "string") return npc.trim();
      if (!npc || typeof npc !== "object") return "";
      const n = npc as Record<string, unknown>;
      return {
        name: narrativeText(n.name),
        role: narrativeText(n.role),
        agenda: narrativeText(n.agenda) || undefined,
        tactic: narrativeText(n.tactic) || undefined,
        operatesAt: narrativeText(n.operatesAt) || undefined,
        opposes: narrativeText(n.opposes) || undefined,
        relation: narrativeText(n.relationship || n.relation) || undefined,
        goal: narrativeText(n.goal) || undefined,
        secret: narrativeText(n.secret) || undefined,
        leverage: narrativeText(n.leverage) || undefined,
        dilemma: narrativeText(n.dilemma) || undefined,
      };
    })
    .filter((x) =>
      typeof x === "string" ? Boolean(x) : Boolean(x.name || x.role),
    );
  return mapped.length > 0 ? mapped : fallback;
}

function parseEscalationInputs(
  raw: unknown,
): (RenderedEscalationBeat | string)[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b): RenderedEscalationBeat | string => {
      if (typeof b === "string") return withoutRepeatedActInLine(b.trim());
      if (!b || typeof b !== "object") return "";
      const r = withoutRepeatedActLabel(b as Record<string, unknown>);
      return {
        phase: narrativeText(r.phase) || "Beat",
        trigger: narrativeText(r.trigger),
        consequence: narrativeText(r.consequence),
      };
    })
    .filter(Boolean);
}

function parseClimaxInputs(raw: unknown): (RenderedClimaxSetPiece | string)[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c): RenderedClimaxSetPiece | string => {
      if (typeof c === "string") return c.trim();
      if (!c || typeof c !== "object") return "";
      const r = c as Record<string, unknown>;
      return {
        title: narrativeText(r.title) || "Climax Crucible",
        location: narrativeText(r.location),
        situation: narrativeText(r.situation),
        dynamicElements: narrativeText(r.dynamicElements),
        stakes: narrativeText(r.stakes),
      };
    })
    .filter(Boolean);
}

function hasStructuredLinks(
  rawLocations: unknown[],
  rawNpcs: unknown[],
): boolean {
  return (
    rawLocations.some(
      (l) =>
        l &&
        typeof l === "object" &&
        (Array.isArray((l as Record<string, unknown>).connectsTo) ||
          typeof (l as Record<string, unknown>).isEntry === "boolean" ||
          typeof (l as Record<string, unknown>).gatedBy === "string"),
    ) ||
    rawNpcs.some(
      (n) =>
        n &&
        typeof n === "object" &&
        (typeof (n as Record<string, unknown>).operatesAt === "string" ||
          typeof (n as Record<string, unknown>).opposes === "string"),
    )
  );
}

const ENVIRONMENT_DOMAIN_RULES = [
  {
    domain: "aquatic/flooding",
    titleKeywords: [
      "drowned",
      "sunken",
      "submerged",
      "underwater",
      "flooded",
      "maritime",
    ],
    contextKeywords: [
      "water",
      "flood",
      "river",
      "sea",
      "ocean",
      "lake",
      "drown",
      "belfry",
      "mere",
      "rain",
      "swamp",
      "marsh",
      "tide",
      "ship",
      "harbor",
      "coastal",
      "stream",
    ],
  },
  {
    domain: "mountain/alpine",
    titleKeywords: [
      "mountain",
      "alpine",
      "summit",
      "peak",
      "crag",
      "cliff",
      "glacier",
      "pass",
    ],
    contextKeywords: [
      "mountain",
      "peak",
      "crag",
      "cliff",
      "pass",
      "glacier",
      "altitude",
      "gorge",
      "ravine",
      "granite",
      "rock",
      "slope",
      "switchback",
    ],
  },
  {
    domain: "forest/wilds",
    titleKeywords: [
      "forest",
      "jungle",
      "sylvan",
      "grove",
      "thicket",
      "canopy",
      "timber",
    ],
    contextKeywords: [
      "forest",
      "tree",
      "wood",
      "jungle",
      "grove",
      "thicket",
      "canopy",
      "timber",
      "leaf",
      "bough",
      "root",
      "foliage",
      "sylvan",
    ],
  },
  {
    domain: "desert/arid",
    titleKeywords: ["desert", "dune", "arid", "wasteland", "sand"],
    contextKeywords: [
      "desert",
      "sand",
      "dune",
      "arid",
      "waste",
      "heat",
      "oasis",
      "cactus",
      "dust",
      "barren",
      "sun-baked",
    ],
  },
  {
    domain: "urban/city",
    titleKeywords: [
      "city",
      "urban",
      "metropolis",
      "spire",
      "borough",
      "district",
    ],
    contextKeywords: [
      "city",
      "street",
      "alley",
      "market",
      "plaza",
      "court",
      "building",
      "inn",
      "tavern",
      "capital",
      "urban",
      "borough",
      "district",
      "tenement",
    ],
  },
  {
    domain: "subterranean/cavern",
    titleKeywords: [
      "subterranean",
      "underdark",
      "cavern",
      "catacomb",
      "chasm",
      "tomb",
      "vault",
    ],
    contextKeywords: [
      "cave",
      "cavern",
      "subterranean",
      "underground",
      "tomb",
      "catacomb",
      "chasm",
      "tunnel",
      "shaft",
      "mine",
      "abyss",
      "depths",
    ],
  },
  {
    domain: "arctic/frost",
    titleKeywords: ["frost", "frozen", "arctic", "ice", "blizzard"],
    contextKeywords: [
      "frost",
      "ice",
      "snow",
      "frozen",
      "blizzard",
      "winter",
      "chill",
      "glacier",
      "rime",
      "cold",
      "freezing",
    ],
  },
] as const;

const DESTINATION_KEYWORDS = [
  "hermitage",
  "sanctuary",
  "tomb",
  "vault",
  "shrine",
  "bastion",
  "fortress",
  "citadel",
  "parish",
  "temple",
  "ruins",
  "court",
  "haven",
  "catacombs",
  "monastery",
  "keep",
  "garrison",
  "chamber",
] as const;

const REQUIRED_PARSED_FIELDS = [
  "throughline",
  "initialSituation",
  "primaryObjective",
  "keyLocations",
  "threats",
  "discoveries",
  "complications",
  "outcomes",
  "hooks",
] as const;

const PARSED_LIST_FIELDS = new Set<string>([
  "keyLocations",
  "threats",
  "discoveries",
  "complications",
  "outcomes",
  "hooks",
  "npcs",
  "rewards",
]);

function collectNameProblems(
  title: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  options: AdventureGeneratorOptions,
  fixedNames: readonly string[],
): string[] {
  const nameOf = (entry: unknown) =>
    entry && typeof entry === "object"
      ? narrativeText((entry as Record<string, unknown>).name)
      : "";
  const nameValues = [
    title,
    ...rawNpcs.map(nameOf),
    ...rawLocations.map(nameOf),
  ].filter(Boolean);

  return collectBannedOrReusedNameProblems(
    nameValues,
    avoidNamesExcludingContext(
      options.avoidNames ?? [],
      userSuppliedText(options),
    ),
    [userSuppliedText(options), ...fixedNames],
  );
}

function collectDomainAndDilemmaProblems(
  parsed: Record<string, unknown>,
  title: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
): string[] {
  const problems: string[] = [];
  const titleLower = title.toLowerCase();
  const fullTextLower = JSON.stringify(parsed).toLowerCase();
  for (const rule of ENVIRONMENT_DOMAIN_RULES) {
    if (
      rule.titleKeywords.some((term) => titleLower.includes(term)) &&
      !rule.contextKeywords.some((term) => fullTextLower.includes(term))
    ) {
      problems.push(
        `Title '${title}' references ${rule.domain} keywords but the adventure context has no corresponding ${rule.domain} elements.`,
      );
    }
  }

  const dilemmaCount = [...rawLocations, ...rawNpcs].filter(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      narrativeText((entry as Record<string, unknown>).dilemma),
  ).length;
  // More than the cap is trimmed by capCastDilemmas, so only none is a problem.
  if (dilemmaCount === 0) {
    problems.push(
      `keyLocations and npcs together need 1-${MAX_CAST_DILEMMAS} dilemmas, each a choice tied to the primary objective (got 0).`,
    );
  }
  return problems;
}

function npcName(entry: unknown): string {
  return entry && typeof entry === "object"
    ? narrativeText((entry as Record<string, unknown>).name)
    : "";
}

/** The players' own group is never an NPC (#6085), as in the staged checkCast. */
function collectPartyNpcProblems(rawNpcs: unknown): string[] {
  if (!Array.isArray(rawNpcs)) return [];
  return rawNpcs.flatMap((entry, i) => {
    const name = npcName(entry);
    return isPartyName(name)
      ? [`npcs[${i}] "${name}" is the players' own group; remove it from npcs.`]
      : [];
  });
}

/** Drop npcs entries that name the players' own group so they never render. */
function dropPartyNpcs(rawNpcs: unknown[]): unknown[] {
  return rawNpcs.filter((entry) => !isPartyName(npcName(entry)));
}

/**
 * Keep only the first MAX_CAST_DILEMMAS dilemmas, locations first, so a
 * one-pass reply over the cap still renders within it (#6080).
 */
function capCastDilemmas(
  rawLocations: unknown[],
  rawNpcs: unknown[],
): [unknown[], unknown[]] {
  let kept = 0;
  const cap = (entry: unknown): unknown => {
    if (!entry || typeof entry !== "object") return entry;
    const record = entry as Record<string, unknown>;
    if (!narrativeText(record.dilemma)) return entry;
    kept++;
    return kept <= MAX_CAST_DILEMMAS ? entry : { ...record, dilemma: "" };
  };
  return [rawLocations.map(cap), rawNpcs.map(cap)];
}

function collectClockAndDestinationProblems(
  parsed: Record<string, unknown>,
  rawLocations: unknown[],
): string[] {
  const problems: string[] = [];
  const summaryObjText =
    `${parsed.summary ?? ""} ${parsed.primaryObjective ?? ""}`.toLowerCase();
  if (CLOCK_TERMS.some((term) => summaryObjText.includes(term))) {
    const threatsCompText =
      `${JSON.stringify(parsed.threats ?? "")} ${JSON.stringify(parsed.complications ?? "")}`.toLowerCase();
    if (!CLOCK_TERMS.some((term) => threatsCompText.includes(term))) {
      problems.push(
        "Primary objective deadline/clock must be integrated into threats or complications.",
      );
    }
  }

  const objectiveText =
    `${parsed.primaryObjective ?? ""} ${parsed.throughline ?? ""}`.toLowerCase();
  const mentionedDestinations = DESTINATION_KEYWORDS.filter((term) =>
    objectiveText.includes(term),
  );
  if (mentionedDestinations.length > 0) {
    const locationNamesText = rawLocations
      .map((loc) =>
        typeof loc === "string"
          ? loc
          : loc && typeof loc === "object"
            ? narrativeText((loc as Record<string, unknown>).name)
            : "",
      )
      .join(" ")
      .toLowerCase();
    if (
      !mentionedDestinations.some((term) => locationNamesText.includes(term))
    ) {
      problems.push(
        `The primary objective destination site ('${mentionedDestinations.join(", ")}') must be included as an explicit keyLocations card.`,
      );
    }
  }
  return problems;
}

/**
 * Whether a required list field has content. Location and NPC entries are
 * objects with a `name` and `description`, not the `title` and `text` that
 * `narrativeList` reads, so they are read here by their own keys.
 */
function hasListContent(key: string, value: unknown): boolean {
  if (key === "keyLocations" && Array.isArray(value)) {
    return value.some((entry) => {
      if (typeof entry === "string") return entry.trim().length > 0;
      if (!entry || typeof entry !== "object") return false;
      const obj = entry as Record<string, unknown>;
      // A site needs a name other sections can refer to.
      return narrativeText(obj.name).length > 0;
    });
  }
  return narrativeList(value).length > 0;
}

function collectResponseProblems(
  parsed: Record<string, unknown>,
  title: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  options: AdventureGeneratorOptions,
  fixedNames: readonly string[],
): string[] {
  const omitted = REQUIRED_PARSED_FIELDS.filter((k) =>
    PARSED_LIST_FIELDS.has(k)
      ? !hasListContent(k, parsed[k])
      : !narrativeText(parsed[k]),
  );
  return [
    ...(omitted.length > 0
      ? [`missing required fields: ${omitted.join(", ")}`]
      : []),
    ...collectNameProblems(title, rawLocations, rawNpcs, options, fixedNames),
    ...similarCastNameProblems(castNameEntries(rawNpcs), {
      userText: userSuppliedText(options),
    }),
    ...collectPartyNpcProblems(parsed.npcs),
    ...seedFidelityProblems(
      options.seed,
      JSON.stringify(parsed),
      `${parsed.summary ?? ""} ${parsed.primaryObjective ?? ""}`,
    ),
    ...collectDomainAndDilemmaProblems(parsed, title, rawLocations, rawNpcs),
    ...collectClockAndDestinationProblems(parsed, rawLocations),
    ...secretRepeatsClueProblems(
      rawNpcs.map(asRecord),
      asArray(parsed.discoveries),
      { target: "secret" },
    ),
    ...findMetaTermProblems(parsed, "response"),
  ];
}

function listLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * No beats or no climax leaves nothing to run, so the reply falls back like a
 * broken scenario graph rather than rendering (#6085).
 */
function collectMissingActProblems(
  parsed: Record<string, unknown>,
  profile: AdventureScaleProfile,
): string[] {
  const problems: string[] = [];
  if (
    profile.escalationBeats.min > 0 &&
    listLength(parsed.escalationBeats) === 0
  ) {
    problems.push(
      `write exactly ${profile.escalationBeats.target} escalationBeats, one per act (got 0).`,
    );
  }
  if (
    profile.climaxSetPieces.min > 0 &&
    listLength(parsed.climaxSetPieces) === 0
  ) {
    problems.push(
      `write exactly ${profile.climaxSetPieces.target} climaxSetPieces entry (got 0).`,
    );
  }
  return problems;
}

/**
 * One beat per act, in act order, and one climax (#6080). Extra entries are
 * trimmed by trimToActStructure; the problems ask the retry to fix the rest.
 */
function collectActStructureProblems(
  parsed: Record<string, unknown>,
  profile: AdventureScaleProfile,
): string[] {
  const problems: string[] = [];
  const beats = Array.isArray(parsed.escalationBeats)
    ? parsed.escalationBeats
    : [];
  const acts = profile.escalationBeats.target;
  if (beats.length > 0 && beats.length !== acts) {
    problems.push(
      `write exactly ${acts} escalationBeats, one per act (got ${beats.length}).`,
    );
  }
  const order = beatActOrderProblem(
    beats.map((b) =>
      b && typeof b === "object"
        ? narrativeText((b as Record<string, unknown>).phase)
        : "",
    ),
  );
  if (order) problems.push(`${order}.`);
  const climaxes = Array.isArray(parsed.climaxSetPieces)
    ? parsed.climaxSetPieces.length
    : 0;
  if (climaxes > profile.climaxSetPieces.max) {
    problems.push(
      `write exactly ${profile.climaxSetPieces.max} climaxSetPieces entry, with any extra fronts inside it (got ${climaxes}).`,
    );
  }
  return problems;
}

/** Drop beats and climaxes past the scale's maximum so they never render. */
function trimToActStructure(
  parsed: Record<string, unknown>,
  profile: AdventureScaleProfile,
): Record<string, unknown> {
  const trim = (value: unknown, max: number) =>
    Array.isArray(value) ? value.slice(0, max) : value;
  return {
    ...parsed,
    escalationBeats: trim(parsed.escalationBeats, profile.escalationBeats.max),
    climaxSetPieces: trim(parsed.climaxSetPieces, profile.climaxSetPieces.max),
  };
}

function readStrField(value: unknown, fallback = ""): string {
  return narrativeText(value) || fallback;
}

function readListField(value: unknown, fallback: readonly string[]): string[] {
  const parsedList = narrativeList(value);
  return parsedList.length > 0 ? parsedList : [...fallback];
}

function readListSectionFields(
  parsed: Record<string, unknown>,
  fallback: Partial<ResolvedAdventure>,
) {
  return {
    threats: readListField(parsed.threats, fallback.threats ?? []),
    discoveries: readListField(parsed.discoveries, fallback.discoveries ?? []),
    complications: readListField(
      parsed.complications,
      fallback.complications ?? [],
    ),
    rewards: readListField(parsed.rewards, fallback.rewards ?? []),
    outcomes: readListField(parsed.outcomes, fallback.outcomes ?? []),
    hooks: readListField(parsed.hooks, fallback.hooks ?? []),
  };
}

function trimStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean);
}

interface ParsedDiscoveryItem {
  title: string;
  body: string;
  rawLine: string;
  foundAt: string[];
  opens: string;
  wasString: boolean;
}

function parseStringDiscoveryEntry(
  raw: string,
  idx: number,
  structFoundAt: string[],
  structOpens: string,
): ParsedDiscoveryItem | null {
  const clean = raw.trim();
  if (!clean) return null;
  const match = clean.match(/^(?:[-*]\s+)?\*\*([^*]+)\*\*\s*:?\s*([\s\S]*)$/);
  const title = match?.[1]?.trim() || `Clue ${idx + 1}`;
  const rawBody = match?.[2]?.trim() || clean.replace(/^[-*]\s+/, "").trim();
  const clauses = readDiscoveryClauses(rawBody);
  return {
    title,
    body: clauses.body || rawBody,
    rawLine: clean,
    foundAt: clauses.foundAt?.length ? clauses.foundAt : structFoundAt,
    opens: clauses.opens?.[0] ?? structOpens,
    wasString: true,
  };
}

function parseObjectDiscoveryEntry(
  obj: Record<string, unknown>,
  idx: number,
  structFoundAt: string[],
  structOpens: string,
): ParsedDiscoveryItem {
  const title =
    narrativeText(obj.title).replace(/\*\*/g, "") || `Clue ${idx + 1}`;
  const rawBody = narrativeText(obj.text);
  const clauses = readDiscoveryClauses(rawBody);
  const objFoundAt = trimStringList(obj.foundAt);
  const objOpens = typeof obj.opens === "string" ? obj.opens.trim() : "";
  return {
    title,
    body: clauses.body || rawBody,
    rawLine: title && rawBody ? `**${title}**: ${rawBody}` : title || rawBody,
    foundAt: objFoundAt.length
      ? objFoundAt
      : clauses.foundAt?.length
        ? clauses.foundAt
        : structFoundAt,
    opens: objOpens || clauses.opens?.[0] || structOpens,
    wasString: false,
  };
}

function parseSingleDiscoveryEntry(
  entry: unknown,
  idx: number,
  structureRow: Record<string, unknown> | undefined,
): ParsedDiscoveryItem | null {
  const structFoundAt = trimStringList(structureRow?.foundAt);
  const structOpens =
    typeof structureRow?.opens === "string" ? structureRow.opens.trim() : "";
  if (typeof entry === "string") {
    return parseStringDiscoveryEntry(entry, idx, structFoundAt, structOpens);
  }
  if (!entry || typeof entry !== "object") return null;
  return parseObjectDiscoveryEntry(
    entry as Record<string, unknown>,
    idx,
    structFoundAt,
    structOpens,
  );
}

function buildOnePassDiscoveryPresentation(
  parsed: Record<string, unknown>,
  fallback: readonly string[],
): {
  discoveries: string[];
  discoveryRows: DiscoveryTableRow[];
  docDiscoveries?: unknown[];
} {
  const rawList = Array.isArray(parsed.discoveries) ? parsed.discoveries : [];
  if (rawList.length === 0) {
    return { discoveries: [...fallback], discoveryRows: [] };
  }
  const structureRows = asArray(asRecord(parsed.structure).discoveries).map(
    asRecord,
  );
  const parsedEntries = rawList
    .map((entry, idx) =>
      parseSingleDiscoveryEntry(entry, idx, structureRows[idx]),
    )
    .filter((x): x is ParsedDiscoveryItem => Boolean(x));

  const discoveryRows: DiscoveryTableRow[] = parsedEntries.map((e) => ({
    title: e.title,
    foundAt: e.foundAt,
    ...(e.opens ? { opens: e.opens } : {}),
  }));
  const hasTable = discoveryRows.some(
    (r) => r.foundAt.length > 0 || Boolean(r.opens),
  );
  const discoveries = parsedEntries.map((e) =>
    hasTable
      ? e.title && e.body
        ? `**${e.title}**: ${e.body}`
        : e.title || e.body
      : e.rawLine,
  );
  const docDiscoveries = parsedEntries.some((e) => e.wasString)
    ? parsedEntries.map((e) => ({
        title: e.title,
        text: e.body,
        foundAt: e.foundAt,
        opens: e.opens,
        involves: e.foundAt,
      }))
    : undefined;
  return {
    discoveries,
    discoveryRows: hasTable ? discoveryRows : [],
    ...(docDiscoveries ? { docDiscoveries } : {}),
  };
}

interface ParsedMapMetadata {
  routes?: string;
  clock?: string;
  clockSpec?: AdventureClockSpec;
  routeSummary?: AdventureRouteSummary;
}

function resolveOnePassMapMetadata(
  skeleton: Skeleton | undefined,
  fixedStructure: StageStructure | null | undefined,
  rawLocations: unknown[],
  midpointTurn: unknown,
): ParsedMapMetadata {
  if (!skeleton || !fixedStructure) return {};
  const names = slotNames({ keyLocations: rawLocations });
  const midpoint = readStrField(midpointTurn);
  return {
    routes: routesLine(skeleton, names) || undefined,
    clock: clockLine(skeleton, names, midpoint) || undefined,
    clockSpec: buildClockSpec(skeleton, names, midpoint),
    routeSummary: buildRouteSummary(skeleton, names),
  };
}

function buildRenderableInput(
  parsed: Record<string, unknown>,
  title: string,
  summary: string,
  genre: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  fallback: Partial<ResolvedAdventure>,
  mapData: ParsedMapMetadata = {},
  discoveryPresentation?: {
    discoveries: string[];
    discoveryRows: DiscoveryTableRow[];
  },
): RenderAdventureDocumentInput {
  const listFields = readListSectionFields(parsed, fallback);
  return {
    title,
    summary,
    genre,
    coldOpen: readStrField(parsed.coldOpen) || undefined,
    initialSituation: readStrField(
      parsed.initialSituation,
      fallback.initialSituation ?? "",
    ),
    primaryObjective: readStrField(
      parsed.primaryObjective,
      fallback.primaryObjective ?? "",
    ),
    ...mapData,
    hiddenTruth: readStrField(parsed.hiddenTruth) || undefined,
    villainMotive: readStrField(parsed.villainMotive) || undefined,
    midpointTurn: readStrField(parsed.midpointTurn) || undefined,
    keyLocations: parseLocationInputs(
      rawLocations,
      fallback.keyLocations ?? [],
    ),
    npcs: parseNpcInputs(rawNpcs, fallback.npcRoles ?? []),
    escalationBeats: parseEscalationInputs(parsed.escalationBeats),
    climaxSetPieces: parseClimaxInputs(parsed.climaxSetPieces),
    ...listFields,
    ...(discoveryPresentation ?? {}),
  };
}

/** The routes and clock code wrote for a staged adventure; a one-pass reply's own are ignored. */
function stagedMapLines(
  parsed: Record<string, unknown>,
  isStaged: boolean,
): ParsedMapMetadata {
  if (!isStaged) return {};
  return {
    routes: readStrField(parsed.routes) || undefined,
    clock: readStrField(parsed.clock) || undefined,
  };
}

function resolveScenarioGraph(
  parsed: Record<string, unknown>,
  baseOutput: PublicGeneratorOutput,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  scaleId: AdventureGeneratorOptions["scale"],
  structure?: StageStructure,
) {
  if (!structure && !hasStructuredLinks(rawLocations, rawNpcs)) {
    return buildScenarioGraphFromMarkdown(baseOutput);
  }
  const scaleProfile = resolveAdventureScaleProfile(scaleId);
  return buildScenarioGraphFromStages(
    parsed,
    { keyLocations: rawLocations, npcs: rawNpcs },
    {
      discoveries: parsed.discoveries,
      threats: parsed.threats,
      climaxSetPieces: parsed.climaxSetPieces,
      outcomes: parsed.outcomes,
    },
    scaleProfile,
    structure,
  );
}

function prepareParsedAdventure(
  parsed: Record<string, unknown>,
  title: string,
  summary: string,
  genre: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  fallback: Partial<ResolvedAdventure>,
  prebuiltGraph?: AdventureScenarioGraph,
  structure?: StageStructure,
  skeleton?: Skeleton,
) {
  const mapData = prebuiltGraph
    ? stagedMapLines(parsed, true)
    : resolveOnePassMapMetadata(
        skeleton,
        structure,
        rawLocations,
        parsed.midpointTurn,
      );
  const discoveryPresentation = buildOnePassDiscoveryPresentation(
    parsed,
    fallback.discoveries ?? [],
  );
  const input = buildRenderableInput(
    parsed,
    title,
    summary,
    genre,
    rawLocations,
    rawNpcs,
    fallback,
    mapData,
    discoveryPresentation,
  );
  const consequences = discoveryPresentation.docDiscoveries
    ? { ...parsed, discoveries: discoveryPresentation.docDiscoveries }
    : parsed;
  return { mapData, input, consequences };
}

function buildParsedAdventureOutput(
  parsed: Record<string, unknown>,
  title: string,
  summary: string,
  rawLocations: unknown[],
  rawNpcs: unknown[],
  options: AdventureGeneratorOptions,
  foundation?: ResolvedAdventure,
  prebuiltGraph?: AdventureScenarioGraph,
  structure?: StageStructure,
  skeleton?: Skeleton,
): PublicGeneratorOutput {
  const themeId = options.themeId || "fantasy";
  const genre = options.genre || themeIdToLabel[themeId] || "Classic Fantasy";
  const { mapData, input, consequences } = prepareParsedAdventure(
    parsed,
    title,
    summary,
    genre,
    rawLocations,
    rawNpcs,
    foundation ?? {},
    prebuiltGraph,
    structure,
    skeleton,
  );
  const baseOutput = renderAdventureOutput(input);
  const adventureGraph =
    prebuiltGraph ??
    resolveScenarioGraph(
      parsed,
      baseOutput,
      rawLocations,
      rawNpcs,
      options.scale ?? foundation?.scale,
      structure,
    );
  const adventureScenario = buildScenarioDocumentFromStages({
    situation: parsed,
    cast: { keyLocations: rawLocations, npcs: rawNpcs },
    consequences,
    options: { ...options, scale: options.scale ?? foundation?.scale },
    graph: adventureGraph,
    ...mapData,
  });
  if (adventureScenario.prepMode === "horizon") {
    return renderAdventureScenarioToOutput(adventureScenario);
  }
  return {
    ...baseOutput,
    adventureGraph,
    adventureScenario,
  };
}

function buildFallbackAdventureResult(
  options: AdventureGeneratorOptions,
  rng: Rng,
  foundation: ResolvedAdventure | undefined,
  problems: string[],
): AdventureParseResult {
  return {
    output: {
      ...(foundation
        ? renderResolvedAdventure(foundation)
        : generateAdventureLocal(options, rng)),
      aiFallback: true,
    },
    problems,
    rejected: true,
  };
}

function collectGraphHardProblems(
  output: PublicGeneratorOutput,
  scaleId: string | undefined,
  requireOppositionWeb = true,
  allowSeparateRivalryPairs = false,
): string[] {
  if (!output.adventureGraph) return [];
  const scaleProfile = resolveAdventureScaleProfile(scaleId);
  return analyzeScenarioGraph(output.adventureGraph, scaleProfile, {
    requireOppositionWeb,
    allowSeparateRivalryPairs,
  }).hard;
}

function parseAdventureResponseCore(
  rawText: string,
  options: AdventureGeneratorOptions = {},
  rng: Rng = defaultRng,
  foundation?: ResolvedAdventure,
  prebuiltGraph?: AdventureScenarioGraph,
  skeleton?: Skeleton,
  fixedNames: readonly string[] = [],
): AdventureParseResult {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseFencedJson<Record<string, unknown>>(rawText);
  } catch {
    return buildFallbackAdventureResult(options, rng, foundation, [
      "the response was not valid JSON matching the requested schema",
    ]);
  }
  const profile = resolveAdventureScaleProfile(
    options.scale ?? foundation?.scale,
  );
  const missingActProblems = collectMissingActProblems(parsed, profile);
  const structureProblems = [
    ...missingActProblems,
    ...collectActStructureProblems(parsed, profile),
  ];
  parsed = trimToActStructure(parsed, profile);
  const title = readStrField(parsed.title, "An Untitled Adventure");
  const summary = readStrField(
    parsed.summary,
    "A campaign-ready adventure concept.",
  );
  const [cappedLocations, rawNpcs] = capCastDilemmas(
    Array.isArray(parsed.keyLocations) ? parsed.keyLocations : [],
    dropPartyNpcs(Array.isArray(parsed.npcs) ? parsed.npcs : []).slice(
      0,
      profile.npcs.max,
    ),
  );
  // One-pass structure (#6099): the skeleton's links win; gaps are retry notes.
  const fixed = skeleton
    ? applyOnePassStructure(parsed, cappedLocations, skeleton)
    : null;
  const rawLocations = fixed?.locations ?? cappedLocations;
  const problems = [
    ...collectResponseProblems(
      parsed,
      title,
      rawLocations,
      rawNpcs,
      options,
      fixedNames,
    ),
    ...structureProblems,
    ...(fixed?.problems ?? []),
  ];
  const hasBannedOrReused = problems.some(
    (p) => p.startsWith("uses banned") || p.startsWith("reuses names"),
  );
  if ((hasBannedOrReused && foundation) || missingActProblems.length > 0) {
    return buildFallbackAdventureResult(options, rng, foundation, problems);
  }
  const output = buildParsedAdventureOutput(
    parsed,
    title,
    summary,
    rawLocations,
    rawNpcs,
    options,
    foundation,
    prebuiltGraph,
    fixed?.structure ?? undefined,
    skeleton,
  );
  // Links the code wrote from the skeleton do not make the reply a web.
  const requireOppositionWeb =
    Boolean(prebuiltGraph) || hasStructuredLinks(cappedLocations, rawNpcs);
  const graphProblems = collectGraphHardProblems(
    output,
    options.scale ?? foundation?.scale,
    requireOppositionWeb,
    Boolean(prebuiltGraph),
  );
  if (graphProblems.length > 0) {
    return buildFallbackAdventureResult(options, rng, foundation, [
      ...problems,
      ...graphProblems,
    ]);
  }
  return { output, problems, rejected: false };
}

/**
 * Parse an AI JSON response for an Adventure concept, falling back to local generator on error.
 */
export function parseAdventureResponseDetailed(
  rawText: string,
  options: AdventureGeneratorOptions = {},
  rng: Rng = defaultRng,
  foundation?: ResolvedAdventure,
  skeleton?: Skeleton,
): AdventureParseResult {
  return parseAdventureResponseCore(
    rawText,
    options,
    rng,
    foundation,
    undefined,
    skeleton,
  );
}

/**
 * Parse an assembled adventure response using a prebuilt structured scenario graph.
 */
export function parseAdventureResponseWithGraph(
  rawText: string,
  options: AdventureGeneratorOptions,
  rng: Rng,
  foundation: ResolvedAdventure | undefined,
  prebuiltGraph: AdventureScenarioGraph,
  /** Names an earlier stage fixed, so not reported as listed or reused (#6256). */
  fixedNames: readonly string[] = [],
): AdventureParseResult {
  return parseAdventureResponseCore(
    rawText,
    options,
    rng,
    foundation,
    prebuiltGraph,
    undefined,
    fixedNames,
  );
}

/**
 * Parse an AI adventure response, discarding the rejection reasons.
 *
 * Kept for callers that cannot retry. Prefer parseAdventureResponseDetailed
 * and a corrective second attempt where a model call is available.
 */
export function parseAdventureResponse(
  rawText: string,
  options: AdventureGeneratorOptions = {},
  rng: Rng = defaultRng,
  foundation?: ResolvedAdventure,
): PublicGeneratorOutput {
  return parseAdventureResponseDetailed(rawText, options, rng, foundation)
    .output;
}
