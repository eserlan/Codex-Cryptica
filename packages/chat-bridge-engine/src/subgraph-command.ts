import {
  buildBoundedVaultConnectionIndex,
  MAX_GRAPH_ANALYSIS_EDGES,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  normalizeEntityAliases,
  normalizeEntityLabels,
  VaultGraphAnalysisLimitError,
} from "schema";
import {
  diagnosticErrorReply,
  encodeDiagnosticCursor,
  listBoundedVaultNotes,
  resolveDiagnosticsCursor,
  runWithVaultLimitGuard,
  type DiagnosticCommandOps,
  type DiagnosticPageScope,
} from "./diagnostics-shared";
import { makeEntityRevision, normalizeParentId } from "./edits";
import { truncatedFieldMaskForReply } from "./entity-revision";
import { READ_BATCH_SIZE } from "./search";
import {
  buildSubgraphFingerprintPayload,
  parseGetSubgraphArgs,
  type GetSubgraphRequest,
} from "./subgraph-parser";
import {
  computeSubgraphSnapshotFingerprint,
  traverseSubgraph,
  type SubgraphEdge,
  type SubgraphTraversedNode,
  type SubgraphTruncationReason,
} from "./subgraph-traversal";
import { MAX_REPLY_CHARS, type SharedNote } from "./types";
import { measureUtf8Bytes } from "./utf8";

const EXCERPT_CHARS = 240;
const MAX_NODE_ALIASES = 16;
const MAX_NODE_LABELS = 32;
const MAX_SUBGRAPH_HYDRATIONS = 100;
const MAX_SUBGRAPH_HYDRATION_NOTE_BYTES = 128 * 1024;
const MAX_SUBGRAPH_HYDRATION_TOTAL_BYTES = 4 * 1024 * 1024;
const REPLY_OVERHEAD_CHARS = 200;

interface HydratedPageResult {
  notesById: Map<string, SharedNote>;
  revisionsTruncated: boolean;
  unhydratedRevisionCount: number;
}

function excerptFromText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= EXCERPT_CHARS) return trimmed;
  return `${trimmed.slice(0, EXCERPT_CHARS).trim()}…`;
}

function shouldHydrateNode(
  node: SubgraphTraversedNode,
  req: GetSubgraphRequest,
): boolean {
  return req.includeText || req.includeLore || req.includeRevision;
}

function measureNoteBytes(note: SharedNote): number {
  return measureUtf8Bytes(note.content) + measureUtf8Bytes(note.lore);
}

async function readSubgraphBatch(
  chunk: readonly SubgraphTraversedNode[],
  ops: DiagnosticCommandOps,
  maxBytes: number,
): Promise<Array<{ limitExceeded: boolean; note: SharedNote | null }>> {
  return Promise.all(
    chunk.map(async (item) => {
      try {
        const note = await ops.readNote(item.summary.id, { maxBytes });
        return { limitExceeded: false, note };
      } catch (err) {
        if (err instanceof VaultGraphAnalysisLimitError) {
          return { limitExceeded: true, note: null };
        }
        throw err;
      }
    }),
  );
}

interface HydrationState {
  notesById: Map<string, SharedNote>;
  remainingBytes: number;
  hydratedCount: number;
  revisionsTruncated: boolean;
  unhydratedRevisionCount: number;
}

function recordHydratedSubgraphNote(
  expectedId: string,
  result: { limitExceeded: boolean; note: SharedNote | null },
  state: HydrationState,
): void {
  if (
    result.limitExceeded ||
    !result.note ||
    result.note.id !== expectedId ||
    state.hydratedCount >= MAX_SUBGRAPH_HYDRATIONS
  ) {
    state.revisionsTruncated = true;
    state.unhydratedRevisionCount++;
    return;
  }
  const noteBytes = measureNoteBytes(result.note);
  if (noteBytes > MAX_SUBGRAPH_HYDRATION_NOTE_BYTES) {
    state.revisionsTruncated = true;
    state.unhydratedRevisionCount++;
    return;
  }
  if (state.remainingBytes <= 0 || noteBytes > state.remainingBytes) {
    state.revisionsTruncated = true;
    state.unhydratedRevisionCount++;
    state.remainingBytes = 0;
    return;
  }
  state.hydratedCount++;
  state.remainingBytes -= noteBytes;
  state.notesById.set(expectedId, result.note);
}

async function hydratePageNodes(
  pageNodes: readonly SubgraphTraversedNode[],
  req: GetSubgraphRequest,
  ops: DiagnosticCommandOps,
): Promise<HydratedPageResult | null> {
  const toHydrate = pageNodes.filter((n) => shouldHydrateNode(n, req));
  if (toHydrate.length === 0) {
    return {
      notesById: new Map(),
      revisionsTruncated: false,
      unhydratedRevisionCount: 0,
    };
  }

  const state: HydrationState = {
    notesById: new Map(),
    remainingBytes: MAX_SUBGRAPH_HYDRATION_TOTAL_BYTES,
    hydratedCount: 0,
    revisionsTruncated: false,
    unhydratedRevisionCount: 0,
  };

  for (let i = 0; i < toHydrate.length;) {
    if (
      state.remainingBytes <= 0 ||
      state.hydratedCount >= MAX_SUBGRAPH_HYDRATIONS
    ) {
      state.revisionsTruncated = true;
      state.unhydratedRevisionCount += toHydrate.length - i;
      break;
    }
    if (!(await ops.isCurrent())) return null;
    const perReadCap = Math.min(
      MAX_SUBGRAPH_HYDRATION_NOTE_BYTES,
      state.remainingBytes,
    );
    const maxConcurrentForBudget = Math.max(
      1,
      Math.floor(state.remainingBytes / perReadCap),
    );
    const chunkSize = Math.min(READ_BATCH_SIZE, maxConcurrentForBudget);
    const chunk = toHydrate.slice(i, i + chunkSize);

    const loaded = await readSubgraphBatch(chunk, ops, perReadCap);
    if (!(await ops.isCurrent())) return null;

    for (let j = 0; j < chunk.length; j++) {
      recordHydratedSubgraphNote(chunk[j].summary.id, loaded[j], state);
    }
    i += chunk.length;
  }

  return {
    notesById: state.notesById,
    revisionsTruncated: state.revisionsTruncated,
    unhydratedRevisionCount: state.unhydratedRevisionCount,
  };
}

function selectRawExcerpt(
  summary: SubgraphTraversedNode["summary"],
  note: SharedNote | undefined,
): string {
  if (note !== undefined) return note.content;
  if (typeof summary.summary === "string") return summary.summary;
  if (typeof summary.contentPreview === "string") return summary.contentPreview;
  return "";
}

function applyOptionalNodeFields(
  node: Record<string, unknown>,
  extras: {
    hiddenFromPlayers: boolean;
    isDraft: boolean;
    text?: string;
    gmOnlyLore?: string;
    revision?: string;
  },
): void {
  if (extras.hiddenFromPlayers) node.hiddenFromPlayers = true;
  if (extras.isDraft) node.isDraft = true;
  if (extras.text !== undefined) node.text = extras.text;
  if (extras.gmOnlyLore !== undefined) node.gmOnlyLore = extras.gmOnlyLore;
  if (extras.revision !== undefined) node.revision = extras.revision;
}

function buildBaseSubgraphNode(
  item: SubgraphTraversedNode,
  note: SharedNote | undefined,
): Record<string, unknown> {
  const { summary } = item;
  const aliases = normalizeEntityAliases(note?.aliases ?? summary.aliases);
  const labels = normalizeEntityLabels(note?.labels ?? summary.labels);
  return {
    id: summary.id,
    title: (note?.title ?? summary.title).slice(0, EXCERPT_CHARS),
    type: note?.type ?? summary.type,
    depth: item.depth,
    aliases: aliases.slice(0, MAX_NODE_ALIASES),
    labels: labels.slice(0, MAX_NODE_LABELS),
    parentId: normalizeParentId(note?.parentId ?? summary.parent),
    connectionCount: item.connectionCount,
    excerpt: excerptFromText(selectRawExcerpt(summary, note)),
  };
}

async function formatSubgraphNode(
  item: SubgraphTraversedNode,
  note: SharedNote | undefined,
  req: GetSubgraphRequest,
  isGmAuthorized: boolean,
  vaultId: string | undefined,
): Promise<Record<string, unknown>> {
  const text = req.includeText && note ? note.content : undefined;
  const gmOnlyLore =
    req.includeLore && isGmAuthorized && note?.lore ? note.lore : undefined;
  const revision =
    req.includeRevision && note
      ? await makeEntityRevision(
          note,
          vaultId,
          truncatedFieldMaskForReply(note, { text, gmOnlyLore }),
        )
      : undefined;

  const node = buildBaseSubgraphNode(item, note);
  applyOptionalNodeFields(node, {
    hiddenFromPlayers: Boolean(item.summary.hidden || note?.hidden),
    isDraft: item.summary.status === "draft",
    text,
    gmOnlyLore,
    revision,
  });
  return node;
}

function filterEdgesForNodes(
  allEdges: readonly SubgraphEdge[],
  nodeIds: ReadonlySet<string>,
  maxEdges: number,
): { edges: SubgraphEdge[]; truncated: boolean } {
  const out: SubgraphEdge[] = [];
  let truncated = false;
  for (const edge of allEdges) {
    if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId)) continue;
    if (out.length >= maxEdges) {
      truncated = true;
      break;
    }
    out.push(edge);
  }
  return { edges: out, truncated };
}

function buildReplyPayload(
  req: GetSubgraphRequest,
  snapshotFingerprint: string,
  totalMatchedNodes: number,
  totalMatchedEdges: number,
  roots: string[],
  unresolvedRoots: string[],
  nodes: Record<string, unknown>[],
  edges: SubgraphEdge[],
  boundary: unknown[],
  reasons: Set<SubgraphTruncationReason>,
  hydration: HydratedPageResult,
  offset: number,
  scope?: DiagnosticPageScope,
): Record<string, unknown> {
  const hasMore = offset + nodes.length < totalMatchedNodes;
  // Never emit an unchanged nextCursor when zero nodes fit within maxBytes.
  const nextCursor =
    hasMore && nodes.length > 0
      ? encodeDiagnosticCursor("get_subgraph", offset + nodes.length, scope)
      : undefined;
  return {
    ...(scope?.includeVaultId && scope.vaultId
      ? { vaultId: scope.vaultId }
      : {}),
    snapshotFingerprint,
    draftPolicy: req.draftPolicy,
    direction: req.direction,
    includeContainment: req.includeContainment,
    includeRelationships: req.includeRelationships,
    maxDepth: req.maxDepth,
    roots,
    unresolvedRoots,
    totalMatchedNodes,
    totalMatchedEdges,
    nodes,
    edges,
    boundary,
    truncated: reasons.size > 0 || hasMore,
    truncationReasons: [...reasons].sort(),
    ...(hydration.revisionsTruncated ? { revisionsTruncated: true } : {}),
    ...(hydration.unhydratedRevisionCount > 0
      ? { unhydratedRevisionCount: hydration.unhydratedRevisionCount }
      : {}),
    ...(nextCursor !== undefined ? { nextCursor } : {}),
  };
}

interface SubgraphTrimState {
  nodes: Record<string, unknown>[];
  boundary: unknown[];
  omittedBoundaryCount: number;
  roots: string[];
  omittedRootsCount: number;
  unresolvedRoots: string[];
  omittedUnresolvedRootsCount: number;
}

function measurePayloadBudget(payload: Record<string, unknown>): number {
  const serialized = JSON.stringify(payload);
  return Math.max(
    JSON.stringify(serialized).length,
    measureUtf8Bytes(serialized),
  );
}

function toCompactSubgraphNode(
  node: Record<string, unknown>,
): Record<string, unknown> {
  const compact: Record<string, unknown> = {
    id: node.id,
    title: node.title,
    type: node.type,
    depth: node.depth,
    compactFallback: true,
  };
  if (node.hiddenFromPlayers === true) compact.hiddenFromPlayers = true;
  if (node.isDraft === true) compact.isDraft = true;
  return compact;
}

function dropTailChunk<T>(items: T[], fractionDivisor: number): void {
  const drop = Math.max(1, Math.ceil(items.length / fractionDivisor));
  items.splice(Math.max(0, items.length - drop), drop);
}

function trimTailToBudget<T>(
  build: (state: SubgraphTrimState) => Record<string, unknown>,
  state: SubgraphTrimState,
  items: T[],
  allItems: readonly T[],
  setOmitted: (count: number) => void,
  reasons: Set<SubgraphTruncationReason>,
  budget: number,
): Record<string, unknown> {
  let payload = build(state);
  while (measurePayloadBudget(payload) > budget && items.length > 0) {
    reasons.add("maxBytes");
    dropTailChunk(items, 4);
    setOmitted(allItems.length - items.length);
    payload = build(state);
  }
  return payload;
}

function trimNodesToBudget(
  build: (state: SubgraphTrimState) => Record<string, unknown>,
  state: SubgraphTrimState,
  reasons: Set<SubgraphTruncationReason>,
  budget: number,
): Record<string, unknown> {
  let payload = build(state);
  while (measurePayloadBudget(payload) > budget && state.nodes.length > 0) {
    reasons.add("maxBytes");
    if (state.nodes.length === 1 && state.nodes[0].compactFallback !== true) {
      state.nodes[0] = toCompactSubgraphNode(state.nodes[0]);
      payload = build(state);
      if (measurePayloadBudget(payload) <= budget) return payload;
    }
    state.nodes.pop();
    payload = build(state);
  }
  return payload;
}

function trimSubgraphPayloadToBudget(
  build: (state: SubgraphTrimState) => Record<string, unknown>,
  formattedNodes: Record<string, unknown>[],
  allBoundary: readonly unknown[],
  allRoots: readonly string[],
  allUnresolvedRoots: readonly string[],
  reasons: Set<SubgraphTruncationReason>,
  budget: number,
): Record<string, unknown> {
  const state: SubgraphTrimState = {
    nodes: formattedNodes,
    boundary: [...allBoundary],
    omittedBoundaryCount: 0,
    roots: [...allRoots],
    omittedRootsCount: 0,
    unresolvedRoots: [...allUnresolvedRoots],
    omittedUnresolvedRootsCount: 0,
  };
  trimTailToBudget(
    build,
    state,
    state.boundary,
    allBoundary,
    (count) => (state.omittedBoundaryCount = count),
    reasons,
    budget,
  );
  trimNodesToBudget(build, state, reasons, budget);
  trimTailToBudget(
    build,
    state,
    state.unresolvedRoots,
    allUnresolvedRoots,
    (count) => (state.omittedUnresolvedRootsCount = count),
    reasons,
    budget,
  );
  return trimTailToBudget(
    build,
    state,
    state.roots,
    allRoots,
    (count) => (state.omittedRootsCount = count),
    reasons,
    budget,
  );
}

/**
 * Executes the read-only `get_subgraph` command over the authorised vault
 * source with bounded indexing, BFS traversal, hydration, and double-JSON
 * budget trimming.
 */
export async function executeGetSubgraph(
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
  const req = parseGetSubgraphArgs(rawValue);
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
    "get_subgraph",
    () => buildSubgraphFingerprintPayload(req),
    ops.grant,
    ops.envelope,
  );
  if (!(await ops.isCurrent())) return null;
  if (!resolved.ok) return resolved.reply;

  const listed = await listBoundedVaultNotes(ops, resolved.scope);
  if (!listed.ok) return listed.reply;

  const indexed = runWithVaultLimitGuard(
    () =>
      buildBoundedVaultConnectionIndex(
        listed.value,
        {
          draftPolicy: req.draftPolicy,
          visibility: ops.visibility,
          includeContainment: req.includeContainment,
          includeHiddenConnections: ops.includeHiddenConnections ?? true,
          ignoreDanglingTargets: true,
          ignoreSelfLoops: false,
        },
        {
          maxEntities: MAX_GRAPH_ANALYSIS_ENTITIES,
          maxExaminedEntities: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
          maxEdges: MAX_GRAPH_ANALYSIS_EDGES,
          maxExaminedEdges: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
          onLimitExceeded: (resource, actual, limit) => {
            throw new VaultGraphAnalysisLimitError(resource, actual, limit);
          },
        },
      ),
    resolved.scope,
  );
  if (!indexed.ok) return indexed.reply;

  const { projected, index } = indexed.value;
  const snapshotFingerprint = await computeSubgraphSnapshotFingerprint(
    index,
    projected,
  );
  const traversal = traverseSubgraph(index, projected, req);
  const totalMatchedNodes = traversal.nodes.length;
  const totalMatchedEdges = traversal.edges.length;
  const pageNodes = traversal.nodes.slice(
    resolved.offset,
    resolved.offset + req.maxNodes,
  );

  const hydration = await hydratePageNodes(pageNodes, req, ops);
  if (!hydration) return null;

  const isGmAuthorized = !ops.visibility;
  const vaultId = resolved.scope?.includeVaultId
    ? resolved.scope.vaultId
    : undefined;
  const formattedNodes: Record<string, unknown>[] = [];
  for (const item of pageNodes) {
    formattedNodes.push(
      await formatSubgraphNode(
        item,
        hydration.notesById.get(item.summary.id),
        req,
        isGmAuthorized,
        vaultId,
      ),
    );
  }

  const reasons = new Set<SubgraphTruncationReason>(
    traversal.truncationReasons,
  );
  if (resolved.offset + pageNodes.length < totalMatchedNodes) {
    reasons.add("maxNodes");
  }

  const budget = Math.min(
    req.maxBytes,
    Math.max(0, (ops.maxReplyChars ?? MAX_REPLY_CHARS) - REPLY_OVERHEAD_CHARS),
  );

  const buildPayload = (state: SubgraphTrimState) => {
    const idSet = new Set(state.nodes.map((n) => String(n.id)));
    const { edges, truncated: edgesTruncated } = filterEdgesForNodes(
      traversal.edges,
      idSet,
      req.maxEdges,
    );
    const localReasons = new Set(reasons);
    if (edgesTruncated) localReasons.add("maxEdges");
    const built = buildReplyPayload(
      req,
      snapshotFingerprint,
      totalMatchedNodes,
      totalMatchedEdges,
      state.roots,
      state.unresolvedRoots,
      state.nodes,
      edges,
      state.boundary,
      localReasons,
      hydration,
      resolved.offset,
      resolved.scope,
    );
    if (state.omittedBoundaryCount > 0) {
      built.boundaryTruncated = true;
      built.omittedBoundaryCount = state.omittedBoundaryCount;
    }
    if (state.omittedRootsCount > 0) {
      built.rootsTruncated = true;
      built.omittedRootsCount = state.omittedRootsCount;
    }
    if (state.omittedUnresolvedRootsCount > 0) {
      built.unresolvedRootsTruncated = true;
      built.omittedUnresolvedRootsCount = state.omittedUnresolvedRootsCount;
    }
    return built;
  };

  const payload = trimSubgraphPayloadToBudget(
    buildPayload,
    formattedNodes,
    traversal.boundary,
    req.roots,
    traversal.unresolvedRoots,
    reasons,
    budget,
  );

  return JSON.stringify(payload);
}
