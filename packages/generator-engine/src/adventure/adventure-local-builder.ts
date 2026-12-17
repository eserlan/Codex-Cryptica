/**
 * Graph-First Deterministic Local Adventure Builder (Phase 1).
 *
 * Constructs a scale-matched, cycle-free, multi-path AdventureScenarioGraph
 * first (unlocked entries -> branching routes + loop -> gated Crucible unlocked
 * by reachable clues + signed opposing faction web) and renders 4-beat table
 * craft prose from that graph.
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import { type Rng, pickFrom, pickRandomItems } from "../random-utils";
import {
  ADVENTURE_COMPLICATION_TYPES_BY_GENRE,
  ADVENTURE_DISCOVERY_TYPES_BY_GENRE,
  ADVENTURE_INCITING_ACTORS_BY_GENRE,
  ADVENTURE_LOCATION_TYPES_BY_GENRE,
  ADVENTURE_NPC_ROLES_BY_GENRE,
  ADVENTURE_OBJECTIVE_TYPES_BY_GENRE,
  ADVENTURE_OUTCOME_TYPES_BY_GENRE,
  ADVENTURE_REWARD_TYPES_BY_GENRE,
  ADVENTURE_SAMPLE_TITLES_BY_GENRE,
  ADVENTURE_THREAT_TYPES_BY_GENRE,
  PRESSURE_TYPES,
  forAdventureGenre,
  forAdventureGenreTables,
} from "../public-adventure-constants";
import {
  clampSentenceBoundary,
  resolveAdventureScaleProfile,
} from "./adventure-scale";
import {
  buildScenarioGraphFromStages,
  type AdventureScenarioGraph,
} from "./adventure-scenario-graph";
import { buildScenarioDocumentFromStages } from "./adventure-scenario-doc";
import type {
  AdventurePrepMode,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import {
  renderAdventureOutput,
  renderAdventureScenarioToOutput,
  type RenderedClimaxSetPiece,
  type RenderedEscalationBeat,
  type RenderedLocationInput,
  type RenderedNpcInput,
} from "./adventure-local-renderer";

function pickUnused<T extends string>(
  pool: readonly T[],
  used: Set<string>,
  rng: Rng,
): T {
  const remaining = pool.filter((item) => !used.has(item));
  const picked = pickFrom(remaining.length > 0 ? remaining : pool, rng);
  used.add(picked);
  return picked;
}

function deriveSeededName(
  rawSeed: string,
  stopPattern: RegExp,
  maxWords: number,
  fallbackPrefix: string,
  index: number,
  used: Set<string>,
): string {
  const cleaned = rawSeed
    .replace(/^(?:a|an|the)\s+/i, "")
    .replace(stopPattern, "")
    .trim();
  const base = cleaned
    .split(/\s+/)
    .slice(0, maxWords)
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
  const candidate = base || `${fallbackPrefix} ${index + 1}`;
  if (!used.has(candidate.toLowerCase())) {
    used.add(candidate.toLowerCase());
    return candidate;
  }
  const numbered = `${candidate} ${index + 1}`;
  used.add(numbered.toLowerCase());
  return numbered;
}

const LOCATION_STOP_PATTERN =
  /\s+(?:whose|where|that|which|straining|abandoned|built|corrupted|floating|crawling|buried|carved|perched|hidden)\b[\s\S]*$/i;
const NPC_STOP_PATTERN = /\s+(?:who|whose|with|that|which)\b[\s\S]*$/i;

function deriveLocationName(
  rawSeed: string,
  index: number,
  used: Set<string>,
): string {
  return deriveSeededName(
    rawSeed,
    LOCATION_STOP_PATTERN,
    4,
    "Sector",
    index,
    used,
  );
}

function deriveNpcName(
  rawRole: string,
  index: number,
  used: Set<string>,
): string {
  return deriveSeededName(
    rawRole,
    NPC_STOP_PATTERN,
    3,
    "Faction Envoy",
    index,
    used,
  );
}

const LOCAL_AGENDAS = [
  "Seize decisive control before rivals mobilize",
  "Bury the breach and silence witnesses",
  "Exploit the crisis to redraw faction allegiances",
  "Extract key leverage and abandon allies to the fallout",
  "Force an irreversible public reckoning",
  "Monopolize the contested threshold",
] as const;

const LOCAL_HAZARDS = [
  "Unstable footing and shifting choke points force constant repositioning",
  "Alert sentries and crossfire lanes punish loud approaches",
  "Volatile environmental surges intensify every round spent lingering",
  "Collapsing sightlines and rival lookouts turn retreats into ambushes",
  "Escalating containment seals threaten to trap anyone left inside",
] as const;

export interface LocalAdventurePlan {
  title: string;
  premise: string;
  coldOpen: string;
  initialSituation: string;
  primaryObjective: string;
  pressure: string;
  primaryPressure: string;
  secondaryPressure?: string;
  hiddenTruth: string;
  midpointTurn: string;
  keyLocations: RenderedLocationInput[];
  npcs: RenderedNpcInput[];
  threats: string[];
  discoveries: string[];
  escalationBeats: RenderedEscalationBeat[];
  climaxSetPieces: RenderedClimaxSetPiece[];
  complications: string[];
  rewards: string[];
  outcomes: string[];
  hooks: string[];
  keyLocationSummaries: string[];
  npcSummaries: string[];
  graph: AdventureScenarioGraph;
  scenarioDocument: AdventureScenarioDocument;
}

/** Build a complete graph-first local adventure plan for the requested options. */
export function buildLocalAdventurePlan(
  options: {
    themeId?: string;
    genre: string;
    archetype: string;
    scale: string;
    tone: string;
    seed?: string;
    prepMode?: AdventurePrepMode;
  },
  rng: Rng,
): LocalAdventurePlan {
  const profile = resolveAdventureScaleProfile(options.scale);
  const tables = forAdventureGenreTables(options.genre);
  const title = pickFrom(
    forAdventureGenre(ADVENTURE_SAMPLE_TITLES_BY_GENRE, options.genre),
    rng,
  );
  const premise = `${title} — A ${options.tone.toLowerCase()} ${options.archetype.toLowerCase()} adventure (${profile.label.toLowerCase()}).`;

  const incitingActor = pickFrom(
    forAdventureGenre(ADVENTURE_INCITING_ACTORS_BY_GENRE, options.genre),
    rng,
  );
  const objectiveType = pickFrom(
    forAdventureGenre(ADVENTURE_OBJECTIVE_TYPES_BY_GENRE, options.genre),
    rng,
  );
  const primaryPressure = pickFrom(PRESSURE_TYPES, rng);
  const secondaryPressure =
    rng() > 0.35 || profile.id !== "one-shot"
      ? pickFrom(
          PRESSURE_TYPES.filter((p) => p !== primaryPressure),
          rng,
        )
      : undefined;
  const pressure = secondaryPressure
    ? `${primaryPressure} coupled with ${secondaryPressure}`
    : primaryPressure;

  // 1. Locations (graph-first: unlocked entry -> branching mid-nodes -> gated Crucible)
  const locCount = profile.keyLocations.target;
  const locationPool = forAdventureGenre(
    ADVENTURE_LOCATION_TYPES_BY_GENRE,
    options.genre,
  );
  const usedLocSeeds = new Set<string>();
  const usedLocNames = new Set<string>();
  const rawLocationSeeds = Array.from({ length: locCount }, () =>
    pickUnused(locationPool, usedLocSeeds, rng),
  );
  const locationNames = rawLocationSeeds.map((seed, idx) =>
    deriveLocationName(seed, idx, usedLocNames),
  );
  const crucibleIdx = locCount - 1;
  const crucibleName = locationNames[crucibleIdx]!;
  const gateToken = `${crucibleName} Seal`;

  const keyLocations: RenderedLocationInput[] = rawLocationSeeds.map(
    (raw, idx) => {
      const name = locationNames[idx]!;
      const isEntry = idx === 0;
      const isCrucible = idx === crucibleIdx;
      const connectsTo = isEntry
        ? locationNames.slice(1, Math.min(3, locCount))
        : isCrucible
          ? []
          : [crucibleName];
      if (!isEntry && !isCrucible && idx + 1 < crucibleIdx) {
        connectsTo.push(locationNames[idx + 1]!);
      }
      if (
        profile.climaxSetPieces.target >= 2 &&
        idx === 1 &&
        crucibleIdx - 1 > idx + 1
      ) {
        connectsTo.push(locationNames[crucibleIdx - 1]!);
      }
      const uniqueConnects = [...new Set(connectsTo)].filter((c) => c !== name);
      return {
        name,
        description: `${raw.charAt(0).toUpperCase() + raw.slice(1)}.`,
        hazard: LOCAL_HAZARDS[idx % LOCAL_HAZARDS.length]!,
        connectsTo: uniqueConnects,
        ...(isCrucible ? { gatedBy: gateToken } : {}),
        leverage: isCrucible
          ? `Turn ${name}'s central mechanism against rival forces`
          : `Secure allies, intelligence, or an unguarded route toward ${crucibleName}`,
        dilemma: isCrucible
          ? `Commit everything to stabilize ${name} or sacrifice the site to stop your rivals`
          : `Push straight toward ${crucibleName} under fire or spend time securing ${name} first`,
      };
    },
  );

  // 2. NPCs & Factions (distinct agendas + signed opposition web)
  const npcCount = profile.npcs.target;
  const npcPool = forAdventureGenre(
    ADVENTURE_NPC_ROLES_BY_GENRE,
    options.genre,
  );
  const usedNpcSeeds = new Set<string>();
  const usedNpcNames = new Set<string>();
  const rawNpcSeeds = Array.from({ length: npcCount }, () =>
    pickUnused(npcPool, usedNpcSeeds, rng),
  );
  const npcNames = rawNpcSeeds.map((seed, idx) =>
    deriveNpcName(seed, idx, usedNpcNames),
  );
  const npcs: RenderedNpcInput[] = rawNpcSeeds.map((raw, idx) => {
    const name = npcNames[idx]!;
    const operatesAt =
      locationNames[idx % Math.max(1, locCount - 1)] ?? locationNames[0]!;
    const opposes = npcNames[(idx + 1) % npcCount] ?? "";
    const agenda = LOCAL_AGENDAS[idx % LOCAL_AGENDAS.length]!;
    return {
      name,
      role: raw,
      agenda,
      goal: agenda,
      operatesAt,
      opposes: opposes !== name ? opposes : "",
      tactic: `Mobilizes agents around ${operatesAt} to undercut ${opposes || "rivals"}`,
      secret: `Quietly holds leverage over access to ${crucibleName}`,
      leverage: `Offer protection at ${operatesAt} or threaten their grip on ${crucibleName}`,
      dilemma: `Back ${name}'s agenda for immediate access or expose them and trigger open retaliation`,
    };
  });

  // 3. Situation & Cold Open (<= 550 chars)
  const seedText = options.seed?.trim();
  const coldOpen = seedText
    ? clampSentenceBoundary(
        `${seedText.replace(/[.!?]+$/, "")}. ${objectiveType} as ${incitingActor} forces an immediate flashpoint at ${locationNames[0]}.`,
        550,
      )
    : clampSentenceBoundary(
        `Trouble erupts at ${locationNames[0]} as ${incitingActor} sets events in motion. ${objectiveType} before ${crucibleName} locks down.`,
        550,
      );
  const primaryObjective = clampSentenceBoundary(
    secondaryPressure
      ? `${objectiveType} at ${crucibleName} — driven by ${primaryPressure} and complicated by ${secondaryPressure}.`
      : `${objectiveType} at ${crucibleName} — driven by ${primaryPressure}.`,
    550,
  );
  const hiddenTruth = `${npcNames[0]} and ${incitingActor} share complicity in the crisis at ${crucibleName}; the stated threat masks a deeper bid for control.`;
  const midpointTurn = `Once the party breaches ${locationNames[Math.min(1, locCount - 1)]}, ${npcNames[1 % npcCount]} makes an irreversible move that turns ${crucibleName} into a multi-sided standoff.`;

  // 4. Threats, Discoveries (unlocking Crucible from reachable nodes!), Complications, Rewards, Outcomes, Hooks
  const rawThreats = pickRandomItems(
    forAdventureGenre(ADVENTURE_THREAT_TYPES_BY_GENRE, options.genre),
    profile.threats.target,
    rng,
  );
  const threatObjects = rawThreats.map((t, idx) => ({
    title: `Escalating Threat ${idx + 1}`,
    text: `${t.charAt(0).toUpperCase() + t.slice(1)} pressures ${locationNames[idx % locCount]}.`,
    involves: [npcNames[idx % npcCount]!, locationNames[idx % locCount]!],
  }));

  const rawDiscoveries = pickRandomItems(
    forAdventureGenre(ADVENTURE_DISCOVERY_TYPES_BY_GENRE, options.genre),
    profile.discoveries.target,
    rng,
  );
  const discoveryObjects = rawDiscoveries.map((d, idx) => {
    const sourceLoc = locationNames[idx % Math.max(1, locCount - 1)]!;
    const secondaryCrucible =
      profile.climaxSetPieces.target >= 2 && crucibleIdx > 1
        ? locationNames[crucibleIdx - 1]!
        : crucibleName;
    const opensTarget =
      idx < 2
        ? crucibleName
        : idx === 2 && secondaryCrucible !== sourceLoc
          ? secondaryCrucible
          : crucibleName !== sourceLoc
            ? crucibleName
            : (locationNames.find((n, nIdx) => nIdx > 0 && n !== sourceLoc) ??
              crucibleName);
    return {
      title: `Key Lead ${idx + 1}`,
      text: `${d.charAt(0).toUpperCase() + d.slice(1)} (found at ${sourceLoc}, opening a route to ${opensTarget}).`,
      foundAt: [sourceLoc],
      opens: opensTarget,
      involves: [sourceLoc, opensTarget],
    };
  });

  const complications = pickRandomItems(
    forAdventureGenre(ADVENTURE_COMPLICATION_TYPES_BY_GENRE, options.genre),
    profile.complications.target,
    rng,
  );
  const rewards = pickRandomItems(
    forAdventureGenre(ADVENTURE_REWARD_TYPES_BY_GENRE, options.genre),
    profile.rewards.target,
    rng,
  );
  const rawOutcomes = pickRandomItems(
    forAdventureGenre(ADVENTURE_OUTCOME_TYPES_BY_GENRE, options.genre),
    profile.outcomes.target,
    rng,
  );
  const outcomeObjects = rawOutcomes.map((o, idx) => ({
    title: `Outcome ${idx + 1}`,
    text: o,
    involves: [crucibleName],
  }));
  const hooks = pickRandomItems(tables.hooks, profile.hooks.target, rng);

  // 5. Escalation Beats & Climax Set-Pieces
  const beatPhases =
    profile.id === "campaign-arc"
      ? ["Act I", "Act II", "Act III", "Act III Turn", "Act IV"]
      : profile.id === "short-arc"
        ? ["Act I", "Act II", "Act II Turn", "Act III"]
        : ["Beat 1", "Beat 2", "Beat 3"];
  const escalationBeats: RenderedEscalationBeat[] = Array.from(
    { length: profile.escalationBeats.target },
    (_, idx) => ({
      phase: beatPhases[idx] ?? `Beat ${idx + 1}`,
      trigger: `Delay or open confrontation at ${locationNames[idx % locCount]}`,
      consequence: `${npcNames[idx % npcCount]} advances their agenda, tightening ${primaryPressure.split("(")[0]!.trim().toLowerCase()}.`,
    }),
  );

  const climaxSetPieces: RenderedClimaxSetPiece[] = Array.from(
    { length: profile.climaxSetPieces.target },
    (_, idx) => {
      const site =
        idx === 0 ? crucibleName : locationNames[Math.max(0, crucibleIdx - 1)]!;
      return {
        title: idx === 0 ? `Showdown at ${site}` : `Secondary Front at ${site}`,
        location: site,
        situation: `Rival factions converge on ${site} just as the ${gateToken} is triggered.`,
        dynamicElements: `Collapsing cover, shifting environmental hazards, and competing faction timers`,
        stakes: `Whoever controls ${site} decides the final fate of the objective`,
      };
    },
  );

  // 6. Build Scenario Graph & Scenario Document directly from structured stages
  const finalAct = profile.acts.at(-1)!;
  const stageLocations = keyLocations.map((l, idx) => ({
    ...l,
    isEntry: idx === 0,
    act:
      idx === 0
        ? 1
        : idx === crucibleIdx
          ? finalAct
          : profile.id === "campaign-arc" && idx >= Math.ceil(locCount / 2)
            ? 3
            : 2,
  }));
  const stageNpcs = npcs.map((n, idx) => ({
    ...n,
    act: idx === 0 ? 1 : profile.id === "campaign-arc" && idx >= 2 ? 3 : 2,
  }));
  const stageDiscoveries = discoveryObjects.map((d, idx) => ({
    ...d,
    act: idx === 0 ? 1 : 2,
  }));
  const stageThreats = threatObjects.map((t, idx) => ({
    ...t,
    act: idx === 0 ? 1 : 2,
  }));
  const graph = buildScenarioGraphFromStages(
    { title },
    { keyLocations: stageLocations, npcs: stageNpcs },
    {
      discoveries: stageDiscoveries,
      threats: stageThreats,
      climaxSetPieces,
      outcomes: outcomeObjects,
    },
    profile,
  );
  const scenarioDocument = buildScenarioDocumentFromStages({
    situation: {
      title,
      summary: premise,
      throughline: premise,
      coldOpen,
      initialSituation: coldOpen,
      primaryObjective,
      hiddenTruth,
      midpointTurn,
    },
    cast: { keyLocations: stageLocations, npcs: stageNpcs },
    consequences: {
      threats: stageThreats,
      discoveries: stageDiscoveries,
      escalationBeats,
      climaxSetPieces,
      complications,
      rewards,
      outcomes: outcomeObjects,
      hooks,
    },
    options,
    graph,
    scaleProfile: profile,
  });

  return {
    title,
    premise,
    coldOpen,
    initialSituation: coldOpen,
    primaryObjective,
    pressure,
    primaryPressure,
    secondaryPressure,
    hiddenTruth,
    midpointTurn,
    keyLocations,
    npcs,
    threats: threatObjects.map((t) => t.text),
    discoveries: discoveryObjects.map((d) => d.text),
    escalationBeats,
    climaxSetPieces,
    complications,
    rewards,
    outcomes: rawOutcomes,
    hooks,
    keyLocationSummaries: keyLocations.map(
      (l) => `${l.name}: ${l.description}`,
    ),
    npcSummaries: npcs.map((n) => `${n.name}: ${n.role}`),
    graph: scenarioDocument.graph,
    scenarioDocument,
  };
}

/** Render a LocalAdventurePlan into a PublicGeneratorOutput. */
export function renderLocalAdventurePlan(
  plan: LocalAdventurePlan,
  meta: { genre: string; archetype: string },
): PublicGeneratorOutput {
  if (plan.scenarioDocument) {
    return renderAdventureScenarioToOutput(plan.scenarioDocument);
  }
  return renderAdventureOutput({
    title: plan.title,
    summary: plan.premise,
    genre: meta.genre,
    archetype: meta.archetype,
    coldOpen: plan.coldOpen,
    initialSituation: plan.initialSituation,
    primaryObjective: plan.primaryObjective,
    hiddenTruth: plan.hiddenTruth,
    midpointTurn: plan.midpointTurn,
    keyLocations: plan.keyLocations,
    npcs: plan.npcs,
    threats: plan.threats,
    discoveries: plan.discoveries,
    escalationBeats: plan.escalationBeats,
    climaxSetPieces: plan.climaxSetPieces,
    complications: plan.complications,
    rewards: plan.rewards,
    outcomes: plan.outcomes,
    hooks: plan.hooks,
    adventureGraph: plan.graph,
  });
}
