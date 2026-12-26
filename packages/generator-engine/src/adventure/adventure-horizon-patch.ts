/**
 * AI Horizon Expansion Patch Application (Phase 2).
 *
 * Enforces complete patch coverage (nodes and climax set-pieces), coordinates
 * graph reference validation in `adventure-horizon-patch-refs`, and updates
 * downstream Horizon hooks safely.
 */

import { asArray, asRecord } from "../llm-response-utils";
import {
  collectBannedOrReusedNameProblems,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { syncCardHorizonSketches } from "./adventure-horizon-local";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
import {
  type Json,
  appendNewDiscoveries,
  applyRequestedEdges,
  resolveHorizonHookUpdates,
  validateAndLinkDiscoveryRefs,
} from "./adventure-horizon-patch-refs";
import type {
  AdventureClimaxSetPiece,
  AdventureDiscoveryCard,
  AdventureExpandTarget,
  AdventureHorizonSketch,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventureScenarioDocument,
  AdventureThreatCard,
} from "./adventure-scenario-types";

export type { Json };

function indexPatches(raw: unknown): Map<string, Json> {
  return new Map(
    asArray(raw)
      .map(asRecord)
      .map((r) => [text(r.id), r] as const),
  );
}

function patchLocation(
  loc: AdventureLocationCard,
  patch: Json | undefined,
  choices: string,
  collectedNewNames: string[],
): AdventureLocationCard {
  if (!patch) return loc;
  const proposedName = text(patch.name);
  if (proposedName && proposedName.toLowerCase() !== loc.name.toLowerCase()) {
    collectedNewNames.push(proposedName);
  }
  const connectsTo = texts(patch.connectsTo);
  return {
    ...loc,
    detailState: "detailed",
    description:
      text(patch.description) ||
      loc.description ||
      loc.horizon?.hook ||
      loc.name,
    hazard: text(patch.hazard) || loc.hazard,
    leverage: text(patch.leverage) || loc.leverage,
    dilemma: text(patch.dilemma) || loc.dilemma,
    ...(connectsTo.length ? { connectsTo } : {}),
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function patchNpc(
  npc: AdventureNpcCard,
  patch: Json | undefined,
  choices: string,
  collectedNewNames: string[],
): AdventureNpcCard {
  if (!patch) return npc;
  const proposedName = text(patch.name);
  if (proposedName && proposedName.toLowerCase() !== npc.name.toLowerCase()) {
    collectedNewNames.push(proposedName);
  }
  return {
    ...npc,
    detailState: "detailed",
    role: text(patch.role) || npc.role,
    agenda: text(patch.agenda) || npc.agenda,
    tactic: text(patch.tactic) || npc.tactic,
    goal: text(patch.goal) || npc.goal,
    secret: text(patch.secret) || npc.secret,
    leverage: text(patch.leverage) || npc.leverage,
    dilemma: text(patch.dilemma) || npc.dilemma,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function mergeHorizonSketch(
  current: AdventureHorizonSketch | undefined,
  patch: Json,
): AdventureHorizonSketch {
  const gate = text(patch.gate) || current?.gate;
  const factionOwner = text(patch.factionOwner) || current?.factionOwner;
  return {
    hook: text(patch.hook) || current?.hook || "",
    stakes: text(patch.stakes) || current?.stakes || "",
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

function updateGraphNodeFromPatch(
  node: AdventureScenarioNode,
  targetSet: ReadonlySet<string>,
  hookUpdates: ReadonlyMap<string, Json>,
  choices: string,
): AdventureScenarioNode {
  if (targetSet.has(node.id)) {
    return {
      ...node,
      detailState: "detailed",
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    };
  }
  if (node.detailState !== "horizon") return node;
  const patch = hookUpdates.get(node.id);
  return patch
    ? { ...node, horizon: mergeHorizonSketch(node.horizon, patch) }
    : node;
}

function hasRequiredLocationPatch(
  loc: AdventureLocationCard,
  patch: Json | undefined,
): patch is Json {
  if (!patch) return false;
  const description = text(patch.description);
  const hazard = text(patch.hazard) || loc.hazard;
  const leverageOrDilemma =
    text(patch.leverage) || text(patch.dilemma) || loc.leverage || loc.dilemma;
  return Boolean(description && hazard && leverageOrDilemma);
}

function hasRequiredNpcPatch(
  npc: AdventureNpcCard,
  patch: Json | undefined,
): patch is Json {
  if (!patch) return false;
  const tacticOrRole = text(patch.tactic) || text(patch.role);
  const tableCraft =
    text(patch.secret) ||
    text(patch.leverage) ||
    text(patch.dilemma) ||
    npc.secret ||
    npc.leverage ||
    npc.dilemma;
  return Boolean(tacticOrRole && tableCraft);
}

function patchThreat(
  threat: AdventureThreatCard,
  patch: Json | undefined,
  choices: string,
): AdventureThreatCard | null {
  const body = text(patch?.text);
  const escalates = text(patch?.escalates) || threat.escalates;
  if (!patch || !body || !escalates) return null;
  return {
    ...threat,
    detailState: "detailed",
    text: body,
    escalates,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function patchDiscovery(
  disc: AdventureDiscoveryCard,
  patch: Json | undefined,
  choices: string,
): AdventureDiscoveryCard | null {
  const body = text(patch?.text);
  const foundAt = texts(patch?.foundAt);
  const opens = text(patch?.opens);
  const hasLink =
    foundAt.length > 0 ||
    Boolean(opens) ||
    disc.foundAt.length > 0 ||
    Boolean(disc.opens);
  if (!patch || !body || !hasLink) return null;
  return {
    ...disc,
    detailState: "detailed",
    text: body,
    ...(foundAt.length ? { foundAt } : {}),
    ...(opens ? { opens } : {}),
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function patchClimaxCard(
  climax: AdventureClimaxSetPiece,
  patch: Json | undefined,
  choices: string,
): AdventureClimaxSetPiece | null {
  if (!patch) return null;
  const situation = text(patch.situation);
  const dynamicElements = text(patch.dynamicElements);
  const stakes = text(patch.stakes) || climax.horizon?.stakes;
  if (!situation || !dynamicElements || !stakes) return null;
  return {
    ...climax,
    detailState: "detailed",
    situation,
    dynamicElements,
    stakes,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function applyCardPatches<T extends { id: string }>(
  cards: readonly T[],
  targetSet: ReadonlySet<string>,
  patches: ReadonlyMap<string, Json>,
  patchedIds: Set<string>,
  applyOne: (card: T, patch: Json | undefined) => T | null,
): T[] {
  return cards.map((card) => {
    if (!targetSet.has(card.id)) return card;
    const next = applyOne(card, patches.get(card.id));
    if (!next) return card;
    patchedIds.add(card.id);
    return next;
  });
}

function collectMissingTargetErrors(
  targetIds: readonly string[],
  targetClimaxIds: readonly string[],
  patchedNodeIds: ReadonlySet<string>,
  patchedClimaxIds: ReadonlySet<string>,
  targetNodeById: ReadonlyMap<string, AdventureScenarioNode>,
  errors: string[],
): void {
  for (const targetId of targetIds) {
    if (!patchedNodeIds.has(targetId)) {
      const kind = targetNodeById.get(targetId)?.kind ?? "unknown";
      errors.push(
        `Expansion response omitted or returned incomplete typed patch for target "${targetId}" (${kind}).`,
      );
    }
  }
  for (const climaxId of targetClimaxIds) {
    if (!patchedClimaxIds.has(climaxId)) {
      errors.push(
        `Expansion response omitted or returned incomplete climax patch for "${climaxId}" (situation, dynamicElements, and stakes are required).`,
      );
    }
  }
}

function validateDiscoveryTargets(
  nextDoc: AdventureScenarioDocument,
  createdClueIds: readonly string[],
  targetIds: readonly string[],
  expDiscs: ReadonlyMap<string, Json>,
  patchedNodeIds: ReadonlySet<string>,
  errors: string[],
): void {
  for (const clueId of createdClueIds) {
    const disc = nextDoc.discoveries.find((d) => d.id === clueId);
    if (!disc) continue;
    validateAndLinkDiscoveryRefs(
      nextDoc,
      clueId,
      `newDiscovery "${disc.title}"`,
      disc.foundAt,
      disc.opens,
      true,
      errors,
    );
  }
  for (const targetId of targetIds) {
    const expPatch = expDiscs.get(targetId);
    const disc = nextDoc.discoveries.find((d) => d.id === targetId);
    if (!expPatch || !disc || !patchedNodeIds.has(targetId)) continue;
    validateAndLinkDiscoveryRefs(
      nextDoc,
      disc.id,
      `expandedDiscovery "${disc.id}"`,
      texts(expPatch.foundAt),
      text(expPatch.opens),
      false,
      errors,
    );
  }
}

function updateClimaxHorizonHooks(
  climaxes: readonly AdventureClimaxSetPiece[],
  patchedClimaxIds: ReadonlySet<string>,
  hookUpdates: ReadonlyMap<string, Json>,
): AdventureClimaxSetPiece[] {
  return climaxes.map((climax) => {
    if (patchedClimaxIds.has(climax.id) || climax.detailState !== "horizon") {
      return climax;
    }
    const patch = hookUpdates.get(climax.id);
    return patch
      ? { ...climax, horizon: mergeHorizonSketch(climax.horizon, patch) }
      : climax;
  });
}

function appendPatchPlayUpdate(
  nextDoc: AdventureScenarioDocument,
  parsed: Json,
  target: AdventureExpandTarget,
  targetIds: readonly string[],
  targetClimaxIds: readonly string[],
  choices: string,
  now: () => number,
): void {
  const playSummary = text(parsed.playUpdateSummary) || choices;
  if (!playSummary) return;
  const targetLabel =
    target.kind === "act"
      ? `Act ${target.act}`
      : [...targetIds, ...targetClimaxIds].join(", ");
  nextDoc.playUpdates.push({
    id: `play-update-${nextDoc.playUpdates.length + 1}`,
    targetLabel,
    summary: playSummary,
    timestamp: new Date(now()).toISOString(),
  });
}

export function applyAiExpansionPatch(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  targetIds: readonly string[],
  targetClimaxIds: readonly string[],
  parsed: Json,
  choices: string,
  now: () => number,
): { candidate: AdventureScenarioDocument; errors: string[] } {
  const targetSet = new Set(targetIds);
  const targetClimaxSet = new Set(targetClimaxIds);
  const targetNodeById = new Map(
    doc.graph.nodes.filter((n) => targetSet.has(n.id)).map((n) => [n.id, n]),
  );
  const nextDoc: AdventureScenarioDocument = structuredClone(doc);
  const errors: string[] = [];
  const collectedNewNames: string[] = [];
  const patchedNodeIds = new Set<string>();
  const patchedClimaxIds = new Set<string>();

  const expDiscs = indexPatches(parsed.expandedDiscoveries);
  nextDoc.locations = applyCardPatches(
    nextDoc.locations,
    targetSet,
    indexPatches(parsed.expandedLocations),
    patchedNodeIds,
    (loc, patch) =>
      hasRequiredLocationPatch(loc, patch)
        ? patchLocation(loc, patch, choices, collectedNewNames)
        : null,
  );
  nextDoc.npcs = applyCardPatches(
    nextDoc.npcs,
    targetSet,
    indexPatches(parsed.expandedNpcs),
    patchedNodeIds,
    (npc, patch) =>
      hasRequiredNpcPatch(npc, patch)
        ? patchNpc(npc, patch, choices, collectedNewNames)
        : null,
  );
  nextDoc.threats = applyCardPatches(
    nextDoc.threats,
    targetSet,
    indexPatches(parsed.expandedThreats),
    patchedNodeIds,
    (threat, patch) => patchThreat(threat, patch, choices),
  );
  nextDoc.discoveries = applyCardPatches(
    nextDoc.discoveries,
    targetSet,
    expDiscs,
    patchedNodeIds,
    (disc, patch) => patchDiscovery(disc, patch, choices),
  );
  nextDoc.climaxSetPieces = applyCardPatches(
    nextDoc.climaxSetPieces,
    targetClimaxSet,
    indexPatches(parsed.expandedClimaxes),
    patchedClimaxIds,
    (climax, patch) => patchClimaxCard(climax, patch, choices),
  );

  collectMissingTargetErrors(
    targetIds,
    targetClimaxIds,
    patchedNodeIds,
    patchedClimaxIds,
    targetNodeById,
    errors,
  );

  const createdClueIds = appendNewDiscoveries(
    nextDoc,
    parsed.newDiscoveries,
    target.kind === "act" ? target.act : 2,
    choices,
    collectedNewNames,
    errors,
  );
  applyRequestedEdges(nextDoc, parsed.addEdges, errors);
  validateDiscoveryTargets(
    nextDoc,
    createdClueIds,
    targetIds,
    expDiscs,
    patchedNodeIds,
    errors,
  );

  const hookUpdates = resolveHorizonHookUpdates(
    nextDoc,
    parsed.updatedHorizonHooks,
    errors,
  );
  nextDoc.graph.nodes = nextDoc.graph.nodes.map((node) =>
    updateGraphNodeFromPatch(node, patchedNodeIds, hookUpdates, choices),
  );
  nextDoc.climaxSetPieces = updateClimaxHorizonHooks(
    nextDoc.climaxSetPieces,
    patchedClimaxIds,
    hookUpdates,
  );
  syncCardHorizonSketches(nextDoc);

  if (collectedNewNames.length > 0) {
    errors.push(...collectBannedOrReusedNameProblems(collectedNewNames, []));
  }
  const analysis = analyzeScenarioGraph(
    nextDoc.graph,
    resolveAdventureScaleProfile(nextDoc.scale),
    { allowSeparateRivalryPairs: true },
  );
  errors.push(...analysis.hard);

  appendPatchPlayUpdate(
    nextDoc,
    parsed,
    target,
    targetIds,
    targetClimaxIds,
    choices,
    now,
  );

  return { candidate: nextDoc, errors };
}
