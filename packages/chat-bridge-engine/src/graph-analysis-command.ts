import {
  analyzeVaultGraph,
  type DirectedStatsSection,
  type VaultGraphAnalysisResult,
} from "schema";
import {
  diagnosticErrorReply,
  doubleJsonLength,
  encodeDiagnosticCursor,
  listBoundedVaultNotes,
  resolveDiagnosticsCursor,
  runWithVaultLimitGuard,
  type DiagnosticCommandOps,
  type DiagnosticPageScope,
} from "./diagnostics-shared";
import {
  buildGraphFingerprintPayload,
  PAGINATABLE_GRAPH_SECTIONS,
  parseAnalyzeGraphArgs,
  type AnalyzeGraphRequest,
} from "./graph-analysis-parser";
import { MAX_REPLY_CHARS } from "./types";

interface ShrinkTarget {
  len: () => number;
  shrinkOne: () => void;
}

interface PagedListSection<T> {
  returned: number;
  truncated: boolean;
  nextCursor?: string;
  items: T[];
}

function sliceListSection<T, Extra extends object>(
  extra: Extra,
  allItems: readonly T[],
  offset: number,
  limit: number,
  isSinglePaged: boolean,
  encodeCursor: (nextOffset: number) => string,
  shrinkers: ShrinkTarget[],
  markTopTruncated: () => void,
): Extra & PagedListSection<T> {
  const items = allItems.slice(offset, offset + limit);
  const truncated = offset + items.length < allItems.length;
  const section: Extra & PagedListSection<T> = {
    ...extra,
    returned: items.length,
    truncated,
    ...(isSinglePaged && truncated
      ? { nextCursor: encodeCursor(offset + items.length) }
      : {}),
    items,
  };

  shrinkers.push({
    len: () => section.items.length,
    shrinkOne: () => {
      section.items.pop();
      section.returned = section.items.length;
      section.truncated = true;
      markTopTruncated();
      if (isSinglePaged) {
        if (section.items.length > 0) {
          section.nextCursor = encodeCursor(offset + section.items.length);
        } else {
          delete section.nextCursor;
        }
      }
    },
  });

  return section;
}

function formatDirectedStats(
  raw: DirectedStatsSection,
  limit: number,
  shrinkers: ShrinkTarget[],
  markTopTruncated: () => void,
) {
  const sources = raw.sources.slice(0, limit);
  const sinks = raw.sinks.slice(0, limit);
  const section = {
    directedEdgeCount: raw.directedEdgeCount,
    sourceCount: raw.sourceCount,
    sinkCount: raw.sinkCount,
    reciprocalPairCount: raw.reciprocalPairCount,
    selfLoopEdgeCount: raw.selfLoopEdgeCount,
    selfLoopNodeCount: raw.selfLoopNodeCount,
    selfLoopOnlyNodeCount: raw.selfLoopOnlyNodeCount,
    sources,
    sourcesTruncated: raw.sources.length > sources.length,
    sinks,
    sinksTruncated: raw.sinks.length > sinks.length,
    ...(raw.reachability ? { reachability: raw.reachability } : {}),
  };

  shrinkers.push({
    len: () => section.sources.length,
    shrinkOne: () => {
      section.sources.pop();
      section.sourcesTruncated = true;
      markTopTruncated();
    },
  });
  shrinkers.push({
    len: () => section.sinks.length,
    shrinkOne: () => {
      section.sinks.pop();
      section.sinksTruncated = true;
      markTopTruncated();
    },
  });

  return section;
}

type AttachFn = <T, E extends object>(
  key: string,
  extra: E,
  items: readonly T[],
) => boolean;

function attachDistributionSections(
  result: VaultGraphAnalysisResult,
  payload: Record<string, unknown>,
  attach: AttachFn,
): boolean {
  let truncated = false;
  if (result.orphans) {
    truncated =
      attach(
        "orphans",
        { total: result.orphans.total },
        result.orphans.items,
      ) || truncated;
  }
  if (result.hubs) {
    truncated =
      attach("hubs", { total: result.hubs.total }, result.hubs.items) ||
      truncated;
  }
  if (result.degreeDistribution) {
    payload.degreeDistribution = result.degreeDistribution;
  }
  if (result.relationshipDistribution) {
    const rd = result.relationshipDistribution;
    truncated =
      attach(
        "relationshipDistribution",
        {
          totalTypes: rd.totalTypes,
          totalEdges: rd.totalEdges,
          hiddenEdgeCount: rd.hiddenEdgeCount,
          containmentEdgeCount: rd.containmentEdgeCount,
        },
        rd.items,
      ) || truncated;
  }
  if (result.underconnected) {
    const uc = result.underconnected;
    truncated =
      attach(
        "underconnected",
        { maxDegree: uc.maxDegree, total: uc.total },
        uc.items,
      ) || truncated;
  }
  return truncated;
}

function attachTopologySections(
  result: VaultGraphAnalysisResult,
  req: AnalyzeGraphRequest,
  payload: Record<string, unknown>,
  attach: AttachFn,
  shrinkers: ShrinkTarget[],
): boolean {
  let truncated = false;
  if (result.disconnectedComponents) {
    const dc = result.disconnectedComponents;
    truncated =
      attach(
        "disconnectedComponents",
        {
          componentCount: dc.componentCount,
          isolatedNodeCount: dc.isolatedNodeCount,
          clusterCount: dc.clusterCount,
          largestComponentSize: dc.largestComponentSize,
          isConnected: dc.isConnected,
          componentSort: dc.componentSort,
          includeIsolatedComponents: dc.includeIsolatedComponents,
          totalListed: dc.totalListed,
        },
        dc.items,
      ) || truncated;
  }
  if (result.bridges) {
    truncated =
      attach(
        "bridges",
        { total: result.bridges.total },
        result.bridges.items,
      ) || truncated;
  }
  if (result.articulationPoints) {
    truncated =
      attach(
        "articulationPoints",
        { total: result.articulationPoints.total },
        result.articulationPoints.items,
      ) || truncated;
  }
  if (result.directedStats) {
    const ds = formatDirectedStats(
      result.directedStats,
      req.limit,
      shrinkers,
      () => {
        payload.truncated = true;
      },
    );
    if (ds.sourcesTruncated || ds.sinksTruncated) truncated = true;
    payload.directedStats = ds;
  }
  return truncated;
}

function buildSectionPayloads(
  result: VaultGraphAnalysisResult,
  req: AnalyzeGraphRequest,
  cursorOffset: number,
  encodeCursor: (nextOffset: number) => string,
  payload: Record<string, unknown>,
  shrinkers: ShrinkTarget[],
): boolean {
  const isSinglePaged =
    req.sections?.length === 1 &&
    PAGINATABLE_GRAPH_SECTIONS.has(req.sections[0]);
  const offset = isSinglePaged ? cursorOffset : 0;
  const attach: AttachFn = (key, extra, items) => {
    const sec = sliceListSection(
      extra,
      items,
      offset,
      req.limit,
      isSinglePaged,
      encodeCursor,
      shrinkers,
      () => {
        payload.truncated = true;
      },
    );
    payload[key] = sec;
    return sec.truncated;
  };

  const distTruncated = attachDistributionSections(result, payload, attach);
  const topoTruncated = attachTopologySections(
    result,
    req,
    payload,
    attach,
    shrinkers,
  );
  return distTruncated || topoTruncated;
}

/** Formats and budget-trims a `VaultGraphAnalysisResult` into a bounded MCP reply. */
export function formatAnalyzeGraphReply(
  result: VaultGraphAnalysisResult,
  req: AnalyzeGraphRequest,
  cursorOffset: number,
  maxReplyChars = MAX_REPLY_CHARS,
  scope?: DiagnosticPageScope,
): string {
  const payload: Record<string, unknown> = {
    ...(scope?.includeVaultId && scope.vaultId
      ? { vaultId: scope.vaultId }
      : {}),
    draftPolicy: result.draftPolicy,
    includeContainment: result.includeContainment,
    countMode: result.countMode,
    snapshotEntityCount: result.snapshotEntityCount,
    edgeCount: result.edgeCount,
    truncated: false,
  };
  const encodeCursor = (nextOffset: number) =>
    encodeDiagnosticCursor("analyze_graph", nextOffset, scope);
  const shrinkers: ShrinkTarget[] = [];

  payload.truncated = buildSectionPayloads(
    result,
    req,
    cursorOffset,
    encodeCursor,
    payload,
    shrinkers,
  );

  const budget = Math.max(0, maxReplyChars - 200);
  while (doubleJsonLength(payload) > budget) {
    let best: ShrinkTarget | null = null;
    let bestLen = 0;
    for (const target of shrinkers) {
      const len = target.len();
      if (len > bestLen) {
        bestLen = len;
        best = target;
      }
    }
    if (!best) break;
    best.shrinkOne();
  }

  return JSON.stringify(payload);
}

/** Executes the read-only `analyze_graph` command over the authorised vault source. */
export async function executeAnalyzeGraph(
  rawValue: string,
  ops: DiagnosticCommandOps,
): Promise<string | null> {
  if (!ops.source.listNotes) {
    return diagnosticErrorReply(
      ops,
      "app_outdated",
      "source_capability_missing",
    );
  }
  const req = parseAnalyzeGraphArgs(rawValue);
  if (!req) {
    return diagnosticErrorReply(
      ops,
      "invalid_arguments",
      "argument_validation_failed",
    );
  }

  const resolved = await resolveDiagnosticsCursor(
    req.rawCursor,
    req.offset,
    "analyze_graph",
    () => buildGraphFingerprintPayload(req),
    ops.grant,
    ops.envelope,
  );
  if (!(await ops.isCurrent())) return null;
  if (!resolved.ok) return resolved.reply;

  const listed = await listBoundedVaultNotes(ops, resolved.scope);
  if (!listed.ok) return listed.reply;
  const summaries = listed.value;

  const analyzed = runWithVaultLimitGuard(
    () =>
      analyzeVaultGraph(summaries, {
        draftPolicy: req.draftPolicy,
        visibility: ops.visibility,
        includeContainment: req.includeContainment,
        includeHiddenConnections: ops.includeHiddenConnections ?? true,
        countMode: req.countMode,
        sections: req.sections,
        underconnectedMaxDegree: req.underconnectedMaxDegree,
        componentSort: req.componentSort,
        includeIsolatedComponents: req.includeIsolatedComponents,
        reachabilityFrom: req.reachabilityFrom,
      }),
    resolved.scope,
  );
  if (!analyzed.ok) return analyzed.reply;

  return formatAnalyzeGraphReply(
    analyzed.value,
    req,
    resolved.offset,
    ops.maxReplyChars ?? MAX_REPLY_CHARS,
    resolved.scope,
  );
}
