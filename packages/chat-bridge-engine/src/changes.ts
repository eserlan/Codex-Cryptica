import {
  IMAGE_TRANSFER_TTL_MS,
  normalizeEntityLabels,
  parseCreation,
  parseImageTransferRequest,
  sanitizeId,
  type Creation,
  type ImageTransferRequestInput,
} from "schema";
import { parseEdit, revisionOf, type Edit, type Snapshot } from "./edits";
import { toSharedNote, type VaultEntry } from "./entries";
import {
  createTransferId,
  formatStoredTransferRequestReply,
} from "./image-transfers";
import {
  applyLabelMutation,
  canonicalLabelEditPayload,
  parseLabelEdit,
  type LabelEdit,
} from "./label-edits";
import type { BridgeCommand } from "./types";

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
  | { kind: "labels"; before: Snapshot; edit: LabelEdit; afterLabels: string[] }
  | { kind: "entry"; id: string; command: NewEntry }
  | { kind: "link"; command: NewLink }
  | {
      kind: "image-transfer";
      transferId: string;
      expiresAt: number;
      command: ImageTransferRequestInput;
      appOrigin?: string;
    }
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

function applyLabels({ edit }: Kind<"labels">, byId: Entries) {
  const entry = byId.get(edit.id);
  if (!entry) return;
  byId.set(edit.id, {
    ...entry,
    labels: applyLabelMutation(entry.labels, edit),
  });
}

function applyEntry(
  { id, command }: Kind<"entry">,
  byId: Entries,
  texts: Map<string, Texts>,
) {
  // The page may have saved it a moment ago.
  if (byId.has(id)) return;
  const { title, type = "note", parentId: parent, hidden } = command;
  const labels = normalizeEntityLabels(command.labels);
  const visibility = hidden ? "hidden" : "visible";
  byId.set(id, {
    id,
    title,
    type,
    parent,
    ...(labels.length > 0 ? { labels } : {}),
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
    else if (change.kind === "labels") applyLabels(change, byId);
    else if (change.kind === "entry") applyEntry(change, byId, newTexts);
    else if (change.kind === "link") applyLink(change, byId);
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

async function readBefore(
  targetId: string,
  revision: string,
  { byId, texts }: View,
): Promise<Snapshot | Refusal> {
  const entry = byId.get(targetId);
  const text = texts.get(targetId);
  const stale = conflict(
    "The entry is not as it was in that revision. Read it again and use the new revision.",
  );
  if (!entry || !text) return stale;
  const note = toSharedNote(entry, text, false);
  if ((await revisionOf(note)) !== revision) return stale;
  return {
    id: entry.id,
    title: entry.title,
    content: note.content,
    gmOnlyLore: note.lore,
    labels: note.labels,
    parentId: note.parentId ?? null,
  };
}

async function planEdit(
  value: string,
  view: View,
): Promise<StoredChange | Refusal> {
  const edit = parseEdit(value);
  if (!edit) return invalid("The edit is not valid.");
  const before = await readBefore(edit.id, edit.revision, view);
  if ("status" in before) return before;
  return { kind: "edit", ...common(edit), title: before.title, before, edit };
}

async function planLabels(
  value: string,
  view: View,
): Promise<StoredChange | Refusal> {
  const edit = parseLabelEdit(value);
  if (!edit) return invalid("The label change is not valid.");
  const before = await readBefore(edit.id, edit.revision, view);
  if ("status" in before) return before;
  return {
    kind: "labels",
    requestId: edit.requestId,
    payload: canonicalLabelEditPayload(edit),
    title: before.title,
    before,
    edit,
    afterLabels: applyLabelMutation(before.labels, edit),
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

function planImageTransfer(
  value: string,
  { byId }: View,
  now: number,
  appOrigin?: string,
): StoredChange | Refusal {
  const command = parseImageTransferRequest(parseJson(value));
  if (!command) return invalid("The image transfer request is not valid.");
  const entry = byId.get(command.entityId);
  if (!entry) return invalid("That entity does not exist.");
  return {
    kind: "image-transfer",
    requestId: command.requestId,
    payload: sortedJson(command),
    title: entry.title,
    transferId: createTransferId(),
    expiresAt: now + IMAGE_TRANSFER_TTL_MS,
    command,
    ...(appOrigin ? { appOrigin } : {}),
  };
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
  if (change.kind === "edit" || change.kind === "labels") return change.edit.id;
  if (change.kind === "image-transfer") return change.command.entityId;
  return change.command.sourceId;
};
const stored = (change: StoredChange) =>
  change.kind === "image-transfer"
    ? formatStoredTransferRequestReply({
        transferId: change.transferId,
        entityId: change.command.entityId,
        expiresAt: change.expiresAt,
        appOrigin: change.appOrigin,
      })
    : JSON.stringify({
        status: "stored",
        id: idOf(change),
        ...(change.kind === "labels" ? { labels: change.afterLabels } : {}),
        message: STORED,
      });

export interface StoredAnswer {
  text: string;
  /** Set when this call stored something new. */
  added?: { change: StoredChange; waiting: number };
}

function planCommand(
  command: BridgeCommand,
  view: View,
  now: number,
  appOrigin?: string,
): Promise<StoredChange | Refusal> | StoredChange | Refusal {
  if (command.name === "update_entity") return planEdit(command.value, view);
  if (command.name === "update_entity_labels")
    return planLabels(command.value, view);
  if (command.name === "request_image_transfer")
    return planImageTransfer(command.value, view, now, appOrigin);
  return planCreation(command, view);
}

/** Checks one change and stores it for the page, or says why not. */
export async function storeChange(
  command: BridgeCommand,
  store: ChangeStore,
  options?: { now?: () => number; appOrigin?: string },
): Promise<StoredAnswer | null> {
  const now = options?.now ?? (() => Date.now());
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const vault = await store.open();
    const view = withChanges(vault);
    const sent = parseJson(command.value) as { requestId?: unknown } | null;
    const known = vault.changes.find(
      ({ requestId }) => requestId === sent?.requestId,
    );
    if (known) return repeat(known, command);
    const plan = await planCommand(command, view, now(), options?.appOrigin);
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
  let payload: string | null;
  if (name === "update_entity_labels") {
    const edit = parseLabelEdit(value);
    payload = edit ? canonicalLabelEditPayload(edit) : null;
  } else if (name === "update_entity") {
    const sent = parseJson(value) as object | null;
    payload = sent ? sortedJson(sent) : null;
  } else if (name === "request_image_transfer") {
    const parsed = parseImageTransferRequest(parseJson(value));
    payload = parsed ? sortedJson(parsed) : null;
  } else {
    const sent = parseJson(value);
    const normalized = parseCreation(name, sent);
    payload = normalized ? sortedJson(normalized) : null;
  }
  if (payload !== null && payload === known.payload && !known.problem)
    return { text: stored(known) };
  return {
    text: JSON.stringify(
      conflict("That requestId was used before. Read the entry again."),
    ),
  };
}
