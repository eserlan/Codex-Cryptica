import type { ConnectionSummary } from "./vault-audit-types";
import {
  compareCodeUnits,
  type IndexedGraphTopology,
} from "./vault-graph-analysis-algo";
import {
  MAX_GRAPH_NODE_TITLE_CHARS,
  type CompactGraphNode,
  type GraphAnalyzableEntity,
} from "./vault-graph-analysis-types";
import { isPlayerSafeEntity } from "./visibility";

/** Deterministic code-unit ordering: lowercased title, raw title, then id. */
export function compareByTitleAndId(
  a: { title: string; id: string },
  b: { title: string; id: string },
): number {
  const lower = compareCodeUnits(a.title.toLowerCase(), b.title.toLowerCase());
  if (lower !== 0) return lower;
  const raw = compareCodeUnits(a.title, b.title);
  return raw !== 0 ? raw : compareCodeUnits(a.id, b.id);
}

export interface ProjectedNodeMeta {
  id: string;
  title: string;
  type: string;
  hidden: boolean;
  summary: ConnectionSummary;
}

export function buildCompactNode(
  meta: ProjectedNodeMeta,
  includeDegrees: boolean,
): CompactGraphNode {
  return {
    id: meta.id,
    title: meta.title,
    type: meta.type,
    ...(meta.hidden ? { hiddenFromPlayers: true as const } : {}),
    ...(includeDegrees
      ? {
          degree: meta.summary.total,
          inbound: meta.summary.inbound,
          outbound: meta.summary.outbound,
        }
      : {}),
  };
}

export function sortByDegreeDesc(
  items: CompactGraphNode[],
): CompactGraphNode[] {
  return items.sort(
    (a, b) => (b.degree ?? 0) - (a.degree ?? 0) || compareByTitleAndId(a, b),
  );
}

function resolveEntityHidden(
  entity: GraphAnalyzableEntity | undefined,
  defaultVisibility: "visible" | "hidden",
): boolean {
  if (!entity) return false;
  if (entity.hidden !== undefined) return Boolean(entity.hidden);
  return !isPlayerSafeEntity(
    entity as unknown as Parameters<typeof isPlayerSafeEntity>[0],
    defaultVisibility,
  );
}

export function collectNodeMeta(
  projected: readonly GraphAnalyzableEntity[],
  topology: IndexedGraphTopology,
  counts: Readonly<Record<string, ConnectionSummary>>,
  defaultVisibility: "visible" | "hidden",
): ProjectedNodeMeta[] {
  const byId = new Map<string, GraphAnalyzableEntity>();
  for (let i = 0; i < projected.length; i++) {
    byId.set(projected[i].id, projected[i]);
  }

  const nodes = new Array<ProjectedNodeMeta>(topology.n);
  for (let i = 0; i < topology.n; i++) {
    const id = topology.ids[i];
    const entity = byId.get(id);
    const summary = Object.hasOwn(counts, id)
      ? counts[id]
      : { inbound: 0, outbound: 0, total: 0 };
    nodes[i] = {
      id,
      title: (entity?.title ?? "").slice(0, MAX_GRAPH_NODE_TITLE_CHARS),
      type: entity?.type ?? "",
      hidden: resolveEntityHidden(entity, defaultVisibility),
      summary,
    };
  }
  return nodes;
}
