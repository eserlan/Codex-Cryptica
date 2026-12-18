import { normalizeLookupName } from "./id-allocator";
import type {
  CompilableAct,
  CompilableAdventureEdge,
  CompilableCanvasInput,
  CompilableCanvasNode,
  CompilableDetailState,
  CompilableHorizonSketch,
  CompilableTier,
} from "./types";

export const CANVAS_NODE_KINDS = new Set([
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
]);

const HORIZON_PLACEHOLDER_DESC =
  /^Act\s+\d+\s+Horizon\s+(?:site|threat|lead|sketch)\s+awaiting\s+(?:play\s+)?expansion\.?$/i;

export function str(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

export function strArray(val: unknown): string[] {
  return Array.isArray(val) ? val.map(str).filter(Boolean) : [];
}

export function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

export function firstStr(
  data: Record<string, unknown> | undefined,
  keys: readonly string[],
  fallback = "",
): string {
  if (!data) return fallback;
  for (const key of keys) {
    const clean = str(data[key]);
    if (clean) return clean;
  }
  return fallback;
}

export function firstNonEmpty(
  ...vals: readonly (string | undefined)[]
): string {
  for (const val of vals) {
    if (val) return val;
  }
  return "";
}

export function firstDefined<T>(
  ...vals: readonly (T | undefined)[]
): T | undefined {
  for (const val of vals) {
    if (val !== undefined) return val;
  }
  return undefined;
}

export function omitUndefined<T extends Record<string, unknown>>(
  obj: T,
): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

export function readOwnOptionalString(
  d: Record<string, unknown>,
  key: string,
  fallback: string | undefined,
): string | undefined {
  if (!Object.hasOwn(d, key)) return fallback;
  return str(d[key]) || undefined;
}

export function actOf(val: unknown, fallback: CompilableAct): CompilableAct {
  const n = Number(val);
  return n === 1 || n === 2 || n === 3 || n === 4 ? n : fallback;
}

export function tierOf(
  val: unknown,
  fallback?: CompilableTier,
): CompilableTier | undefined {
  return val === "entry" || val === "core" || val === "crucible"
    ? val
    : fallback;
}

export function detailStateOf(
  val: unknown,
  fallback: CompilableDetailState,
): CompilableDetailState {
  return val === "horizon" || val === "detailed" ? val : fallback;
}

export function canvasNodeType(node: CompilableCanvasNode): string {
  return str(node.data?.type) || node.type || "";
}

export function canvasNodeTitle(node: CompilableCanvasNode): string {
  return firstStr(node.data, ["title", "label", "name"], node.id);
}

export function readEditableDescription(
  data: Record<string, unknown> | undefined,
  fallback: string,
): string {
  const raw = firstStr(data, ["description", "summary"]);
  if (!raw || HORIZON_PLACEHOLDER_DESC.test(raw)) return fallback;
  return raw;
}

export function readCanvasHorizon(
  data: Record<string, unknown> | undefined,
): CompilableHorizonSketch | undefined {
  const h = data?.horizon;
  if (!isPlainRecord(h)) return undefined;
  const hook = str(h.hook);
  const stakes = str(h.stakes);
  const gate = str(h.gate) || undefined;
  const factionOwner = str(h.factionOwner) || undefined;
  if (!hook && !stakes && !gate && !factionOwner) return undefined;
  return {
    hook,
    stakes,
    ...omitUndefined({ gate, factionOwner }),
  };
}

export function formatCanvasOutcome(node: CompilableCanvasNode): string {
  const rawTitle = firstStr(node.data, ["title", "label", "name"]);
  const desc = firstStr(node.data, ["description", "summary"]);
  if (!desc) return rawTitle || canvasNodeTitle(node);
  const isGeneric =
    !rawTitle ||
    normalizeLookupName(rawTitle) === normalizeLookupName(desc) ||
    /^Outcome\s+#?\d+$/i.test(rawTitle);
  return isGeneric ? desc : `${rawTitle}: ${desc}`;
}

export interface CanvasEdgeContext {
  edges: readonly CompilableAdventureEdge[];
  kindById: ReadonlyMap<string, string>;
  titleById: ReadonlyMap<string, string>;
  incidentByNode?: ReadonlyMap<string, readonly CompilableAdventureEdge[]>;
  authoritativeEdges?: boolean;
}

/**
 * Build a `CanvasEdgeContext` with an O(E) incident-edge adjacency index so
 * per-node relationship extraction avoids O(V * E) scans on large Canvases.
 */
export function createCanvasEdgeContext(
  edges: readonly CompilableAdventureEdge[],
  kindById: ReadonlyMap<string, string>,
  titleById: ReadonlyMap<string, string>,
  authoritativeEdges = false,
): CanvasEdgeContext {
  const incidentByNode = new Map<string, CompilableAdventureEdge[]>();
  const append = (nodeId: string, edge: CompilableAdventureEdge) => {
    let bucket = incidentByNode.get(nodeId);
    if (!bucket) {
      bucket = [];
      incidentByNode.set(nodeId, bucket);
    }
    bucket.push(edge);
  };
  for (const edge of edges) {
    append(edge.from, edge);
    if (edge.to !== edge.from) {
      append(edge.to, edge);
    }
  }
  return {
    edges,
    kindById,
    titleById,
    incidentByNode,
    ...(authoritativeEdges ? { authoritativeEdges: true } : {}),
  };
}

export function dedupeStrings(
  values: readonly (string | undefined)[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const clean = val?.trim();
    if (!clean) continue;
    const key = normalizeLookupName(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function otherIncidentId(
  edge: CompilableAdventureEdge,
  nodeId: string,
  direction: "outgoing" | "both",
): string | null {
  if (edge.from === nodeId) return edge.to;
  if (direction === "both" && edge.to === nodeId) return edge.from;
  return null;
}

export function collectIncidentTitles(
  ctx: CanvasEdgeContext,
  nodeId: string,
  edgeTypes: ReadonlySet<string>,
  allowedKinds: ReadonlySet<string>,
  direction: "outgoing" | "both",
): string[] {
  const titles: string[] = [];
  const candidateEdges = ctx.incidentByNode
    ? (ctx.incidentByNode.get(nodeId) ?? [])
    : ctx.edges;
  for (const edge of candidateEdges) {
    if (!edgeTypes.has(edge.type)) continue;
    const otherId = otherIncidentId(edge, nodeId, direction);
    if (!otherId) continue;
    const kind = ctx.kindById.get(otherId);
    if (kind && allowedKinds.has(kind)) {
      titles.push(ctx.titleById.get(otherId) ?? "");
    }
  }
  return dedupeStrings(titles);
}

export function assignOptionalStrings<K extends string>(
  data: Record<string, unknown>,
  base: Partial<Record<K, unknown>> | undefined,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const fallback = typeof base?.[key] === "string" ? base[key] : "";
    const next = firstNonEmpty(str(data[key]), fallback);
    if (next) out[key] = next;
  }
  return out;
}

/**
 * Canvas edges that belong to the adventure graph. An edge touching an
 * ordinary (non-adventure) Canvas card is not adventure topology and is
 * dropped. An edge whose endpoint is missing from the Canvas entirely is kept,
 * so the compiler reports it as an unresolved link instead of losing it.
 */
export function adventureCanvasEdges(
  canvas: CompilableCanvasInput,
): CompilableCanvasInput["edges"] {
  const nonAdventureIds = new Set(
    canvas.nodes
      .filter((n) => !CANVAS_NODE_KINDS.has(canvasNodeType(n)))
      .map((n) => n.id),
  );
  if (nonAdventureIds.size === 0) return canvas.edges;
  return canvas.edges.filter(
    (e) => !nonAdventureIds.has(e.source) && !nonAdventureIds.has(e.target),
  );
}
