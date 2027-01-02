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
  doubleJsonLength,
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

const utf8Encoder = new TextEncoder();

function measureNoteBytes(note: SharedNote): number {
  return (
    utf8Encoder.encode(note.content).byteLength +
    utf8Encoder.encode(note.lore).byteLength
  );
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

async function hydratePageNodes(
  pageNodes: readonly SubgraphTraversedNode[],
  req: GetSubgraphRequest,
  ops: DiagnosticCommandOps,
): Promise<HydratedPageResult | null> {
  const notesById = new Map<string, SharedNote>();
  const toHydrate = pageNodes.filter((n) => shouldHydrateNode(n, req));
  if (toHydrate.length === 0) {
    return { notesById, revisionsTruncated: false, unhydratedRevisionCount: 0 };
  }

  let totalBytes = 0;
  let hydratedCount = 0;
  let revisionsTruncated = false;
  let unhydratedRevisionCount = 0;

  for (let i = 0; i < toHydrate.length; i += READ_BATCH_SIZE) {
    if (!(await ops.isCurrent())) return null;
    const chunk = toHydrate.slice(i, i + READ_BATCH_SIZE);
    const remainingBudget = MAX_SUBGRAPH_HYDRATION_TOTAL_BYTES - totalBytes;
    const perNoteMax = Math.min(
      MAX_SUBGRAPH_HYDRATION_NOTE_BYTES,
      Math.floor(remainingBudget / chunk.length),
    );
    if (perNoteMax <= 0 || hydratedCount >= MAX_SUBGRAPH_HYDRATIONS) {
      revisionsTruncated = true;
      unhydratedRevisionCount += toHydrate.length - i;
      break;
    }

    const loaded = await readSubgraphBatch(chunk, ops, perNoteMax);
    if (!(await ops.isCurrent())) return null;

    for (let j = 0; j < chunk.length; j++) {
      const expectedId = chunk[j].summary.id;
      const result = loaded[j];
      if (
        result.limitExceeded ||
        !result.note ||
        result.note.id !== expectedId
      ) {
        revisionsTruncated = true;
        unhydratedRevisionCount++;
        continue;
      }
      hydratedCount++;
      totalBytes += measureNoteBytes(result.note);
      notesById.set(expectedId, result.note);
    }
  }

  return { notesById, revisionsTruncated, unhydratedRevisionCount };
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
  const nextCursor = hasMore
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
    roots: req.roots,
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

function trimSubgraphPayloadToBudget(
  build: (
    nodes: Record<string, unknown>[],
    boundarySlice: unknown[],
    omittedBoundaryCount: number,
  ) => Record<string, unknown>,
  formattedNodes: Record<string, unknown>[],
  allBoundary: readonly unknown[],
  reasons: Set<SubgraphTruncationReason>,
  budget: number,
): Record<string, unknown> {
  const boundary = [...allBoundary];
  let omittedBoundaryCount = 0;
  let payload = build(formattedNodes, boundary, omittedBoundaryCount);

  while (doubleJsonLength(payload) > budget && boundary.length > 0) {
    reasons.add("maxBytes");
    const drop = Math.max(1, Math.ceil(boundary.length / 4));
    boundary.splice(Math.max(0, boundary.length - drop), drop);
    omittedBoundaryCount = allBoundary.length - boundary.length;
    payload = build(formattedNodes, boundary, omittedBoundaryCount);
  }
  while (doubleJsonLength(payload) > budget && formattedNodes.length > 0) {
    reasons.add("maxBytes");
    formattedNodes.pop();
    payload = build(formattedNodes, boundary, omittedBoundaryCount);
  }
  return payload;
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

  const buildPayload = (
    nodes: Record<string, unknown>[],
    boundarySlice: unknown[],
    omittedBoundaryCount: number,
  ) => {
    const idSet = new Set(nodes.map((n) => String(n.id)));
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
      traversal.unresolvedRoots,
      nodes,
      edges,
      boundarySlice,
      localReasons,
      hydration,
      resolved.offset,
      resolved.scope,
    );
    if (omittedBoundaryCount > 0) {
      built.boundaryTruncated = true;
      built.omittedBoundaryCount = omittedBoundaryCount;
    }
    return built;
  };

  const payload = trimSubgraphPayloadToBudget(
    buildPayload,
    formattedNodes,
    traversal.boundary,
    reasons,
    budget,
  );

  // Guard against emitting an unchanged nextCursor when a single node alone exceeds maxBytes.
  if (formattedNodes.length === 0 && totalMatchedNodes > resolved.offset) {
    delete payload.nextCursor;
    payload.truncated = true;
    reasons.add("maxBytes");
    payload.truncationReasons = [...reasons].sort();
  }

  return JSON.stringify(payload);
}
