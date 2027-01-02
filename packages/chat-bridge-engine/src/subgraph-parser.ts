import {
  SCOPED_CURSOR_PREFIX,
  type ConnectionDirection,
  type DraftPolicy,
} from "schema";
import {
  parseBooleanValue,
  parseBoundedIntValue,
  parseDiagnosticsJsonObject,
  parseEnumValue,
} from "./diagnostics-shared";

export const DEFAULT_SUBGRAPH_DIRECTION: ConnectionDirection = "both";
export const DEFAULT_SUBGRAPH_MAX_DEPTH = 1;
export const DEFAULT_SUBGRAPH_DRAFT_POLICY: DraftPolicy = "exclude";
export const DEFAULT_SUBGRAPH_MAX_NODES = 25;
export const DEFAULT_SUBGRAPH_MAX_EDGES = 100;
export const DEFAULT_SUBGRAPH_MAX_BYTES = 32_000;

export const MAX_SUBGRAPH_ROOTS = 20;
export const MAX_SUBGRAPH_ROOT_CHARS = 300;
export const MAX_SUBGRAPH_CONNECTION_TYPES = 20;
export const MAX_SUBGRAPH_CONNECTION_TYPE_CHARS = 64;
export const MAX_SUBGRAPH_DEPTH = 5;
export const MAX_SUBGRAPH_NODES = 100;
export const MAX_SUBGRAPH_EDGES = 500;
export const MIN_SUBGRAPH_BYTES = 1024;
export const MAX_SUBGRAPH_BYTES = 62_000;

const CONTROL_CHAR_RE = /[\r\n\0]/;
const CURSOR_RE = /^(?:0|[1-9]\d{0,5}|v2:[A-Za-z0-9_-]+)$/;
const MAX_CURSOR_LEN = 512;

const DIRECTION_VALUES = ["outgoing", "incoming", "both"] as const;
const DRAFT_POLICY_VALUES = ["exclude", "include", "only"] as const;

const ALLOWED_SUBGRAPH_KEYS = new Set<string>([
  "roots",
  "direction",
  "connectionTypes",
  "includeContainment",
  "includeRelationships",
  "maxDepth",
  "draftPolicy",
  "maxNodes",
  "maxEdges",
  "maxBytes",
  "includeText",
  "includeLore",
  "includeRevision",
  "cursor",
]);

export interface GetSubgraphRequest {
  roots: string[];
  direction: ConnectionDirection;
  connectionTypes?: string[];
  includeContainment: boolean;
  includeRelationships: boolean;
  maxDepth: number;
  draftPolicy: DraftPolicy;
  maxNodes: number;
  maxEdges: number;
  maxBytes: number;
  includeText: boolean;
  includeLore: boolean;
  includeRevision: boolean;
  offset: number;
  rawCursor?: string;
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function parseRootsField(obj: Record<string, unknown>): string[] | null {
  if (!Object.hasOwn(obj, "roots")) return null;
  const raw = obj.roots;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_SUBGRAPH_ROOTS
  ) {
    return null;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (
      typeof item !== "string" ||
      CONTROL_CHAR_RE.test(item) ||
      item.length > MAX_SUBGRAPH_ROOT_CHARS
    ) {
      return null;
    }
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) return null;
    seen.add(trimmed);
    out.push(trimmed);
  }
  out.sort(compareCodeUnits);
  return out;
}

function parseConnectionTypesField(
  obj: Record<string, unknown>,
): string[] | undefined | null {
  if (!Object.hasOwn(obj, "connectionTypes")) return undefined;
  const raw = obj.connectionTypes;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_SUBGRAPH_CONNECTION_TYPES
  ) {
    return null;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (
      typeof item !== "string" ||
      CONTROL_CHAR_RE.test(item) ||
      item.length > MAX_SUBGRAPH_CONNECTION_TYPE_CHARS
    ) {
      return null;
    }
    const normalized = item.trim().toLowerCase();
    if (!normalized) return null;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  out.sort(compareCodeUnits);
  return out;
}

function parseCursorField(
  obj: Record<string, unknown>,
): { offset: number; rawCursor?: string } | null {
  if (!Object.hasOwn(obj, "cursor")) return { offset: 0 };
  const raw = obj.cursor;
  if (
    typeof raw !== "string" ||
    raw.length > MAX_CURSOR_LEN ||
    !CURSOR_RE.test(raw)
  ) {
    return null;
  }
  if (raw.startsWith(SCOPED_CURSOR_PREFIX)) {
    return { offset: 0, rawCursor: raw };
  }
  return { offset: Number(raw), rawCursor: raw };
}

/**
 * Strictly parses a `get_subgraph` JSON command payload. Returns `null` on any
 * unknown key, missing/invalid field, range violation, or pairing conflict
 * (`includeContainment: false` and `includeRelationships: false`).
 */
export function parseGetSubgraphArgs(
  rawValue: string,
): GetSubgraphRequest | null {
  if (!rawValue.trim()) return null;
  const obj = parseDiagnosticsJsonObject(rawValue);
  if (!obj) return null;
  if (Object.keys(obj).some((key) => !ALLOWED_SUBGRAPH_KEYS.has(key))) {
    return null;
  }

  const roots = parseRootsField(obj);
  const direction = parseEnumValue(obj, "direction", DIRECTION_VALUES);
  const connectionTypes = parseConnectionTypesField(obj);
  const includeContainment = parseBooleanValue(obj, "includeContainment");
  const includeRelationships = parseBooleanValue(obj, "includeRelationships");
  const maxDepth = parseBoundedIntValue(obj, "maxDepth", 0, MAX_SUBGRAPH_DEPTH);
  const draftPolicy = parseEnumValue(obj, "draftPolicy", DRAFT_POLICY_VALUES);
  const maxNodes = parseBoundedIntValue(obj, "maxNodes", 1, MAX_SUBGRAPH_NODES);
  const maxEdges = parseBoundedIntValue(obj, "maxEdges", 0, MAX_SUBGRAPH_EDGES);
  const maxBytes = parseBoundedIntValue(
    obj,
    "maxBytes",
    MIN_SUBGRAPH_BYTES,
    MAX_SUBGRAPH_BYTES,
  );
  const includeText = parseBooleanValue(obj, "includeText");
  const includeLore = parseBooleanValue(obj, "includeLore");
  const includeRevision = parseBooleanValue(obj, "includeRevision");
  const cursor = parseCursorField(obj);

  if (
    roots === null ||
    direction === null ||
    connectionTypes === null ||
    includeContainment === null ||
    includeRelationships === null ||
    maxDepth === null ||
    draftPolicy === null ||
    maxNodes === null ||
    maxEdges === null ||
    maxBytes === null ||
    includeText === null ||
    includeLore === null ||
    includeRevision === null ||
    cursor === null
  ) {
    return null;
  }

  const resolvedContainment = includeContainment ?? true;
  const resolvedRelationships = includeRelationships ?? true;
  if (!resolvedContainment && !resolvedRelationships) {
    return null;
  }

  return {
    roots,
    direction: direction ?? DEFAULT_SUBGRAPH_DIRECTION,
    ...(connectionTypes !== undefined ? { connectionTypes } : {}),
    includeContainment: resolvedContainment,
    includeRelationships: resolvedRelationships,
    maxDepth: maxDepth ?? DEFAULT_SUBGRAPH_MAX_DEPTH,
    draftPolicy: draftPolicy ?? DEFAULT_SUBGRAPH_DRAFT_POLICY,
    maxNodes: maxNodes ?? DEFAULT_SUBGRAPH_MAX_NODES,
    maxEdges: maxEdges ?? DEFAULT_SUBGRAPH_MAX_EDGES,
    maxBytes: maxBytes ?? DEFAULT_SUBGRAPH_MAX_BYTES,
    includeText: includeText ?? false,
    includeLore: includeLore ?? false,
    includeRevision: includeRevision ?? true,
    offset: cursor.offset,
    ...(cursor.rawCursor !== undefined ? { rawCursor: cursor.rawCursor } : {}),
  };
}

/** Canonical, order-independent payload for `v2:` cursor fingerprinting. */
export function buildSubgraphFingerprintPayload(req: GetSubgraphRequest) {
  return {
    tool: "get_subgraph",
    roots: req.roots,
    direction: req.direction,
    connectionTypes: req.connectionTypes ?? null,
    includeContainment: req.includeContainment,
    includeRelationships: req.includeRelationships,
    maxDepth: req.maxDepth,
    draftPolicy: req.draftPolicy,
    maxNodes: req.maxNodes,
    maxEdges: req.maxEdges,
    maxBytes: req.maxBytes,
    includeText: req.includeText,
    includeLore: req.includeLore,
    includeRevision: req.includeRevision,
  };
}
