import { isEntryTitle } from "schema";

export interface Snapshot {
  id: string;
  title: string;
  content: string;
  gmOnlyLore?: string;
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
export const isEditable = (
  note: { id?: unknown; text?: unknown; truncated?: boolean },
  answer: string,
) =>
  typeof note.id === "string" &&
  typeof note.text === "string" &&
  !note.truncated &&
  JSON.stringify(answer).length <= 63000;

/** Per socket. Evicted or consumed tokens can never authorise another write. */
export class NoteEdits {
  private snapshots = new Map<string, Snapshot>();
  private receipts = new Map<
    string,
    { payload: string; result: Promise<string> }
  >();
  constructor(private commit: CommitNote) {}
  remember(text: string) {
    const note = JSON.parse(text);
    if (!isEditable(note, text)) return text;
    const revision = crypto.randomUUID();
    if (this.snapshots.size >= 16)
      this.snapshots.delete(this.snapshots.keys().next().value!);
    const { id, title, text: content, gmOnlyLore } = note;
    this.snapshots.set(revision, { id, title, content, gmOnlyLore });
    return JSON.stringify({ ...note, revision });
  }
  async apply(payload: string, current: () => boolean) {
    if (!current()) return status("unavailable");
    const edit = parseEdit(payload);
    if (!edit) return status("invalid");
    const existing = this.receipts.get(edit.requestId);
    if (existing)
      return existing.payload === payload
        ? existing.result
        : status("conflict");
    const before = this.snapshots.get(edit.revision);
    if (!before || before.id !== edit.id) return status("conflict");
    this.snapshots.delete(edit.revision);
    const result = this.commit(before, edit, current).then(status, () =>
      status("unknown"),
    );
    if (this.receipts.size >= 32)
      this.receipts.delete(this.receipts.keys().next().value!);
    this.receipts.set(edit.requestId, { payload, result });
    return result;
  }
}
