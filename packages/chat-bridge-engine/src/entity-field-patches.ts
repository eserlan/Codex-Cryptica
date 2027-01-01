import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseExpectedVaultId,
} from "schema";
import {
  isValidBridgeKey,
  makeEntityRevision,
  normalizeParentId,
  parseJsonObject,
  Receipts,
  resolveScopeContext,
  revisionOf,
  type CommitNote,
} from "./edits";
import {
  isFieldProofAuthorizedFor,
  isFieldTruncatedInMask,
  isNoteFieldTruncated,
  splitRevisionProofSuffix,
} from "./entity-revision";
import { verifyScopedRevision, type ScopeContext } from "./scope";
import type { NoteSource, SharedNote } from "./types";

const MAX_PATCH_OPS = 20;
const MAX_FIND_CHARS = 8_000;
const MAX_REPLACE_CHARS = 16_000;
export const MAX_PATCHED_FIELD_CHARS = 512_000;
const MAX_PATCH_READ_BYTES = 2 * 1024 * 1024;

const PATCH_PAYLOAD_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "field",
  "edits",
  "expectedVaultId",
]);

const PATCH_OP_KEYS = new Set([
  "find",
  "replace",
  "replaceAll",
  "expectedMatches",
]);

type PatchableBodyField = "content" | "gmOnlyLore";

interface FieldPatchOp {
  find: string;
  replace: string;
  replaceAll?: boolean;
  expectedMatches?: number;
}

interface PatchEntityFieldArgs {
  id: string;
  revision: string;
  requestId: string;
  field: PatchableBodyField;
  edits: FieldPatchOp[];
  expectedVaultId?: string;
}

type PatchErrorCode =
  | "patch_not_found"
  | "patch_ambiguous"
  | "patch_count_mismatch"
  | "patch_too_large";

type ApplyFieldPatchesResult =
  | {
      ok: true;
      text: string;
      editsApplied: number;
      replacements: number;
    }
  | {
      ok: false;
      errorCode: PatchErrorCode;
      failedEditIndex: number;
      matchCount: number;
      expectedMatches?: number;
    };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidFind(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_FIND_CHARS
  );
}

function isValidReplace(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_REPLACE_CHARS;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function parsePatchOp(raw: unknown): FieldPatchOp | null {
  if (!isPlainRecord(raw)) return null;
  if (!Object.keys(raw).every((k) => PATCH_OP_KEYS.has(k))) return null;

  const { find, replace, replaceAll, expectedMatches } = raw;
  if (!isValidFind(find) || !isValidReplace(replace)) return null;
  if (replaceAll !== undefined && typeof replaceAll !== "boolean") return null;

  if (replaceAll === true) {
    return isPositiveInt(expectedMatches)
      ? { find, replace, replaceAll: true, expectedMatches }
      : null;
  }
  if (expectedMatches !== undefined && expectedMatches !== 1) return null;
  return {
    find,
    replace,
    ...(replaceAll === false ? { replaceAll: false } : {}),
    ...(expectedMatches === 1 ? { expectedMatches: 1 } : {}),
  };
}

/** Strictly parses and validates JSON arguments for `patch_entity_field`. */
export function parsePatchEntityFieldArgs(
  rawValue: string,
): PatchEntityFieldArgs | null {
  const raw = parseJsonObject(rawValue);
  if (!raw || !Object.keys(raw).every((k) => PATCH_PAYLOAD_KEYS.has(k))) {
    return null;
  }
  const { id, revision, requestId, field, edits, expectedVaultId } = raw;
  if (
    !isValidBridgeKey(id) ||
    !isValidBridgeKey(revision) ||
    !isValidBridgeKey(requestId)
  ) {
    return null;
  }
  if (field !== "content" && field !== "gmOnlyLore") return null;
  if (
    expectedVaultId !== undefined &&
    parseExpectedVaultId(expectedVaultId) === null
  ) {
    return null;
  }
  if (
    !Array.isArray(edits) ||
    edits.length === 0 ||
    edits.length > MAX_PATCH_OPS
  ) {
    return null;
  }
  const parsedEdits: FieldPatchOp[] = [];
  for (const item of edits) {
    const op = parsePatchOp(item);
    if (!op) return null;
    parsedEdits.push(op);
  }
  return {
    id,
    revision,
    requestId,
    field,
    edits: parsedEdits,
    ...(expectedVaultId !== undefined
      ? { expectedVaultId: expectedVaultId as string }
      : {}),
  };
}

function countNonOverlapping(text: string, needle: string): number {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) return count;
    count++;
    pos = idx + needle.length;
  }
}

/**
 * Applies targeted exact-match patch operations atomically in memory.
 * Rejects missing, ambiguous, or unexpected-count matches with zero partial output.
 */
export function applyFieldPatches(
  initialText: string,
  edits: readonly FieldPatchOp[],
): ApplyFieldPatchesResult {
  if (initialText.length > MAX_PATCHED_FIELD_CHARS) {
    return {
      ok: false,
      errorCode: "patch_too_large",
      failedEditIndex: 0,
      matchCount: 0,
    };
  }
  let working = initialText;
  let totalReplacements = 0;

  for (let i = 0; i < edits.length; i++) {
    const op = edits[i];
    const matchCount = countNonOverlapping(working, op.find);
    if (matchCount === 0) {
      return {
        ok: false,
        errorCode: "patch_not_found",
        failedEditIndex: i,
        matchCount: 0,
      };
    }
    if (op.replaceAll === true) {
      if (matchCount !== op.expectedMatches) {
        return {
          ok: false,
          errorCode: "patch_count_mismatch",
          failedEditIndex: i,
          matchCount,
          expectedMatches: op.expectedMatches,
        };
      }
    } else if (matchCount > 1) {
      return {
        ok: false,
        errorCode: "patch_ambiguous",
        failedEditIndex: i,
        matchCount,
      };
    }

    const projectedLength =
      working.length + matchCount * (op.replace.length - op.find.length);
    if (projectedLength > MAX_PATCHED_FIELD_CHARS) {
      return {
        ok: false,
        errorCode: "patch_too_large",
        failedEditIndex: i,
        matchCount,
      };
    }

    working = working.replaceAll(op.find, () => op.replace);
    totalReplacements += matchCount;
  }

  return {
    ok: true,
    text: working,
    editsApplied: edits.length,
    replacements: totalReplacements,
  };
}

function canonicalPatchPayload(args: PatchEntityFieldArgs): string {
  return JSON.stringify({
    id: args.id,
    revision: args.revision,
    field: args.field,
    edits: args.edits.map((op) => ({
      find: op.find,
      replace: op.replace,
      replaceAll: op.replaceAll === true,
      expectedMatches: op.replaceAll === true ? op.expectedMatches : 1,
    })),
    ...(args.expectedVaultId ? { expectedVaultId: args.expectedVaultId } : {}),
  });
}

function patchStatus(
  outcome: string,
  vaultId?: string,
  extra?: Record<string, unknown>,
): string {
  return JSON.stringify({
    status: outcome,
    ...(extra ?? {}),
    ...(vaultId ? { vaultId } : {}),
  });
}

/**
 * Handles `patch_entity_field` mutations with revision verification,
 * idempotent request receipts, and atomic all-or-nothing patch application.
 */
export class NoteFieldPatches {
  constructor(
    private commit: CommitNote,
    private source: Pick<NoteSource, "readNote"> &
      Partial<Pick<NoteSource, "connectionsOf">>,
    private receipts = new Receipts(),
  ) {}

  async apply(
    payload: string,
    current: () => boolean,
    scope?: ScopeContext,
  ): Promise<string> {
    const isScoped = Boolean(
      scope?.scoped || scope?.envelope?.contractVersion === 2,
    );
    const scopeVaultId =
      scope?.envelope?.vaultId ?? scope?.vaultId ?? scope?.grant?.vaultId;
    const responseVaultId = isScoped ? scopeVaultId : undefined;
    if (!current()) return patchStatus("unavailable", responseVaultId);

    const args = parsePatchEntityFieldArgs(payload);
    if (!args) return patchStatus("invalid", responseVaultId);

    const resolved = resolveScopeContext(scope, args.expectedVaultId);
    if (!resolved.ok) return resolved.refusal;

    const canonical = canonicalPatchPayload(args);
    return (
      this.receipts.find(args.requestId, canonical, resolved.receiptScope) ??
      this.receipts.add(
        args.requestId,
        canonical,
        this.save(
          args,
          current,
          resolved.targetVaultId ?? "",
          resolved.isScoped,
          responseVaultId,
        ).catch(() => patchStatus("unknown", responseVaultId)),
        resolved.receiptScope,
      )
    );
  }

  private async readBoundedNote(
    id: string,
  ): Promise<{ ok: true; note: SharedNote | null } | { ok: false }> {
    try {
      const note = await this.source.readNote(id, {
        maxBytes: MAX_PATCH_READ_BYTES,
      });
      if (
        note &&
        (note.content.length > MAX_PATCHED_FIELD_CHARS ||
          note.lore.length > MAX_PATCHED_FIELD_CHARS)
      ) {
        return { ok: false };
      }
      return { ok: true, note };
    } catch {
      return { ok: false };
    }
  }

  private async save(
    args: PatchEntityFieldArgs,
    current: () => boolean,
    targetVaultId: string,
    isScoped: boolean,
    responseVaultId: string | undefined,
  ): Promise<string> {
    const read = await this.readBoundedNote(args.id);
    if (!current()) return patchStatus("unavailable", responseVaultId);
    if (!read.ok) {
      return patchStatus("invalid", responseVaultId, {
        errorCode: "patch_too_large",
      });
    }
    const note = read.note;
    if (!note) return patchStatus("conflict", responseVaultId);

    const expectedSha = await revisionOf(note);
    const revOk = await verifyScopedRevision({
      presented: args.revision,
      vaultId: targetVaultId,
      expectedContentSha256: expectedSha,
      allowLegacyV1: !isScoped,
    });
    if (!revOk) return patchStatus("conflict", responseVaultId);

    if (this.isPatchBlockedByTruncation(args, note, targetVaultId, isScoped)) {
      return patchStatus("invalid", responseVaultId, {
        errorCode: "field_truncated",
      });
    }

    const initialText = args.field === "content" ? note.content : note.lore;
    const patched = applyFieldPatches(initialText, args.edits);
    if (!patched.ok) {
      return patchStatus("invalid", responseVaultId, {
        errorCode: patched.errorCode,
        failedEditIndex: patched.failedEditIndex,
        matchCount: patched.matchCount,
        ...(patched.expectedMatches !== undefined
          ? { expectedMatches: patched.expectedMatches }
          : {}),
      });
    }

    const outcome = await this.commitPatchedNote(
      note,
      args,
      patched.text,
      current,
    );
    if (outcome !== "saved") return patchStatus(outcome, responseVaultId);

    return this.buildSavedResponse(args, patched, current, responseVaultId);
  }

  private commitPatchedNote(
    note: SharedNote,
    args: PatchEntityFieldArgs,
    patchedText: string,
    current: () => boolean,
  ) {
    const { id, title, content, lore, labels, aliases, parentId } = note;
    return this.commit(
      {
        id,
        title,
        content,
        gmOnlyLore: lore,
        labels: normalizeEntityLabels(labels),
        aliases: normalizeEntityAliases(aliases),
        parentId: normalizeParentId(parentId),
      },
      {
        id: args.id,
        revision: args.revision,
        requestId: args.requestId,
        field: args.field,
        body: patchedText,
        ...(args.expectedVaultId
          ? { expectedVaultId: args.expectedVaultId }
          : {}),
      },
      current,
    );
  }

  private async buildSavedResponse(
    args: PatchEntityFieldArgs,
    patched: { text: string; editsApplied: number; replacements: number },
    current: () => boolean,
    responseVaultId: string | undefined,
  ): Promise<string> {
    if (!current()) return patchStatus("unknown", responseVaultId);
    const read = await this.readBoundedNote(args.id);
    if (!current() || !read.ok || !read.note) {
      return patchStatus("unknown", responseVaultId);
    }
    const updatedRevision = await makeEntityRevision(
      read.note,
      responseVaultId,
    );
    return patchStatus("saved", responseVaultId, {
      revision: updatedRevision,
      editsApplied: patched.editsApplied,
      replacements: patched.replacements,
    });
  }

  private isPatchBlockedByTruncation(
    args: PatchEntityFieldArgs,
    note: SharedNote,
    targetVaultId: string,
    isScoped: boolean,
  ): boolean {
    const { mask, fieldRead } = splitRevisionProofSuffix(args.revision);
    if (mask === null && isFieldProofAuthorizedFor(fieldRead, args.field)) {
      return false;
    }
    if (
      fieldRead !== null &&
      !isFieldProofAuthorizedFor(fieldRead, args.field)
    ) {
      return true;
    }
    return (
      isFieldTruncatedInMask(mask, args.field) ||
      isNoteFieldTruncated(
        note,
        args.field,
        this.source.connectionsOf?.(args.id) ?? [],
        isScoped ? targetVaultId : undefined,
      )
    );
  }
}
