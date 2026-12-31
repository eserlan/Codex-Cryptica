import {
  buildVaultConnectionIndex,
  evaluateEntityMissingFields,
  hasEntityDescription,
  MAX_GRAPH_ANALYSIS_EDGES,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  MAX_GRAPH_NODE_TITLE_CHARS,
  projectAuditableEntities,
  VaultGraphAnalysisLimitError,
  type AuditableEntity,
  type ConnectionCountMode,
  type DraftPolicy,
  type EntityMissingFields,
  type VaultAuditCounts,
  type VaultConnectionIndex,
} from "schema";
import {
  doubleJsonLength,
  encodeDiagnosticCursor,
  resolveDiagnosticsCursor,
  runWithVaultLimitGuard,
  type DiagnosticCommandOps,
  type DiagnosticPageScope,
} from "./diagnostics-shared";
import {
  compareByTitleAndId,
  matchesNoteFilters,
  READ_BATCH_SIZE,
} from "./search";
import { MAX_REPLY_CHARS, type VaultNoteSummary } from "./types";
import {
  AUDIT_CATEGORIES,
  buildAuditFingerprintPayload,
  parseAuditVaultArgs,
  type AuditCategory,
  type AuditVaultRequest,
} from "./vault-audit-parser";

export const MAX_AUDIT_HYDRATIONS = 500;

export interface CompactAuditEntityRef {
  id: string;
  title: string;
  type: string;
  hiddenFromPlayers?: true;
}

export interface AuditCategoryFinding {
  total: number;
  returned: number;
  truncated: boolean;
  nextCursor?: string;
  items: CompactAuditEntityRef[];
}

export interface AuditVaultReplyPayload {
  vaultId?: string;
  draftPolicy: DraftPolicy;
  includeContainment: boolean;
  countMode: ConnectionCountMode;
  snapshotEntityCount: number;
  scopedEntityCount: number;
  counts: VaultAuditCounts;
  truncated: boolean;
  hydrationTruncated?: true;
  unhydratedDescriptionCount?: number;
  findings?: Partial<Record<AuditCategory, AuditCategoryFinding>>;
}

async function hydrateMissingDescriptions(
  scoped: readonly VaultNoteSummary[],
  ops: DiagnosticCommandOps,
): Promise<{
  hydratedHasDescription: Map<string, boolean>;
  hydrationTruncated: boolean;
  unhydratedDescriptionCount: number;
} | null> {
  const toHydrate = scoped.filter(
    (entry) => entry.textLoaded !== true && !hasEntityDescription(entry),
  );
  const targetCount = Math.min(toHydrate.length, MAX_AUDIT_HYDRATIONS);
  const unhydratedDescriptionCount = toHydrate.length - targetCount;
  const hydratedHasDescription = new Map<string, boolean>();

  for (let i = 0; i < targetCount; i += READ_BATCH_SIZE) {
    if (!ops.isCurrent()) return null;
    const chunk = toHydrate.slice(
      i,
      Math.min(i + READ_BATCH_SIZE, targetCount),
    );
    const notes = await Promise.all(
      chunk.map((entry) => ops.readNote(entry.id)),
    );
    if (!ops.isCurrent()) return null;
    for (let j = 0; j < chunk.length; j++) {
      const note = notes[j];
      hydratedHasDescription.set(
        chunk[j].id,
        note ? hasEntityDescription(note) : false,
      );
    }
  }

  return {
    hydratedHasDescription,
    hydrationTruncated: unhydratedDescriptionCount > 0,
    unhydratedDescriptionCount,
  };
}

function toEvaluationEntity(
  entry: VaultNoteSummary,
  hydratedDesc: boolean | undefined,
): AuditableEntity {
  if (hydratedDesc === true) return { ...entry, content: "1" };
  if (hydratedDesc === false) {
    return {
      ...entry,
      summary: undefined,
      contentPreview: undefined,
      content: undefined,
      lore: undefined,
    };
  }
  return entry.textLoaded === true
    ? { ...entry, contentPreview: undefined }
    : entry;
}

function toCompactAuditRef(entry: VaultNoteSummary): CompactAuditEntityRef {
  return {
    id: entry.id,
    title: (entry.title ?? "").slice(0, MAX_GRAPH_NODE_TITLE_CHARS),
    type: entry.type ?? "",
    ...(entry.hidden ? { hiddenFromPlayers: true as const } : {}),
  };
}

const MISSING_FIELD_CATEGORY_MAP: ReadonlyArray<
  readonly [keyof EntityMissingFields, AuditCategory]
> = [
  ["image", "missingImages"],
  ["summary", "missingDescriptions"],
  ["connections", "zeroConnections"],
  ["labels", "unlabelled"],
  ["isIncomplete", "incomplete"],
];

function recordMissingForEntry(
  entry: VaultNoteSummary,
  missing: EntityMissingFields,
  counts: VaultAuditCounts,
  buckets: Record<AuditCategory, CompactAuditEntityRef[]>,
  activeSet: ReadonlySet<AuditCategory> | null,
): void {
  const ref = activeSet ? toCompactAuditRef(entry) : null;
  for (const [field, category] of MISSING_FIELD_CATEGORY_MAP) {
    if (!missing[field]) continue;
    counts[category]++;
    if (ref && activeSet!.has(category)) {
      buckets[category].push(ref);
    }
  }
}

function collectAuditCountsAndBuckets(
  scoped: readonly VaultNoteSummary[],
  connectionIndex: VaultConnectionIndex,
  hydratedHasDescription: ReadonlyMap<string, boolean>,
  activeSet: ReadonlySet<AuditCategory> | null,
): {
  counts: VaultAuditCounts;
  buckets: Record<AuditCategory, CompactAuditEntityRef[]>;
} {
  const buckets: Record<AuditCategory, CompactAuditEntityRef[]> = {
    missingImages: [],
    missingDescriptions: [],
    zeroConnections: [],
    unlabelled: [],
    incomplete: [],
  };
  const counts: VaultAuditCounts = {
    totalEntities: scoped.length,
    missingImages: 0,
    missingDescriptions: 0,
    zeroConnections: 0,
    unlabelled: 0,
    incomplete: 0,
  };

  for (const entry of scoped) {
    const connSummary = Object.hasOwn(connectionIndex.counts, entry.id)
      ? connectionIndex.counts[entry.id]
      : undefined;
    const missing = evaluateEntityMissingFields(
      toEvaluationEntity(entry, hydratedHasDescription.get(entry.id)),
      connSummary,
    );
    recordMissingForEntry(entry, missing, counts, buckets, activeSet);
  }

  return { counts, buckets };
}

function findLargestNonEmptyCategory(
  findings: Partial<Record<AuditCategory, AuditCategoryFinding>>,
): AuditCategory | null {
  let bestCat: AuditCategory | null = null;
  let bestLen = 0;
  for (const cat of AUDIT_CATEGORIES) {
    const finding = findings[cat];
    if (finding && finding.items.length > bestLen) {
      bestLen = finding.items.length;
      bestCat = cat;
    }
  }
  return bestCat;
}

/** Trims finding item lists iteratively so double-JSON output fits within `maxReplyChars - 200`. */
export function trimAuditVaultReply(
  payload: AuditVaultReplyPayload,
  maxReplyChars = MAX_REPLY_CHARS,
  singleCategoryCursor?: {
    category: AuditCategory;
    offset: number;
    encodeCursor: (nextOffset: number) => string;
  },
): string {
  const budget = Math.max(0, maxReplyChars - 200);
  while (payload.findings && doubleJsonLength(payload) > budget) {
    const largest = findLargestNonEmptyCategory(payload.findings);
    if (!largest) break;
    const finding = payload.findings[largest]!;
    finding.items.pop();
    finding.returned = finding.items.length;
    finding.truncated = true;
    payload.truncated = true;
    if (singleCategoryCursor && singleCategoryCursor.category === largest) {
      if (finding.items.length > 0) {
        finding.nextCursor = singleCategoryCursor.encodeCursor(
          singleCategoryCursor.offset + finding.items.length,
        );
      } else {
        delete finding.nextCursor;
      }
    }
  }
  return JSON.stringify(payload);
}

function buildFindings(
  buckets: Record<AuditCategory, CompactAuditEntityRef[]>,
  activeCategories: readonly AuditCategory[],
  limit: number,
  offset: number,
  isSinglePaged: boolean,
  encodeCursor: (nextOffset: number) => string,
): {
  findings: Partial<Record<AuditCategory, AuditCategoryFinding>>;
  anyTruncated: boolean;
} {
  const findings: Partial<Record<AuditCategory, AuditCategoryFinding>> = {};
  let anyTruncated = false;

  for (const cat of activeCategories) {
    const allItems = buckets[cat].sort(compareByTitleAndId);
    const catOffset = isSinglePaged ? offset : 0;
    const items = allItems.slice(catOffset, catOffset + limit);
    const truncated = catOffset + items.length < allItems.length;
    if (truncated) anyTruncated = true;
    findings[cat] = {
      total: allItems.length,
      returned: items.length,
      truncated,
      ...(isSinglePaged && truncated
        ? { nextCursor: encodeCursor(catOffset + items.length) }
        : {}),
      items,
    };
  }

  return { findings, anyTruncated };
}

function countEntityIncidentEdges(
  entity: VaultNoteSummary,
  entityIds: ReadonlySet<string>,
  includeContainment: boolean,
  includeHiddenConnections: boolean,
): number {
  let count = 0;
  for (const conn of entity.connections ?? []) {
    if (!conn.target || !entityIds.has(conn.target)) continue;
    if (!includeHiddenConnections && conn.hidden) continue;
    count++;
  }
  if (includeContainment && typeof entity.parent === "string") {
    const parentId = entity.parent.trim();
    if (parentId && entityIds.has(parentId)) count++;
  }
  return count;
}

function countProjectedEdgesBounded(
  projected: readonly VaultNoteSummary[],
  includeContainment: boolean,
  includeHiddenConnections: boolean,
): void {
  const entityIds = new Set(projected.map((entity) => entity.id));
  let count = 0;
  for (const entity of projected) {
    count += countEntityIncidentEdges(
      entity,
      entityIds,
      includeContainment,
      includeHiddenConnections,
    );
    if (count > MAX_GRAPH_ANALYSIS_EDGES) {
      throw new VaultGraphAnalysisLimitError(
        "edges",
        count,
        MAX_GRAPH_ANALYSIS_EDGES,
      );
    }
  }
}

function buildScopedVaultIndex(
  summaries: readonly VaultNoteSummary[],
  req: AuditVaultRequest,
  ops: DiagnosticCommandOps,
): { projected: VaultNoteSummary[]; index: VaultConnectionIndex } {
  const projected = projectAuditableEntities(summaries, {
    draftPolicy: req.draftPolicy,
    visibility: ops.visibility,
  });
  if (projected.length > MAX_GRAPH_ANALYSIS_ENTITIES) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      projected.length,
      MAX_GRAPH_ANALYSIS_ENTITIES,
    );
  }
  const includeHidden = ops.includeHiddenConnections ?? true;
  countProjectedEdgesBounded(projected, req.includeContainment, includeHidden);
  const index = buildVaultConnectionIndex(projected, {
    draftPolicy: "include",
    includeContainment: req.includeContainment,
    includeHiddenConnections: includeHidden,
    ignoreDanglingTargets: true,
    ignoreSelfLoops: false,
    countMode: req.countMode,
  });
  return { projected, index };
}

function buildAuditReplyPayload(
  req: AuditVaultRequest,
  snapshotEntityCount: number,
  counts: VaultAuditCounts,
  hydration: {
    hydrationTruncated: boolean;
    unhydratedDescriptionCount: number;
  },
  scope: DiagnosticPageScope | undefined,
  buckets: Record<AuditCategory, CompactAuditEntityRef[]>,
  offset: number,
) {
  const encodeCursor = (nextOffset: number) =>
    encodeDiagnosticCursor("audit_vault", nextOffset, scope);
  const activeCategories = req.categories ?? [...AUDIT_CATEGORIES];
  const isSinglePaged = req.categories?.length === 1 && req.limit >= 1;
  const builtFindings =
    req.limit >= 1
      ? buildFindings(
          buckets,
          activeCategories,
          req.limit,
          offset,
          isSinglePaged,
          encodeCursor,
        )
      : null;

  const vaultField =
    scope?.includeVaultId && scope.vaultId ? { vaultId: scope.vaultId } : {};
  const hydrationFields = hydration.hydrationTruncated
    ? {
        hydrationTruncated: true as const,
        unhydratedDescriptionCount: hydration.unhydratedDescriptionCount,
      }
    : {};

  const payload: AuditVaultReplyPayload = {
    ...vaultField,
    draftPolicy: req.draftPolicy,
    includeContainment: req.includeContainment,
    countMode: req.countMode,
    snapshotEntityCount,
    scopedEntityCount: counts.totalEntities,
    counts,
    truncated: builtFindings?.anyTruncated ?? false,
    ...hydrationFields,
    ...(builtFindings ? { findings: builtFindings.findings } : {}),
  };

  return {
    payload,
    singleCategoryCursor: isSinglePaged
      ? { category: activeCategories[0], offset, encodeCursor }
      : undefined,
  };
}

/** Executes the read-only `audit_vault` command over the authorised vault source. */
export async function executeAuditVault(
  rawValue: string,
  ops: DiagnosticCommandOps,
): Promise<string | null> {
  if (!ops.source.listNotes) return null;
  const req = parseAuditVaultArgs(rawValue);
  if (!req) return null;

  const resolved = await resolveDiagnosticsCursor(
    req.rawCursor,
    req.offset,
    "audit_vault",
    () => buildAuditFingerprintPayload(req),
    ops.grant,
    ops.envelope,
  );
  if (!resolved.ok) return resolved.reply;

  const summaries = await ops.source.listNotes();
  if (!ops.isCurrent()) return null;

  const indexed = runWithVaultLimitGuard(
    () => buildScopedVaultIndex(summaries, req, ops),
    resolved.scope,
  );
  if (!indexed.ok) return indexed.reply;

  const scoped = indexed.value.projected.filter((entry) =>
    matchesNoteFilters(entry, req),
  );
  const hydration = await hydrateMissingDescriptions(scoped, ops);
  if (!hydration) return null;

  const activeSet =
    req.limit >= 1 ? new Set(req.categories ?? AUDIT_CATEGORIES) : null;
  const { counts, buckets } = collectAuditCountsAndBuckets(
    scoped,
    indexed.value.index,
    hydration.hydratedHasDescription,
    activeSet,
  );

  const { payload, singleCategoryCursor } = buildAuditReplyPayload(
    req,
    indexed.value.projected.length,
    counts,
    hydration,
    resolved.scope,
    buckets,
    resolved.offset,
  );

  return trimAuditVaultReply(
    payload,
    ops.maxReplyChars ?? MAX_REPLY_CHARS,
    singleCategoryCursor,
  );
}
