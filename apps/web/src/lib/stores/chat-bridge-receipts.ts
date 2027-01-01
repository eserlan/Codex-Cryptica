import {
  hashChangePayload,
  matchesChangeIdentity,
  pruneReceipts,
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

  // fallow-ignore-next-line complexity -- PR A atomic queue + receipt transaction; covered by chat-bridge-receipts.test.ts.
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

export interface VaultPendingSummary {
  vaultId: string;
  waiting: number;
  held: number;
}

async function readChangesRows(
  settings: Pick<typeof entityDb.appSettings, "where"> &
    Partial<Pick<typeof entityDb.appSettings, "toArray">>,
) {
  if (typeof settings.where === "function") {
    return settings
      .where("key")
      .startsWith(CHAT_BRIDGE_CHANGES_PREFIX)
      .toArray();
  }
  const all = (await settings.toArray?.()) ?? [];
  return all.filter((row) => row.key.startsWith(CHAT_BRIDGE_CHANGES_PREFIX));
}

function isHeldChange(item: unknown): boolean {
  return (
    typeof item === "object" &&
    item !== null &&
    Boolean((item as { problem?: unknown }).problem)
  );
}

function summarizeQueueRow(row: {
  key: string;
  value: unknown;
}): VaultPendingSummary | null {
  const vaultId = row.key.slice(CHAT_BRIDGE_CHANGES_PREFIX.length);
  if (!vaultId || !Array.isArray(row.value)) return null;
  const items = row.value.filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null,
  );
  if (items.length === 0) return null;
  const held = items.filter(isHeldChange).length;
  return { vaultId, waiting: items.length - held, held };
}

/**
 * Lists waiting and held change counts per vault from `appSettings`.
 * Returns counts only — never titles, payloads, or credentials.
 */
export async function listPendingSummary(
  settings: Pick<typeof entityDb.appSettings, "where"> &
    Partial<Pick<typeof entityDb.appSettings, "toArray">>,
): Promise<VaultPendingSummary[]> {
  const rows = await readChangesRows(settings);
  const summaries = rows
    .map(summarizeQueueRow)
    .filter((entry): entry is VaultPendingSummary => entry !== null);
  return summaries.sort((a, b) => a.vaultId.localeCompare(b.vaultId));
}

/**
 * Lists recent non-expired outcome receipts for one vault, newest first.
 * Strips grant identifiers so UI projections remain strictly non-secret.
 */
export async function listRecentReceipts(
  settings: Pick<typeof entityDb.appSettings, "get">,
  vaultId: string,
  limit = 10,
  now = Date.now(),
): Promise<ChangeReceipt[]> {
  if (!vaultId || limit <= 0) return [];
  const row = await settings.get(CHAT_BRIDGE_RECEIPTS_PREFIX + vaultId);
  const valid = pruneReceipts(row?.value, now);
  return valid
    .slice(-limit)
    .reverse()
    .map(({ requestId, payloadHash, kind, outcome, at }) => ({
      requestId,
      payloadHash,
      kind,
      outcome,
      at,
    }));
}
