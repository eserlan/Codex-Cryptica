import {
  IMAGE_TRANSFER_TTL_MS,
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseCreation,
  parseImageTransferRequest,
  parseRelationshipCommand,
  sanitizeId,
  type Creation,
  type ImageTransferRequestInput,
  type RelationshipCommand,
  type RequestEnvelope,
  type VaultGrantScope,
} from "schema";
import {
  attachVaultIdToReply,
  canonicalEditPayload,
  normalizeParentId,
  parseEdit,
  revisionOf,
  type Edit,
  type Snapshot,
} from "./edits";
import {
  isFieldProofAuthorizedFor,
  isFieldTruncatedInMask,
  isNoteFieldTruncated,
  splitRevisionProofSuffix,
} from "./entity-revision";
import { connectionsOf, toSharedNote, type VaultEntry } from "./entries";
import {
  createTransferId,
  formatStoredTransferRequestReply,
} from "./image-transfers";
import {
  applyAliasMutation,
  canonicalAliasEditPayload,
  hasAliasBoundOverflow,
  parseAliasEdit,
  planTitleRenameAliases,
  type AliasEdit,
} from "./alias-edits";
import { MAX_ENTITY_ALIASES } from "./aliases";
import {
  applyLabelMutation,
  canonicalLabelEditPayload,
  parseLabelEdit,
  type LabelEdit,
} from "./label-edits";
import {
  canonicalMoveEditPayload,
  isSubdirectoryBacked,
  parseMoveEdit,
  parseMoveEditDetailed,
  wouldCreateCycle,
  type MoveEdit,
  type MoveRefusalReason,
} from "./move-edits";
import { areSameLinks, hasLink, linksTo, normalTitle } from "./links";
import type { EdgeLink } from "./edges";
import {
  planRelationshipEdit,
  type RelationshipRefusalReason,
  type SavedRelationship,
} from "./relationship-edits";
import { answerIfOutdated, type AppOutdated } from "./outdated-app";
import {
  classifyRequestReplay,
  findMatchingReceipt,
  formatReplayReply,
  hashChangePayload,
  matchesChangeIdentity,
  type ChangeReceipt,
} from "./change-receipts";
import {
  isEnvelopeCurrent,
  resolveRequestScope,
  verifyScopedRevision,
} from "./scope";
import type { BridgeCommand, ShareGrant } from "./types";

type NewEntry = Extract<Creation, { name: "create_entity" }>;
type NewLink = Extract<Creation, { name: "create_relationship" }>;

/** A change made by the chat app while the page was away. Saved later. */
export type StoredChange = {
  /** The client's own ID for this change. A repeat of it is not a new one. */
  requestId: string;
  /** What the client sent, to tell a repeat from a reused ID. */
  payload: string;
  /** The entry this is about, for the user. */
  title: string;
  /** The chat app that made it. Older changes do not have it. */
  client?: string;
  /** Why the page could not save it. It then waits for the user's choice. */
  problem?: string;
  /** Immutable provenance captured at admission/enqueue for apply-time revalidation. */
  vaultId?: string;
  grantId?: string;
  connectionId?: string;
  clientId?: string;
  scope?: VaultGrantScope;
} & (
  | { kind: "edit"; before: Snapshot; edit: Edit }
  | { kind: "labels"; before: Snapshot; edit: LabelEdit; afterLabels: string[] }
  | {
      kind: "aliases";
      before: Snapshot;
      edit: AliasEdit;
      afterAliases: string[];
    }
  | {
      kind: "move";
      before: Snapshot;
      edit: MoveEdit;
      oldParentId: string | null;
      newParentId: string | null;
    }
  | { kind: "entry"; id: string; command: NewEntry }
  | { kind: "link"; command: NewLink }
  | {
      kind: "relationship";
      command: RelationshipCommand;
      targetTitle: string;
      /** The link that it edits or removes, as it was. */
      link: EdgeLink;
      /** Every link from the source to the target, before and after. */
      before: EdgeLink[];
      after: EdgeLink[];
      saved: SavedRelationship;
    }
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
  /** Durable outcomes for completed, conflicted, discarded, or failed changes. */
  receipts?: ChangeReceipt[];
  /** Optional secrecy predicate matching the read path's connection projection. */
  isSecret?: (entry: Entry) => boolean;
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

type Entries = Map<string, VaultEntry>;
type Kind<K extends StoredChange["kind"]> = Extract<StoredChange, { kind: K }>;

function applyEdit(
  { edit }: Kind<"edit">,
  byId: Entries,
  texts: Map<string, Texts>,
) {
  if (edit.field === "title") {
    const entry = byId.get(edit.id);
    if (entry) {
      const planned = edit.preserveOldTitleAsAlias
        ? planTitleRenameAliases(entry, edit.body, true)
        : null;
      if (planned && !planned.ok) return;
      byId.set(edit.id, {
        ...entry,
        title: edit.body,
        ...(planned ? { aliases: planned.aliases } : {}),
      });
    }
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

function applyAliases({ edit }: Kind<"aliases">, byId: Entries) {
  const entry = byId.get(edit.id);
  if (!entry) return;
  byId.set(edit.id, {
    ...entry,
    aliases: applyAliasMutation(entry.aliases, edit),
  });
}

function applyMove({ edit }: Kind<"move">, byId: Entries) {
  const entry = byId.get(edit.id);
  if (!entry) return;
  byId.set(edit.id, {
    ...entry,
    parent: edit.newParentId ?? undefined,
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
  const aliases = normalizeEntityAliases(command.aliases);
  const visibility = hidden ? "hidden" : "visible";
  byId.set(id, {
    id,
    title,
    type,
    parent,
    ...(labels.length > 0 ? { labels } : {}),
    ...(aliases.length > 0 ? { aliases } : {}),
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

function applyRelationship(
  { command, before, after }: Kind<"relationship">,
  byId: Entries,
) {
  const source = byId.get(command.sourceId);
  // The page may have saved it a moment ago, or the user changed the links.
  if (
    !source ||
    !areSameLinks(linksTo(source.connections, command.targetId), before)
  )
    return;
  const others = (source.connections ?? []).filter(
    (link) => link.target !== command.targetId,
  );
  byId.set(source.id, { ...source, connections: [...others, ...after] });
}

/** The vault as it will be once the waiting changes are saved. */
export function withChanges({ entries, texts, changes }: StoredVault) {
  const byId = new Map(entries.map((entry) => [entry.id, entry])) as Entries;
  const newTexts = new Map(texts);
  for (const change of changes) {
    if (change.problem) continue;
    if (change.kind === "edit") applyEdit(change, byId, newTexts);
    else if (change.kind === "labels") applyLabels(change, byId);
    else if (change.kind === "aliases") applyAliases(change, byId);
    else if (change.kind === "move") applyMove(change, byId);
    else if (change.kind === "entry") applyEntry(change, byId, newTexts);
    else if (change.kind === "link") applyLink(change, byId);
    else if (change.kind === "relationship") applyRelationship(change, byId);
  }
  return { byId, texts: newTexts };
}

type View = ReturnType<typeof withChanges>;
type RefusalReason = MoveRefusalReason | RelationshipRefusalReason;
type Refusal = {
  status: "invalid" | "conflict";
  message: string;
  reason?: RefusalReason;
  errorCode?: string;
};

const invalid = (
  message: string,
  reason?: RefusalReason,
  errorCode?: string,
): Refusal => ({
  status: "invalid",
  ...(reason ? { reason } : {}),
  ...(errorCode ? { errorCode } : {}),
  message: NOTHING + message,
});
const conflict = (message: string, reason?: RefusalReason): Refusal => ({
  status: "conflict",
  ...(reason ? { reason } : {}),
  message: NOTHING + message,
});
const sortedJson = (value: object) =>
  JSON.stringify(value, Object.keys(value).sort());

const common = (request: Creation | Edit | RelationshipCommand) => ({
  requestId: request.requestId,
  payload: sortedJson(request),
});

async function readBefore(
  targetId: string,
  revision: string,
  { byId, texts }: View,
  options?: { vaultId?: string; isScoped?: boolean },
): Promise<Snapshot | Refusal> {
  const entry = byId.get(targetId);
  const text = texts.get(targetId);
  const stale = conflict(
    "The entry is not as it was in that revision. Read it again and use the new revision.",
  );
  if (!entry || !text) return stale;
  const note = toSharedNote(entry, text, false);
  const expectedSha = await revisionOf(note);
  const revOk = await verifyScopedRevision({
    presented: revision,
    vaultId: options?.vaultId ?? "",
    expectedContentSha256: expectedSha,
    allowLegacyV1: !options?.isScoped,
  });
  if (!revOk) return stale;
  return {
    id: entry.id,
    title: entry.title,
    content: note.content,
    gmOnlyLore: note.lore,
    labels: note.labels,
    aliases: note.aliases,
    parentId: note.parentId ?? null,
  };
}

const defaultIsSecret = (entry: VaultEntry): boolean =>
  entry.visibility === "hidden";

function checkTruncatedEditField(
  edit: Edit,
  view: View,
  isSecret: (entry: VaultEntry) => boolean,
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
): Refusal | null {
  if (edit.field !== "content" && edit.field !== "gmOnlyLore") return null;
  const refusal = invalid(
    "This field is too long to replace completely from chat because get_entity truncates it. You can still update the title, labels, aliases, or parent.",
    undefined,
    "field_truncated",
  );
  const { mask, fieldRead } = splitRevisionProofSuffix(edit.revision);
  if (mask === null && isFieldProofAuthorizedFor(fieldRead, edit.field)) {
    return null;
  }
  if (isFieldTruncatedInMask(mask, edit.field)) return refusal;
  const entry = view.byId.get(edit.id);
  const text = view.texts.get(edit.id);
  if (!entry || !text) return null;
  const note = toSharedNote(entry, text, isSecret(entry));
  const connections = connectionsOf(
    entry.id,
    (other) => view.byId.get(other),
    view.byId.values(),
    isSecret,
  );
  const scopeVaultId = revisionOptions?.isScoped
    ? revisionOptions.vaultId
    : undefined;
  return isNoteFieldTruncated(note, edit.field, connections, scopeVaultId)
    ? refusal
    : null;
}

async function planEdit(
  value: string,
  view: View,
  isSecret: (entry: VaultEntry) => boolean,
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
): Promise<StoredChange | Refusal> {
  const edit = parseEdit(value);
  if (!edit) return invalid("The edit is not valid.");
  const before = await readBefore(
    edit.id,
    edit.revision,
    view,
    revisionOptions,
  );
  if ("status" in before) return before;
  const truncatedRefusal = checkTruncatedEditField(
    edit,
    view,
    isSecret,
    revisionOptions,
  );
  if (truncatedRefusal) return truncatedRefusal;
  if (edit.field === "title" && edit.preserveOldTitleAsAlias) {
    const planned = planTitleRenameAliases(before, edit.body, true);
    if (!planned.ok) return invalid(planned.message);
  }
  return {
    kind: "edit",
    requestId: edit.requestId,
    payload: canonicalEditPayload(edit),
    title: before.title,
    before,
    edit,
  };
}

async function planLabels(
  value: string,
  view: View,
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
): Promise<StoredChange | Refusal> {
  const edit = parseLabelEdit(value);
  if (!edit) return invalid("The label change is not valid.");
  const before = await readBefore(
    edit.id,
    edit.revision,
    view,
    revisionOptions,
  );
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

async function planAliases(
  value: string,
  view: View,
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
): Promise<StoredChange | Refusal> {
  const edit = parseAliasEdit(value);
  if (!edit) return invalid("The alias change is not valid.");
  const before = await readBefore(
    edit.id,
    edit.revision,
    view,
    revisionOptions,
  );
  if ("status" in before) return before;
  if (hasAliasBoundOverflow(before.aliases, edit)) {
    return invalid(`An entry may have at most ${MAX_ENTITY_ALIASES} aliases.`);
  }
  return {
    kind: "aliases",
    requestId: edit.requestId,
    payload: canonicalAliasEditPayload(edit),
    title: before.title,
    before,
    edit,
    afterAliases: applyAliasMutation(before.aliases, edit),
  };
}

function validateMoveTarget(
  entry: VaultEntry,
  edit: MoveEdit,
  byId: View["byId"],
): Refusal | null {
  if (edit.newParentId === null) {
    return isSubdirectoryBacked(entry)
      ? invalid(
          "Entries stored in a subfolder cannot be moved to the vault root.",
          "subdirectory_root",
        )
      : null;
  }
  const hasTarget =
    byId.has(edit.newParentId) &&
    sanitizeId(edit.newParentId) === edit.newParentId;
  if (!hasTarget) {
    return invalid("The target parent entry does not exist.", "missing_parent");
  }
  return wouldCreateCycle(edit.id, edit.newParentId, byId)
    ? invalid("That move would create a containment cycle.", "cycle")
    : null;
}

async function planMove(
  value: string,
  view: View,
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
): Promise<StoredChange | Refusal> {
  const parsed = parseMoveEditDetailed(value);
  if (!parsed.ok) {
    return invalid(
      parsed.reason === "self_parent"
        ? "An entry cannot be moved inside itself."
        : "The move is not valid.",
      parsed.reason,
    );
  }
  const { edit } = parsed;
  const entry = view.byId.get(edit.id);
  if (!entry) return invalid("That entry does not exist.", "missing_entity");
  const before = await readBefore(
    edit.id,
    edit.revision,
    view,
    revisionOptions,
  );
  if ("status" in before) return { ...before, reason: "stale_revision" };
  const targetRefusal = validateMoveTarget(entry, edit, view.byId);
  if (targetRefusal) return targetRefusal;
  return {
    kind: "move",
    requestId: edit.requestId,
    payload: canonicalMoveEditPayload(edit),
    title: before.title,
    before,
    edit,
    oldParentId: normalizeParentId(entry.parent),
    newParentId: edit.newParentId,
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

const RELATIONSHIP_REFUSALS: Record<RelationshipRefusalReason, string> = {
  missing_entity: "That entry does not exist.",
  missing_relationship:
    "That relationship does not exist. Read the entry again to see its relationships.",
  stale_revision:
    "The relationship is not as it was in that revision. Read the entry again and use the new revision.",
  duplicate_relationship: "The same relationship already exists.",
  gm_only:
    "The user keeps that relationship for the GM only. Only they can show it to players.",
};

async function planRelationship(
  { name, value }: BridgeCommand,
  { byId }: View,
): Promise<StoredChange | Refusal> {
  const command = parseRelationshipCommand(name, parseJson(value));
  if (!command) return invalid("The relationship change is not valid.");
  const { sourceId, targetId } = command;
  const source = byId.get(sourceId);
  if (!source)
    return invalid(RELATIONSHIP_REFUSALS.missing_entity, "missing_entity");
  const plan = await planRelationshipEdit(command, source.connections);
  if (!plan.ok) {
    const { status, reason = "stale_revision" } = plan.refusal;
    const refuse = status === "invalid" ? invalid : conflict;
    return refuse(RELATIONSHIP_REFUSALS[reason], reason);
  }
  return {
    kind: "relationship",
    ...common(command),
    title: source.title,
    targetTitle: byId.get(targetId)?.title ?? targetId,
    command,
    link: linksTo([plan.link], targetId)[0],
    before: linksTo(source.connections, targetId),
    after: linksTo(plan.links, targetId),
    saved: plan.saved,
  };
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
  const outdated = answerIfOutdated(name);
  if (outdated) return outdated;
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
  if (
    change.kind === "edit" ||
    change.kind === "labels" ||
    change.kind === "aliases" ||
    change.kind === "move"
  )
    return change.edit.id;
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
        ...(change.kind === "relationship" ? change.saved : {}),
        status: "stored",
        id: idOf(change),
        ...(change.kind === "labels" ? { labels: change.afterLabels } : {}),
        ...(change.kind === "aliases" ? { aliases: change.afterAliases } : {}),
        ...(change.kind === "move"
          ? {
              oldParentId: change.oldParentId,
              newParentId: change.newParentId,
            }
          : {}),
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
  revisionOptions?: { vaultId?: string; isScoped?: boolean },
  isSecret: (entry: VaultEntry) => boolean = defaultIsSecret,
): Promise<StoredChange | Refusal> | StoredChange | Refusal | AppOutdated {
  if (command.name === "update_entity")
    return planEdit(command.value, view, isSecret, revisionOptions);
  if (command.name === "update_entity_labels")
    return planLabels(command.value, view, revisionOptions);
  if (command.name === "update_entity_aliases")
    return planAliases(command.value, view, revisionOptions);
  if (command.name === "move_entity")
    return planMove(command.value, view, revisionOptions);
  if (
    command.name === "update_relationship" ||
    command.name === "delete_relationship"
  )
    return planRelationship(command, view);
  if (command.name === "request_image_transfer")
    return planImageTransfer(command.value, view, now, appOrigin);
  return planCreation(command, view);
}

function validateEnvelopeForWrite(
  envelope: RequestEnvelope,
  now: number,
  responseVaultId: string | undefined,
): StoredAnswer | null {
  if (isEnvelopeCurrent(envelope, now, true)) return null;
  const errorCode =
    now >= envelope.expiresAt ? "grant_expired" : "insufficient_scope";
  return {
    text: JSON.stringify({
      status: "unavailable",
      errorCode,
      ...(responseVaultId ? { vaultId: responseVaultId } : {}),
      message:
        NOTHING +
        (errorCode === "grant_expired"
          ? "The vault grant has expired."
          : "The grant for this vault is read-only."),
    }),
  };
}

function formatScopeRefusal(
  resolved: { errorCode: string; message: string },
  responseVaultId: string | undefined,
): StoredAnswer {
  const isInvalid =
    resolved.errorCode === "expected_vault_required" ||
    resolved.errorCode === "vault_mismatch";
  const status = isInvalid ? "invalid" : "unavailable";
  return {
    text: JSON.stringify({
      status,
      errorCode: resolved.errorCode,
      ...(responseVaultId ? { vaultId: responseVaultId } : {}),
      message: resolved.message,
    }),
  };
}

function validateStoreChangeScope(options: {
  envelope?: RequestEnvelope;
  grant?: ShareGrant;
  isScoped: boolean;
  responseVaultId?: string;
  expectedVaultId: unknown;
  now: number;
}): StoredAnswer | null {
  const { envelope, grant, isScoped, responseVaultId, expectedVaultId, now } =
    options;
  if (!envelope && !isScoped && expectedVaultId === undefined) return null;
  if (envelope) {
    const envelopeError = validateEnvelopeForWrite(
      envelope,
      now,
      responseVaultId,
    );
    if (envelopeError) return envelopeError;
  }
  const resolved = resolveRequestScope({
    envelope,
    grant,
    expectedVaultId:
      typeof expectedVaultId === "string" ? expectedVaultId : undefined,
    requireWrite: true,
    requireExpectedVaultId: isScoped,
    now,
  });
  return resolved.ok ? null : formatScopeRefusal(resolved, responseVaultId);
}

function findKnownChange(
  changes: StoredChange[],
  requestId: unknown,
  targetVaultId?: string,
  targetGrantId?: string,
): StoredChange | undefined {
  if (typeof requestId !== "string" || !requestId) return undefined;
  return changes.find((change) => {
    if (!matchesChangeIdentity(change, requestId, targetGrantId)) return false;
    if (targetVaultId && change.vaultId && change.vaultId !== targetVaultId) {
      return false;
    }
    return true;
  });
}

function resolveEnvelopeOrGrant<
  K extends "vaultId" | "grantId" | "connectionId" | "clientId" | "scope",
>(
  envelope: RequestEnvelope | undefined,
  grant: ShareGrant | undefined,
  key: K,
): RequestEnvelope[K] | ShareGrant[K] | undefined {
  if (envelope && envelope[key] !== undefined) return envelope[key];
  if (grant && grant[key] !== undefined) return grant[key];
  return undefined;
}

function resolveOptionalProvenance(
  envelope: RequestEnvelope | undefined,
  grant: ShareGrant | undefined,
  sessionKey: string | undefined,
) {
  return {
    connectionId:
      resolveEnvelopeOrGrant(envelope, grant, "connectionId") ?? sessionKey,
    clientId: resolveEnvelopeOrGrant(envelope, grant, "clientId"),
    scope: resolveEnvelopeOrGrant(envelope, grant, "scope"),
  };
}

function buildChangeProvenance(
  envelope: RequestEnvelope | undefined,
  grant: ShareGrant | undefined,
  targetVaultId: string | undefined,
  targetGrantId: string | undefined,
  sessionKey: string | undefined,
): Pick<
  StoredChange,
  "vaultId" | "grantId" | "connectionId" | "clientId" | "scope"
> {
  const { connectionId, clientId, scope } = resolveOptionalProvenance(
    envelope,
    grant,
    sessionKey,
  );
  const provenance: Pick<
    StoredChange,
    "vaultId" | "grantId" | "connectionId" | "clientId" | "scope"
  > = {};
  if (targetVaultId) provenance.vaultId = targetVaultId;
  if (targetGrantId) provenance.grantId = targetGrantId;
  if (connectionId) provenance.connectionId = connectionId;
  if (clientId) provenance.clientId = clientId;
  if (scope) provenance.scope = scope;
  return provenance;
}

function formatAddResult(
  result: string,
  scopedPlan: StoredChange,
  waiting: number,
  wrap: (raw: string) => string,
): StoredAnswer | null | "retry" {
  if (result === "added") {
    return {
      text: wrap(stored(scopedPlan)),
      added: { change: scopedPlan, waiting },
    };
  }
  if (result === "ended") return null;
  if (result === "full") {
    return {
      text: wrap(
        JSON.stringify({
          status: "unavailable",
          message:
            NOTHING +
            "Too many changes are waiting. Ask the user to open Codex Cryptica, then try again.",
        }),
      ),
    };
  }
  return "retry";
}

function resolveStoreContext(
  command: BridgeCommand,
  options?: {
    now?: () => number;
    appOrigin?: string;
    grant?: ShareGrant;
    envelope?: RequestEnvelope;
    sessionKey?: string;
  },
) {
  const opts = options ?? {};
  const now = opts.now ?? (() => Date.now());
  const envelope = command.envelope ?? opts.envelope;
  const grant = opts.grant;
  const isScoped = Boolean(envelope && envelope.contractVersion === 2);
  const targetVaultId = resolveEnvelopeOrGrant(envelope, grant, "vaultId");
  const targetGrantId = resolveEnvelopeOrGrant(envelope, grant, "grantId");
  const responseVaultId = isScoped ? targetVaultId : undefined;
  return {
    now,
    envelope,
    grant,
    isScoped,
    targetVaultId,
    targetGrantId,
    responseVaultId,
  };
}

async function attemptStoreOnce(params: {
  command: BridgeCommand;
  store: ChangeStore;
  requestId: unknown;
  targetVaultId?: string;
  targetGrantId?: string;
  now: () => number;
  appOrigin?: string;
  revisionOptions?: { vaultId?: string; isScoped?: boolean };
  provenance: Pick<
    StoredChange,
    "vaultId" | "grantId" | "connectionId" | "clientId" | "scope"
  >;
  wrap: (raw: string) => string;
}): Promise<StoredAnswer | null | "retry"> {
  const vault = await params.store.open();
  const replay = await resolveKnownReplay({
    vault,
    command: params.command,
    requestId: params.requestId,
    targetVaultId: params.targetVaultId,
    targetGrantId: params.targetGrantId,
    now: params.now(),
  });
  if (replay) return { text: params.wrap(replay.text) };
  const plan = await planCommand(
    params.command,
    withChanges(vault),
    params.now(),
    params.appOrigin,
    params.revisionOptions,
    vault.isSecret ?? defaultIsSecret,
  );
  if ("status" in plan) return { text: params.wrap(JSON.stringify(plan)) };
  const scopedPlan: StoredChange = { ...plan, ...params.provenance };
  const result = await params.store.add(scopedPlan, vault.changes);
  return formatAddResult(
    result,
    scopedPlan,
    vault.changes.length + 1,
    params.wrap,
  );
}

/** Checks one change and stores it for the page, or says why not. */
export async function storeChange(
  command: BridgeCommand,
  store: ChangeStore,
  options?: {
    now?: () => number;
    appOrigin?: string;
    grant?: ShareGrant;
    envelope?: RequestEnvelope;
    sessionKey?: string;
  },
): Promise<StoredAnswer | null> {
  const ctx = resolveStoreContext(command, options);
  const wrap = (raw: string) => attachVaultIdToReply(raw, ctx.responseVaultId);
  const sent = parseJson(command.value) as {
    requestId?: unknown;
    expectedVaultId?: unknown;
  } | null;
  const scopeError = validateStoreChangeScope({
    envelope: ctx.envelope,
    grant: ctx.grant,
    isScoped: ctx.isScoped,
    responseVaultId: ctx.responseVaultId,
    expectedVaultId: sent?.expectedVaultId,
    now: ctx.now(),
  });
  if (scopeError) return scopeError;

  const provenance = buildChangeProvenance(
    ctx.envelope,
    ctx.grant,
    ctx.targetVaultId,
    ctx.targetGrantId,
    options?.sessionKey,
  );
  const revisionOptions =
    ctx.targetVaultId || ctx.isScoped
      ? { vaultId: ctx.targetVaultId, isScoped: ctx.isScoped }
      : undefined;

  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const outcome = await attemptStoreOnce({
      command,
      store,
      requestId: sent?.requestId,
      targetVaultId: ctx.targetVaultId,
      targetGrantId: ctx.targetGrantId,
      now: ctx.now,
      appOrigin: options?.appOrigin,
      revisionOptions,
      provenance,
      wrap,
    });
    if (outcome !== "retry") return outcome;
  }
  return null;
}

const relationshipPayload = (name: string, value: string) => {
  const command = parseRelationshipCommand(name, parseJson(value));
  return command ? sortedJson(command) : null;
};

const CANONICAL_PAYLOADS: Record<string, (value: string) => string | null> = {
  update_entity_labels: (value) => {
    const edit = parseLabelEdit(value);
    return edit ? canonicalLabelEditPayload(edit) : null;
  },
  update_entity_aliases: (value) => {
    const edit = parseAliasEdit(value);
    return edit ? canonicalAliasEditPayload(edit) : null;
  },
  move_entity: (value) => {
    const edit = parseMoveEdit(value);
    return edit ? canonicalMoveEditPayload(edit) : null;
  },
  update_entity: (value) => {
    const edit = parseEdit(value);
    return edit ? canonicalEditPayload(edit) : null;
  },
  update_relationship: (value) =>
    relationshipPayload("update_relationship", value),
  delete_relationship: (value) =>
    relationshipPayload("delete_relationship", value),
  request_image_transfer: (value) => {
    const parsed = parseImageTransferRequest(parseJson(value));
    return parsed ? sortedJson(parsed) : null;
  },
};

function canonicalCommandPayload({
  name,
  value,
}: BridgeCommand): string | null {
  const canonicalize = CANONICAL_PAYLOADS[name];
  if (canonicalize) return canonicalize(value);
  const normalized = parseCreation(name, parseJson(value));
  return normalized ? sortedJson(normalized) : null;
}

/** Resolves a repeated request ID against the live queue and durable receipts. */
async function resolveKnownReplay(params: {
  vault: StoredVault;
  command: BridgeCommand;
  requestId: unknown;
  targetVaultId?: string;
  targetGrantId?: string;
  now: number;
}): Promise<{ text: string } | null> {
  if (typeof params.requestId !== "string" || !params.requestId) return null;
  const known = findKnownChange(
    params.vault.changes,
    params.requestId,
    params.targetVaultId,
    params.targetGrantId,
  );
  const receipt = known
    ? undefined
    : findMatchingReceipt(
        params.vault.receipts,
        params.requestId,
        params.targetGrantId,
        params.now,
      );
  if (!known && !receipt) return null;

  const canonical = canonicalCommandPayload(params.command);
  const payloadHash =
    canonical !== null ? await hashChangePayload(canonical) : null;
  const queuedMatch = known
    ? {
        payloadHash: await hashChangePayload(known.payload),
        problem: known.problem,
      }
    : undefined;
  const classified = classifyRequestReplay({
    payloadHash,
    queuedMatch,
    receiptMatch: receipt,
  });

  if (classified.state === "pending" && known) return { text: stored(known) };
  if (classified.state === "new") return null;
  return {
    text: formatReplayReply(
      classified.state === "pending" ? { state: "id_reused" } : classified,
      NOTHING,
    ),
  };
}
