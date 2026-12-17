/**
 * AI Horizon Expansion Graph Reference Validation & Edge Linking (Phase 2).
 *
 * Validates `foundAt`, `opens`, `addEdges` (`from`/`to`), and
 * `updatedHorizonHooks.nodeId` references against the candidate scenario graph
 * so unresolved or self-looping references always trigger repair/fallback.
 */

import { asArray, asRecord } from "../llm-response-utils";
import {
  sameName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import {
  ADVENTURE_EDGE_TYPE_SET,
  type AdventureEdgeType,
} from "./adventure-graph-types";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";

export type Json = Record<string, unknown>;

/** Resolve a node ID or case-normalized title against candidate graph nodes. */
export function resolveGraphNodeRef(
  nodes: readonly AdventureScenarioNode[],
  ref: string,
): AdventureScenarioNode | undefined {
  const trimmed = text(ref);
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  return (
    nodes.find((n) => n.id === trimmed || n.id.toLowerCase() === lower) ??
    nodes.find((n) => sameName(n.title, trimmed))
  );
}

/** Append newly proposed AI clues to the scenario document and graph. */
export function appendNewDiscoveries(
  nextDoc: AdventureScenarioDocument,
  rawList: unknown,
  defaultAct: 1 | 2 | 3 | 4,
  choices: string,
  collectedNewNames: string[],
  errors: string[],
): string[] {
  const createdIds: string[] = [];
  for (const rawNew of asArray(rawList).map(asRecord)) {
    if (Object.keys(rawNew).length === 0) continue;
    const title = text(rawNew.title);
    const body = text(rawNew.text);
    if (!title || !body) {
      errors.push(
        "Invalid newDiscoveries entry: both title and text are required.",
      );
      continue;
    }
    collectedNewNames.push(title);
    const clueId = `clue-exp-${nextDoc.discoveries.length}`;
    const foundAt = texts(rawNew.foundAt);
    const opens = text(rawNew.opens);
    nextDoc.discoveries.push({
      id: clueId,
      title,
      act: defaultAct,
      detailState: "detailed",
      text: body,
      foundAt,
      opens,
      involves: texts(rawNew.involves),
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    });
    nextDoc.graph.nodes.push({
      id: clueId,
      kind: "clue",
      title,
      act: defaultAct,
      tier: "core",
      detailState: "detailed",
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    });
    createdIds.push(clueId);
  }
  return createdIds;
}

/**
 * Validate `foundAt` and `opens` references on a discovery card against the
 * candidate graph, rejecting unresolved or self-referencing links and adding
 * valid `holds_clue`, `leads_to`, and `requires` edges.
 */
export function validateAndLinkDiscoveryRefs(
  nextDoc: AdventureScenarioDocument,
  clueId: string,
  label: string,
  foundAt: readonly string[],
  opens: string,
  requireFoundAtEdge: boolean,
  errors: string[],
): void {
  const hasExistingEdge = (from: string, to: string, type: AdventureEdgeType) =>
    nextDoc.graph.edges.some(
      (e) => e.from === from && e.to === to && e.type === type,
    );

  for (const srcRef of foundAt) {
    const src = resolveGraphNodeRef(nextDoc.graph.nodes, srcRef);
    if (!src) {
      errors.push(`${label} references unknown foundAt node "${srcRef}".`);
      continue;
    }
    if (src.id === clueId) {
      errors.push(`${label} cannot reference itself in foundAt ("${srcRef}").`);
      continue;
    }
    if (!hasExistingEdge(src.id, clueId, "holds_clue")) {
      nextDoc.graph.edges.push({
        from: src.id,
        to: clueId,
        type: "holds_clue",
        label: "holds clue",
      });
    }
  }

  if (
    requireFoundAtEdge &&
    !nextDoc.graph.edges.some((e) => e.to === clueId && e.type === "holds_clue")
  ) {
    errors.push(
      `${label} must link from at least one valid graph node via foundAt or holds_clue.`,
    );
  }

  if (!opens) return;
  const dst = resolveGraphNodeRef(nextDoc.graph.nodes, opens);
  if (!dst) {
    errors.push(`${label} references unknown opens target "${opens}".`);
    return;
  }
  if (dst.id === clueId) {
    errors.push(`${label} cannot open itself ("${opens}").`);
    return;
  }
  if (!hasExistingEdge(clueId, dst.id, "leads_to")) {
    nextDoc.graph.edges.push({
      from: clueId,
      to: dst.id,
      type: "leads_to",
      label: "opens",
    });
  }
  if (dst.gatedBy && !hasExistingEdge(dst.id, clueId, "requires")) {
    nextDoc.graph.edges.push({
      from: dst.id,
      to: clueId,
      type: "requires",
      label: "requires",
    });
  }
}

/** Validate and append `addEdges` entries from an AI expansion response. */
export function applyRequestedEdges(
  nextDoc: AdventureScenarioDocument,
  rawEdges: unknown,
  errors: string[],
): void {
  for (const rawEdge of asArray(rawEdges).map(asRecord)) {
    const from = text(rawEdge.from);
    const to = text(rawEdge.to);
    const src = resolveGraphNodeRef(nextDoc.graph.nodes, from);
    const dst = resolveGraphNodeRef(nextDoc.graph.nodes, to);
    if (!src) {
      errors.push(
        `addEdges edge references unknown source node "${from || "(empty)"}".`,
      );
      continue;
    }
    if (!dst) {
      errors.push(
        `addEdges edge references unknown target node "${to || "(empty)"}".`,
      );
      continue;
    }
    if (src.id === dst.id) {
      errors.push(`addEdges edge cannot self-loop node "${src.id}".`);
      continue;
    }
    const edgeType = text(rawEdge.type) || "leads_to";
    if (!ADVENTURE_EDGE_TYPE_SET.has(edgeType)) {
      errors.push(`Unsupported edge type "${edgeType}" in addEdges.`);
      continue;
    }
    nextDoc.graph.edges.push({
      from: src.id,
      to: dst.id,
      type: edgeType as AdventureEdgeType,
      ...(text(rawEdge.label) ? { label: text(rawEdge.label) } : {}),
    });
  }
}

/** Index valid `updatedHorizonHooks` entries and report unknown node/climax IDs. */
export function resolveHorizonHookUpdates(
  nextDoc: AdventureScenarioDocument,
  rawUpdates: unknown,
  errors: string[],
): Map<string, Json> {
  const hookUpdates = new Map<string, Json>();
  for (const rawUpdate of asArray(rawUpdates).map(asRecord)) {
    if (Object.keys(rawUpdate).length === 0) continue;
    const rawId = text(rawUpdate.nodeId);
    if (!rawId) {
      errors.push("updatedHorizonHooks entry is missing nodeId.");
      continue;
    }
    const resolvedNode = resolveGraphNodeRef(nextDoc.graph.nodes, rawId);
    const resolvedClimax = nextDoc.climaxSetPieces.find((c) => c.id === rawId);
    if (!resolvedNode && !resolvedClimax) {
      errors.push(`updatedHorizonHooks references unknown node "${rawId}".`);
      continue;
    }
    hookUpdates.set(resolvedNode?.id ?? resolvedClimax!.id, rawUpdate);
  }
  return hookUpdates;
}
