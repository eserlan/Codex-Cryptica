import { isEntryTitle, normalizeEntityLabels, sanitizeId } from "schema";
import type { NoteSource, SharedNote } from "./types";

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
  parentId: string | null;
}
export interface Edit {
  id: string;
  revision: string;
  requestId: string;
  field: "content" | "gmOnlyLore" | "title";
  body: string;
}
export type CommitNote = (
  before: Snapshot,
  edit: Edit,
  current: () => boolean,
) => Promise<"saved" | "editing" | "conflict" | "unavailable">;

function valid(edit: Edit) {
  return (
    edit &&
    Object.keys(edit).length === 5 &&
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
/** The edit in a request, or null when it is not one. */
export function parseEdit(value: string): Edit | null {
  try {
    const edit = JSON.parse(value) as Edit;
    return valid(edit) ? edit : null;
  } catch {
    return null;
  }
}
const status = (status: string) => JSON.stringify({ status });
/** Entries of every type can be edited. An answer that is not one cannot. */
const isEditable = (
  note: {
    id?: unknown;
    text?: unknown;
    truncated?: boolean;
    labelsOmitted?: number;
  },
  answer: string,
) =>
  typeof note.id === "string" &&
  typeof note.text === "string" &&
  !note.truncated &&
  !(typeof note.labelsOmitted === "number" && note.labelsOmitted > 0) &&
  JSON.stringify(answer).length <= 63000;

/**
 * Identifies an entry's exact text and labels. The page may answer a read and
 * the service worker the edit, or the page may have reconnected in between, so
 * this has to be the same wherever and whenever it is worked out.
 */
export async function revisionOf(
  note: Pick<
    SharedNote,
    "id" | "title" | "content" | "lore" | "labels" | "parentId"
  >,
): Promise<string> {
  const { id, title, content, lore, labels, parentId } = note;
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      id,
      title,
      content,
      lore,
      normalizeEntityLabels(labels),
      normalizeParentId(parentId),
    ]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Adds the revision that an edit of the entry in this answer has to name. */
export async function addRevision(text: string): Promise<string> {
  const answer = JSON.parse(text);
  if (!isEditable(answer, text)) return text;
  // From what the client was sent, so it can only replace text it has seen.
  const {
    id,
    title,
    text: content,
    gmOnlyLore: lore = "",
    labels = [],
    parentId = null,
  } = answer;
  const revision = await revisionOf({
    id,
    title,
    content,
    lore,
    labels,
    parentId,
  });
  return JSON.stringify({ ...answer, revision });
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
  find(requestId: string, payload: string) {
    const known = this.byId.get(requestId);
    if (!known) return null;
    return known.payload === payload ? known.result : status("conflict");
  }
  add(requestId: string, payload: string, result: Promise<string>) {
    if (this.byId.size >= 32) this.byId.delete(this.byId.keys().next().value!);
    this.byId.set(requestId, { payload, result });
    void result.then((answer) => {
      const changed = ["saved", "unknown"].includes(JSON.parse(answer).status);
      // It may have made way for a newer request with the same ID.
      if (!changed && this.byId.get(requestId)?.result === result)
        this.byId.delete(requestId);
    });
    return result;
  }
}

/** Lasts as long as the share, so that a repeat after a drop is recognised. */
export class NoteEdits {
  private receipts = new Receipts();
  constructor(
    private commit: CommitNote,
    private source: Pick<NoteSource, "readNote">,
  ) {}
  async apply(payload: string, current: () => boolean) {
    if (!current()) return status("unavailable");
    const edit = parseEdit(payload);
    if (!edit) return status("invalid");
    return (
      this.receipts.find(edit.requestId, payload) ??
      this.receipts.add(
        edit.requestId,
        payload,
        this.save(edit, current).then(status, () => status("unknown")),
      )
    );
  }
  private async save(edit: Edit, current: () => boolean) {
    const note = await this.source.readNote(edit.id);
    if (!note || (await revisionOf(note)) !== edit.revision) return "conflict";
    const { id, title, content, lore, labels, parentId } = note;
    // This checks the entry against `before` again, just before it saves.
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

export interface StructuredEditHandlers<
  TEdit extends { id: string; revision: string; requestId: string },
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
  TEdit extends { id: string; revision: string; requestId: string },
  TResult,
> {
  private receipts = new Receipts();
  constructor(
    private handlers: StructuredEditHandlers<TEdit, TResult>,
    private source: Pick<NoteSource, "readNote">,
  ) {}

  async apply(payload: string, current: () => boolean): Promise<string> {
    if (!current()) return status("unavailable");
    const parsed = this.handlers.parse(payload);
    if (!parsed.ok) return parsed.refusal;
    const { edit } = parsed;
    const canonical = this.handlers.canonical(edit);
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

  private async save(edit: TEdit, current: () => boolean): Promise<TResult> {
    const note = await this.source.readNote(edit.id);
    if (!current()) return { status: "unavailable" } as TResult;
    if (!note || note.id !== edit.id) return this.handlers.onMissing();
    if ((await revisionOf(note)) !== edit.revision) {
      return this.handlers.onStale();
    }
    const { id, title, content, lore, labels, parentId } = note;
    return this.handlers.commit(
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
