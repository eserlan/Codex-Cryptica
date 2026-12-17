import { normalizeLookupName } from "./id-allocator";
import type {
  CompilableAct,
  CompilableAdventureEdge,
  CompilableAdventureScenarioDocument,
  CompilableCanvasInput,
  CompilableCanvasNode,
  CompilableHorizonSketch,
  CompilableLocationCard,
  CompilableNpcCard,
} from "./types";

export function str(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

export function strArray(val: unknown): string[] {
  return Array.isArray(val) ? val.map(str).filter(Boolean) : [];
}

export function actOf(val: unknown, fallback: CompilableAct): CompilableAct {
  const n = Number(val);
  return n === 1 || n === 2 || n === 3 || n === 4 ? n : fallback;
}

export function readCanvasHorizon(
  data: Record<string, unknown>,
): CompilableHorizonSketch | undefined {
  const h = data.horizon;
  if (!h || typeof h !== "object" || Array.isArray(h)) return undefined;
  const r = h as Record<string, unknown>;
  const hook = str(r.hook);
  const stakes = str(r.stakes);
  if (!hook && !stakes) return undefined;
  const gate = str(r.gate) || undefined;
  const factionOwner = str(r.factionOwner) || undefined;
  return {
    hook: hook || stakes,
    stakes: stakes || hook,
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

export function canvasNodeType(node: CompilableCanvasNode): string {
  return str(node.data?.type) || node.type || "";
}

export function canvasNodeTitle(node: CompilableCanvasNode): string {
  return (
    str(node.data?.title) ||
    str(node.data?.label) ||
    str(node.data?.name) ||
    node.id
  );
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

export function isScenarioDoc(
  raw: unknown,
): raw is CompilableAdventureScenarioDocument {
  if (!isPlainRecord(raw)) return false;
  if (typeof raw.title !== "string" || raw.title.trim().length === 0) {
    return false;
  }
  if (!isPlainRecord(raw.lockedTruth) || !isPlainRecord(raw.graph)) {
    return false;
  }
  const graph = raw.graph;
  return (
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges) &&
    Array.isArray(raw.locations) &&
    Array.isArray(raw.npcs) &&
    Array.isArray(raw.threats) &&
    Array.isArray(raw.discoveries) &&
    Array.isArray(raw.escalationBeats) &&
    Array.isArray(raw.climaxSetPieces) &&
    Array.isArray(raw.outcomes)
  );
}

export function overlayScenarioFromCanvas(
  base: CompilableAdventureScenarioDocument,
  canvas: CompilableCanvasInput,
): CompilableAdventureScenarioDocument {
  const byId = new Map<string, CompilableCanvasNode>();
  const byTitle = new Map<string, CompilableCanvasNode>();
  for (const node of canvas.nodes) {
    byId.set(node.id, node);
    byId.set(node.id.replace(/^node-/, ""), node);
    const key = normalizeLookupName(canvasNodeTitle(node));
    if (key) byTitle.set(key, node);
  }
  const matchNode = (id: string, title: string) =>
    byId.get(id) ?? byTitle.get(normalizeLookupName(title));

  const locations: CompilableLocationCard[] = base.locations.map((loc) => {
    const cn = matchNode(loc.id, loc.name);
    if (!cn?.data) return loc;
    return {
      ...loc,
      name: str(cn.data.title) || loc.name,
      description: str(cn.data.description) || loc.description,
      leverage: str(cn.data.leverage) || loc.leverage,
      dilemma: str(cn.data.dilemma) || loc.dilemma,
      detailState:
        cn.data.detailState === "horizon"
          ? "horizon"
          : cn.data.detailState === "detailed"
            ? "detailed"
            : loc.detailState,
      horizon: readCanvasHorizon(cn.data) ?? loc.horizon,
    };
  });

  const npcs: CompilableNpcCard[] = base.npcs.map((npc) => {
    const cn = matchNode(npc.id, npc.name);
    if (!cn?.data) return npc;
    return {
      ...npc,
      name: str(cn.data.title) || npc.name,
      role: str(cn.data.role) || npc.role,
      secret: str(cn.data.secret) || npc.secret,
      leverage: str(cn.data.leverage) || npc.leverage,
      dilemma: str(cn.data.dilemma) || npc.dilemma,
      detailState:
        cn.data.detailState === "horizon"
          ? "horizon"
          : cn.data.detailState === "detailed"
            ? "detailed"
            : npc.detailState,
      horizon: readCanvasHorizon(cn.data) ?? npc.horizon,
    };
  });

  const graphEdges: CompilableAdventureEdge[] =
    canvas.edges.length > 0
      ? canvas.edges.map((e) => ({
          from: e.source.replace(/^node-/, ""),
          to: e.target.replace(/^node-/, ""),
          type: str(e.type) || "leads_to",
          ...(str(e.label) ? { label: str(e.label) } : {}),
        }))
      : [...base.graph.edges];

  return {
    ...base,
    locations,
    npcs,
    graph: { nodes: base.graph.nodes, edges: graphEdges },
  };
}
