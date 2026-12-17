/**
 * Authoritative ID-keyed Canvas -> AdventureScenarioDocument Card Projection (Phase 2).
 *
 * Maps every Canvas-editable field from live Canvas nodes onto scenario cards and
 * outcomes while pruning cards whose corresponding graph nodes were deleted.
 */

import { sameName } from "../adventure-name";
import type { AdventureNode, AdventureNodeData } from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import {
  HORIZON_PLACEHOLDER_DESC,
  normalizeGraphComparable,
  readEditableDescription,
  readOwnCanvasField,
} from "./adventure-horizon-situation-projection";
import type {
  AdventureDiscoveryCard,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventureThreatCard,
} from "./adventure-scenario-types";

function matchExistingCard<T extends { id: string }>(
  cards: readonly T[],
  gn: AdventureScenarioNode,
  fallbackTitleKey: "name" | "title",
  usedCardIds: Set<string>,
): T | undefined {
  const direct = cards.find((c) => !usedCardIds.has(c.id) && c.id === gn.id);
  if (direct) {
    usedCardIds.add(direct.id);
    return direct;
  }
  const byTitle = cards.find(
    (c) =>
      !usedCardIds.has(c.id) &&
      sameName(
        String((c as Record<string, unknown>)[fallbackTitleKey] ?? ""),
        gn.title,
      ),
  );
  if (byTitle) usedCardIds.add(byTitle.id);
  return byTitle;
}

function attachNodeProvenance<
  T extends {
    horizon?: AdventureScenarioNode["horizon"];
    expandedFromPlayContext?: string;
  },
>(card: T, gn: AdventureScenarioNode): void {
  if (gn.horizon) card.horizon = gn.horizon;
  if (gn.expandedFromPlayContext) {
    card.expandedFromPlayContext = gn.expandedFromPlayContext;
  }
}

function assignOptionalCanvasFields<K extends keyof AdventureNodeData>(
  card: { [P in K]?: string },
  data: AdventureNodeData | undefined,
  existing: { [P in K]?: string } | undefined,
  keys: readonly K[],
): void {
  for (const key of keys) {
    const val = readOwnCanvasField(
      data,
      key,
      existing?.[key] as AdventureNodeData[K],
    );
    if (typeof val === "string" && val) {
      card[key] = val;
    }
  }
}

function collectConnectedLocationTitles(
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  locationId: string,
): string[] {
  const titles = new Set<string>();
  for (const edge of edges) {
    if (edge.from !== locationId || edge.type !== "leads_to") continue;
    const target = byId.get(edge.to);
    if (target?.kind === "location") titles.add(target.title);
  }
  return Array.from(titles);
}

function projectSingleLocationCard(
  gn: AdventureScenarioNode,
  existing: AdventureLocationCard | undefined,
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  data: AdventureNodeData | undefined,
): AdventureLocationCard {
  const card: AdventureLocationCard = {
    id: gn.id,
    name: gn.title,
    act: gn.act,
    tier: gn.tier,
    detailState: gn.detailState,
    ...(existing?.isEntry || gn.tier === "entry" ? { isEntry: true } : {}),
    ...(existing?.isCrucible || gn.tier === "crucible"
      ? { isCrucible: true }
      : {}),
    connectsTo: collectConnectedLocationTitles(edges, byId, gn.id),
    description: readEditableDescription(data, existing?.description ?? ""),
  };
  const gatedBy = readOwnCanvasField(
    data,
    "gatedBy",
    gn.gatedBy ?? existing?.gatedBy,
  );
  if (gatedBy) {
    card.gatedBy = gatedBy;
    gn.gatedBy = gatedBy;
  }
  assignOptionalCanvasFields(card, data, existing, [
    "role",
    "relation",
    "hazard",
    "leverage",
    "dilemma",
  ]);
  attachNodeProvenance(card, gn);
  return card;
}

export function projectLocationCards(
  existingLocations: readonly AdventureLocationCard[],
  locationNodes: readonly AdventureScenarioNode[],
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
): AdventureLocationCard[] {
  const usedIds = new Set<string>();
  return locationNodes.map((gn) =>
    projectSingleLocationCard(
      gn,
      matchExistingCard(existingLocations, gn, "name", usedIds),
      edges,
      byId,
      canvasByScenarioId.get(gn.id)?.data,
    ),
  );
}

function resolveNpcRoleFromDescription(
  raw: string | undefined,
  gn: AdventureScenarioNode,
  existingRole: string | undefined,
): string {
  const fallback = existingRole ?? "Faction actor";
  if (raw === undefined) return fallback;
  const isHorizonLabel =
    Boolean(existingRole) &&
    normalizeGraphComparable(raw) ===
      normalizeGraphComparable(`${existingRole} (Act ${gn.act} Horizon)`);
  if (HORIZON_PLACEHOLDER_DESC.test(raw.trim()) || isHorizonLabel) {
    return fallback;
  }
  return raw.trim() || fallback;
}

function resolveNpcRole(
  data: AdventureNodeData | undefined,
  gn: AdventureScenarioNode,
  existingRole: string | undefined,
): string {
  if (data && Object.hasOwn(data, "role") && data.role !== undefined) {
    return data.role || existingRole || "Faction actor";
  }
  if (data && Object.hasOwn(data, "description")) {
    return resolveNpcRoleFromDescription(data.description, gn, existingRole);
  }
  return existingRole ?? "Faction actor";
}

function shouldPromoteWantsToAgenda(
  data: AdventureNodeData | undefined,
  existing: AdventureNpcCard | undefined,
): boolean {
  if (!data || !Object.hasOwn(data, "wants")) return false;
  if (data.wants === (existing?.goal ?? existing?.agenda)) return false;
  return !Object.hasOwn(data, "agenda") || data.agenda === existing?.agenda;
}

function resolveNpcAgendaAndGoal(
  data: AdventureNodeData | undefined,
  gn: AdventureScenarioNode,
  existing: AdventureNpcCard | undefined,
): { nextGoal: string | undefined; nextAgenda: string | undefined } {
  const hasWants = Boolean(data && Object.hasOwn(data, "wants"));
  const nextGoal = hasWants ? data?.wants : existing?.goal;
  const baseAgenda = readOwnCanvasField(
    data,
    "agenda",
    gn.agenda ?? existing?.agenda,
  );
  const nextAgenda = shouldPromoteWantsToAgenda(data, existing)
    ? data?.wants
    : baseAgenda;
  if (nextAgenda) gn.agenda = nextAgenda;
  else delete gn.agenda;
  return { nextGoal, nextAgenda };
}

function findConnectedEdgeTitle(
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  npcId: string,
  edgeType: AdventureScenarioEdge["type"],
  targetKind: AdventureScenarioNode["kind"],
  includeIncoming: boolean,
): string | undefined {
  for (const edge of edges) {
    if (edge.type !== edgeType) continue;
    const neighborId =
      edge.from === npcId
        ? edge.to
        : includeIncoming && edge.to === npcId
          ? edge.from
          : null;
    if (!neighborId) continue;
    const neighbor = byId.get(neighborId);
    if (neighbor?.kind === targetKind) return neighbor.title;
  }
  return undefined;
}

function projectSingleNpcCard(
  gn: AdventureScenarioNode,
  existing: AdventureNpcCard | undefined,
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  data: AdventureNodeData | undefined,
  remapRef: (name: string | undefined) => string | undefined,
): AdventureNpcCard {
  const { nextGoal, nextAgenda } = resolveNpcAgendaAndGoal(data, gn, existing);
  const operatesAt =
    findConnectedEdgeTitle(edges, byId, gn.id, "leads_to", "location", true) ??
    remapRef(existing?.operatesAt);
  const opposes = findConnectedEdgeTitle(
    edges,
    byId,
    gn.id,
    "opposes",
    "npc",
    false,
  );

  const card: AdventureNpcCard = {
    id: gn.id,
    name: gn.title,
    act: gn.act,
    detailState: gn.detailState,
    role: resolveNpcRole(data, gn, existing?.role),
    ...(operatesAt ? { operatesAt } : {}),
    ...(opposes ? { opposes } : {}),
    ...(nextAgenda ? { agenda: nextAgenda } : {}),
    ...(nextGoal ? { goal: nextGoal } : {}),
  };
  assignOptionalCanvasFields(card, data, existing, [
    "relation",
    "tactic",
    "secret",
    "leverage",
    "dilemma",
  ]);
  attachNodeProvenance(card, gn);
  return card;
}

export function projectNpcCards(
  existingNpcs: readonly AdventureNpcCard[],
  npcNodes: readonly AdventureScenarioNode[],
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
  remapRef: (name: string | undefined) => string | undefined,
): AdventureNpcCard[] {
  const usedIds = new Set<string>();
  return npcNodes.map((gn) =>
    projectSingleNpcCard(
      gn,
      matchExistingCard(existingNpcs, gn, "name", usedIds),
      edges,
      byId,
      canvasByScenarioId.get(gn.id)?.data,
      remapRef,
    ),
  );
}

function parseThreatTextAndEscalation(
  data: AdventureNodeData | undefined,
  existing: AdventureThreatCard | undefined,
  fallbackTitle: string,
): { text: string; escalates: string | undefined } {
  const text = existing?.text ?? fallbackTitle;
  const escalates = existing?.escalates;
  if (!data || !Object.hasOwn(data, "description")) {
    return { text, escalates };
  }
  const desc = data.description ?? "";
  if (HORIZON_PLACEHOLDER_DESC.test(desc.trim())) {
    return { text, escalates };
  }
  const renderedCombined = escalates ? `${text} Escalates: ${escalates}` : "";
  if (
    renderedCombined &&
    normalizeGraphComparable(desc) ===
      normalizeGraphComparable(renderedCombined)
  ) {
    return { text, escalates };
  }
  const splitMatch = desc.match(/^([\s\S]*?)\s+Escalates:\s*([\s\S]+)$/i);
  if (splitMatch) {
    return {
      text: splitMatch[1]!.trim(),
      escalates: splitMatch[2]!.trim(),
    };
  }
  const matchesOriginalText =
    Boolean(existing?.text) &&
    normalizeGraphComparable(desc) === normalizeGraphComparable(existing?.text);
  return {
    text: desc,
    escalates: matchesOriginalText ? existing?.escalates : undefined,
  };
}

export function projectThreatCards(
  existingThreats: readonly AdventureThreatCard[],
  threatNodes: readonly AdventureScenarioNode[],
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
  remapList: (items: readonly string[] | undefined) => string[],
): AdventureThreatCard[] {
  const usedIds = new Set<string>();
  return threatNodes.map((gn) => {
    const existing = matchExistingCard(existingThreats, gn, "title", usedIds);
    const { text, escalates } = parseThreatTextAndEscalation(
      canvasByScenarioId.get(gn.id)?.data,
      existing,
      gn.title,
    );
    const card: AdventureThreatCard = {
      id: gn.id,
      title: gn.title,
      act: gn.act,
      detailState: gn.detailState,
      text,
      ...(escalates ? { escalates } : {}),
      involves: remapList(existing?.involves),
    };
    attachNodeProvenance(card, gn);
    return card;
  });
}

export function projectDiscoveryCards(
  existingDiscoveries: readonly AdventureDiscoveryCard[],
  clueNodes: readonly AdventureScenarioNode[],
  edges: readonly AdventureScenarioEdge[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
  remapList: (items: readonly string[] | undefined) => string[],
): AdventureDiscoveryCard[] {
  const usedIds = new Set<string>();
  return clueNodes.map((gn) => {
    const existing = matchExistingCard(
      existingDiscoveries,
      gn,
      "title",
      usedIds,
    );
    const data = canvasByScenarioId.get(gn.id)?.data;
    const foundAt = Array.from(
      new Set(
        edges
          .filter((e) => e.to === gn.id && e.type === "holds_clue")
          .map((e) => byId.get(e.from)?.title)
          .filter((t): t is string => Boolean(t)),
      ),
    );
    const opens =
      edges
        .filter((e) => e.to === gn.id && e.type === "requires")
        .map((e) => byId.get(e.from)?.title)
        .find((t): t is string => Boolean(t)) ?? "";

    return {
      id: gn.id,
      title: gn.title,
      act: gn.act,
      detailState: gn.detailState,
      text: readEditableDescription(data, existing?.text ?? gn.title),
      foundAt,
      opens,
      involves: remapList(existing?.involves),
      ...(gn.horizon ? { horizon: gn.horizon } : {}),
      ...(gn.expandedFromPlayContext
        ? { expandedFromPlayContext: gn.expandedFromPlayContext }
        : {}),
    };
  });
}
