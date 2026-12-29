import { normalizeEntityLabel, normalizeEntityLabels } from "schema";
import {
  normalizeParentId,
  Receipts,
  revisionOf,
  type Snapshot,
} from "./edits";
import type { NoteSource } from "./types";

export const MAX_LABEL_MUTATION_ITEMS = 64;

export interface LabelEdit {
  id: string;
  revision: string;
  requestId: string;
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

const ALLOWED_KEYS = new Set(["id", "revision", "requestId", "add", "remove"]);
const CONTROL_CHAR_RE = /[\r\n\0]/;

function isValidKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 300 &&
    value.trim() === value &&
    !CONTROL_CHAR_RE.test(value)
  );
}

function parseLabelList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LABEL_MUTATION_ITEMS) return null;
  for (let i = 0; i < raw.length; i++) {
    if (normalizeEntityLabel(raw[i]) === null) return null;
  }
  return normalizeEntityLabels(raw);
}

function parseJsonObject(value: string): Record<string, unknown> | null {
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
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId))
    return null;
  const add = Object.hasOwn(obj, "add") ? parseLabelList(obj.add) : [];
  const remove = Object.hasOwn(obj, "remove") ? parseLabelList(obj.remove) : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  if (hasOverlap(add, remove)) return null;
  return {
    id,
    revision,
    requestId,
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
    ...(add.length > 0 ? { add } : {}),
    ...(remove.length > 0 ? { remove } : {}),
  });
}

const status = (status: string) => JSON.stringify({ status });

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteLabelEdits {
  private receipts = new Receipts();
  constructor(
    private commit: CommitLabels,
    private source: Pick<NoteSource, "readNote">,
  ) {}

  async apply(payload: string, current: () => boolean): Promise<string> {
    if (!current()) return status("unavailable");
    const edit = parseLabelEdit(payload);
    if (!edit) return status("invalid");
    const canonical = canonicalLabelEditPayload(edit);
    return (
      this.receipts.find(edit.requestId, canonical) ??
      this.receipts.add(
        edit.requestId,
        canonical,
        this.save(edit, current).then(
          (result) => JSON.stringify(result),
          () => status("unknown"),
        ),
      )
    );
  }

  private async save(
    edit: LabelEdit,
    current: () => boolean,
  ): Promise<LabelEditResult> {
    const note = await this.source.readNote(edit.id);
    if (
      !note ||
      note.id !== edit.id ||
      (await revisionOf(note)) !== edit.revision
    ) {
      return { status: "conflict" };
    }
    const { id, title, content, lore, labels, parentId } = note;
    return this.commit(
      {
        id,
        title,
        content,
        gmOnlyLore: lore,
        labels: normalizeEntityLabels(labels),
        parentId: normalizeParentId(parentId),
      },
      edit,
      current,
    );
  }
}
