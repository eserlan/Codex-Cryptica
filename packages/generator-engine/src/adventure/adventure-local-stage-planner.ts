/**
 * Name Derivation & Stage-Assignment Helpers for Local Adventure Builder.
 */

import { type Rng, pickFrom } from "../random-utils";
import type { AdventureScaleProfile } from "./adventure-scale";
import { buildScenarioGraphFromStages } from "./adventure-scenario-graph";
import { buildScenarioDocumentFromStages } from "./adventure-scenario-doc";
import type {
  AdventurePrepMode,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import type {
  RenderedClimaxSetPiece,
  RenderedEscalationBeat,
  RenderedLocationInput,
  RenderedNpcInput,
} from "./adventure-local-renderer";

export const LOCAL_AGENDAS = [
  "Seize decisive control before rivals mobilize",
  "Bury the breach and silence witnesses",
  "Exploit the crisis to redraw faction allegiances",
  "Extract key leverage and abandon allies to the fallout",
  "Force an irreversible public reckoning",
  "Monopolize the contested threshold",
] as const;

export const LOCAL_HAZARDS = [
  "Unstable footing and shifting choke points force constant repositioning",
  "Alert sentries and crossfire lanes punish loud approaches",
  "Volatile environmental surges intensify every round spent lingering",
  "Collapsing sightlines and rival lookouts turn retreats into ambushes",
  "Escalating containment seals threaten to trap anyone left inside",
] as const;

const NPC_STOP_PATTERN = /\s+(?:who|whose|with|that|which)\b[\s\S]*$/i;

/**
 * Strip authoring-guide parenthetical definitions (e.g. from `PRESSURE_TYPES`)
 * before rendering local adventure prose, handling nested parentheses cleanly.
 */
export function stripAuthoringParentheticals(label: string): string {
  let current = label;
  while (/\([^()]*\)/.test(current)) {
    current = current.replace(/\([^()]*\)/g, " ");
  }
  const cleaned = current.replace(/\s+/g, " ").trim();
  return cleaned || label.trim();
}

export function pickUnusedSeed<T extends string>(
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

export function deriveNpcName(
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

export function buildLocalScenarioDocument(params: {
  title: string;
  premise: string;
  coldOpen: string;
  primaryObjective: string;
  hiddenTruth: string;
  midpointTurn: string;
  keyLocations: RenderedLocationInput[];
  npcs: RenderedNpcInput[];
  threatObjects: Array<{ title: string; text: string; involves: string[] }>;
  discoveryObjects: Array<{
    title: string;
    text: string;
    foundAt: string[];
    opens: string;
    involves: string[];
  }>;
  escalationBeats: RenderedEscalationBeat[];
  climaxSetPieces: RenderedClimaxSetPiece[];
  complications: string[];
  rewards: string[];
  outcomeObjects: Array<{ title: string; text: string; involves: string[] }>;
  hooks: string[];
  options: {
    themeId?: string;
    genre: string;
    archetype: string;
    scale: string;
    tone: string;
    prepMode?: AdventurePrepMode;
  };
  profile: AdventureScaleProfile;
}): AdventureScenarioDocument {
  const { keyLocations, npcs, profile } = params;
  const locCount = keyLocations.length;
  const crucibleIdx = Math.max(0, locCount - 1);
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
  const stageDiscoveries = params.discoveryObjects.map((d, idx) => ({
    ...d,
    act: idx === 0 ? 1 : 2,
  }));
  const stageThreats = params.threatObjects.map((t, idx) => ({
    ...t,
    act: idx === 0 ? 1 : 2,
  }));

  const graph = buildScenarioGraphFromStages(
    { title: params.title },
    { keyLocations: stageLocations, npcs: stageNpcs },
    {
      discoveries: stageDiscoveries,
      threats: stageThreats,
      climaxSetPieces: params.climaxSetPieces,
      outcomes: params.outcomeObjects,
    },
    profile,
  );
  return buildScenarioDocumentFromStages({
    situation: {
      title: params.title,
      summary: params.premise,
      throughline: params.premise,
      coldOpen: params.coldOpen,
      initialSituation: params.coldOpen,
      primaryObjective: params.primaryObjective,
      hiddenTruth: params.hiddenTruth,
      midpointTurn: params.midpointTurn,
    },
    cast: { keyLocations: stageLocations, npcs: stageNpcs },
    consequences: {
      threats: stageThreats,
      discoveries: stageDiscoveries,
      escalationBeats: params.escalationBeats,
      climaxSetPieces: params.climaxSetPieces,
      complications: params.complications,
      rewards: params.rewards,
      outcomes: params.outcomeObjects,
      hooks: params.hooks,
    },
    options: params.options,
    graph,
    scaleProfile: profile,
  });
}
