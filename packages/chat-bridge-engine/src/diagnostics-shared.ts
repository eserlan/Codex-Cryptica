import {
  computeCursorFingerprint,
  decodeScopedCursor,
  encodeScopedCursor,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  SCOPED_CURSOR_PREFIX,
  VaultGraphAnalysisLimitError,
  type ConnectionCountMode,
  type DraftPolicy,
  type RequestEnvelope,
  type ScopedCursorTool,
  type VisibilitySettings,
} from "schema";
import {
  buildStructuredErrorReply,
  type SafeClientDiagnostics,
  type StructuredErrorCode,
} from "./capabilities";
import type {
  NoteSource,
  ReadNoteOptions,
  SharedNote,
  ShareGrant,
  VaultNoteSummary,
} from "./types";

const CONTROL_CHAR_RE = /[\r\n\0]/;
const DIAGNOSTICS_CURSOR_RE = /^(?:0|[1-9]\d{0,5}|v2:[A-Za-z0-9_-]+)$/;
const MAX_CURSOR_LEN = 512;

const DRAFT_POLICY_VALUES = ["exclude", "include", "only"] as const;
const COUNT_MODE_VALUES = ["edges", "neighbors"] as const;

export interface DiagnosticCommandOps {
  grant: ShareGrant;
  source: NoteSource;
  now: () => number;
  envelope?: RequestEnvelope;
  isCurrent: () => boolean | Promise<boolean>;
  readNote: (
    id: string,
    options?: ReadNoteOptions,
  ) => Promise<SharedNote | null>;
  visibility?: VisibilitySettings;
  includeHiddenConnections?: boolean;
  maxReplyChars?: number;
  structuredErrors?: boolean;
  diagnostics?: SafeClientDiagnostics;
}

export function diagnosticErrorReply(
  ops: Pick<DiagnosticCommandOps, "structuredErrors" | "diagnostics">,
  errorCode: StructuredErrorCode,
  reason: string,
): string | null {
  if (!ops.structuredErrors) return null;
  return buildStructuredErrorReply(errorCode, {
    diagnostics: ops.diagnostics,
    reason,
  });
}

export interface DiagnosticPageScope {
  vaultId: string;
  fp: string;
  includeVaultId: boolean;
}

export interface CommonDiagnosticArgs {
  draftPolicy: DraftPolicy;
  includeContainment: boolean;
  countMode: ConnectionCountMode;
  offset: number;
  rawCursor?: string;
}

export function parseDiagnosticsJsonObject(
  value: string,
): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed) return {};
  try {
    const raw: unknown = JSON.parse(trimmed);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const proto = Object.getPrototypeOf(raw);
    return proto === Object.prototype || proto === null
      ? (raw as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function parseEnumValue<T extends string>(
  obj: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  if (typeof raw !== "string") return null;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : null;
}

export function parseBooleanValue(
  obj: Record<string, unknown>,
  key: string,
): boolean | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  return typeof raw === "boolean" ? raw : null;
}

export function parseBoundedIntValue(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < min ||
    raw > max
  ) {
    return null;
  }
  return raw === 0 ? 0 : raw;
}

export function parseUniqueEnumArray<T extends string>(
  obj: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  maxLen: number,
): T[] | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > maxLen) {
    return null;
  }
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    if (
      typeof item !== "string" ||
      !(allowed as readonly string[]).includes(item) ||
      seen.has(item)
    ) {
      return null;
    }
    seen.add(item);
    out.push(item as T);
  }
  return out;
}

export function parseCleanTrimmedString(
  obj: Record<string, unknown>,
  key: string,
  maxLen: number,
): string | undefined | null {
  if (!Object.hasOwn(obj, key)) return undefined;
  const raw = obj[key];
  if (
    typeof raw !== "string" ||
    CONTROL_CHAR_RE.test(raw) ||
    raw.length > maxLen
  ) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseDiagnosticsCursorField(
  obj: Record<string, unknown>,
): { offset: number; rawCursor?: string } | null {
  if (!Object.hasOwn(obj, "cursor")) return { offset: 0 };
  const raw = obj.cursor;
  if (
    typeof raw !== "string" ||
    raw.length > MAX_CURSOR_LEN ||
    !DIAGNOSTICS_CURSOR_RE.test(raw)
  ) {
    return null;
  }
  if (raw.startsWith(SCOPED_CURSOR_PREFIX)) {
    return { offset: 0, rawCursor: raw };
  }
  return { offset: Number(raw), rawCursor: raw };
}

export function parseCommonDiagnosticArgs(
  obj: Record<string, unknown>,
): CommonDiagnosticArgs | null {
  const draftPolicy = parseEnumValue(obj, "draftPolicy", DRAFT_POLICY_VALUES);
  const includeContainment = parseBooleanValue(obj, "includeContainment");
  const countMode = parseEnumValue(obj, "countMode", COUNT_MODE_VALUES);
  const cursor = parseDiagnosticsCursorField(obj);
  if (
    draftPolicy === null ||
    includeContainment === null ||
    countMode === null ||
    cursor === null
  ) {
    return null;
  }
  return {
    draftPolicy: draftPolicy ?? "exclude",
    includeContainment: includeContainment ?? false,
    countMode: countMode ?? "edges",
    offset: cursor.offset,
    ...(cursor.rawCursor !== undefined ? { rawCursor: cursor.rawCursor } : {}),
  };
}

function invalidDiagnosticCursorReply(vaultId: string): string {
  return JSON.stringify({
    status: "invalid",
    errorCode: "invalid_cursor",
    vaultId,
    message:
      "The pagination cursor is invalid or does not belong to this vault or query.",
  });
}

function vaultTooLargeReply(
  err: VaultGraphAnalysisLimitError,
  vaultId?: string,
): string {
  return JSON.stringify({
    ...(vaultId ? { vaultId } : {}),
    status: "unavailable",
    errorCode: err.errorCode,
    resource: err.resource,
    actual: err.actual,
    limit: err.limit,
    message: err.message,
  });
}

function handleVaultLimitError(
  err: unknown,
  scope: DiagnosticPageScope | undefined,
): { ok: false; reply: string } {
  if (err instanceof VaultGraphAnalysisLimitError) {
    const vaultId = scope?.includeVaultId ? scope.vaultId : undefined;
    return { ok: false, reply: vaultTooLargeReply(err, vaultId) };
  }
  throw err;
}

export function runWithVaultLimitGuard<T>(
  fn: () => T,
  scope: DiagnosticPageScope | undefined,
): { ok: true; value: T } | { ok: false; reply: string } {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    return handleVaultLimitError(err, scope);
  }
}

export async function listBoundedVaultNotes(
  ops: DiagnosticCommandOps,
  scope: DiagnosticPageScope | undefined,
): Promise<
  { ok: true; value: VaultNoteSummary[] } | { ok: false; reply: string | null }
> {
  const listNotes = ops.source.listNotes;
  if (!listNotes) return { ok: false, reply: null };
  let listed:
    | { ok: true; value: VaultNoteSummary[] }
    | { ok: false; reply: string };
  try {
    listed = {
      ok: true,
      value: await listNotes.call(ops.source, {
        maxExamined: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
        includeBodies: false,
      }),
    };
  } catch (err) {
    listed = handleVaultLimitError(err, scope);
  }
  if (!(await ops.isCurrent())) return { ok: false, reply: null };
  return listed;
}

export async function resolveDiagnosticsCursor(
  rawCursor: string | undefined,
  offset: number,
  tool: ScopedCursorTool,
  buildFpPayload: () => unknown,
  grant: ShareGrant,
  envelope?: RequestEnvelope,
): Promise<
  | { ok: true; offset: number; scope?: DiagnosticPageScope }
  | { ok: false; reply: string | null }
> {
  const isMultiVault = envelope?.contractVersion === 2;
  if (!isMultiVault && rawCursor === undefined) {
    return { ok: true, offset };
  }
  if (
    !isMultiVault &&
    rawCursor !== undefined &&
    !rawCursor.startsWith(SCOPED_CURSOR_PREFIX)
  ) {
    return { ok: true, offset };
  }
  const vaultId = envelope?.vaultId ?? grant.vaultId;
  if (!vaultId) return { ok: false, reply: null };
  const fp = await computeCursorFingerprint(JSON.stringify(buildFpPayload()));
  if (rawCursor === undefined) {
    return {
      ok: true,
      offset: 0,
      scope: { vaultId, fp, includeVaultId: isMultiVault },
    };
  }
  const decoded = decodeScopedCursor(rawCursor, vaultId, tool, fp);
  if (!decoded.ok) {
    return {
      ok: false,
      reply: isMultiVault ? invalidDiagnosticCursorReply(vaultId) : null,
    };
  }
  return {
    ok: true,
    offset: decoded.offset,
    scope: { vaultId, fp, includeVaultId: isMultiVault },
  };
}

export function encodeDiagnosticCursor(
  tool: ScopedCursorTool,
  nextOffset: number,
  scope?: DiagnosticPageScope,
): string {
  return scope
    ? encodeScopedCursor({
        v: 2,
        vaultId: scope.vaultId,
        tool,
        offset: nextOffset,
        fp: scope.fp,
      })
    : String(nextOffset);
}

export function doubleJsonLength(value: unknown): number {
  return JSON.stringify(JSON.stringify(value)).length;
}
