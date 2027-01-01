import {
  isEntryTitle,
  normalizeEntityAlias,
  normalizeEntityAliasKey,
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseExpectedVaultId,
  sanitizeId,
} from "schema";
import {
  makeScopedReceiptKey,
  makeScopedRevision,
  resolveRequestScope,
  verifyScopedRevision,
  type ScopeContext,
} from "./scope";
import {
  deriveFieldReadRevisionSha,
  deriveTruncatedRevisionSha,
  fieldReadCodeFor,
  formatFieldReadRevision,
  isFieldProofAuthorizedFor,
  isFieldTruncatedInMask,
  isNoteFieldTruncated,
  splitRevisionProofSuffix,
  truncatedFieldMaskForReply,
  type TruncatedFieldMask,
} from "./entity-revision";
import { MAX_REPLY_CHARS, type NoteSource, type SharedNote } from "./types";

const MAX_ENTITY_ALIASES = 16;

export type TitleRenameAliasesResult =
  | { ok: true; aliases: string[]; changed: boolean }
  | {
      ok: false;
      errorCode: "invalid_old_title" | "alias_limit_exceeded";
      message: string;
    };

/**
 * Computes the next alias list when renaming an entity with optional
 * `preserveOldTitleAsAlias`. Preserves existing aliases and their display
 * casing without duplication.
 */
export function planTitleRenameAliases(
  before: { title: string; aliases?: readonly string[] },
  newTitle: string,
  preserveOldTitleAsAlias?: boolean,
): TitleRenameAliasesResult {
  const current = normalizeEntityAliases(before.aliases);
  if (!preserveOldTitleAsAlias) {
    return { ok: true, aliases: current, changed: false };
  }
  const oldAlias = normalizeEntityAlias(before.title);
  if (oldAlias === null) {
    return {
      ok: false,
      errorCode: "invalid_old_title",
      message: "The previous title cannot be preserved as an alias.",
    };
  }
  const oldKey = normalizeEntityAliasKey(oldAlias);
  if (oldKey === normalizeEntityAliasKey(newTitle)) {
    return { ok: true, aliases: current, changed: false };
  }
  const hasOld = current.some(
    (alias) => normalizeEntityAliasKey(alias) === oldKey,
  );
  const next = hasOld ? current : [...current, oldAlias];
  if (next.length > MAX_ENTITY_ALIASES) {
    return {
      ok: false,
      errorCode: "alias_limit_exceeded",
      message: `Adding the previous title would exceed the ${MAX_ENTITY_ALIASES}-alias limit.`,
    };
  }
  return { ok: true, aliases: next, changed: next.length !== current.length };
}

const CONTROL_CHAR_RE = /[\r\n\0]/;

/** Validates a bridge identifier, revision, or request token. */
export function isValidBridgeKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 300 &&
    value.trim() === value &&
    !CONTROL_CHAR_RE.test(value)
  );
}

/** Parses a JSON string when it represents a non-null plain object. */
export function parseJsonObject(value: string): Record<string, unknown> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

/** Normalises any stored or missing parent ID into a canonical ID or null. */
export function normalizeParentId(parent?: string | null): string | null {
  return typeof parent === "string" ? sanitizeId(parent) || null : null;
}

export interface Snapshot {
  id: string;
  title: string;
  content: string;
  gmOnlyLore?: string;
  labels: string[];
  aliases: string[];
  parentId: string | null;
}
export interface Edit {
  id: string;
  revision: string;
  requestId: string;
  field: "content" | "gmOnlyLore" | "title";
  body: string;
  expectedVaultId?: string;
  preserveOldTitleAsAlias?: boolean;
}
export type CommitNote = (
  before: Snapshot,
  edit: Edit,
  current: () => boolean,
) => Promise<
  "saved" | "editing" | "conflict" | "unavailable" | "unknown" | "invalid"
>;

const EDIT_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "field",
  "body",
  "expectedVaultId",
  "preserveOldTitleAsAlias",
]);

function valid(edit: Edit) {
  if (!edit || typeof edit !== "object" || Array.isArray(edit)) return false;
  const keys = Object.keys(edit);
  if (!keys.every((k) => EDIT_KEYS.has(k))) return false;
  if (
    Object.hasOwn(edit, "expectedVaultId") &&
    parseExpectedVaultId(edit.expectedVaultId) === null
  ) {
    return false;
  }
  if (
    Object.hasOwn(edit, "preserveOldTitleAsAlias") &&
    (typeof edit.preserveOldTitleAsAlias !== "boolean" ||
      edit.field !== "title")
  ) {
    return false;
  }
  return (
    [edit.id, edit.revision, edit.requestId].every(
      (v) => typeof v === "string" && v.trim() && v.length <= 300,
    ) &&
    ["content", "gmOnlyLore", "title"].includes(edit.field) &&
    typeof edit.body === "string" &&
    edit.body.trim() &&
    edit.body.length <= 32000 &&
    (edit.field !== "title" || isEntryTitle(edit.body))
  );
}
/** Canonical JSON payload for `update_entity` idempotency receipts. */
export function canonicalEditPayload(edit: Edit): string {
  return JSON.stringify({
    body: edit.body,
    ...(edit.expectedVaultId !== undefined
      ? { expectedVaultId: edit.expectedVaultId }
      : {}),
    field: edit.field,
    id: edit.id,
    ...(edit.preserveOldTitleAsAlias === true
      ? { preserveOldTitleAsAlias: true }
      : {}),
    requestId: edit.requestId,
    revision: edit.revision,
  });
}
/** The edit in a request, or null when it is not one. */
export function parseEdit(value: string): Edit | null {
  try {
    const edit = JSON.parse(value) as Edit;
    return valid(edit) ? edit : null;
  } catch {
    return null;
  }
}
const status = (status: string, vaultId?: string, errorCode?: string) =>
  JSON.stringify({
    status,
    ...(errorCode ? { errorCode } : {}),
    ...(vaultId ? { vaultId } : {}),
  });

export function attachVaultIdToReply(raw: string, vaultId?: string): string {
  if (!vaultId) return raw;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return JSON.stringify({
        ...(parsed as Record<string, unknown>),
        vaultId,
      });
    }
  } catch {
    // Keep original string if non-JSON.
  }
  return raw;
}
/** Entries of every type can be edited. An answer that is not one cannot. */
const isEditable = (
  note: {
    id?: unknown;
    text?: unknown;
    truncated?: boolean;
    labelsOmitted?: number;
    aliasesOmitted?: number;
  },
  answer: string,
) =>
  typeof note.id === "string" &&
  typeof note.text === "string" &&
  !note.truncated &&
  !(typeof note.labelsOmitted === "number" && note.labelsOmitted > 0) &&
  !(typeof note.aliasesOmitted === "number" && note.aliasesOmitted > 0) &&
  JSON.stringify(answer).length <= 63000;

/**
 * Identifies an entry's exact text, labels and aliases. The page may answer a
 * read and the service worker the edit, or the page may have reconnected in
 * between, so this has to be the same wherever and whenever it is worked out.
 */
export async function revisionOf(
  note: Pick<
    SharedNote,
    "id" | "title" | "content" | "lore" | "labels" | "aliases" | "parentId"
  >,
): Promise<string> {
  const { id, title, content, lore, labels, aliases, parentId } = note;
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      id,
      title,
      content,
      lore,
      normalizeEntityLabels(labels),
      normalizeEntityAliases(aliases),
      normalizeParentId(parentId),
    ]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Vault-scoped single-use revision (`v2:<vaultTag16>:<sha256>`). */
export async function revisionOfScoped(
  vaultId: string,
  note: Pick<
    SharedNote,
    "id" | "title" | "content" | "lore" | "labels" | "aliases" | "parentId"
  >,
): Promise<string> {
  return makeScopedRevision(vaultId, await revisionOf(note));
}

/**
 * Builds the revision token for an entity read. When `truncatedMask` is set,
 * the hash is domain-separated and tagged with `:t=<mask>` so a truncated read
 * can never later authorize overwriting a truncated field (even if connections
 * are removed) and cannot be forged by stripping the suffix.
 */
export async function makeEntityRevision(
  note: Pick<
    SharedNote,
    "id" | "title" | "content" | "lore" | "labels" | "aliases" | "parentId"
  >,
  vaultId?: string,
  truncatedMask?: TruncatedFieldMask | null,
): Promise<string> {
  const baseSha = await revisionOf(note);
  const effectiveSha = truncatedMask
    ? await deriveTruncatedRevisionSha(baseSha, truncatedMask)
    : baseSha;
  const token = vaultId
    ? await makeScopedRevision(vaultId, effectiveSha)
    : effectiveSha;
  return truncatedMask ? `${token}:t=${truncatedMask}` : token;
}

/**
 * Builds a cryptographic full-field-read revision proof emitted by
 * `get_entity_field` only when `complete === true`.
 */
export async function makeEntityFieldReadRevision(
  note: Pick<
    SharedNote,
    "id" | "title" | "content" | "lore" | "labels" | "aliases" | "parentId"
  >,
  vaultId: string | undefined,
  field: "content" | "gmOnlyLore",
): Promise<string> {
  const baseSha = await revisionOf(note);
  const fieldCode = fieldReadCodeFor(field);
  const derivedSha = await deriveFieldReadRevisionSha(baseSha, fieldCode);
  const baseToken = vaultId
    ? await makeScopedRevision(vaultId, derivedSha)
    : derivedSha;
  return formatFieldReadRevision(baseToken, fieldCode, Boolean(vaultId));
}

/** Adds the revision that an edit of the entry in this answer has to name. */
export async function addRevision(
  text: string,
  vaultId?: string,
  fullNote?: SharedNote,
): Promise<string> {
  const answer = JSON.parse(text);
  if (fullNote) {
    if (typeof answer?.id !== "string" || typeof answer?.text !== "string") {
      return text;
    }
    const truncatedMask = truncatedFieldMaskForReply(fullNote, answer);
    const revision = await makeEntityRevision(fullNote, vaultId, truncatedMask);
    const withRevision = JSON.stringify({ ...answer, revision });
    return JSON.stringify(withRevision).length <= MAX_REPLY_CHARS
      ? withRevision
      : text;
  }
  if (!isEditable(answer, text)) return text;
  // From what the client was sent, so it can only replace text it has seen.
  const {
    id,
    title,
    text: content,
    gmOnlyLore: lore = "",
    labels = [],
    aliases = [],
    parentId = null,
  } = answer;
  const noteFields = {
    id,
    title,
    content,
    lore,
    labels,
    aliases,
    parentId,
  };
  const revision = vaultId
    ? await revisionOfScoped(vaultId, noteFields)
    : await revisionOf(noteFields);
  return JSON.stringify({ ...answer, revision });
}

export interface ReceiptScope {
  vaultId?: string;
  grantId?: string;
  scoped?: boolean;
}

/**
 * The outcome of each recent request, by the client's own ID, so that a repeat
 * is not run twice. One that changed nothing is forgotten, so it can be retried.
 */
export class Receipts {
  private byId = new Map<
    string,
    { payload: string; result: Promise<string> }
  >();
  /** The earlier outcome, a conflict for a reused ID, or null when it is new. */
  find(requestId: string, payload: string, scope?: ReceiptScope) {
    const key = makeScopedReceiptKey(requestId, scope);
    const known = this.byId.get(key);
    if (!known) return null;
    return known.payload === payload
      ? known.result
      : status("conflict", scope?.scoped ? scope.vaultId : undefined);
  }
  add(
    requestId: string,
    payload: string,
    result: Promise<string>,
    scope?: ReceiptScope,
  ) {
    const key = makeScopedReceiptKey(requestId, scope);
    if (this.byId.size >= 32) this.byId.delete(this.byId.keys().next().value!);
    this.byId.set(key, { payload, result });
    void result.then((answer) => {
      const changed = ["saved", "unknown"].includes(JSON.parse(answer).status);
      // It may have made way for a newer request with the same ID.
      if (!changed && this.byId.get(key)?.result === result)
        this.byId.delete(key);
    });
    return result;
  }
}

function formatScopedWriteError(
  resolved: { errorCode: string; message: string },
  isScoped: boolean,
  targetVaultId: string | undefined,
): string {
  const isInvalid =
    resolved.errorCode === "expected_vault_required" ||
    resolved.errorCode === "vault_mismatch";
  return JSON.stringify({
    status: isInvalid ? "invalid" : "unavailable",
    errorCode: resolved.errorCode,
    ...(isScoped && targetVaultId ? { vaultId: targetVaultId } : {}),
    message: resolved.message,
  });
}

function validateScopedWrite(
  scope: ScopeContext,
  isScoped: boolean,
  targetVaultId: string | undefined,
  expectedVaultId: string | undefined,
): string | null {
  const needsCheck = Boolean(
    scope.envelope || scope.grant || isScoped || expectedVaultId !== undefined,
  );
  if (!needsCheck) return null;
  const resolved = resolveRequestScope({
    envelope: scope.envelope,
    grant: scope.grant,
    expectedVaultId,
    requireWrite: true,
    requireExpectedVaultId: isScoped || scope.requireExpectedVaultId,
    now: scope.now?.(),
  });
  return resolved.ok
    ? null
    : formatScopedWriteError(resolved, isScoped, targetVaultId);
}

function resolveScopeVaultId(scope: ScopeContext): string | undefined {
  if (scope.envelope?.vaultId) return scope.envelope.vaultId;
  if (scope.vaultId) return scope.vaultId;
  return scope.grant?.vaultId;
}

function resolveScopeGrantId(scope: ScopeContext): string | undefined {
  if (scope.envelope?.grantId) return scope.envelope.grantId;
  if (scope.grantId) return scope.grantId;
  return scope.grant?.grantId;
}

export function resolveScopeContext(
  scope: ScopeContext | undefined,
  expectedVaultId: string | undefined,
):
  | {
      ok: true;
      isScoped: boolean;
      targetVaultId?: string;
      receiptScope?: ReceiptScope;
    }
  | { ok: false; refusal: string } {
  if (!scope) return { ok: true, isScoped: false };
  const isScoped = Boolean(
    scope.scoped || scope.envelope?.contractVersion === 2,
  );
  const targetVaultId = resolveScopeVaultId(scope);
  const grantId = resolveScopeGrantId(scope);
  const refusal = validateScopedWrite(
    scope,
    isScoped,
    targetVaultId,
    expectedVaultId,
  );
  if (refusal) return { ok: false, refusal };
  const receiptScope =
    isScoped && targetVaultId
      ? { vaultId: targetVaultId, grantId, scoped: true }
      : undefined;
  return { ok: true, isScoped, targetVaultId, receiptScope };
}

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteEdits {
  private receipts = new Receipts();
  constructor(
    private commit: CommitNote,
    private source: Pick<NoteSource, "readNote"> &
      Partial<Pick<NoteSource, "connectionsOf">>,
  ) {}
  async apply(payload: string, current: () => boolean, scope?: ScopeContext) {
    const isScoped = Boolean(
      scope?.scoped || scope?.envelope?.contractVersion === 2,
    );
    const scopeVaultId =
      scope?.envelope?.vaultId ?? scope?.vaultId ?? scope?.grant?.vaultId;
    const responseVaultId = isScoped ? scopeVaultId : undefined;
    if (!current()) return status("unavailable", responseVaultId);
    const edit = parseEdit(payload);
    if (!edit) return status("invalid", responseVaultId);
    const resolved = resolveScopeContext(scope, edit.expectedVaultId);
    if (!resolved.ok) return resolved.refusal;
    const canonical = canonicalEditPayload(edit);
    return (
      this.receipts.find(edit.requestId, canonical, resolved.receiptScope) ??
      this.receipts.add(
        edit.requestId,
        canonical,
        this.save(
          edit,
          current,
          resolved.targetVaultId ?? "",
          resolved.isScoped,
        ).then(
          (res) =>
            typeof res === "string"
              ? status(res, responseVaultId)
              : status(res.outcome, responseVaultId, res.errorCode),
          () => status("unknown", responseVaultId),
        ),
        resolved.receiptScope,
      )
    );
  }
  private isEditBlockedByTruncation(
    edit: Edit,
    note: SharedNote,
    targetVaultId: string,
    isScoped: boolean,
  ): boolean {
    if (edit.field !== "content" && edit.field !== "gmOnlyLore") return false;
    const { mask, fieldRead } = splitRevisionProofSuffix(edit.revision);
    if (mask === null && isFieldProofAuthorizedFor(fieldRead, edit.field)) {
      return false;
    }
    return (
      isFieldTruncatedInMask(mask, edit.field) ||
      isNoteFieldTruncated(
        note,
        edit.field,
        this.source.connectionsOf?.(edit.id) ?? [],
        isScoped ? targetVaultId : undefined,
      )
    );
  }
  private async save(
    edit: Edit,
    current: () => boolean,
    targetVaultId: string,
    isScoped: boolean,
  ) {
    const note = await this.source.readNote(edit.id);
    if (!current()) return "unavailable";
    if (!note) return "conflict";
    const expectedSha = await revisionOf(note);
    const revOk = await verifyScopedRevision({
      presented: edit.revision,
      vaultId: targetVaultId,
      expectedContentSha256: expectedSha,
      allowLegacyV1: !isScoped,
    });
    if (!revOk) return "conflict";
    if (this.isEditBlockedByTruncation(edit, note, targetVaultId, isScoped)) {
      return { outcome: "invalid" as const, errorCode: "field_truncated" };
    }
    const { id, title, content, lore, labels, aliases, parentId } = note;
    const normalizedAliases = normalizeEntityAliases(aliases);
    if (edit.field === "title" && edit.preserveOldTitleAsAlias === true) {
      const planned = planTitleRenameAliases(
        { title, aliases: normalizedAliases },
        edit.body,
        true,
      );
      if (!planned.ok) {
        return { outcome: "invalid" as const, errorCode: planned.errorCode };
      }
    }
    // This checks the entry against `before` again, just before it saves.
    return this.commit(
      {
        id,
        title,
        content,
        gmOnlyLore: lore,
        labels: normalizeEntityLabels(labels),
        aliases: normalizedAliases,
        parentId: normalizeParentId(parentId),
      },
      edit,
      current,
    );
  }
}

export interface StructuredEditHandlers<
  TEdit extends {
    id: string;
    revision: string;
    requestId: string;
    expectedVaultId?: string;
  },
  TResult,
> {
  parse: (
    payload: string,
  ) => { ok: true; edit: TEdit } | { ok: false; refusal: string };
  canonical: (edit: TEdit) => string;
  onMissing: () => TResult;
  onStale: () => TResult;
  commit: (
    before: Snapshot,
    edit: TEdit,
    current: () => boolean,
  ) => Promise<TResult>;
}

/** Shared idempotency + revision-verified commit runner for structured edits. */
export class StructuredNoteEdits<
  TEdit extends {
    id: string;
    revision: string;
    requestId: string;
    expectedVaultId?: string;
  },
  TResult,
> {
  private receipts = new Receipts();
  constructor(
    private handlers: StructuredEditHandlers<TEdit, TResult>,
    private source: Pick<NoteSource, "readNote">,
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
    if (!current()) return status("unavailable", responseVaultId);
    const parsed = this.handlers.parse(payload);
    if (!parsed.ok)
      return attachVaultIdToReply(parsed.refusal, responseVaultId);
    const { edit } = parsed;
    const resolved = resolveScopeContext(scope, edit.expectedVaultId);
    if (!resolved.ok) return resolved.refusal;
    const canonical = this.handlers.canonical(edit);
    return (
      this.receipts.find(edit.requestId, canonical, resolved.receiptScope) ??
      this.receipts.add(
        edit.requestId,
        canonical,
        this.save(
          edit,
          current,
          resolved.targetVaultId ?? "",
          resolved.isScoped,
        ).then(
          (result) =>
            attachVaultIdToReply(JSON.stringify(result), responseVaultId),
          () => status("unknown", responseVaultId),
        ),
        resolved.receiptScope,
      )
    );
  }

  private async save(
    edit: TEdit,
    current: () => boolean,
    targetVaultId: string,
    isScoped: boolean,
  ): Promise<TResult> {
    const note = await this.source.readNote(edit.id);
    if (!current()) return { status: "unavailable" } as TResult;
    if (!note || note.id !== edit.id) return this.handlers.onMissing();
    const expectedSha = await revisionOf(note);
    const revOk = await verifyScopedRevision({
      presented: edit.revision,
      vaultId: targetVaultId,
      expectedContentSha256: expectedSha,
      allowLegacyV1: !isScoped,
    });
    if (!revOk) {
      return this.handlers.onStale();
    }
    const { id, title, content, lore, labels, aliases, parentId } = note;
    return this.handlers.commit(
      {
        id,
        title,
        content,
        gmOnlyLore: lore,
        labels: normalizeEntityLabels(labels),
        aliases: normalizeEntityAliases(aliases),
        parentId: normalizeParentId(parentId),
      },
      edit,
      current,
    );
  }
}
