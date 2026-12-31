import {
  buildBoundedVaultConnectionIndex,
  evaluateEntityMissingFields,
  hasEntityDescription,
  MAX_GRAPH_ANALYSIS_EDGES,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  MAX_GRAPH_NODE_TITLE_CHARS,
  VaultGraphAnalysisLimitError,
  type AuditableEntity,
  type ConnectionCountMode,
  type DraftPolicy,
  type EntityMissingFields,
  type VaultAuditCounts,
  type VaultConnectionIndex,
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
  compareByTitleAndId,
  matchesNoteFilters,
  READ_BATCH_SIZE,
} from "./search";
import {
  MAX_REPLY_CHARS,
  type SharedNote,
  type VaultNoteSummary,
} from "./types";
import {
  AUDIT_CATEGORIES,
  buildAuditFingerprintPayload,
  parseAuditVaultArgs,
  type AuditCategory,
  type AuditVaultRequest,
} from "./vault-audit-parser";

export const MAX_AUDIT_HYDRATIONS = 500;
export const MAX_AUDIT_HYDRATION_NOTE_BYTES = 1 * 1024 * 1024;
export const MAX_AUDIT_HYDRATION_TOTAL_BYTES = 8 * 1024 * 1024;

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

type HydrationReadOutcome =
  | { limitExceeded: true; note: null }
  | { limitExceeded: false; note: SharedNote | null };

const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

function measureNoteBytes(note: SharedNote): number {
  return measureUtf8Bytes(note.content) + measureUtf8Bytes(note.lore);
}

async function readHydrationBatch(
  chunk: readonly VaultNoteSummary[],
  ops: DiagnosticCommandOps,
  maxBytes: number,
): Promise<HydrationReadOutcome[]> {
  return Promise.all(
    chunk.map(async (entry) => {
      try {
        const note = await ops.readNote(entry.id, { maxBytes });
        return { limitExceeded: false as const, note };
      } catch (err) {
        if (err instanceof VaultGraphAnalysisLimitError) {
          return { limitExceeded: true as const, note: null };
        }
        throw err;
      }
    }),
  );
}

function recordHydrationEntry(
  id: string,
  res: HydrationReadOutcome,
  budget: number,
  hydratedHasDescription: Map<string, boolean>,
  unhydratedIds: Set<string>,
): number {
  if (res.limitExceeded || res.note === null) {
    unhydratedIds.add(id);
    return budget;
  }
  const noteBytes = measureNoteBytes(res.note);
  if (noteBytes > MAX_AUDIT_HYDRATION_NOTE_BYTES) {
    unhydratedIds.add(id);
    return budget;
  }
  if (budget <= 0 || noteBytes > budget) {
    unhydratedIds.add(id);
    return 0;
  }
  hydratedHasDescription.set(id, hasEntityDescription(res.note));
  return budget - noteBytes;
}

async function hydrateMissingDescriptions(
  scoped: readonly VaultNoteSummary[],
  ops: DiagnosticCommandOps,
): Promise<{
  hydratedHasDescription: Map<string, boolean>;
  unhydratedIds: Set<string>;
  hydrationTruncated: boolean;
  unhydratedDescriptionCount: number;
} | null> {
  const toHydrate = scoped.filter(
    (entry) =>
      entry.textLoaded !== true &&
      entry.hasDescription !== true &&
      !hasEntityDescription(entry),
  );
  const targetCount = Math.min(toHydrate.length, MAX_AUDIT_HYDRATIONS);
  const unhydratedIds = new Set<string>();
  for (let i = targetCount; i < toHydrate.length; i++) {
    unhydratedIds.add(toHydrate[i].id);
  }
  const hydratedHasDescription = new Map<string, boolean>();
  let remainingBytes = MAX_AUDIT_HYDRATION_TOTAL_BYTES;

  for (let i = 0; i < targetCount;) {
    if (remainingBytes <= 0) {
      for (let k = i; k < targetCount; k++) {
        unhydratedIds.add(toHydrate[k].id);
      }
      break;
    }
    if (!(await ops.isCurrent())) return null;
    const perReadCap = Math.min(MAX_AUDIT_HYDRATION_NOTE_BYTES, remainingBytes);
    const maxConcurrentForBudget =
      perReadCap > 0 ? Math.max(1, Math.floor(remainingBytes / perReadCap)) : 0;
    const chunkSize = Math.min(READ_BATCH_SIZE, maxConcurrentForBudget);
    const chunk = toHydrate.slice(i, Math.min(i + chunkSize, targetCount));
    const results = await readHydrationBatch(chunk, ops, perReadCap);
    if (!(await ops.isCurrent())) return null;
    for (let j = 0; j < chunk.length; j++) {
      remainingBytes = recordHydrationEntry(
        chunk[j].id,
        results[j],
        remainingBytes,
        hydratedHasDescription,
        unhydratedIds,
      );
    }
    i += chunk.length;
  }

  return {
    hydratedHasDescription,
    unhydratedIds,
    hydrationTruncated: unhydratedIds.size > 0,
    unhydratedDescriptionCount: unhydratedIds.size,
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
  if (entry.hasDescription === true) return { ...entry, content: "1" };
  if (entry.textLoaded === true && entry.hasDescription === false) {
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
    title: (typeof entry.title === "string" ? entry.title : "").slice(
      0,
      MAX_GRAPH_NODE_TITLE_CHARS,
    ),
    type: typeof entry.type === "string" && entry.type ? entry.type : "note",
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
  unhydratedIds: ReadonlySet<string>,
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
    if (unhydratedIds.has(entry.id)) {
      missing.summary = false;
      missing.isIncomplete = missing.connections;
    }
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

function buildScopedVaultIndex(
  summaries: readonly VaultNoteSummary[],
  req: AuditVaultRequest,
  ops: DiagnosticCommandOps,
): { projected: VaultNoteSummary[]; index: VaultConnectionIndex } {
  return buildBoundedVaultConnectionIndex(
    summaries,
    {
      draftPolicy: req.draftPolicy,
      visibility: ops.visibility,
      includeContainment: req.includeContainment,
      includeHiddenConnections: ops.includeHiddenConnections ?? true,
      ignoreDanglingTargets: true,
      ignoreSelfLoops: false,
      countMode: req.countMode,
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
  );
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
  if (!ops.source.listNotes) {
    return diagnosticErrorReply(
      ops,
      "app_outdated",
      "source_capability_missing",
    );
  }
  const req = parseAuditVaultArgs(rawValue);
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
    "audit_vault",
    () => buildAuditFingerprintPayload(req),
    ops.grant,
    ops.envelope,
  );
  if (!(await ops.isCurrent())) return null;
  if (!resolved.ok) return resolved.reply;

  const listed = await listBoundedVaultNotes(ops, resolved.scope);
  if (!listed.ok) return listed.reply;
  const summaries = listed.value;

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
    hydration.unhydratedIds,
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
