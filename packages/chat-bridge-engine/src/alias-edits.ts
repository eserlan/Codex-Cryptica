import {
  normalizeEntityAlias,
  normalizeEntityAliases,
  normalizeEntityAliasKey,
  parseExpectedVaultId,
} from "schema";
import { MAX_ENTITY_ALIASES } from "./aliases";
import {
  isValidBridgeKey,
  parseJsonObject,
  StructuredNoteEdits,
  type Snapshot,
} from "./edits";
import type { ScopeContext } from "./scope";
import type { NoteSource } from "./types";

export interface AliasEdit {
  id: string;
  revision: string;
  requestId: string;
  expectedVaultId?: string;
  add?: string[];
  remove?: string[];
}

export type AliasEditResult =
  | { status: "saved"; id: string; aliases: string[] }
  | { status: "editing" | "conflict" | "unavailable" | "invalid" | "unknown" };

export type CommitAliases = (
  before: Snapshot,
  edit: AliasEdit,
  current: () => boolean,
) => Promise<AliasEditResult>;

const ALLOWED_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "expectedVaultId",
  "add",
  "remove",
]);

function parseAliasList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ENTITY_ALIASES) return null;
  for (let i = 0; i < raw.length; i++) {
    if (normalizeEntityAlias(raw[i]) === null) return null;
  }
  return normalizeEntityAliases(raw);
}

const hasAllowedKeys = (obj: Record<string, unknown>) =>
  Object.keys(obj).every((key) => ALLOWED_KEYS.has(key));

function hasOverlap(add: string[], remove: string[]): boolean {
  if (add.length === 0 || remove.length === 0) return false;
  const removeKeys = new Set(remove.map(normalizeEntityAliasKey));
  return add.some((alias) => removeKeys.has(normalizeEntityAliasKey(alias)));
}

function parseOptionalExpectedVaultId(
  obj: Record<string, unknown>,
): { ok: true; value?: string } | { ok: false } {
  if (!Object.hasOwn(obj, "expectedVaultId")) return { ok: true };
  const parsed = parseExpectedVaultId(obj.expectedVaultId);
  if (parsed === null) return { ok: false };
  return { ok: true, value: parsed };
}

function parseAliasMutations(
  obj: Record<string, unknown>,
): { add: string[]; remove: string[] } | null {
  const add = Object.hasOwn(obj, "add") ? parseAliasList(obj.add) : [];
  const remove = Object.hasOwn(obj, "remove") ? parseAliasList(obj.remove) : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  if (hasOverlap(add, remove)) return null;
  return { add, remove };
}

/** Parses and strictly validates an `update_entity_aliases` payload. */
export function parseAliasEdit(value: string): AliasEdit | null {
  const obj = parseJsonObject(value);
  if (!obj || !hasAllowedKeys(obj)) return null;
  const { id, revision, requestId } = obj;
  if (
    !isValidBridgeKey(id) ||
    !isValidBridgeKey(revision) ||
    !isValidBridgeKey(requestId)
  )
    return null;
  const expectedVault = parseOptionalExpectedVaultId(obj);
  if (!expectedVault.ok) return null;
  const mutations = parseAliasMutations(obj);
  if (!mutations) return null;
  return {
    id,
    revision,
    requestId,
    ...(expectedVault.value !== undefined
      ? { expectedVaultId: expectedVault.value }
      : {}),
    ...(mutations.add.length > 0 ? { add: mutations.add } : {}),
    ...(mutations.remove.length > 0 ? { remove: mutations.remove } : {}),
  };
}

/**
 * Applies a canonical additive/subtractive alias edit on top of `existing`.
 * Removes entries matching `remove` by `normalizeEntityAliasKey`, appends new
 * entries from `add` whose key is not already present (preserving existing
 * display casing on already-present keys).
 */
export function applyAliasMutation(
  existing: readonly unknown[] | undefined | null,
  edit: Pick<AliasEdit, "add" | "remove">,
): string[] {
  const current = normalizeEntityAliases(existing);
  const toRemove = new Set(
    normalizeEntityAliases(edit.remove).map(normalizeEntityAliasKey),
  );
  const next = current.filter(
    (alias) => !toRemove.has(normalizeEntityAliasKey(alias)),
  );
  const seen = new Set(next.map(normalizeEntityAliasKey));
  for (const alias of normalizeEntityAliases(edit.add)) {
    const key = normalizeEntityAliasKey(alias);
    if (!seen.has(key)) {
      seen.add(key);
      next.push(alias);
    }
  }
  return next;
}

/** True when applying `edit` to `existing` would exceed `MAX_ENTITY_ALIASES`. */
export function hasAliasBoundOverflow(
  existing: readonly unknown[] | undefined | null,
  edit: Pick<AliasEdit, "add" | "remove">,
): boolean {
  return applyAliasMutation(existing, edit).length > MAX_ENTITY_ALIASES;
}

export type TitleRenameAliasesResult =
  | { ok: true; aliases: string[]; changed: boolean }
  | {
      ok: false;
      errorCode: "invalid_old_title" | "alias_limit_exceeded";
      message: string;
    };

/**
 * Computes the next alias list when renaming an entity with optional
 * `preserveOldTitleAsAlias`. Reuses `applyAliasMutation` so existing aliases
 * and their display casing are preserved without duplication.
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
  if (normalizeEntityAliasKey(oldAlias) === normalizeEntityAliasKey(newTitle)) {
    return { ok: true, aliases: current, changed: false };
  }
  const next = applyAliasMutation(current, { add: [oldAlias] });
  if (next.length > MAX_ENTITY_ALIASES) {
    return {
      ok: false,
      errorCode: "alias_limit_exceeded",
      message: `Adding the previous title would exceed the ${MAX_ENTITY_ALIASES}-alias limit.`,
    };
  }
  return { ok: true, aliases: next, changed: next.length !== current.length };
}

const byAliasKey = (a: string, b: string) =>
  (normalizeEntityAliasKey(a) ?? "").localeCompare(
    normalizeEntityAliasKey(b) ?? "",
  );

/**
 * Produces a canonical payload string for `requestId` idempotency checks.
 * Sorts `add` and `remove` by `normalizeEntityAliasKey` and serialises the
 * normalised display strings so reordered/whitespace/NFC equivalents replay,
 * while different requested display casing returns `conflict`.
 */
export function canonicalAliasEditPayload(edit: AliasEdit): string {
  const add = normalizeEntityAliases(edit.add).sort(byAliasKey);
  const remove = normalizeEntityAliases(edit.remove).sort(byAliasKey);
  return JSON.stringify({
    id: edit.id,
    revision: edit.revision,
    requestId: edit.requestId,
    ...(edit.expectedVaultId !== undefined
      ? { expectedVaultId: edit.expectedVaultId }
      : {}),
    ...(add.length > 0 ? { add } : {}),
    ...(remove.length > 0 ? { remove } : {}),
  });
}

const status = (s: string) => JSON.stringify({ status: s });

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteAliasEdits {
  private runner: StructuredNoteEdits<AliasEdit, AliasEditResult>;
  constructor(commit: CommitAliases, source: Pick<NoteSource, "readNote">) {
    this.runner = new StructuredNoteEdits<AliasEdit, AliasEditResult>(
      {
        parse: (payload) => {
          const edit = parseAliasEdit(payload);
          return edit
            ? { ok: true, edit }
            : { ok: false, refusal: status("invalid") };
        },
        canonical: canonicalAliasEditPayload,
        onMissing: () => ({ status: "conflict" }),
        onStale: () => ({ status: "conflict" }),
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
