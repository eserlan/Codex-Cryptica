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
  normName,
  sameName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import type {
  AdventureEdgeType,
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
}

export interface AdventureScenarioEdge {
  from: string;
  to: string;
  type: AdventureEdgeType;
  label?: string;
}

export interface AdventureScenarioGraph {
  nodes: AdventureScenarioNode[];
  edges: AdventureScenarioEdge[];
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

function clampAct(raw: unknown, fallback: 1 | 2 | 3 | 4): 1 | 2 | 3 | 4 {
  const num = Number(raw);
  if (num === 1 || num === 2 || num === 3 || num === 4) return num;
  return fallback;
}

function readHorizonSketch(raw: unknown): AdventureHorizonSketch | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const hook = text(r.hook);
  const stakes = text(r.stakes);
  if (!hook && !stakes) return undefined;
  const gate = text(r.gate) || undefined;
  const factionOwner = text(r.factionOwner) || undefined;
  return {
    hook: hook || stakes,
    stakes: stakes || hook,
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

function readDetailState(raw: unknown): AdventureScenarioDetailState {
  return raw === "horizon" ? "horizon" : "detailed";
}

function toLocationNode(
  loc: Json,
  idx: number,
  hasExplicitEntry: boolean,
  crucibleNames: readonly string[],
  finalAct: 1 | 2 | 3 | 4,
): AdventureScenarioNode {
  const name = text(loc.name) || `Location ${idx + 1}`;
  const gatedBy = text(loc.gatedBy) || undefined;
  const isCrucible = crucibleNames.some((cn) => sameName(cn, name));
  const isEntry =
    loc.isEntry === true || (!hasExplicitEntry && idx === 0 && !gatedBy);
  const tier: AdventureScenarioTier = isCrucible
    ? "crucible"
    : isEntry
      ? "entry"
      : "core";
  const defaultAct: 1 | 2 | 3 | 4 = isCrucible ? finalAct : isEntry ? 1 : 2;
  const horizon = readHorizonSketch(loc.horizon);
  return {
    id: `loc-${idx}`,
    kind: "location",
    title: name,
    act: clampAct(loc.act, defaultAct),
    tier,
    detailState: readDetailState(loc.detailState),
    ...(horizon ? { horizon } : {}),
    ...(gatedBy ? { gatedBy } : {}),
    ...(isEntry ? { isEntry: true } : {}),
    ...(isCrucible ? { isCrucible: true } : {}),
  };
}

function toNpcNode(
  npc: Json,
  idx: number,
  locationNodes: readonly AdventureScenarioNode[],
  edges: AdventureScenarioEdge[],
): AdventureScenarioNode {
  const name = text(npc.name) || `NPC ${idx + 1}`;
  const agenda = text(npc.agenda || npc.goal) || undefined;
  const baseName = text(npc.operatesAt);
  const baseLoc = baseName
    ? findNodeByName(locationNodes, baseName)
    : findNodesMentionedIn(
        locationNodes,
        `${text(npc.relation)} ${text(npc.role)}`,
      )[0];
  const horizon = readHorizonSketch(npc.horizon);
  const node: AdventureScenarioNode = {
    id: `npc-${idx}`,
    kind: "npc",
    title: name,
    act: clampAct(npc.act, baseLoc?.act ?? 2),
    tier: baseLoc?.tier === "entry" ? "entry" : "core",
    detailState: readDetailState(npc.detailState),
    ...(horizon ? { horizon } : {}),
    ...(agenda ? { agenda } : {}),
  };
  const anchor =
    baseLoc ??
    (locationNodes.length > 0
      ? locationNodes[idx % locationNodes.length]
      : undefined);
  if (anchor) {
    addUniqueEdge(edges, {
      from: anchor.id,
      to: node.id,
      type: "leads_to",
      label: "operates at",
    });
  }
  return node;
}

function findNodeByName(
  nodes: readonly AdventureScenarioNode[],
  name: string,
  kinds?: readonly AdventureScenarioNodeKind[],
): AdventureScenarioNode | undefined {
  if (!name.trim()) return undefined;
  return nodes.find(
    (n) => (!kinds || kinds.includes(n.kind)) && sameName(n.title, name),
  );
}

const UNLOCK_ACTION_RE =
  /\b(open\w*|unlock\w*|access|enter|entry|passage|route|bypass|admit\w*|clearance|key|seal|pass|gate\w*|smuggl\w*|escort\w*|grant\w*|allow\w*|control\w*|command\w*|guard\w*)\b/i;

function mentionsPhrase(haystack: string, target: string): boolean {
  const h = normName(haystack);
  const t = normName(target);
  return t.length >= 3 && ` ${h} `.includes(` ${t} `);
}

function npcOpensGatedLocation(
  rawNpc: Json,
  npcNode: AdventureScenarioNode,
  locNode: AdventureScenarioNode,
): boolean {
  const gatedBy = locNode.gatedBy?.trim();
  if (!gatedBy) return false;
  if (normName(gatedBy) === normName(npcNode.title)) return true;
  if (!/'s\b|s'\b/i.test(gatedBy) && mentionsPhrase(gatedBy, npcNode.title)) {
    return true;
  }
  const combined = `${text(rawNpc.leverage)} ${text(rawNpc.secret)}`.trim();
  if (!combined) return false;
  if (mentionsPhrase(combined, gatedBy)) return true;
  return (
    mentionsPhrase(combined, locNode.title) && UNLOCK_ACTION_RE.test(combined)
  );
}

/**
 * Build an AdventureScenarioGraph directly from Stage 1–3 structured JSON.
 */
export function buildScenarioGraphFromStages(
  situation: Json,
  cast: Json,
  consequences: Json,
  scaleProfile?: AdventureScaleProfile,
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

  const crucibleNames = rawClimaxes
    .map((c) => text(c.location))
    .filter(Boolean);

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

  // Location connectsTo links (with relation fallback for legacy drafts)
  rawLocations.forEach((loc, idx) => {
    const source = locationNodes[idx];
    const targets = texts(loc.connectsTo);
    if (targets.length > 0) {
      for (const t of targets) {
        const targetNode = findNodeByName(locationNodes, t);
        if (targetNode) {
          addUniqueEdge(edges, {
            from: source.id,
            to: targetNode.id,
            type: "leads_to",
            label: "connects to",
          });
        }
      }
    } else {
      const relationHits = findNodesMentionedIn(
        locationNodes.filter((l) => l.id !== source.id),
        `${text(loc.relation)} ${text(loc.description)}`,
      );
      for (const targetNode of relationHits) {
        addUniqueEdge(edges, {
          from: source.id,
          to: targetNode.id,
          type: "leads_to",
          label: "leads to",
        });
      }
    }
  });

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
    const horizon = readHorizonSketch(outcome.horizon);
    const outcomeNode: AdventureScenarioNode = {
      id: `outcome-${idx}`,
      kind: "outcome",
      title,
      act: clampAct(outcome.act, finalAct),
      tier: "crucible",
      detailState: readDetailState(outcome.detailState),
      ...(horizon ? { horizon } : {}),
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

  return { nodes, edges };
}
