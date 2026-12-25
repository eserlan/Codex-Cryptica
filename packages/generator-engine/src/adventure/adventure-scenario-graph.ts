/**
 * Graph-First Scenario Topology & Playability Invariant Analyzer (Phase 1).
 *
 * Constructs an explicit typed scenario graph (`leads_to`, `requires`,
 * `holds_clue`, `opposes`, `threatens`, `resolves_to`) with Phase 2
 * `act` / `tier` / `detailState` node metadata and verifies deterministic
 * graph-theoretic playability invariants:
 *   1. Unlocked entry + BFS reachability from `situation`
 *   2. `G \ {L}` lock-before-key acyclicity (zero softlocks)
 *   3. Crucible multi-path / clue redundancy (no single-chain chokepoints)
 *   4. Signed `opposes` faction opposition web
 */

import { asArray, asRecord } from "../llm-response-utils";
import {
  findNamed,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import type {
  AdventureEdgeType,
  AdventureNodePlayState,
  AdventureNodeType,
} from "./adventure-graph-types";
import type { AdventureScaleProfile } from "./adventure-scale";
import type { AdventureHorizonSketch } from "./adventure-scenario-types";
import {
  addUniqueScenarioEdge as addUniqueEdge,
  buildScenarioGraphFromMarkdown,
  coerceScenarioConsequence,
  findScenarioNodesMentionedIn as findNodesMentionedIn,
} from "./adventure-scenario-markdown";
import {
  clampAct,
  findNodeByName,
  npcOpensGatedLocation,
  readDetailState,
  readHorizonSketch,
  toLocationNode,
  toNpcNode,
} from "./adventure-scenario-graph-nodes";
import {
  analyzeScenarioGraph,
  type ScenarioGraphAnalysisOptions,
} from "./adventure-scenario-analyzer";

export {
  buildScenarioGraphFromMarkdown,
  analyzeScenarioGraph,
  type ScenarioGraphAnalysisOptions,
};

export type AdventureScenarioNodeKind = AdventureNodeType;
export type AdventureScenarioTier = "entry" | "core" | "crucible";
export type AdventureScenarioDetailState = "detailed" | "horizon";

export interface AdventureScenarioNode {
  id: string;
  kind: AdventureScenarioNodeKind;
  title: string;
  act: 1 | 2 | 3 | 4;
  tier: AdventureScenarioTier;
  detailState: AdventureScenarioDetailState;
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
  gatedBy?: string;
  agenda?: string;
  isEntry?: boolean;
  isCrucible?: boolean;
  playState?: AdventureNodePlayState;
  outcomeNote?: string;
}

export interface AdventureScenarioEdge {
  from: string;
  to: string;
  type: AdventureEdgeType;
  label?: string;
  /** Travel cost between two places, in the clock's unit (see `label`). */
  cost?: number;
}

/** A link fixed by the structure stage, between two place names (#6099). */
export interface StageStructureLink {
  from: string;
  to: string;
  cost: number;
  /** The clock's unit. Absent when travel times mean nothing in this story. */
  unit?: string;
  locked?: boolean;
  twoWay?: boolean;
  /** The cost of the open way in beside this locked road, when there is one. */
  pastLock?: number;
}

/** The shape the skeleton was built on, shown on the canvas (#6099). */
export interface AdventureShapeLabel {
  id: string;
  label: string;
}

/** Links the structure stage fixed; used instead of the cast's `connectsTo`. */
export interface StageStructure {
  links: readonly StageStructureLink[];
  shape?: AdventureShapeLabel;
}

export interface AdventureScenarioGraph {
  nodes: AdventureScenarioNode[];
  edges: AdventureScenarioEdge[];
  /** Set when the graph was built from a skeleton; older graphs have none. */
  shape?: AdventureShapeLabel;
}

/** One of a plural unit: "watches" is a "watch", "pulses" a "pulse", "days" a "day". */
export function singularUnit(unit: string): string {
  return unit.replace(/(?<=(?:ch|sh|x|ss))es$|(?<!s)s$/, "");
}

/** "1 day", "1 watch", "3 hours", "a quarter of a bell": the travel cost as the canvas and prompts word it. */
export function travelCostLabel(cost: number, unit: string): string {
  const singular = singularUnit(unit);
  const article = /^(?:[aeiou]|hour)/i.test(singular) ? "an" : "a";
  if (cost === 0.25) return `a quarter of ${article} ${singular}`;
  if (cost === 0.5) return `half ${article} ${singular}`;
  if (cost === 0.75) return `three quarters of ${article} ${singular}`;
  return `${cost} ${cost === 1 ? singular : unit}`;
}

export interface ScenarioGraphAnalysis {
  hard: string[];
  soft: string[];
  unreachableNodeIds: string[];
  softlockCycles: Array<{
    locationId: string;
    locationTitle: string;
    blockerTitle: string;
  }>;
  chokepointLocationIds: string[];
  crucibleLocationIds: string[];
  entryLocationIds: string[];
  distinctAgendas: string[];
  opposesEdgesCount: number;
  hasOppositionTriangleOrChain: boolean;
}

type Json = Record<string, unknown>;

/** Links the structure stage fixed win over anything the prose implies. */
function addStructureLinkEdges(
  edges: AdventureScenarioEdge[],
  locationNodes: readonly AdventureScenarioNode[],
  structure: StageStructure,
): void {
  for (const link of structure.links) {
    const from = findNodeByName(locationNodes, link.from);
    const to = findNodeByName(locationNodes, link.to);
    if (!from || !to) continue;
    const past =
      link.pastLock === undefined
        ? ""
        : `, or ${link.unit ? `${travelCostLabel(link.pastLock, link.unit)} by ` : ""}another way in`;
    const edge = {
      type: "leads_to" as const,
      label: `${link.unit ? travelCostLabel(link.cost, link.unit) : "leads to"}${link.locked ? " · locked" : ""}${past}`,
      cost: link.cost,
    };
    addUniqueEdge(edges, { from: from.id, to: to.id, ...edge });
    if (link.twoWay)
      addUniqueEdge(edges, { from: to.id, to: from.id, ...edge });
  }
}

/** Location connectsTo links (with relation fallback for legacy drafts). */
function addConnectsToEdges(
  edges: AdventureScenarioEdge[],
  rawLocations: readonly Json[],
  locationNodes: readonly AdventureScenarioNode[],
): void {
  rawLocations.forEach((loc, idx) => {
    const source = locationNodes[idx];
    const targets = texts(loc.connectsTo);
    const hits =
      targets.length > 0
        ? targets.flatMap((t) => findNodeByName(locationNodes, t) ?? [])
        : findNodesMentionedIn(
            locationNodes.filter((l) => l.id !== source.id),
            `${text(loc.relation)} ${text(loc.description)}`,
          );
    const label = targets.length > 0 ? "connects to" : "leads to";
    for (const target of hits) {
      addUniqueEdge(edges, {
        from: source.id,
        to: target.id,
        type: "leads_to",
        label,
      });
    }
  });
}

/**
 * Build an AdventureScenarioGraph directly from Stage 1–3 structured JSON.
 */
export function buildScenarioGraphFromStages(
  situation: Json,
  cast: Json,
  consequences: Json,
  scaleProfile?: AdventureScaleProfile,
  structure?: StageStructure,
): AdventureScenarioGraph {
  const nodes: AdventureScenarioNode[] = [];
  const edges: AdventureScenarioEdge[] = [];
  const finalAct: 1 | 2 | 3 | 4 = scaleProfile?.id === "campaign-arc" ? 4 : 3;

  const situationNode: AdventureScenarioNode = {
    id: "situation",
    kind: "situation",
    title: text(situation.title) || "Initial Situation",
    act: 1,
    tier: "entry",
    detailState: "detailed",
  };
  nodes.push(situationNode);

  const rawLocations = asArray(cast.keyLocations).map(asRecord);
  const rawNpcs = asArray(cast.npcs).map(asRecord);
  const rawDiscoveries = asArray(consequences.discoveries);
  const rawThreats = asArray(consequences.threats);
  const rawOutcomes = asArray(consequences.outcomes);
  const rawClimaxes = asArray(consequences.climaxSetPieces).map(asRecord);

  const crucibleNames = rawClimaxes.flatMap((c) => {
    const site = findNamed(rawLocations, text(c.location), (l) => text(l.name));
    return site ? [text(site.name)] : [];
  });

  const hasExplicitEntry = rawLocations.some((l) => l.isEntry === true);
  const locationNodes = rawLocations.map((loc, idx) =>
    toLocationNode(loc, idx, hasExplicitEntry, crucibleNames, finalAct),
  );
  nodes.push(...locationNodes);

  // Entry links from situation
  const explicitEntries = locationNodes.filter((l) => l.isEntry);
  const entries =
    explicitEntries.length > 0
      ? explicitEntries
      : locationNodes.filter((l) => !l.gatedBy).slice(0, 1);
  for (const entry of entries) {
    addUniqueEdge(edges, {
      from: situationNode.id,
      to: entry.id,
      type: "leads_to",
      label: "starts at",
    });
  }

  if (structure) addStructureLinkEdges(edges, locationNodes, structure);
  else addConnectsToEdges(edges, rawLocations, locationNodes);

  // 2. NPCs & Factions
  const npcNodes = rawNpcs.map((npc, idx) =>
    toNpcNode(npc, idx, locationNodes, edges),
  );
  nodes.push(...npcNodes);

  // NPC gate keys (when gatedBy or NPC leverage/secret opens a gated location)
  for (const locNode of locationNodes) {
    if (!locNode.gatedBy?.trim()) continue;
    rawNpcs.forEach((rawNpc, idx) => {
      const npcNode = npcNodes[idx];
      if (npcNode && npcOpensGatedLocation(rawNpc, npcNode, locNode)) {
        addUniqueEdge(edges, {
          from: npcNode.id,
          to: locNode.id,
          type: "leads_to",
          label: "opens",
        });
        addUniqueEdge(edges, {
          from: locNode.id,
          to: npcNode.id,
          type: "requires",
          label: "requires",
        });
      }
    });
  }

  // NPC opposes web
  rawNpcs.forEach((npc, idx) => {
    const source = npcNodes[idx];
    const opposesRaw = text(npc.opposes);
    if (!opposesRaw) return;
    const target = findNodeByName(
      npcNodes.filter((n) => n.id !== source.id),
      opposesRaw,
    );
    if (target) {
      addUniqueEdge(edges, {
        from: source.id,
        to: target.id,
        type: "opposes",
        label: "opposes",
      });
    }
  });

  // 3. Discoveries / Clues
  const castNodes = [...locationNodes, ...npcNodes];
  rawDiscoveries.forEach((rawDisc, idx) => {
    const disc = coerceScenarioConsequence(
      rawDisc,
      idx,
      "Clue",
      castNodes,
      locationNodes,
    );
    const title = text(disc.title) || `Clue ${idx + 1}`;
    const horizon = readHorizonSketch(disc.horizon);
    const clueNode: AdventureScenarioNode = {
      id: `clue-${idx}`,
      kind: "clue",
      title,
      act: clampAct(disc.act, 2),
      tier: "core",
      detailState: readDetailState(disc.detailState),
      ...(horizon ? { horizon } : {}),
    };
    nodes.push(clueNode);

    const foundAt = texts(disc.foundAt);
    const matchedSources = foundAt
      .map((f) => findNodeByName(castNodes, f))
      .filter((n): n is AdventureScenarioNode => Boolean(n));

    if (matchedSources.length === 0) {
      const involvesHits = texts(disc.involves)
        .map((inv) => findNodeByName(castNodes, inv))
        .filter((n): n is AdventureScenarioNode => Boolean(n));
      if (involvesHits.length > 0) {
        matchedSources.push(involvesHits[0]);
      } else if (locationNodes.length > 0) {
        matchedSources.push(locationNodes[idx % locationNodes.length]);
      } else {
        matchedSources.push(situationNode);
      }
    }

    for (const src of matchedSources) {
      addUniqueEdge(edges, {
        from: src.id,
        to: clueNode.id,
        type: "holds_clue",
        label: "holds clue",
      });
    }

    const opensTarget = findNodeByName(castNodes, text(disc.opens));
    if (opensTarget) {
      addUniqueEdge(edges, {
        from: clueNode.id,
        to: opensTarget.id,
        type: "leads_to",
        label: "opens",
      });
      if (opensTarget.kind === "location" && opensTarget.gatedBy) {
        addUniqueEdge(edges, {
          from: opensTarget.id,
          to: clueNode.id,
          type: "requires",
          label: "requires",
        });
      }
    }
  });

  // 4. Threats
  rawThreats.forEach((rawThreat, idx) => {
    const threat = coerceScenarioConsequence(
      rawThreat,
      idx,
      "Threat",
      castNodes,
      locationNodes,
    );
    const title = text(threat.title) || `Threat ${idx + 1}`;
    const horizon = readHorizonSketch(threat.horizon);
    const threatNode: AdventureScenarioNode = {
      id: `threat-${idx}`,
      kind: "threat",
      title,
      act: clampAct(threat.act, 2),
      tier: "core",
      detailState: readDetailState(threat.detailState),
      ...(horizon ? { horizon } : {}),
    };
    nodes.push(threatNode);
    addUniqueEdge(edges, {
      from: situationNode.id,
      to: threatNode.id,
      type: "threatens",
      label: "threatens",
    });
    for (const inv of texts(threat.involves)) {
      const target = findNodeByName(castNodes, inv);
      if (target) {
        addUniqueEdge(edges, {
          from: threatNode.id,
          to: target.id,
          type: "threatens",
          label: "pressures",
        });
      }
    }
  });

  // 5. Outcomes
  const crucibleNodes = locationNodes.filter((l) => l.tier === "crucible");
  rawOutcomes.forEach((rawOutcome, idx) => {
    const outcome = coerceScenarioConsequence(
      rawOutcome,
      idx,
      "Outcome",
      castNodes,
      locationNodes,
    );
    const title = text(outcome.title) || `Outcome ${idx + 1}`;
    const outcomeNode: AdventureScenarioNode = {
      id: `outcome-${idx}`,
      kind: "outcome",
      title,
      act: clampAct(outcome.act, finalAct),
      tier: "crucible",
      detailState: "detailed",
    };
    nodes.push(outcomeNode);

    const invTargets = texts(outcome.involves)
      .map((inv) => findNodeByName(locationNodes, inv))
      .filter((n): n is AdventureScenarioNode => Boolean(n));
    const sources =
      invTargets.length > 0
        ? invTargets
        : crucibleNodes.length > 0
          ? crucibleNodes
          : locationNodes.length > 0
            ? [locationNodes[idx % locationNodes.length]]
            : [situationNode];

    for (const src of sources) {
      addUniqueEdge(edges, {
        from: src.id,
        to: outcomeNode.id,
        type: "resolves_to",
        label: "resolves to",
      });
    }
  });

  return {
    nodes,
    edges,
    ...(structure?.shape ? { shape: structure.shape } : {}),
  };
}
