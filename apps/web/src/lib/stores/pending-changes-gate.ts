import type { StoredChange } from "chat-bridge-engine";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { chatBridgeChanges } from "./chat-bridge-changes.svelte";

export interface PendingChangesGateDeps {
  flush?: () => Promise<void>;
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
  const flush = deps.flush ?? (() => chatBridgeChanges.check());
  const countPending = deps.countPending ?? countPendingChangesForVault;
  try {
    await flush();
  } catch {
    // Best-effort flush; still count what remains so nothing is hidden.
  }
  const remaining = await countPending(vaultId);
  return { remaining, needsConfirmation: remaining > 0 };
}

export interface PendingChangesExport {
  text: string;
  hasGmOnly: boolean;
}

function describeChangeBody(change: StoredChange): {
  body: string;
  gmOnly: boolean;
} {
  if (change.kind === "edit") {
    const gmOnly = change.edit.field === "gmOnlyLore";
    return {
      body: `Field: ${change.edit.field}\n${change.edit.body}`,
      gmOnly,
    };
  }
  if (change.kind === "labels") {
    const added = (change.edit.add ?? []).map((l) => `+${l}`);
    const removed = (change.edit.remove ?? []).map((l) => `-${l}`);
    return {
      body: `Labels: ${[...added, ...removed].join(", ")}`,
      gmOnly: false,
    };
  }
  if (change.kind === "aliases") {
    const added = (change.edit.add ?? []).map((a) => `+${a}`);
    const removed = (change.edit.remove ?? []).map((a) => `-${a}`);
    return {
      body: `Aliases: ${[...added, ...removed].join(", ")}`,
      gmOnly: false,
    };
  }
  if (change.kind === "move") {
    return {
      body: `Move from ${change.oldParentId ?? "(vault root)"} to ${change.newParentId ?? "(vault root)"}`,
      gmOnly: false,
    };
  }
  if (change.kind === "entry") {
    const cmd = change.command;
    const gmOnly = Boolean(cmd.gmOnlyLore) || cmd.visibility === "hidden";
    const parts = [
      `New ${cmd.type}: ${cmd.title}`,
      cmd.content ?? "",
      cmd.gmOnlyLore ? `[GM-ONLY LORE]\n${cmd.gmOnlyLore}` : "",
    ].filter(Boolean);
    return { body: parts.join("\n\n"), gmOnly };
  }
  if (change.kind === "link") {
    return {
      body: `Relationship: ${change.title}`,
      gmOnly: false,
    };
  }
  return { body: `Kind: ${change.kind}`, gmOnly: false };
}

/**
 * Formats waiting/held changes into a plain-text backup copy without secrets,
 * keys, or tokens, and flags whether any change contains GM-only lore.
 */
export function formatPendingChangesExport(
  changes: readonly StoredChange[],
): PendingChangesExport {
  let hasGmOnly = false;
  const sections = changes.map((change, index) => {
    const { body, gmOnly } = describeChangeBody(change);
    if (gmOnly) hasGmOnly = true;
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
    hasGmOnly,
  };
}
