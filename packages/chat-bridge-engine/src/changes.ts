import { parseCreation, sanitizeId, type Creation } from "schema";
import { parseEdit, type Edit, type Snapshot } from "./edits";
import { toSharedNote, type VaultEntry } from "./entries";
import type { BridgeCommand, SharedNote } from "./types";

type NewEntry = Extract<Creation, { name: "create_entity" }>;
type NewLink = Extract<Creation, { name: "create_relationship" }>;

/** A change ChatGPT made while the page was away. The page saves it later. */
export type StoredChange = {
  /** The client's own ID for this change. A repeat of it is not a new one. */
  requestId: string;
  /** What the client sent, to tell a repeat from a reused ID. */
  payload: string;
  /** The entry this is about, for the user. */
  title: string;
  /** Why the page could not save it. It then waits for the user's choice. */
  problem?: string;
} & (
  | { kind: "edit"; before: Snapshot; edit: Edit }
  | { kind: "entry"; id: string; command: NewEntry }
  | { kind: "link"; command: NewLink }
);

export interface Texts {
  content: string;
  lore: string;
}

/** A vault as stored on this device, with the changes that wait for it. */
export interface StoredVault<Entry extends VaultEntry = VaultEntry> {
  entries: Entry[];
  /** Text by entry ID. */
  texts: Map<string, Texts>;
  changes: StoredChange[];
}

export type AddResult = "added" | "changed" | "full" | "ended";

export interface ChangeStore {
  open(): Promise<StoredVault>;
  /**
   * Adds a change, but only while the share stands and the waiting changes are
   * still the ones it was checked against.
   */
  add(change: StoredChange, seen: StoredChange[]): Promise<AddResult>;
}

/** Enough for a long session, without filling the device. */
export const MAX_STORED_CHANGES = 100;
const MAX_TRIES = 3;
const STORED =
  "Stored on the user's device. It joins the vault when they next open Codex Cryptica, and reading the entry already shows it. Do not send it again.";
const NOTHING = "Nothing was changed. ";

export const normalTitle = (title: string) =>
  title.normalize("NFC").trim().toLowerCase();

export const hasLink = (
  links: VaultEntry["connections"],
  { targetId, relation, label }: NewLink,
) =>
  !!links?.some(
    (link) =>
      link.target === targetId &&
      link.type === relation &&
      normalTitle(link.label ?? "") === normalTitle(label ?? ""),
  );

/**
 * Identifies an entry's exact text. A service worker can stop between a read
 * and the edit, so this has to be the same whenever it is worked out.
 */
export async function revisionOf(note: SharedNote): Promise<string> {
  const { id, title, content, lore } = note;
  const bytes = new TextEncoder().encode(
    JSON.stringify([id, title, content, lore]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

type Entries = Map<string, VaultEntry>;
type Kind<K extends StoredChange["kind"]> = Extract<StoredChange, { kind: K }>;

function applyEdit(
  { edit }: Kind<"edit">,
  byId: Entries,
  texts: Map<string, Texts>,
) {
  if (edit.field === "title") {
    const entry = byId.get(edit.id);
    if (entry) byId.set(edit.id, { ...entry, title: edit.body });
    return;
  }
  const text = texts.get(edit.id);
  if (!text) return;
  const field = edit.field === "content" ? "content" : "lore";
  texts.set(edit.id, { ...text, [field]: edit.body });
}

function applyEntry(
  { id, command }: Kind<"entry">,
  byId: Entries,
  texts: Map<string, Texts>,
) {
  // The page may have saved it a moment ago.
  if (byId.has(id)) return;
  const { title, type = "note", parentId: parent, hidden } = command;
  const visibility = hidden ? "hidden" : "visible";
  byId.set(id, {
    id,
    title,
    type,
    parent,
    ...(hidden === undefined ? {} : { visibility }),
  });
  const { content = "", gmOnlyLore: lore = "" } = command;
  texts.set(id, { content, lore });
}

function applyLink({ command }: Kind<"link">, byId: Entries) {
  const source = byId.get(command.sourceId);
  if (!source || hasLink(source.connections, command)) return;
  const { targetId: target, relation: type, label, hidden } = command;
  const link = { target, type, label, hidden };
  const connections = [...(source.connections ?? []), link];
  byId.set(source.id, { ...source, connections });
}

/** The vault as it will be once the waiting changes are saved. */
export function withChanges({ entries, texts, changes }: StoredVault) {
  const byId = new Map(entries.map((entry) => [entry.id, entry])) as Entries;
  const newTexts = new Map(texts);
  for (const change of changes) {
    if (change.problem) continue;
    if (change.kind === "edit") applyEdit(change, byId, newTexts);
    else if (change.kind === "entry") applyEntry(change, byId, newTexts);
    else applyLink(change, byId);
  }
  return { byId, texts: newTexts };
}

type View = ReturnType<typeof withChanges>;
type Refusal = { status: "invalid" | "conflict"; message: string };

const invalid = (message: string): Refusal => ({
  status: "invalid",
  message: NOTHING + message,
});
const conflict = (message: string): Refusal => ({
  status: "conflict",
  message: NOTHING + message,
});
const sortedJson = (value: object) =>
  JSON.stringify(value, Object.keys(value).sort());

const common = (request: Creation | Edit) => ({
  requestId: request.requestId,
  payload: sortedJson(request),
});

async function planEdit(
  value: string,
  { byId, texts }: View,
): Promise<StoredChange | Refusal> {
  const edit = parseEdit(value);
  if (!edit) return invalid("The edit is not valid.");
  const entry = byId.get(edit.id);
  const text = texts.get(edit.id);
  const stale = conflict(
    "The entry is not as it was in that revision. Read it again and use the new revision.",
  );
  if (!entry || !text) return stale;
  const { id, title } = entry;
  const note = toSharedNote(entry, text, false);
  if ((await revisionOf(note)) !== edit.revision) return stale;
  return {
    kind: "edit",
    ...common(edit),
    title,
    before: { id, title, content: note.content, gmOnlyLore: note.lore },
    edit,
  };
}

function freeId(title: string, byId: View["byId"]): string {
  const base = sanitizeId(title) || "untitled";
  let id = base;
  for (let i = 1; byId.has(id); i++) id = `${base}-${i}`;
  return id;
}

function planLink(command: NewLink, { byId }: View): StoredChange | Refusal {
  const source = byId.get(command.sourceId);
  if (!source || !byId.has(command.targetId))
    return invalid("One of those entries does not exist.");
  if (hasLink(source.connections, command))
    return conflict("That relationship already exists.");
  return { kind: "link", ...common(command), title: source.title, command };
}

function planEntry(command: NewEntry, { byId }: View): StoredChange | Refusal {
  const { title, parentId } = command;
  // The page finds a parent by its cleaned-up ID.
  if (parentId && !(byId.has(parentId) && sanitizeId(parentId) === parentId))
    return invalid("The parent entry does not exist.");
  const taken = [...byId.values()].some(
    (entry) => normalTitle(entry.title) === normalTitle(title),
  );
  if (taken) return conflict("An entry with that title already exists.");
  const id = freeId(title, byId);
  return { kind: "entry", ...common(command), title, id, command };
}

function planCreation({ name, value }: BridgeCommand, view: View) {
  const command = parseCreation(name, parseJson(value));
  if (!command) return invalid("The request is not valid.");
  return command.name === "create_entity"
    ? planEntry(command, view)
    : planLink(command, view);
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** The entry that a relationship or edit belongs to, or the new one. */
const idOf = (change: StoredChange) => {
  if (change.kind === "entry") return change.id;
  return change.kind === "edit" ? change.edit.id : change.command.sourceId;
};
const stored = (change: StoredChange) =>
  JSON.stringify({ status: "stored", id: idOf(change), message: STORED });

export interface StoredAnswer {
  text: string;
  /** Set when this call stored something new. */
  added?: { change: StoredChange; waiting: number };
}

/** Checks one change and stores it for the page, or says why not. */
export async function storeChange(
  command: BridgeCommand,
  store: ChangeStore,
): Promise<StoredAnswer | null> {
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const vault = await store.open();
    const view = withChanges(vault);
    const sent = parseJson(command.value) as { requestId?: unknown } | null;
    const known = vault.changes.find(
      ({ requestId }) => requestId === sent?.requestId,
    );
    if (known) return repeat(known, command);
    const plan =
      command.name === "update_entity"
        ? await planEdit(command.value, view)
        : planCreation(command, view);
    if ("status" in plan) return { text: JSON.stringify(plan) };
    const result = await store.add(plan, vault.changes);
    if (result === "added")
      return {
        text: stored(plan),
        added: { change: plan, waiting: vault.changes.length + 1 },
      };
    if (result === "ended") return null;
    if (result === "full")
      return {
        text: JSON.stringify({
          status: "unavailable",
          message:
            NOTHING +
            "Too many changes are waiting. Ask the user to open Codex Cryptica, then try again.",
        }),
      };
  }
  return null;
}

/** The answer to a request ID that is already waiting. */
function repeat(known: StoredChange, { name, value }: BridgeCommand) {
  const sent = parseJson(value) as object;
  const payload = sortedJson(
    name === "update_entity" ? sent : { ...sent, name },
  );
  if (payload === known.payload && !known.problem)
    return { text: stored(known) };
  return {
    text: JSON.stringify(
      conflict("That requestId was used before. Read the entry again."),
    ),
  };
}
