import { parseExpectedVaultId, sanitizeId } from "schema";
import {
  isValidBridgeKey,
  normalizeParentId,
  parseJsonObject,
  StructuredNoteEdits,
  type Snapshot,
} from "./edits";
import type { ScopeContext } from "./scope";
import type { NoteSource } from "./types";

export interface MoveEdit {
  id: string;
  newParentId: string | null;
  revision: string;
  requestId: string;
  expectedVaultId?: string;
}

export type MoveRefusalReason =
  | "self_parent"
  | "cycle"
  | "missing_entity"
  | "missing_parent"
  | "subdirectory_root"
  | "stale_revision";

export type MoveEditResult =
  | {
      status: "saved";
      id: string;
      oldParentId: string | null;
      newParentId: string | null;
    }
  | {
      status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown";
      reason?: MoveRefusalReason;
      message?: string;
    };

export type CommitMove = (
  before: Snapshot,
  edit: MoveEdit,
  current: () => boolean,
) => Promise<MoveEditResult>;

export type ParentLookup =
  | ((id: string) => string | null | undefined)
  | ReadonlyMap<string, { parent?: string | null }>
  | Readonly<Record<string, { parent?: string | null } | undefined>>;

const ALLOWED_KEYS = new Set([
  "id",
  "newParentId",
  "revision",
  "requestId",
  "expectedVaultId",
]);
const REQUIRED_MOVE_KEYS = ["id", "newParentId", "revision", "requestId"];

type DetailedMoveParse =
  | { ok: true; edit: MoveEdit }
  | { ok: false; reason?: "self_parent" };

/** Parses and validates a `move_entity` payload, preserving `self_parent` reason when applicable. */
export function parseMoveEditDetailed(value: string): DetailedMoveParse {
  const obj = parseJsonObject(value);
  if (!obj) return { ok: false };
  const keys = Object.keys(obj);
  if (
    !REQUIRED_MOVE_KEYS.every((key) => Object.hasOwn(obj, key)) ||
    !keys.every((key) => ALLOWED_KEYS.has(key))
  ) {
    return { ok: false };
  }
  const { id, newParentId, revision, requestId, expectedVaultId } = obj;
  if (
    !isValidBridgeKey(id) ||
    !isValidBridgeKey(revision) ||
    !isValidBridgeKey(requestId)
  ) {
    return { ok: false };
  }
  const parsedVaultId = Object.hasOwn(obj, "expectedVaultId")
    ? parseExpectedVaultId(expectedVaultId)
    : undefined;
  if (Object.hasOwn(obj, "expectedVaultId") && parsedVaultId === null) {
    return { ok: false };
  }
  if (newParentId !== null) {
    if (
      !isValidBridgeKey(newParentId) ||
      sanitizeId(newParentId) !== newParentId
    ) {
      return { ok: false };
    }
    if (newParentId === sanitizeId(id)) {
      return { ok: false, reason: "self_parent" };
    }
  }
  return {
    ok: true,
    edit: {
      id,
      newParentId,
      revision,
      requestId,
      ...(typeof parsedVaultId === "string"
        ? { expectedVaultId: parsedVaultId }
        : {}),
    },
  };
}

/** Parses and strictly validates a `move_entity` payload. */
export function parseMoveEdit(value: string): MoveEdit | null {
  const parsed = parseMoveEditDetailed(value);
  return parsed.ok ? parsed.edit : null;
}

/** Produces a canonical payload string for `requestId` idempotency checks. */
export function canonicalMoveEditPayload(edit: MoveEdit): string {
  return JSON.stringify({
    id: edit.id,
    newParentId: edit.newParentId,
    revision: edit.revision,
    requestId: edit.requestId,
    ...(edit.expectedVaultId !== undefined
      ? { expectedVaultId: edit.expectedVaultId }
      : {}),
  });
}

/** Checks destination syntax and path constraints before loading the parent graph. */
export function validateMoveDestination(
  id: string,
  entry: Parameters<typeof isSubdirectoryBacked>[0],
  newParentId: string | null,
): MoveEditResult | null {
  if (newParentId === null) {
    return isSubdirectoryBacked(entry)
      ? { status: "invalid", reason: "subdirectory_root" }
      : null;
  }
  if (sanitizeId(newParentId) !== newParentId) {
    return { status: "invalid", reason: "missing_parent" };
  }
  if (newParentId === sanitizeId(id)) {
    return { status: "invalid", reason: "self_parent" };
  }
  return null;
}

/**
 * True when an entry is stored inside a vault subdirectory rather than root.
 * Subdirectory-backed files re-derive `parent` from `_path` on reload when
 * `parent` is omitted, so root moves (`newParentId: null`) are rejected.
 */
export function isSubdirectoryBacked(entry: {
  filePath?: string;
  _path?: string | readonly string[];
}): boolean {
  if (Array.isArray(entry._path)) {
    if (entry._path.filter(Boolean).length > 1) return true;
  } else if (typeof entry._path === "string") {
    if (entry._path.split(/[\\/]/).filter(Boolean).length > 1) return true;
  }
  if (typeof entry.filePath === "string") {
    if (entry.filePath.split(/[\\/]/).filter(Boolean).length > 1) return true;
  }
  return false;
}

function indexNormalizedParents(
  entries: Iterable<readonly [string, { parent?: string | null } | undefined]>,
): Map<string, string | null | undefined> {
  const index = new Map<string, string | null | undefined>();
  for (const [key, entry] of entries) {
    if (!entry) continue;
    const norm = sanitizeId(key);
    if (!index.has(norm)) index.set(norm, entry.parent);
  }
  return index;
}

function makeParentReader(
  lookup: ParentLookup,
): (id: string) => string | null | undefined {
  if (typeof lookup === "function") return lookup;
  let fallback: Map<string, string | null | undefined> | null = null;
  if ("get" in lookup && typeof lookup.get === "function") {
    const map = lookup as ReadonlyMap<string, { parent?: string | null }>;
    return (id) => {
      const norm = sanitizeId(id);
      const exact = map.get(id) ?? map.get(norm);
      if (exact !== undefined) return exact.parent;
      fallback ??= indexNormalizedParents(map);
      return fallback.get(norm);
    };
  }
  const record = lookup as Readonly<
    Record<string, { parent?: string | null } | undefined>
  >;
  return (id) => {
    const norm = sanitizeId(id);
    const exact =
      (Object.hasOwn(record, id) ? record[id] : undefined) ??
      (Object.hasOwn(record, norm) ? record[norm] : undefined);
    if (exact !== undefined) return exact.parent;
    fallback ??= indexNormalizedParents(Object.entries(record));
    return fallback.get(norm);
  };
}

/**
 * Checks whether moving `entityId` under `newParentId` would create or enter a
 * containment cycle. Normalises IDs with `sanitizeId` and terminates cleanly
 * when encountering pre-existing cycles. Root moves (`null`) never cycle.
 */
export function wouldCreateCycle(
  entityId: string,
  newParentId: string | null,
  lookup: ParentLookup,
): boolean {
  if (newParentId === null) return false;
  const startParent = normalizeParentId(newParentId);
  if (!startParent) return false;
  const selfId = sanitizeId(entityId);
  if (startParent === selfId || newParentId === entityId) return true;

  const readParent = makeParentReader(lookup);
  const visited = new Set<string>();
  let cursor: string | null = startParent;
  while (cursor) {
    if (cursor === selfId || cursor === entityId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = normalizeParentId(readParent(cursor));
  }
  return false;
}

const status = (status: string, reason?: MoveRefusalReason) =>
  JSON.stringify(reason ? { status, reason } : { status });

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteMoves {
  private runner: StructuredNoteEdits<MoveEdit, MoveEditResult>;
  constructor(commit: CommitMove, source: Pick<NoteSource, "readNote">) {
    this.runner = new StructuredNoteEdits<MoveEdit, MoveEditResult>(
      {
        parse: (payload) => {
          const parsed = parseMoveEditDetailed(payload);
          return parsed.ok
            ? { ok: true, edit: parsed.edit }
            : { ok: false, refusal: status("invalid", parsed.reason) };
        },
        canonical: canonicalMoveEditPayload,
        onMissing: () => ({ status: "invalid", reason: "missing_entity" }),
        onStale: () => ({ status: "conflict", reason: "stale_revision" }),
        commit,
      },
      source,
    );
  }

  apply(
    payload: string,
    current: () => boolean,
    scope?: ScopeContext,
  ): Promise<string> {
    return this.runner.apply(payload, current, scope);
  }
}
