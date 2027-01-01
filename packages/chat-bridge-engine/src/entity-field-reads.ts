import { SCOPED_CURSOR_PREFIX } from "schema";
import {
  isValidBridgeKey,
  makeEntityFieldReadRevision,
  makeEntityRevision,
  revisionOf,
} from "./edits";
import { fieldReadCodeFor } from "./entity-revision";
import { verifyScopedRevision } from "./scope";
import { MAX_REPLY_CHARS, type SharedNote } from "./types";

const DEFAULT_FIELD_READ_LIMIT = 24_000;
const MAX_FIELD_READ_LIMIT = 32_000;
export const ENTITY_FIELD_REPLY_BUDGET_CHARS = MAX_REPLY_CHARS - 200;

const MAX_CURSOR_LENGTH = 512;
const HEX_16_RE = /^[a-f0-9]{16}$/;
const HEX_32_RE = /^[a-f0-9]{32}$/;
const PLACEHOLDER_CURSOR_MAC = "0".repeat(32);
const ALLOWED_ARGS = new Set([
  "id",
  "field",
  "offset",
  "cursor",
  "limit",
  "expectedRevision",
]);
const CURSOR_KEYS = new Set(["v", "vaultId", "tool", "offset", "fp", "rev"]);

export type EditableBodyField = "content" | "gmOnlyLore";
export type FieldReadMode = "from0" | "partial";

export interface GetEntityFieldArgs {
  id: string;
  field: EditableBodyField;
  offset?: number;
  cursor?: string;
  limit: number;
  expectedRevision?: string;
}

interface EntityFieldCursorPayload {
  readonly v: 2;
  readonly vaultId: string;
  readonly tool: "get_entity_field";
  readonly offset: number;
  readonly fp: string;
  readonly rev: string;
}

interface GetEntityFieldResponse {
  id: string;
  field: EditableBodyField;
  chunk: string;
  offset: number;
  nextOffset: number;
  totalLength: number;
  hasMore: boolean;
  complete: boolean;
  nextCursor?: string;
  revision: string;
  hiddenFromPlayers?: true;
  vaultId?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_FIELD_READ_LIMIT
  );
}

function isValidOffset(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isValidCursorArg(cursor: unknown): cursor is string {
  return (
    typeof cursor === "string" &&
    cursor.length >= SCOPED_CURSOR_PREFIX.length + 1 &&
    cursor.length <= MAX_CURSOR_LENGTH &&
    cursor.startsWith(SCOPED_CURSOR_PREFIX)
  );
}

function parseJsonObject(rawValue: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(rawValue);
    return isPlainObject(raw) ? raw : null;
  } catch {
    return null;
  }
}

function parsePaginationArgs(
  raw: Record<string, unknown>,
): { offset?: number; cursor?: string } | null {
  const { offset, cursor } = raw;
  const hasOffset = offset !== undefined;
  const hasCursor = cursor !== undefined;
  if (hasOffset && hasCursor) return null;
  if (hasOffset) return isValidOffset(offset) ? { offset } : null;
  if (hasCursor) return isValidCursorArg(cursor) ? { cursor } : null;
  return {};
}

/** Strictly parses and validates JSON arguments for `get_entity_field`. */
export function parseGetEntityFieldArgs(
  rawValue: string,
): GetEntityFieldArgs | null {
  const raw = parseJsonObject(rawValue);
  if (!raw || Object.keys(raw).some((k) => !ALLOWED_ARGS.has(k))) return null;

  const { id, field, limit, expectedRevision } = raw;
  if (!isValidBridgeKey(id)) return null;
  if (field !== "content" && field !== "gmOnlyLore") return null;

  const page = parsePaginationArgs(raw);
  if (!page) return null;

  const resolvedLimit = limit === undefined ? DEFAULT_FIELD_READ_LIMIT : limit;
  if (!isValidLimit(resolvedLimit)) return null;
  if (expectedRevision !== undefined && !isValidBridgeKey(expectedRevision)) {
    return null;
  }

  return {
    id,
    field,
    ...page,
    limit: resolvedLimit,
    ...(expectedRevision !== undefined ? { expectedRevision } : {}),
  };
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

let cursorMacKeyPromise: Promise<CryptoKey> | null = null;

function getCursorMacKey(): Promise<CryptoKey> {
  if (!cursorMacKeyPromise) {
    cursorMacKeyPromise = crypto.subtle.generateKey(
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }
  return cursorMacKeyPromise;
}

async function computeFieldCursorMac(
  vaultId: string,
  id: string,
  field: EditableBodyField,
  mode: FieldReadMode,
  offset: number,
  rev: string,
): Promise<string> {
  const key = await getCursorMacKey();
  const data = new TextEncoder().encode(
    `get_entity_field:${JSON.stringify([vaultId, id, field, mode, offset, rev])}`,
  );
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return Array.from(new Uint8Array(sig).slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Encodes a revision-pinned `v2:` pagination cursor for `get_entity_field`. */
function encodeEntityFieldCursor(payload: EntityFieldCursorPayload): string {
  return `${SCOPED_CURSOR_PREFIX}${toBase64Url(
    JSON.stringify({
      v: 2,
      vaultId: payload.vaultId,
      tool: payload.tool,
      offset: payload.offset,
      fp: payload.fp,
      rev: payload.rev,
    }),
  )}`;
}

/**
 * Decodes and verifies a `get_entity_field` cursor against vaultId, entity id,
 * field, and live full-note SHA-256. Distinguishes `invalid_cursor` from
 * `stale_revision`.
 */
export async function decodeEntityFieldCursor(options: {
  raw: string;
  vaultId: string;
  id: string;
  field: EditableBodyField;
  liveSha256: string;
}): Promise<
  | { ok: true; offset: number; mode: FieldReadMode }
  | { ok: false; errorCode: "invalid_cursor" | "stale_revision" }
> {
  const { raw, vaultId, id, field, liveSha256 } = options;
  if (!raw.startsWith(SCOPED_CURSOR_PREFIX)) {
    return { ok: false, errorCode: "invalid_cursor" };
  }
  const decoded = fromBase64Url(raw.slice(SCOPED_CURSOR_PREFIX.length));
  if (!decoded) return { ok: false, errorCode: "invalid_cursor" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return { ok: false, errorCode: "invalid_cursor" };
  }
  if (!isPlainObject(parsed)) return { ok: false, errorCode: "invalid_cursor" };
  const keys = Object.keys(parsed);
  if (
    keys.length !== CURSOR_KEYS.size ||
    keys.some((k) => !CURSOR_KEYS.has(k))
  ) {
    return { ok: false, errorCode: "invalid_cursor" };
  }
  const { v, vaultId: curVault, tool, offset, fp, rev } = parsed;
  if (
    v !== 2 ||
    curVault !== vaultId ||
    tool !== "get_entity_field" ||
    !isValidOffset(offset) ||
    typeof fp !== "string" ||
    !HEX_32_RE.test(fp) ||
    typeof rev !== "string" ||
    !HEX_16_RE.test(rev)
  ) {
    return { ok: false, errorCode: "invalid_cursor" };
  }
  const [from0Mac, partialMac] = await Promise.all([
    computeFieldCursorMac(vaultId, id, field, "from0", offset, rev),
    computeFieldCursorMac(vaultId, id, field, "partial", offset, rev),
  ]);
  const mode: FieldReadMode | null =
    fp === from0Mac ? "from0" : fp === partialMac ? "partial" : null;
  if (!mode) return { ok: false, errorCode: "invalid_cursor" };
  if (rev !== liveSha256.slice(0, 16).toLowerCase()) {
    return { ok: false, errorCode: "stale_revision" };
  }
  return { ok: true, offset, mode };
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

/** True when `offset` falls strictly between a high and low surrogate. */
export function isInsideSurrogatePair(text: string, offset: number): boolean {
  return (
    offset > 0 &&
    offset < text.length &&
    isHighSurrogate(text.charCodeAt(offset - 1)) &&
    isLowSurrogate(text.charCodeAt(offset))
  );
}

/**
 * Adjusts `end` so it never splits a UTF-16 surrogate pair. Guarantees forward
 * progress of at least 1 Unicode code point when `start < text.length`.
 */
export function adjustEndForSurrogatePair(
  text: string,
  start: number,
  end: number,
): number {
  const clamped = Math.min(text.length, Math.max(start, end));
  if (clamped >= text.length || clamped <= start) return clamped;
  if (isInsideSurrogatePair(text, clamped)) {
    // If stepping back would stall at `start`, advance over the full pair.
    return clamped - 1 <= start ? clamped + 1 : clamped - 1;
  }
  return clamped;
}

function errorReply(
  status: "invalid" | "conflict",
  errorCode: "invalid_arguments" | "invalid_cursor" | "stale_revision",
  message: string,
  vaultId?: string,
): string {
  return JSON.stringify({
    status,
    errorCode,
    message,
    ...(vaultId ? { vaultId } : {}),
  });
}

function doubleJsonLength(value: unknown): number {
  return JSON.stringify(JSON.stringify(value)).length;
}

function replyTooLarge(
  note: SharedNote,
  responseVaultId: string | undefined,
  message: string,
): string {
  return JSON.stringify({
    id: note.id,
    error: "reply_too_large",
    ...(note.hidden ? { hiddenFromPlayers: true } : {}),
    ...(responseVaultId ? { vaultId: responseVaultId } : {}),
    message,
  });
}

function stepPastSurrogatePair(
  text: string,
  pos: number,
  totalLength: number,
): number {
  return pos + 1 < totalLength && isInsideSurrogatePair(text, pos + 1)
    ? pos + 2
    : pos + 1;
}

function findFittingEnd(
  text: string,
  offset: number,
  minEnd: number,
  maxEnd: number,
  totalLength: number,
  buildPayload: (end: number) => GetEntityFieldResponse,
): number {
  let lo = minEnd;
  let hi = maxEnd;
  let best = minEnd;
  while (lo <= hi) {
    const mid = adjustEndForSurrogatePair(
      text,
      offset,
      Math.floor((lo + hi) / 2),
    );
    const candidate = Math.max(lo, Math.min(hi, mid));
    if (
      doubleJsonLength(buildPayload(candidate)) <=
      ENTITY_FIELD_REPLY_BUDGET_CHARS
    ) {
      best = candidate;
      lo = stepPastSurrogatePair(text, candidate, totalLength);
    } else {
      hi = candidate - 1;
    }
  }
  return adjustEndForSurrogatePair(text, offset, best);
}

async function buildEntityFieldPage(options: {
  note: SharedNote;
  field: EditableBodyField;
  text: string;
  offset: number;
  limit: number;
  readFromStart: boolean;
  cursorVaultId: string;
  responseVaultId: string | undefined;
  liveSha256: string;
}): Promise<string> {
  const {
    note,
    field,
    text,
    offset,
    limit,
    readFromStart,
    cursorVaultId,
    responseVaultId,
    liveSha256,
  } = options;
  const totalLength = text.length;
  const fieldCode = fieldReadCodeFor(field);
  const mode: FieldReadMode = readFromStart ? "from0" : "partial";
  const rev = liveSha256.slice(0, 16).toLowerCase();

  const [proofRevision, truncatedRevision] = await Promise.all([
    makeEntityFieldReadRevision(note, responseVaultId, field),
    makeEntityRevision(note, responseVaultId, fieldCode),
  ]);

  const buildPayload = (
    end: number,
    cursorMac = PLACEHOLDER_CURSOR_MAC,
  ): GetEntityFieldResponse => {
    const chunk = text.slice(offset, end);
    const nextOffset = offset + chunk.length;
    const hasMore = nextOffset < totalLength;
    const complete = !hasMore && readFromStart;
    return {
      id: note.id,
      field,
      chunk,
      offset,
      nextOffset,
      totalLength,
      hasMore,
      complete,
      ...(hasMore
        ? {
            nextCursor: encodeEntityFieldCursor({
              v: 2,
              vaultId: cursorVaultId,
              tool: "get_entity_field",
              offset: nextOffset,
              fp: cursorMac,
              rev,
            }),
          }
        : {}),
      revision: complete ? proofRevision : truncatedRevision,
      ...(note.hidden ? { hiddenFromPlayers: true } : {}),
      ...(responseVaultId ? { vaultId: responseVaultId } : {}),
    };
  };

  const finalizePayload = async (end: number): Promise<string> => {
    const nextOffset = end;
    const cursorMac =
      nextOffset < totalLength
        ? await computeFieldCursorMac(
            cursorVaultId,
            note.id,
            field,
            mode,
            nextOffset,
            rev,
          )
        : PLACEHOLDER_CURSOR_MAC;
    return JSON.stringify(buildPayload(end, cursorMac));
  };

  if (offset === totalLength) {
    const payload = buildPayload(totalLength);
    if (doubleJsonLength(payload) > ENTITY_FIELD_REPLY_BUDGET_CHARS) {
      return replyTooLarge(
        note,
        responseVaultId,
        "The entity field metadata exceeds the reply size budget.",
      );
    }
    return JSON.stringify(payload);
  }

  const minEnd = stepPastSurrogatePair(text, offset, totalLength);
  const maxEnd = adjustEndForSurrogatePair(
    text,
    offset,
    Math.min(totalLength, offset + limit),
  );

  if (
    doubleJsonLength(buildPayload(minEnd)) > ENTITY_FIELD_REPLY_BUDGET_CHARS
  ) {
    return replyTooLarge(
      note,
      responseVaultId,
      "The entity field chunk exceeds the reply size budget.",
    );
  }

  if (
    doubleJsonLength(buildPayload(maxEnd)) <= ENTITY_FIELD_REPLY_BUDGET_CHARS
  ) {
    return finalizePayload(maxEnd);
  }

  const bestEnd = findFittingEnd(
    text,
    offset,
    minEnd,
    maxEnd,
    totalLength,
    buildPayload,
  );
  return finalizePayload(bestEnd);
}

export interface ExecuteGetEntityFieldOps {
  readNote: (id: string) => Promise<SharedNote | null>;
  isCurrent: () => boolean | Promise<boolean>;
  cursorVaultId: string;
  responseVaultId?: string;
}

async function resolveStartOffset(
  args: GetEntityFieldArgs,
  noteId: string,
  liveSha256: string,
  ops: ExecuteGetEntityFieldOps,
): Promise<
  | { ok: true; offset: number; readFromStart: boolean }
  | { ok: false; reply: string }
> {
  if (args.cursor === undefined) {
    const offset = args.offset ?? 0;
    return { ok: true, offset, readFromStart: offset === 0 };
  }
  const decoded = await decodeEntityFieldCursor({
    raw: args.cursor,
    vaultId: ops.cursorVaultId,
    id: noteId,
    field: args.field,
    liveSha256,
  });
  if (!decoded.ok) {
    const reply =
      decoded.errorCode === "stale_revision"
        ? errorReply(
            "conflict",
            "stale_revision",
            "The entity has changed since this cursor was issued.",
            ops.responseVaultId,
          )
        : errorReply(
            "invalid",
            "invalid_cursor",
            "The cursor is invalid or does not match this entity field.",
            ops.responseVaultId,
          );
    return { ok: false, reply };
  }
  return {
    ok: true,
    offset: decoded.offset,
    readFromStart: decoded.mode === "from0",
  };
}

/**
 * Executes a `get_entity_field` read with revision pinning, surrogate-safe
 * pagination, and strict `isCurrent()` checks before and after reading.
 */
export async function executeGetEntityField(
  rawValue: string,
  ops: ExecuteGetEntityFieldOps,
): Promise<string | null> {
  const args = parseGetEntityFieldArgs(rawValue);
  if (!args) {
    return errorReply(
      "invalid",
      "invalid_arguments",
      "Invalid arguments for get_entity_field.",
      ops.responseVaultId,
    );
  }
  if (!(await ops.isCurrent())) return null;
  const note = await ops.readNote(args.id);
  if (!(await ops.isCurrent()) || !note) return null;

  const liveSha256 = await revisionOf(note);
  const isScoped = ops.responseVaultId !== undefined;

  if (args.expectedRevision !== undefined) {
    const revOk = await verifyScopedRevision({
      presented: args.expectedRevision,
      vaultId: ops.responseVaultId ?? "",
      expectedContentSha256: liveSha256,
      allowLegacyV1: !isScoped,
    });
    if (!revOk) {
      return errorReply(
        "conflict",
        "stale_revision",
        "The entity has changed since the expected revision.",
        ops.responseVaultId,
      );
    }
  }

  const start = await resolveStartOffset(args, note.id, liveSha256, ops);
  if (!start.ok) return start.reply;

  const text = args.field === "content" ? note.content : note.lore;
  if (start.offset > text.length || isInsideSurrogatePair(text, start.offset)) {
    return errorReply(
      "invalid",
      "invalid_arguments",
      "The requested offset is out of range or splits a Unicode surrogate pair.",
      ops.responseVaultId,
    );
  }

  const result = await buildEntityFieldPage({
    note,
    field: args.field,
    text,
    offset: start.offset,
    limit: args.limit,
    readFromStart: start.readFromStart,
    cursorVaultId: ops.cursorVaultId,
    responseVaultId: ops.responseVaultId,
    liveSha256,
  });
  return (await ops.isCurrent()) ? result : null;
}
