import {
  buildDiscoveryCardFromCanvas,
  buildLocationCardFromCanvas,
  buildNpcCardFromCanvas,
  buildThreatCardFromCanvas,
  toGraphNode,
} from "./extract-canvas-cards";
import {
  adventureCanvasEdges,
  CANVAS_NODE_KINDS,
  canvasNodeTitle,
  canvasNodeType,
  createCanvasEdgeContext,
  detailStateOf,
  formatCanvasOutcome,
  str,
  type CanvasEdgeContext,
} from "./extract-canvas-helpers";
import { normalizeLookupName } from "./id-allocator";
import type {
  CompilableAdventureEdge,
  CompilableAdventureNode,
  CompilableAdventureScenarioDocument,
  CompilableCanvasInput,
  CompilableCanvasNode,
  CompilableLockedTruth,
} from "./types";

function stripNodePrefix(id: string): string {
  return id.replace(/^node-/, "") || id;
}

interface MatchedCanvasNodes {
  canvasByScenarioId: Map<string, CompilableCanvasNode>;
  canvasIdToScenarioId: Map<string, string>;
  newByKind: Map<
    string,
    Array<{ scenarioId: string; node: CompilableCanvasNode }>
  >;
}

interface BaseRecordIndex {
  byId: Map<string, { id: string; kind: string }>;
  byKindTitle: Map<string, string>;
  situationFallbackId: string;
}

function buildBaseRecordIndex(
  base: CompilableAdventureScenarioDocument,
): BaseRecordIndex {
  const byId = new Map<string, { id: string; kind: string }>();
  const byKindTitle = new Map<string, string>();
  const register = (id: string, kind: string, title: string) => {
    if (!byId.has(id)) byId.set(id, { id, kind });
    const k = `${kind}\0${normalizeLookupName(title)}`;
    if (title && !byKindTitle.has(k)) byKindTitle.set(k, id);
  };
  for (const gn of base.graph.nodes) register(gn.id, gn.kind, gn.title);
  for (const l of base.locations) register(l.id, "location", l.name);
  for (const n of base.npcs) register(n.id, "npc", n.name);
  for (const c of base.discoveries) register(c.id, "clue", c.title);
  for (const t of base.threats) register(t.id, "threat", t.title);
  base.outcomes.forEach((raw, idx) => {
    const heading = raw.split(":")[0]?.replace(/\*\*/g, "").trim() ?? "";
    register(`outcome-${idx}`, "outcome", heading || raw);
  });
  const situationFallbackId =
    base.graph.nodes.find((gn) => gn.kind === "situation")?.id ?? "situation";
  return { byId, byKindTitle, situationFallbackId };
}

function resolveMatchedScenarioId(
  cn: CompilableCanvasNode,
  kind: string,
  index: BaseRecordIndex,
  usedIds: ReadonlySet<string>,
): string | undefined {
  const stripped = stripNodePrefix(cn.id);
  for (const cand of [cn.id, stripped]) {
    const entry = index.byId.get(cand);
    if (entry && (entry.kind === kind || !usedIds.has(entry.id))) {
      return entry.id;
    }
  }
  if (kind === "situation") return index.situationFallbackId;
  const byTitle = index.byKindTitle.get(
    `${kind}\0${normalizeLookupName(canvasNodeTitle(cn))}`,
  );
  return byTitle && !usedIds.has(byTitle) ? byTitle : undefined;
}

function allocateMatchedScenarioId(
  cn: CompilableCanvasNode,
  kind: string,
  stripped: string,
  index: BaseRecordIndex,
  usedIds: Set<string>,
): { scenarioId: string; isExisting: boolean } {
  const matchedId = resolveMatchedScenarioId(cn, kind, index, usedIds);
  if (matchedId) {
    return { scenarioId: matchedId, isExisting: index.byId.has(matchedId) };
  }
  let scenarioId = index.byId.has(stripped) ? cn.id : stripped;
  while (usedIds.has(scenarioId)) {
    scenarioId = `${scenarioId}-canvas`;
  }
  return { scenarioId, isExisting: false };
}

function matchCanvasNodes(
  base: CompilableAdventureScenarioDocument,
  advNodes: readonly CompilableCanvasNode[],
): MatchedCanvasNodes {
  const index = buildBaseRecordIndex(base);
  const usedIds = new Set<string>();
  const canvasByScenarioId = new Map<string, CompilableCanvasNode>();
  const canvasIdToScenarioId = new Map<string, string>();
  const newByKind = new Map<
    string,
    Array<{ scenarioId: string; node: CompilableCanvasNode }>
  >();

  for (const cn of advNodes) {
    const kind = canvasNodeType(cn);
    const stripped = stripNodePrefix(cn.id);
    const { scenarioId, isExisting } = allocateMatchedScenarioId(
      cn,
      kind,
      stripped,
      index,
      usedIds,
    );
    usedIds.add(scenarioId);
    canvasByScenarioId.set(scenarioId, cn);
    canvasIdToScenarioId.set(cn.id, scenarioId);
    if (!canvasIdToScenarioId.has(stripped)) {
      canvasIdToScenarioId.set(stripped, scenarioId);
    }
    if (!isExisting) {
      const list = newByKind.get(kind) ?? [];
      list.push({ scenarioId, node: cn });
      newByKind.set(kind, list);
    }
  }

  return { canvasByScenarioId, canvasIdToScenarioId, newByKind };
}

function pickOwnString(
  data: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  return Object.hasOwn(data, key) ? str(data[key]) : fallback;
}

function buildLockedTruthOverlay(
  base: CompilableLockedTruth,
  d: Record<string, unknown>,
  rawSummary: string,
  summaryChanged: boolean,
): CompilableLockedTruth {
  const initialFallback =
    summaryChanged && !Object.hasOwn(d, "coldOpen")
      ? rawSummary
      : base.initialSituation;
  const rawObjective = pickOwnString(d, "description", base.primaryObjective)
    .replace(/^Objective:\s*/i, "")
    .trim();
  return {
    ...base,
    coldOpen: pickOwnString(d, "coldOpen", base.coldOpen),
    initialSituation:
      pickOwnString(d, "initialSituation", initialFallback) ||
      base.initialSituation,
    primaryObjective: rawObjective || base.primaryObjective,
    hiddenTruth: pickOwnString(d, "hiddenTruth", base.hiddenTruth),
    midpointTurn: pickOwnString(d, "midpointTurn", base.midpointTurn),
  };
}

function overlaySituationLockedTruth(
  base: CompilableAdventureScenarioDocument,
  sitNode: CompilableCanvasNode | undefined,
): Pick<
  CompilableAdventureScenarioDocument,
  "title" | "summary" | "throughline" | "lockedTruth"
> {
  const d = sitNode?.data;
  if (!d) {
    return {
      title: base.title,
      summary: base.summary,
      throughline: base.throughline,
      lockedTruth: base.lockedTruth,
    };
  }
  const rawSummary = str(d.summary);
  const summaryChanged =
    Boolean(rawSummary) && !/^\*\*Cold Open:\*\*/i.test(rawSummary);
  const summary = summaryChanged ? rawSummary : base.summary;
  return {
    title: str(d.title) || str(d.label) || base.title,
    summary,
    throughline: base.throughline || summary,
    lockedTruth: buildLockedTruthOverlay(
      base.lockedTruth,
      d,
      rawSummary,
      summaryChanged,
    ),
  };
}

function outcomeHeadingKey(raw: string): string {
  const colonIdx = raw.indexOf(":");
  const heading = colonIdx > 0 && colonIdx < 64 ? raw.slice(0, colonIdx) : raw;
  return normalizeLookupName(heading.replace(/\*\*/g, "").trim());
}

function overlayOutcomes(
  baseOutcomes: readonly string[],
  matchedById: ReadonlyMap<string, CompilableCanvasNode>,
  addedOutcomes: ReadonlyArray<{
    scenarioId: string;
    node: CompilableCanvasNode;
  }>,
  authoritative: boolean,
): string[] {
  const matchedByHeading = new Map<string, CompilableCanvasNode>();
  for (const cn of matchedById.values()) {
    if (canvasNodeType(cn) !== "outcome") continue;
    const key = normalizeLookupName(canvasNodeTitle(cn));
    if (key) matchedByHeading.set(key, cn);
  }
  const next: string[] = [];
  baseOutcomes.forEach((existing, idx) => {
    const cn =
      matchedById.get(`outcome-${idx}`) ??
      matchedByHeading.get(outcomeHeadingKey(existing));
    if (cn) {
      next.push(formatCanvasOutcome(cn));
    } else if (!authoritative) {
      next.push(existing);
    }
  });
  for (const { node } of addedOutcomes) {
    const formatted = formatCanvasOutcome(node);
    if (formatted) next.push(formatted);
  }
  return next;
}

function buildEdgeContext(
  base: CompilableAdventureScenarioDocument,
  graphNodes: readonly CompilableAdventureNode[],
  graphEdges: readonly CompilableAdventureEdge[],
  matched: ReadonlyMap<string, CompilableCanvasNode>,
  authoritative: boolean,
): CanvasEdgeContext {
  const kindById = new Map<string, string>();
  const titleById = new Map<string, string>();
  for (const gn of graphNodes) {
    kindById.set(gn.id, gn.kind);
    titleById.set(gn.id, gn.title);
  }
  if (!authoritative) {
    const register = (id: string, kind: string, fallbackTitle: string) => {
      if (!kindById.has(id)) kindById.set(id, kind);
      const cn = matched.get(id);
      if (!titleById.has(id)) {
        titleById.set(id, cn ? canvasNodeTitle(cn) : fallbackTitle);
      }
    };
    base.locations.forEach((l) => register(l.id, "location", l.name));
    base.npcs.forEach((n) => register(n.id, "npc", n.name));
    base.threats.forEach((t) => register(t.id, "threat", t.title));
    base.discoveries.forEach((c) => register(c.id, "clue", c.title));
  }
  return createCanvasEdgeContext(
    graphEdges,
    kindById,
    titleById,
    authoritative,
  );
}

function buildMergedGraphNodes(
  baseNodes: readonly CompilableAdventureNode[],
  matched: ReadonlyMap<string, CompilableCanvasNode>,
  newByKind: ReadonlyMap<
    string,
    Array<{ scenarioId: string; node: CompilableCanvasNode }>
  >,
  authoritative: boolean,
): CompilableAdventureNode[] {
  const keptBaseNodes = authoritative
    ? baseNodes.filter((gn) => matched.has(gn.id))
    : baseNodes;
  const seenIds = new Set(keptBaseNodes.map((gn) => gn.id));
  const out = keptBaseNodes.map((gn) => {
    const cn = matched.get(gn.id);
    return cn ? toGraphNode(cn, gn.id, gn.kind, gn) : gn;
  });
  for (const [kind, entries] of newByKind.entries()) {
    for (const { scenarioId, node } of entries) {
      if (seenIds.has(scenarioId)) continue;
      seenIds.add(scenarioId);
      out.push(toGraphNode(node, scenarioId, kind));
    }
  }
  return out;
}

function mapOverlayEdges(
  baseEdges: readonly CompilableAdventureEdge[],
  canvas: CompilableCanvasInput,
  idMap: ReadonlyMap<string, string>,
): CompilableAdventureEdge[] {
  const edges = adventureCanvasEdges(canvas);
  if (edges.length === 0) {
    return canvas.isLiveSnapshot ? [] : [...baseEdges];
  }
  const resolve = (rawId: string) =>
    idMap.get(rawId) ??
    idMap.get(stripNodePrefix(rawId)) ??
    stripNodePrefix(rawId);
  return edges.map((e) => ({
    from: resolve(e.source),
    to: resolve(e.target),
    type: str(e.type) || "leads_to",
    ...(str(e.label) ? { label: str(e.label) } : {}),
  }));
}

function hasHorizonInScenario(
  nodes: readonly CompilableAdventureNode[],
  groups: ReadonlyArray<ReadonlyArray<{ detailState: string }>>,
): boolean {
  if (
    nodes.some((n) => detailStateOf(n.detailState, "detailed") === "horizon")
  ) {
    return true;
  }
  return groups.some((items) =>
    items.some((item) => item.detailState === "horizon"),
  );
}

function filterAuthoritativeClimaxes(
  baseClimaxes: CompilableAdventureScenarioDocument["climaxSetPieces"],
  locations: readonly CompilableAdventureScenarioDocument["locations"][number][],
  authoritative: boolean,
): CompilableAdventureScenarioDocument["climaxSetPieces"] {
  if (!authoritative) return baseClimaxes;
  const survivingNames = new Set(
    locations.map((l) => normalizeLookupName(l.name)),
  );
  const survivingIds = new Set(locations.map((l) => l.id));
  return baseClimaxes.filter((piece) => {
    const loc = piece.location.trim();
    if (!loc) return true;
    return (
      survivingIds.has(loc) || survivingNames.has(normalizeLookupName(loc))
    );
  });
}

/** Merges all supported Canvas node kinds, edits, additions, and edges into a scenario. */
export function overlayScenarioFromCanvas(
  base: CompilableAdventureScenarioDocument,
  canvas: CompilableCanvasInput,
): CompilableAdventureScenarioDocument {
  const authoritative = canvas.isLiveSnapshot === true;
  const advNodes = canvas.nodes.filter((n) =>
    CANVAS_NODE_KINDS.has(canvasNodeType(n)),
  );
  if (!authoritative && advNodes.length === 0) return base;

  const { canvasByScenarioId, canvasIdToScenarioId, newByKind } =
    matchCanvasNodes(base, advNodes);
  const graphEdges = mapOverlayEdges(
    base.graph.edges,
    canvas,
    canvasIdToScenarioId,
  );
  const graphNodes = buildMergedGraphNodes(
    base.graph.nodes,
    canvasByScenarioId,
    newByKind,
    authoritative,
  );
  const ctx = buildEdgeContext(
    base,
    graphNodes,
    graphEdges,
    canvasByScenarioId,
    authoritative,
  );

  const overlayExisting = <T extends { id: string }>(
    items: readonly T[],
    build: (item: T, cn: CompilableCanvasNode, idx: number) => T,
  ): T[] => {
    const out: T[] = [];
    items.forEach((item, idx) => {
      const cn = canvasByScenarioId.get(item.id);
      if (cn) {
        out.push(build(item, cn, idx));
      } else if (!authoritative) {
        out.push(item);
      }
    });
    return out;
  };

  const locations = [
    ...overlayExisting(base.locations, (loc, cn, idx) =>
      buildLocationCardFromCanvas(cn, loc.id, ctx, loc, idx),
    ),
    ...(newByKind.get("location") ?? []).map(({ scenarioId, node }, idx) =>
      buildLocationCardFromCanvas(
        node,
        scenarioId,
        ctx,
        undefined,
        base.locations.length + idx,
      ),
    ),
  ];
  const npcs = [
    ...overlayExisting(base.npcs, (npc, cn) =>
      buildNpcCardFromCanvas(cn, npc.id, ctx, npc),
    ),
    ...(newByKind.get("npc") ?? []).map(({ scenarioId, node }) =>
      buildNpcCardFromCanvas(node, scenarioId, ctx),
    ),
  ];
  const threats = [
    ...overlayExisting(base.threats, (threat, cn) =>
      buildThreatCardFromCanvas(cn, threat.id, ctx, threat),
    ),
    ...(newByKind.get("threat") ?? []).map(({ scenarioId, node }) =>
      buildThreatCardFromCanvas(node, scenarioId, ctx),
    ),
  ];
  const discoveries = [
    ...overlayExisting(base.discoveries, (disc, cn) =>
      buildDiscoveryCardFromCanvas(cn, disc.id, ctx, disc),
    ),
    ...(newByKind.get("clue") ?? []).map(({ scenarioId, node }) =>
      buildDiscoveryCardFromCanvas(node, scenarioId, ctx),
    ),
  ];
  const climaxSetPieces = filterAuthoritativeClimaxes(
    base.climaxSetPieces,
    locations,
    authoritative,
  );
  const sitNode =
    canvasByScenarioId.get(
      graphNodes.find((gn) => gn.kind === "situation")?.id ?? "situation",
    ) ?? advNodes.find((n) => canvasNodeType(n) === "situation");

  return {
    ...base,
    ...overlaySituationLockedTruth(base, sitNode),
    prepMode: hasHorizonInScenario(graphNodes, [
      locations,
      npcs,
      threats,
      discoveries,
      climaxSetPieces,
    ])
      ? "horizon"
      : "full",
    locations,
    npcs,
    threats,
    discoveries,
    climaxSetPieces,
    outcomes: overlayOutcomes(
      base.outcomes,
      canvasByScenarioId,
      newByKind.get("outcome") ?? [],
      authoritative,
    ),
    graph: { nodes: graphNodes, edges: graphEdges },
  };
}
