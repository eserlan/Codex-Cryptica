import {
  hashChangePayload,
  matchesChangeIdentity,
  upsertReceipt,
  type ChangeReceipt,
  type ChangeReceiptOutcome,
  type StoredChange,
} from "chat-bridge-engine";
import {
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
} from "#lib/config/chat-bridge.js";
import type { entityDb } from "#lib/utils/entity-db.js";

export interface QueueReceiptUpdateOptions {
  settings: typeof entityDb.appSettings;
  vaultId: string;
  requestId: string;
  grantId?: string;
  outcome?: ChangeReceiptOutcome;
  change?: StoredChange;
  editQueue: (changes: StoredChange[]) => StoredChange[];
  /** Only persist a receipt when the target request was still in the queue. */
  requirePresent?: boolean;
  now?: () => number;
}

export interface QueueReceiptUpdateResult {
  matched: boolean;
  removed: boolean;
}

/**
 * Atomically updates `chat-bridge-changes:<vaultId>` and, when `outcome` is
 * given, upserts a bounded non-secret SHA-256 receipt in
 * `chat-bridge-receipts:<vaultId>` inside the same Dexie `rw` transaction.
 *
 * Hashing happens before opening the IndexedDB transaction because awaiting
 * `crypto.subtle.digest` inside a Dexie transaction can auto-commit it.
 */
export async function updateQueueWithReceipt({
  settings,
  vaultId,
  requestId,
  grantId,
  outcome,
  change,
  editQueue,
  requirePresent = false,
  now = () => Date.now(),
}: QueueReceiptUpdateOptions): Promise<QueueReceiptUpdateResult> {
  const changesKey = CHAT_BRIDGE_CHANGES_PREFIX + vaultId;
  const receiptsKey = CHAT_BRIDGE_RECEIPTS_PREFIX + vaultId;
  const targetGrantId = grantId ?? change?.grantId;

  let sourceChange = change;
  if (outcome && !sourceChange) {
    const existingRow = await settings.get(changesKey);
    const existing: StoredChange[] = Array.isArray(existingRow?.value)
      ? existingRow.value
      : [];
    sourceChange = existing.find((item) =>
      matchesChangeIdentity(item, requestId, targetGrantId),
    );
  }

  const payloadHash =
    outcome && sourceChange
      ? await hashChangePayload(sourceChange.payload ?? "")
      : null;

  return settings.db.transaction("rw", settings, async () => {
    const [changesRow, receiptsRow] = await Promise.all([
      settings.get(changesKey),
      outcome ? settings.get(receiptsKey) : Promise.resolve(undefined),
    ]);
    const current: StoredChange[] = Array.isArray(changesRow?.value)
      ? changesRow.value
      : [];
    const matched = current.some((item) =>
      matchesChangeIdentity(item, requestId, targetGrantId),
    );
    const nextChanges = editQueue(current);
    const removed =
      matched &&
      !nextChanges.some((item) =>
        matchesChangeIdentity(item, requestId, targetGrantId),
      );
    const timestamp = now();

    if (nextChanges.length === 0) {
      await settings.delete(changesKey);
    } else {
      await settings.put({
        key: changesKey,
        value: nextChanges,
        updatedAt: timestamp,
      });
    }

    if (!outcome || !sourceChange || !payloadHash) {
      return { matched, removed };
    }
    if (requirePresent && !matched) {
      return { matched, removed };
    }

    const effectiveGrantId = sourceChange.grantId ?? targetGrantId;
    const receipt: ChangeReceipt = {
      requestId,
      payloadHash,
      kind: sourceChange.kind,
      outcome,
      at: timestamp,
      ...(effectiveGrantId ? { grantId: effectiveGrantId } : {}),
    };
    await settings.put({
      key: receiptsKey,
      value: upsertReceipt(receiptsRow?.value, receipt, timestamp),
      updatedAt: timestamp,
    });
    return { matched, removed };
  });
}
