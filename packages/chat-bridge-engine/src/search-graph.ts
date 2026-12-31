import {
  buildVaultConnectionIndex,
  evaluateEntityMissingFields,
  getConnectionTotal,
  hasEntityDescription,
  hasEntityImage,
  hasEntitySummary,
  isEntityUnlabelled,
  matchesConnectionPredicate,
  projectAuditableEntities,
  type ConnectionCountMode,
  type ConnectionDirection,
  type ConnectionSummary,
  type DraftPolicy,
  type VaultConnectionIndex,
  type VisibilitySettings,
} from "schema";
import type { SharedNote, VaultNoteSummary } from "./types";

const MAX_CONNECTIONS_BOUND = 100_000;
const MAX_CONNECTION_TYPES = 20;
const MAX_CONNECTION_TYPE_CHARS = 64;
const MAX_CONNECTED_TO_CHARS = 300;
const DEFAULT_READ_BATCH_SIZE = 16;
const CONTROL_CHAR_RE = /[\r\n\0]/;

const DIRECTION_VALUES = ["incoming", "outgoing", "both"] as const;
const COUNT_MODE_VALUES = ["edges", "neighbors"] as const;
const DRAFT_POLICY_VALUES = ["exclude", "include", "only"] as const;

const BOOLEAN_KEYS = [
  "includeContainment",
  "includeConnectionCount",
  "missingDescription",
  "missingSummary",
  "missingImage",
  "missingLabels",
  "incomplete",
] as const;

export const EXTENDED_SEARCH_KEYS = [
  "minConnections",
  "maxConnections",
  "connectionTypes",
  "connectedTo",
  "connectionDirection",
  "countMode",
  "draftPolicy",
  ...BOOLEAN_KEYS,
] as const;

export interface ExtendedSearchFields {
  minConnections?: number;
  maxConnections?: number;
  connectionTypes?: string[];
  connectedTo?: string;
  connectionDirection?: ConnectionDirection;
  includeContainment?: boolean;
  includeConnectionCount?: boolean;
  countMode?: ConnectionCountMode;
  missingDescription?: boolean;
  missingSummary?: boolean;
  missingImage?: boolean;
  missingLabels?: boolean;
  incomplete?: boolean;
  draftPolicy?: DraftPolicy;
}

function parseBoundedInt(
  obj: Record<string, unknown>,
  key: string,
): number | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < 0 ||
    raw > MAX_CONNECTIONS_BOUND
  ) {
    return null;
  }
  return raw === 0 ? 0 : raw;
}

function parseEnumField<T extends string>(
  obj: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : null;
}

function normalizeConnectionTypeItem(item: unknown): string | null {
  if (
    typeof item !== "string" ||
    CONTROL_CHAR_RE.test(item) ||
    item.length > MAX_CONNECTION_TYPE_CHARS
  ) {
    return null;
  }
  const normalized = item.trim().toLowerCase();
  return normalized || null;
}

function parseConnectionTypesField(
  obj: Record<string, unknown>,
): string[] | undefined | null {
  if (!Object.hasOwn(obj, "connectionTypes")) return undefined;
  const raw = obj.connectionTypes;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_CONNECTION_TYPES
  ) {
    return null;
  }
  const unique = new Set<string>();
  for (const item of raw) {
    const normalized = normalizeConnectionTypeItem(item);
    if (!normalized) return null;
    unique.add(normalized);
  }
  return [...unique];
}

function parseConnectedToField(
  obj: Record<string, unknown>,
): string | undefined | null {
  if (!Object.hasOwn(obj, "connectedTo")) return undefined;
  const raw = obj.connectedTo;
  if (
    typeof raw !== "string" ||
    CONTROL_CHAR_RE.test(raw) ||
    raw.length > MAX_CONNECTED_TO_CHARS
  ) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function hasGraphFilter(fields: ExtendedSearchFields): boolean {
  return (
    fields.minConnections !== undefined ||
    fields.maxConnections !== undefined ||
    fields.connectionTypes !== undefined ||
    fields.connectedTo !== undefined
  );
}

function hasMissingFieldFilter(fields: ExtendedSearchFields): boolean {
  return (
    fields.missingDescription !== undefined ||
    fields.missingSummary !== undefined ||
    fields.missingImage !== undefined ||
    fields.missingLabels !== undefined ||
    fields.incomplete !== undefined
  );
}

function hasValidConnectionBounds(fields: ExtendedSearchFields): boolean {
  return (
    fields.minConnections === undefined ||
    fields.maxConnections === undefined ||
    fields.minConnections <= fields.maxConnections
  );
}

function validateExtendedPairing(fields: ExtendedSearchFields): boolean {
  if (!hasValidConnectionBounds(fields)) return false;
  const hasGraph = hasGraphFilter(fields);
  const hasCount = fields.includeConnectionCount === true;
  if (fields.connectionDirection !== undefined && !hasGraph) return false;
  if (fields.countMode !== undefined && !hasGraph && !hasCount) return false;
  if (
    fields.includeContainment !== undefined &&
    !hasGraph &&
    !hasCount &&
    fields.incomplete === undefined
  ) {
    return false;
  }
  return true;
}

/** Parses and validates graph, completeness, and draftPolicy fields. */
export function parseExtendedSearchFields(
  obj: Record<string, unknown>,
): ExtendedSearchFields | null {
  const fields: ExtendedSearchFields = {};
  for (const key of BOOLEAN_KEYS) {
    if (!Object.hasOwn(obj, key)) continue;
    if (typeof obj[key] !== "boolean") return null;
    fields[key] = obj[key] as boolean;
  }
  const nonBool = {
    minConnections: parseBoundedInt(obj, "minConnections"),
    maxConnections: parseBoundedInt(obj, "maxConnections"),
    connectionTypes: parseConnectionTypesField(obj),
    connectedTo: parseConnectedToField(obj),
    connectionDirection: parseEnumField(
      obj,
      "connectionDirection",
      DIRECTION_VALUES,
    ),
    countMode: parseEnumField(obj, "countMode", COUNT_MODE_VALUES),
    draftPolicy: parseEnumField(obj, "draftPolicy", DRAFT_POLICY_VALUES),
  };
  if (Object.values(nonBool).some((v) => v === null)) return null;
  Object.assign(fields, nonBool);
  return validateExtendedPairing(fields) ? fields : null;
}

export function hasExtendedSearchFields(fields: ExtendedSearchFields): boolean {
  return EXTENDED_SEARCH_KEYS.some((key) => fields[key] !== undefined);
}

export function hasExtendedSearchTarget(fields: ExtendedSearchFields): boolean {
  return (
    hasGraphFilter(fields) ||
    hasMissingFieldFilter(fields) ||
    fields.draftPolicy === "only"
  );
}

function isAuditOrGraphQuery(fields: ExtendedSearchFields): boolean {
  return (
    hasGraphFilter(fields) ||
    hasMissingFieldFilter(fields) ||
    fields.includeContainment !== undefined ||
    fields.countMode !== undefined
  );
}

function resolveEffectiveDraftPolicy(
  fields: ExtendedSearchFields,
): DraftPolicy {
  return (
    fields.draftPolicy ?? (isAuditOrGraphQuery(fields) ? "exclude" : "include")
  );
}

export function shouldEmitTotalMatches(fields: ExtendedSearchFields): boolean {
  return isAuditOrGraphQuery(fields) || fields.draftPolicy !== undefined;
}

export function buildExtendedCursorFingerprintPayload(
  req: ExtendedSearchFields & {
    query: string;
    labels?: string[];
    labelMatch: "all" | "any";
    type?: string;
  },
): Record<string, unknown> {
  return {
    q: req.query,
    labels: req.labels ?? null,
    labelMatch: req.labelMatch,
    type: req.type ?? null,
    minConnections: req.minConnections ?? null,
    maxConnections: req.maxConnections ?? null,
    connectionTypes: req.connectionTypes
      ? [...req.connectionTypes].sort()
      : null,
    connectedTo: req.connectedTo ?? null,
    connectionDirection: req.connectionDirection ?? "both",
    includeContainment: req.includeContainment ?? false,
    includeConnectionCount: req.includeConnectionCount ?? false,
    countMode: req.countMode ?? "edges",
    missingDescription: req.missingDescription ?? null,
    missingSummary: req.missingSummary ?? null,
    missingImage: req.missingImage ?? null,
    missingLabels: req.missingLabels ?? null,
    incomplete: req.incomplete ?? null,
    draftPolicy: resolveEffectiveDraftPolicy(req),
  };
}

function matchesCheapMissingFields(
  entry: VaultNoteSummary,
  req: ExtendedSearchFields,
  connectionSummary?: ConnectionSummary,
): boolean {
  if (
    req.missingImage !== undefined &&
    !hasEntityImage(entry) !== req.missingImage
  )
    return false;
  if (
    req.missingLabels !== undefined &&
    isEntityUnlabelled(entry) !== req.missingLabels
  )
    return false;
  if (req.incomplete === false && getConnectionTotal(connectionSummary) === 0)
    return false;
  return true;
}

function matchesMissingFieldPredicates(
  entry: VaultNoteSummary,
  req: ExtendedSearchFields,
  connectionSummary?: ConnectionSummary,
): boolean {
  if (!matchesCheapMissingFields(entry, req, connectionSummary)) return false;
  if (
    req.missingDescription !== undefined &&
    !hasEntityDescription(entry) !== req.missingDescription
  ) {
    return false;
  }
  if (
    req.missingSummary !== undefined &&
    !hasEntitySummary(entry) !== req.missingSummary
  ) {
    return false;
  }
  if (
    req.incomplete !== undefined &&
    evaluateEntityMissingFields(entry, connectionSummary).isIncomplete !==
      req.incomplete
  ) {
    return false;
  }
  return true;
}

function needsTextHydration(
  entry: VaultNoteSummary,
  req: ExtendedSearchFields,
  connectionSummary?: ConnectionSummary,
): boolean {
  if (entry.textLoaded === true) return false;
  if (req.missingSummary !== undefined) return true;
  const checksDescription =
    req.missingDescription !== undefined ||
    (req.incomplete !== undefined && getConnectionTotal(connectionSummary) > 0);
  return checksDescription && !hasEntityDescription(entry);
}

function toEvaluationEntry(
  entry: VaultNoteSummary,
  hydratedNote: SharedNote | undefined,
): VaultNoteSummary {
  if (hydratedNote) {
    return {
      ...entry,
      content: hydratedNote.content,
      lore: hydratedNote.lore,
      contentPreview: undefined,
      textLoaded: true,
    };
  }
  return entry.textLoaded === true
    ? { ...entry, contentPreview: undefined }
    : entry;
}

function partitionCandidatesForHydration(
  candidates: readonly VaultNoteSummary[],
  req: ExtendedSearchFields,
  connectionIndex: VaultConnectionIndex | undefined,
): {
  matchedEntries: Set<VaultNoteSummary>;
  toHydrate: VaultNoteSummary[];
} {
  const matchedEntries = new Set<VaultNoteSummary>();
  const toHydrate: VaultNoteSummary[] = [];
  for (const entry of candidates) {
    const connSummary = connectionIndex?.counts[entry.id];
    if (needsTextHydration(entry, req, connSummary)) {
      toHydrate.push(entry);
    } else if (
      matchesMissingFieldPredicates(
        toEvaluationEntry(entry, undefined),
        req,
        connSummary,
      )
    ) {
      matchedEntries.add(entry);
    }
  }
  return { matchedEntries, toHydrate };
}

function retainMatchedChunkNotes(
  chunk: readonly VaultNoteSummary[],
  notes: readonly (SharedNote | null)[],
  req: ExtendedSearchFields,
  connectionIndex: VaultConnectionIndex | undefined,
  matchedEntries: Set<VaultNoteSummary>,
  hydratedNotes: Map<string, SharedNote>,
): void {
  for (let j = 0; j < chunk.length; j++) {
    const entry = chunk[j];
    const note = notes[j];
    if (
      note &&
      matchesMissingFieldPredicates(
        toEvaluationEntry(entry, note),
        req,
        connectionIndex?.counts[entry.id],
      )
    ) {
      matchedEntries.add(entry);
      hydratedNotes.set(entry.id, note);
    }
  }
}

async function hydrateCandidates(
  candidates: readonly VaultNoteSummary[],
  req: ExtendedSearchFields,
  connectionIndex: VaultConnectionIndex | undefined,
  ops: {
    isCurrent: () => boolean;
    readNote: (id: string) => Promise<SharedNote | null>;
    batchSize?: number;
  },
): Promise<{
  matched: VaultNoteSummary[];
  hydratedNotes: Map<string, SharedNote>;
} | null> {
  const { matchedEntries, toHydrate } = partitionCandidatesForHydration(
    candidates,
    req,
    connectionIndex,
  );
  const hydratedNotes = new Map<string, SharedNote>();
  const batchSize = ops.batchSize ?? DEFAULT_READ_BATCH_SIZE;
  for (let i = 0; i < toHydrate.length; i += batchSize) {
    if (!ops.isCurrent()) return null;
    const chunk = toHydrate.slice(i, i + batchSize);
    const notes = await Promise.all(
      chunk.map((entry) => ops.readNote(entry.id)),
    );
    if (!ops.isCurrent()) return null;
    retainMatchedChunkNotes(
      chunk,
      notes,
      req,
      connectionIndex,
      matchedEntries,
      hydratedNotes,
    );
  }
  return {
    matched: candidates.filter((entry) => matchedEntries.has(entry)),
    hydratedNotes,
  };
}

export function getConnectionCountForSummary(
  entryId: string,
  req: ExtendedSearchFields,
  connectionIndex?: VaultConnectionIndex,
): ConnectionSummary | undefined {
  if (req.includeConnectionCount !== true || !connectionIndex) return undefined;
  return connectionIndex.entityIds.has(entryId)
    ? connectionIndex.counts[entryId]
    : undefined;
}

export async function filterSearchSummariesWithGraph(
  summaries: readonly VaultNoteSummary[],
  req: ExtendedSearchFields,
  ops: {
    isCurrent: () => boolean;
    readNote: (id: string) => Promise<SharedNote | null>;
    matchesMetadata?: (entry: VaultNoteSummary) => boolean;
    batchSize?: number;
  },
  options?: {
    visibility?: VisibilitySettings;
    includeHiddenConnections?: boolean;
  },
): Promise<{
  matched: VaultNoteSummary[];
  connectionIndex?: VaultConnectionIndex;
  hydratedNotes: Map<string, SharedNote>;
} | null> {
  const draftPolicy = resolveEffectiveDraftPolicy(req);
  const needsIndex =
    hasGraphFilter(req) ||
    req.incomplete !== undefined ||
    req.includeConnectionCount === true;
  const connectionIndex = needsIndex
    ? buildVaultConnectionIndex(summaries, {
        draftPolicy,
        includeContainment: req.includeContainment ?? false,
        includeHiddenConnections: options?.includeHiddenConnections ?? true,
        ignoreDanglingTargets: true,
        ignoreSelfLoops: false,
        countMode: req.countMode ?? "edges",
        visibility: options?.visibility,
      })
    : undefined;
  const projected = projectAuditableEntities(summaries, {
    draftPolicy,
    visibility: options?.visibility,
  });
  const preFiltered = projected.filter((entry) => {
    if (ops.matchesMetadata && !ops.matchesMetadata(entry)) return false;
    if (
      hasGraphFilter(req) &&
      !matchesConnectionPredicate(entry.id, connectionIndex!, req)
    ) {
      return false;
    }
    return matchesCheapMissingFields(
      entry,
      req,
      connectionIndex?.counts[entry.id],
    );
  });

  const hydrated = await hydrateCandidates(
    preFiltered,
    req,
    connectionIndex,
    ops,
  );
  if (!hydrated) return null;

  return {
    matched: hydrated.matched,
    connectionIndex,
    hydratedNotes: hydrated.hydratedNotes,
  };
}
