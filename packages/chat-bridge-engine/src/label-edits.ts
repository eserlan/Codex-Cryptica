import {
  normalizeEntityLabel,
  normalizeEntityLabels,
  parseExpectedVaultId,
} from "schema";
import {
  isValidBridgeKey,
  parseJsonObject,
  StructuredNoteEdits,
  type Snapshot,
} from "./edits";
import type { ScopeContext } from "./scope";
import type { NoteSource } from "./types";

export const MAX_LABEL_MUTATION_ITEMS = 64;

export interface LabelEdit {
  id: string;
  revision: string;
  requestId: string;
  expectedVaultId?: string;
  add?: string[];
  remove?: string[];
}

export type LabelEditResult =
  | { status: "saved"; id: string; labels: string[] }
  | { status: "editing" | "conflict" | "unavailable" | "invalid" | "unknown" };

export type CommitLabels = (
  before: Snapshot,
  edit: LabelEdit,
  current: () => boolean,
) => Promise<LabelEditResult>;

const ALLOWED_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "expectedVaultId",
  "add",
  "remove",
]);

function parseLabelList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LABEL_MUTATION_ITEMS) return null;
  for (let i = 0; i < raw.length; i++) {
    if (normalizeEntityLabel(raw[i]) === null) return null;
  }
  return normalizeEntityLabels(raw);
}

const hasAllowedKeys = (obj: Record<string, unknown>) =>
  Object.keys(obj).every((key) => ALLOWED_KEYS.has(key));

function hasOverlap(add: string[], remove: string[]): boolean {
  if (add.length === 0 || remove.length === 0) return false;
  const removeSet = new Set(remove);
  return add.some((label) => removeSet.has(label));
}

/** Parses and strictly validates an `update_entity_labels` payload. */
export function parseLabelEdit(value: string): LabelEdit | null {
  const obj = parseJsonObject(value);
  if (!obj || !hasAllowedKeys(obj)) return null;
  const { id, revision, requestId } = obj;
  if (
    !isValidBridgeKey(id) ||
    !isValidBridgeKey(revision) ||
    !isValidBridgeKey(requestId)
  )
    return null;
  const expectedVaultId = Object.hasOwn(obj, "expectedVaultId")
    ? parseExpectedVaultId(obj.expectedVaultId)
    : undefined;
  if (Object.hasOwn(obj, "expectedVaultId") && expectedVaultId === null) {
    return null;
  }
  const add = Object.hasOwn(obj, "add") ? parseLabelList(obj.add) : [];
  const remove = Object.hasOwn(obj, "remove") ? parseLabelList(obj.remove) : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  if (hasOverlap(add, remove)) return null;
  return {
    id,
    revision,
    requestId,
    ...(typeof expectedVaultId === "string" ? { expectedVaultId } : {}),
    ...(add.length > 0 ? { add } : {}),
    ...(remove.length > 0 ? { remove } : {}),
  };
}

/**
 * Applies a canonical additive/subtractive label edit on top of `existing`,
 * preserving unrelated labels and deduplicating case-insensitively.
 */
export function applyLabelMutation(
  existing: readonly unknown[] | undefined | null,
  edit: Pick<LabelEdit, "add" | "remove">,
): string[] {
  const current = normalizeEntityLabels(existing);
  const toRemove = new Set(normalizeEntityLabels(edit.remove));
  const next = current.filter((label) => !toRemove.has(label));
  const seen = new Set(next);
  for (const label of normalizeEntityLabels(edit.add)) {
    if (!seen.has(label)) {
      seen.add(label);
      next.push(label);
    }
  }
  return next;
}

/** Produces a canonical payload string for `requestId` idempotency checks. */
export function canonicalLabelEditPayload(edit: LabelEdit): string {
  const add = normalizeEntityLabels(edit.add).sort();
  const remove = normalizeEntityLabels(edit.remove).sort();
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

const status = (status: string) => JSON.stringify({ status });

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteLabelEdits {
  private runner: StructuredNoteEdits<LabelEdit, LabelEditResult>;
  constructor(commit: CommitLabels, source: Pick<NoteSource, "readNote">) {
    this.runner = new StructuredNoteEdits<LabelEdit, LabelEditResult>(
      {
        parse: (payload) => {
          const edit = parseLabelEdit(payload);
          return edit
            ? { ok: true, edit }
            : { ok: false, refusal: status("invalid") };
        },
        canonical: canonicalLabelEditPayload,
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
