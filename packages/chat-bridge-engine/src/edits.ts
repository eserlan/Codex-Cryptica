export interface Snapshot {
  id: string;
  title: string;
  content: string;
  gmOnlyLore?: string;
}
interface Edit {
  id: string;
  revision: string;
  requestId: string;
  field: "content" | "gmOnlyLore";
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
    (edit.field === "content" || edit.field === "gmOnlyLore") &&
    typeof edit.body === "string" &&
    edit.body.trim() &&
    edit.body.length <= 32000
  );
}
const status = (status: string) => JSON.stringify({ status });
/** Per socket. Evicted or consumed tokens can never authorise another write. */
export class NoteEdits {
  private snapshots = new Map<string, Snapshot>();
  private receipts = new Map<
    string,
    { payload: string; result: Promise<string> }
  >();
  constructor(private commit: CommitNote) {}
  /** Entries of every type can be edited. An answer that is not one cannot. */
  remember(text: string) {
    const note = JSON.parse(text);
    if (
      typeof note.id !== "string" ||
      typeof note.text !== "string" ||
      note.truncated ||
      JSON.stringify(text).length > 63000
    )
      return text;
    const revision = crypto.randomUUID();
    if (this.snapshots.size >= 16)
      this.snapshots.delete(this.snapshots.keys().next().value!);
    const { id, title, text: content, gmOnlyLore } = note;
    this.snapshots.set(revision, { id, title, content, gmOnlyLore });
    return JSON.stringify({ ...note, revision });
  }
  async apply(payload: string, current: () => boolean) {
    if (!current()) return status("unavailable");
    let edit: Edit;
    try {
      edit = JSON.parse(payload);
    } catch {
      return status("invalid");
    }
    if (!valid(edit)) return status("invalid");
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
