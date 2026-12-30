import { verifyStoredChangeGrant, type StoredChange } from "chat-bridge-engine";
import { parseGrantRegistryState } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import type { entityDb } from "#lib/utils/entity-db.js";

/** Why a waiting change may not be saved without asking the user. */
export type HeldReason = "ended" | "other-vault";

export const isForOtherVault = (change: StoredChange, vaultId: string) =>
  change.vaultId !== undefined && change.vaultId !== vaultId;

/** Null when the connection that made the change may still write to the vault. */
export async function whyHeld(
  change: StoredChange,
  vaultId: string,
  settings: Pick<typeof entityDb.appSettings, "get">,
): Promise<HeldReason | null> {
  if (isForOtherVault(change, vaultId)) return "other-vault";
  if (change.scope !== undefined && change.scope !== "read_write")
    return "ended";
  const [disabledRow, grantsRow] = await Promise.all([
    settings.get(CHAT_BRIDGE_AI_DISABLED_KEY),
    settings.get(CHAT_BRIDGE_GRANTS_KEY),
  ]);
  if (disabledRow !== undefined && disabledRow.value !== false) return "ended";
  // From before there was a registry.
  if (!grantsRow && change.grantId === undefined) return null;
  const registry = grantsRow ? parseGrantRegistryState(grantsRow.value) : null;
  // A damaged registry allows nothing.
  if (!registry) return "ended";
  const { ok } = verifyStoredChangeGrant({
    registry,
    sessionKey: change.connectionId,
    vaultId,
    grantId: change.grantId,
    now: Date.now(),
    requireWrite: true,
  });
  return ok ? null : "ended";
}
