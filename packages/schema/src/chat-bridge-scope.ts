import {
  MAX_VAULT_ID_LENGTH,
  VAULT_GRANT_SCOPES,
  type VaultGrantScope,
} from "./chat-bridge-grants";

export const MCP_CONTRACT_VERSION = 2 as const;
export const SCOPED_REVISION_PREFIX = "v2:" as const;
export const SCOPED_CURSOR_PREFIX = "v2:" as const;
export const MAX_CURSOR_OFFSET = 999_999;

export type VaultScopeErrorCode =
  | "expected_vault_required"
  | "vault_mismatch"
  | "grant_revoked"
  | "grant_expired"
  | "insufficient_scope"
  | "invalid_cursor"
  | "stale_revision"
  | "scope_mismatch"
  | "no_active_vault"
  | "vault_unavailable";

/** Immutable identity bound to one MCP request from admission through delivery. */
export interface RequestEnvelope {
  readonly contractVersion: 1 | 2;
  readonly requestId: string;
  readonly connectionId: string;
  readonly clientId: string;
  readonly grantId: string;
  readonly vaultId: string;
  readonly scope: VaultGrantScope;
  readonly expectedVaultId?: string;
  readonly grantVersion: number;
  readonly admittedAt: number;
  readonly expiresAt: number;
}

export type ScopedCursorTool =
  | "search_entities"
  | "list_labels"
  | "list_entity_images"
  | "audit_vault"
  | "analyze_graph"
  | "get_entity_field"
  | "get_subgraph";

/** Opaque base64url cursor bound to vaultId + tool + filter fingerprint (never raw numeric in v2). */
export interface ScopedCursorPayload {
  readonly v: 2;
  readonly vaultId: string;
  readonly tool: ScopedCursorTool;
  readonly offset: number;
  readonly fp: string;
}

export type ScopedCursor = ScopedCursorPayload;

export const V1_REVISION_RE = /^[a-fA-F0-9]{64}$/;
export const SCOPED_REVISION_RE = /^v2:([a-fA-F0-9]{16}):([a-fA-F0-9]{64})$/;
const HEX_16_RE = /^[a-f0-9]{16}$/;
const SCOPED_CURSOR_TOOLS = new Set<string>([
  "search_entities",
  "list_labels",
  "list_entity_images",
  "audit_vault",
  "analyze_graph",
  "get_entity_field",
  "get_subgraph",
]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isCleanId(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= maxLength &&
    value.trim() === value &&
    !hasControlChars(value)
  );
}

/** Validates an explicit `expectedVaultId` assertion supplied by an MCP client. */
export function parseExpectedVaultId(value: unknown): string | null {
  return isCleanId(value, MAX_VAULT_ID_LENGTH) ? value : null;
}

const ENVELOPE_KEYS = new Set([
  "contractVersion",
  "requestId",
  "connectionId",
  "clientId",
  "grantId",
  "vaultId",
  "scope",
  "expectedVaultId",
  "grantVersion",
  "admittedAt",
  "expiresAt",
]);

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isValidEnvelopeIds(raw: Record<string, unknown>): boolean {
  return (
    isCleanId(raw.requestId, 300) &&
    isCleanId(raw.connectionId, 256) &&
    isCleanId(raw.clientId, 256) &&
    isCleanId(raw.grantId, MAX_VAULT_ID_LENGTH) &&
    isCleanId(raw.vaultId, MAX_VAULT_ID_LENGTH)
  );
}

function isValidEnvelopeMeta(raw: Record<string, unknown>): boolean {
  const { contractVersion, scope, grantVersion, admittedAt, expiresAt } = raw;
  return (
    (contractVersion === 1 || contractVersion === 2) &&
    typeof scope === "string" &&
    (VAULT_GRANT_SCOPES as readonly string[]).includes(scope) &&
    isNonNegativeSafeInt(grantVersion) &&
    isNonNegativeFinite(admittedAt) &&
    isNonNegativeFinite(expiresAt)
  );
}

/** Strictly validates a serialized `RequestEnvelope` crossing process/worker boundaries. */
export function parseRequestEnvelope(raw: unknown): RequestEnvelope | null {
  if (!isPlainObject(raw)) return null;
  if (Object.keys(raw).some((key) => !ENVELOPE_KEYS.has(key))) return null;
  if (!isValidEnvelopeIds(raw) || !isValidEnvelopeMeta(raw)) return null;
  const { expectedVaultId } = raw;
  if (
    expectedVaultId !== undefined &&
    parseExpectedVaultId(expectedVaultId) === null
  ) {
    return null;
  }
  return {
    contractVersion: raw.contractVersion as 1 | 2,
    requestId: raw.requestId as string,
    connectionId: raw.connectionId as string,
    clientId: raw.clientId as string,
    grantId: raw.grantId as string,
    vaultId: raw.vaultId as string,
    scope: raw.scope as VaultGrantScope,
    ...(expectedVaultId !== undefined
      ? { expectedVaultId: expectedVaultId as string }
      : {}),
    grantVersion: raw.grantVersion as number,
    admittedAt: raw.admittedAt as number,
    expiresAt: raw.expiresAt as number,
  };
}

async function sha256Prefix16(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.subarray(0, 8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** First 16 hex chars of SHA-256("cc-vault:" + vaultId) for scoped revision tags. */
export function computeVaultTag(vaultId: string): Promise<string> {
  return sha256Prefix16(`cc-vault:${vaultId}`);
}

/** First 16 hex chars of SHA-256("cc-cursor:" + input) for scoped pagination cursors. */
export function computeCursorFingerprint(input: string): Promise<string> {
  return sha256Prefix16(`cc-cursor:${input}`);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  if (mod === 1) return null;
  const base64 = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Encodes a vault- and query-bound pagination cursor (`v2:<base64url>`). */
export function encodeScopedCursor(payload: ScopedCursorPayload): string {
  return `${SCOPED_CURSOR_PREFIX}${toBase64Url(
    JSON.stringify({
      v: 2,
      vaultId: payload.vaultId,
      tool: payload.tool,
      offset: payload.offset,
      fp: payload.fp,
    }),
  )}`;
}

const CURSOR_KEYS = new Set(["v", "vaultId", "tool", "offset", "fp"]);

const INVALID_CURSOR = {
  ok: false as const,
  errorCode: "invalid_cursor" as const,
};

function parseCursorJson(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || !raw.startsWith(SCOPED_CURSOR_PREFIX)) {
    return null;
  }
  const decoded = fromBase64Url(raw.slice(SCOPED_CURSOR_PREFIX.length));
  if (!decoded) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  const keys = Object.keys(parsed);
  if (
    keys.length !== CURSOR_KEYS.size ||
    keys.some((key) => !CURSOR_KEYS.has(key))
  ) {
    return null;
  }
  return parsed;
}

function isValidCursorOffset(offset: unknown): offset is number {
  return (
    typeof offset === "number" &&
    Number.isInteger(offset) &&
    offset >= 0 &&
    offset <= MAX_CURSOR_OFFSET
  );
}

function isValidCursorPayload(
  parsed: Record<string, unknown>,
  expectedVaultId: string,
  expectedTool: ScopedCursorTool,
  expectedFp: string,
): boolean {
  const { v, vaultId, tool, fp } = parsed;
  return (
    v === 2 &&
    vaultId === expectedVaultId &&
    typeof tool === "string" &&
    SCOPED_CURSOR_TOOLS.has(tool) &&
    tool === expectedTool &&
    typeof fp === "string" &&
    HEX_16_RE.test(fp) &&
    fp === expectedFp
  );
}

/**
 * Decodes and verifies a `v2:` cursor against expected vaultId, tool, and filter
 * fingerprint. Rejects legacy numeric cursors, tampered payloads, and cross-vault reuse.
 */
export function decodeScopedCursor(
  raw: unknown,
  expectedVaultId: string,
  expectedTool: ScopedCursorTool,
  expectedFp: string,
): { ok: true; offset: number } | { ok: false; errorCode: "invalid_cursor" } {
  const parsed = parseCursorJson(raw);
  if (!parsed) return INVALID_CURSOR;
  if (
    !isValidCursorPayload(parsed, expectedVaultId, expectedTool, expectedFp) ||
    !isValidCursorOffset(parsed.offset)
  ) {
    return INVALID_CURSOR;
  }
  return { ok: true, offset: parsed.offset };
}

export function isScopedRevisionFormat(value: unknown): value is string {
  return typeof value === "string" && SCOPED_REVISION_RE.test(value);
}

export function isV1RevisionFormat(value: unknown): value is string {
  return typeof value === "string" && V1_REVISION_RE.test(value);
}
