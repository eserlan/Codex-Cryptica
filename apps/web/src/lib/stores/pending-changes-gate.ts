import type { StoredChange } from "chat-bridge-engine";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { chatBridgeChanges } from "./chat-bridge-changes.svelte";

export interface PendingChangesGateDeps {
  flush?: () => Promise<unknown>;
  countPending?: (vaultId: string) => Promise<number>;
}

export interface PendingChangesGateResult {
  remaining: number;
  needsConfirmation: boolean;
}

/** Counts all waiting and held chat-bridge changes stored for `vaultId`. */
export async function countPendingChangesForVault(
  vaultId: string,
  table: Pick<typeof entityDb.appSettings, "get"> = entityDb.appSettings,
): Promise<number> {
  if (!vaultId) return 0;
  const row = await table.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId);
  return Array.isArray(row?.value) ? row.value.length : 0;
}

/**
 * Attempts to save any waiting chat-bridge changes first, then reports how
 * many remain for `vaultId` so destructive/navigation actions can confirm.
 */
export async function checkPendingChangesBeforeAction(
  vaultId: string,
  deps: PendingChangesGateDeps = {},
): Promise<PendingChangesGateResult> {
  const flush = deps.flush ?? (() => chatBridgeChanges.settle());
  const countPending = deps.countPending ?? countPendingChangesForVault;
  try {
    await flush();
  } catch {
    // Best-effort flush; still count what remains so nothing is hidden.
  }
  const remaining = await countPending(vaultId);
  return { remaining, needsConfirmation: remaining > 0 };
}

/** Captures a target vault identity and guards async flows against mid-flow switches. */
export function createVaultActionGuard(opts: {
  vaultId: string;
  vaultName?: string;
  getPropVaultId: () => string;
  getActiveVaultId?: () => string | null;
  onError: (message: string) => void;
}) {
  const label = opts.vaultName
    ? `"${opts.vaultName}"`
    : `vault "${opts.vaultId}"`;
  const hasChanged = () =>
    opts.getPropVaultId() !== opts.vaultId ||
    (opts.getActiveVaultId !== undefined &&
      opts.getActiveVaultId() !== opts.vaultId);
  const abortIfChanged = (action: string): boolean => {
    if (!hasChanged()) return false;
    opts.onError(
      `The active vault changed from ${label}. ${action} was cancelled.`,
    );
    return true;
  };
  return { label, abortIfChanged };
}

export interface PendingChangesExport {
  text: string;
  hasGmOnly: boolean;
}

type BodyDescription = { body: string; gmOnly: boolean };

function formatListDelta(
  label: string,
  add?: readonly string[],
  remove?: readonly string[],
): BodyDescription {
  const added = (add ?? []).map((item) => `+${item}`);
  const removed = (remove ?? []).map((item) => `-${item}`);
  return {
    body: `${label}: ${[...added, ...removed].join(", ")}`,
    gmOnly: false,
  };
}

const listLine = (label: string, items?: readonly string[]) =>
  items?.length ? `${label}: ${items.join(", ")}` : "";

const visibilityLine = (hidden?: boolean) =>
  hidden === true
    ? "[HIDDEN FROM PLAYERS]"
    : hidden === false
      ? "Visibility: visible"
      : "";

function formatEntryBody(
  change: Extract<StoredChange, { kind: "entry" }>,
): BodyDescription {
  const {
    type,
    title,
    content,
    gmOnlyLore,
    hidden,
    parentId,
    labels,
    aliases,
  } = change.command;
  const parts = [
    `New ${type || "note"}: ${title}`,
    visibilityLine(hidden),
    parentId ? `Parent ID: ${parentId}` : "",
    listLine("Labels", labels),
    listLine("Aliases", aliases),
    content ?? "",
    gmOnlyLore ? `[GM-ONLY LORE]\n${gmOnlyLore}` : "",
  ].filter(Boolean);
  return {
    body: parts.join("\n\n"),
    gmOnly: Boolean(gmOnlyLore) || hidden === true,
  };
}

function formatLinkBody(
  change: Extract<StoredChange, { kind: "link" }>,
): BodyDescription {
  const { sourceId, targetId, relation, label, hidden } = change.command;
  const detail = label ? `${relation} (${label})` : relation;
  const parts = [
    `Relationship: ${change.title}`,
    hidden === true ? "[HIDDEN FROM PLAYERS]" : "",
    `${sourceId} -> ${targetId} [${detail}]`,
  ].filter(Boolean);
  return {
    body: parts.join("\n"),
    gmOnly: hidden === true,
  };
}

const describeLink = ({
  type,
  label,
  hidden,
}: {
  type: string;
  label?: string;
  hidden?: boolean;
}) =>
  (label ? `${type} (${label})` : type) +
  (hidden ? " [HIDDEN FROM PLAYERS]" : "");

/** What an edited or removed relationship was, and what it becomes. */
export function describeRelationshipChange({
  link,
  saved,
}: Extract<StoredChange, { kind: "relationship" }>): string {
  const before = describeLink({
    ...link,
    hidden: link.hidden || link.gmOnly,
  });
  if ("deleted" in saved) return `Remove: ${before}`;
  const after = describeLink({ ...saved, type: saved.relation });
  return `Before: ${before}\nAfter: ${after}`;
}

const CHANGE_BODY_FORMATTERS: {
  [K in StoredChange["kind"]]: (
    change: Extract<StoredChange, { kind: K }>,
  ) => BodyDescription;
} = {
  edit: (c) => ({
    body: `Field: ${c.edit.field}\n${c.edit.body}`,
    gmOnly: c.edit.field === "gmOnlyLore",
  }),
  labels: (c) => formatListDelta("Labels", c.edit.add, c.edit.remove),
  aliases: (c) => formatListDelta("Aliases", c.edit.add, c.edit.remove),
  move: (c) => ({
    body: `Move from ${c.oldParentId ?? "(vault root)"} to ${c.newParentId ?? "(vault root)"}`,
    gmOnly: false,
  }),
  entry: formatEntryBody,
  link: formatLinkBody,
  relationship: (c) => ({
    body: `${c.command.sourceId} -> ${c.command.targetId}\n${describeRelationshipChange(c)}`,
    gmOnly: Boolean(c.link.hidden || c.link.gmOnly),
  }),
  "image-transfer": (c) => ({
    body: `Image request: ${c.title}`,
    gmOnly: false,
  }),
};

function describeChangeBody(change: StoredChange): BodyDescription {
  const formatter = CHANGE_BODY_FORMATTERS[change.kind] as (
    c: StoredChange,
  ) => BodyDescription;
  return formatter(change);
}

/**
 * Formats waiting/held changes into a plain-text backup copy without secrets,
 * keys, or tokens. Conservatively marks any non-empty export as `hasGmOnly: true`
 * because stored changes for existing entries or relationships do not persist
 * target-entry secrecy, so every local copy should be kept away from players.
 */
export function formatPendingChangesExport(
  changes: readonly StoredChange[],
): PendingChangesExport {
  const sections = changes.map((change, index) => {
    const { body } = describeChangeBody(change);
    const header = [
      `=== Change ${index + 1} (${change.kind}) ===`,
      change.title ? `Entry: ${change.title}` : null,
      change.problem ? `Status: ${change.problem}` : "Status: waiting",
    ]
      .filter(Boolean)
      .join("\n");
    return `${header}\n\n${body}`;
  });
  return {
    text: sections.join("\n\n---\n\n") + (sections.length > 0 ? "\n" : ""),
    hasGmOnly: sections.length > 0,
  };
}
