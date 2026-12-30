import type { ShareGrant } from "./types";
import type {
  ImageTransfersDependencies,
  TransferSessionRecord,
} from "./image-transfer-types";
import { isActiveState } from "./image-transfer-records";
import {
  formatOpenedTransferReply,
  formatReadyTransferReply,
  statusReply,
} from "./image-transfer-replies";
const MAX_TRANSFER_RECEIPTS = 32;
interface TransferReceipt {
  payload: string;
  result: Promise<string>;
  expiresAt: number;
  settled: boolean;
}

/** Share-local replay cache; pending work is retained until it settles. */
export class TransferReceipts {
  private readonly transferReceipts = new Map<string, TransferReceipt>();
  constructor(
    private readonly deps: ImageTransfersDependencies,
    private readonly now: () => number,
    private readonly currentGrant: () => ShareGrant,
  ) {}
  lookupSharedReceipt(
    requestId: string,
    canonical: string,
    callerKind: "handoff" | "direct",
    now: number,
  ): Promise<string> | null {
    this.pruneTransferReceipts(now);
    const known = this.transferReceipts.get(requestId);
    if (known) {
      return known.payload === canonical
        ? known.result
        : Promise.resolve(
            statusReply(
              "conflict",
              "That requestId was used before with different arguments.",
            ),
          );
    }

    const persisted = this.deps.store.findByRequestId?.(
      this.deps.sessionKey,
      this.currentGrant().vaultId,
      requestId,
      now,
    );
    if (!persisted) return null;
    if (
      persisted.requestPayload !== undefined &&
      persisted.requestPayload !== canonical
    ) {
      return Promise.resolve(
        statusReply(
          "conflict",
          "That requestId was used before with different arguments.",
        ),
      );
    }
    const reply = this.persistedReply(persisted.record, callerKind);
    if (reply === null) return null;
    return this.recordTransferReceipt(
      requestId,
      canonical,
      persisted.record.expiresAt,
      Promise.resolve(reply),
    );
  }

  private persistedReply(
    record: TransferSessionRecord,
    callerKind: "handoff" | "direct",
  ): string | null {
    if (
      (record.state === "ready" || record.state === "consumed") &&
      record.asset
    ) {
      return formatReadyTransferReply(record);
    }
    if (callerKind === "handoff" || isActiveState(record.state)) {
      return formatOpenedTransferReply(record, this.deps.appOrigin);
    }
    return null;
  }

  private pruneTransferReceipts(now: number): void {
    for (const [key, item] of this.transferReceipts) {
      if (item.settled && now >= item.expiresAt) {
        this.transferReceipts.delete(key);
      }
    }
  }

  private evictOldestSettledReceipt(): void {
    for (const [key, item] of this.transferReceipts) {
      if (item.settled) {
        this.transferReceipts.delete(key);
        return;
      }
    }
  }

  recordTransferReceipt(
    requestId: string,
    payload: string,
    expiresAt: number,
    result: Promise<string>,
  ): Promise<string> {
    this.pruneTransferReceipts(this.now());
    while (this.transferReceipts.size >= MAX_TRANSFER_RECEIPTS) {
      const before = this.transferReceipts.size;
      this.evictOldestSettledReceipt();
      if (this.transferReceipts.size === before) break;
    }
    const entry: TransferReceipt = {
      payload,
      result,
      expiresAt,
      settled: false,
    };
    this.transferReceipts.set(requestId, entry);
    void result.then(
      (answer) => {
        entry.settled = true;
        let accepted: boolean;
        try {
          const status = JSON.parse(answer)?.status;
          accepted = status === "saved" || status === "ready";
        } catch {
          accepted = false;
        }
        if (!accepted && this.transferReceipts.get(requestId) === entry) {
          this.transferReceipts.delete(requestId);
        }
      },
      () => {
        entry.settled = true;
        if (this.transferReceipts.get(requestId) === entry) {
          this.transferReceipts.delete(requestId);
        }
      },
    );
    return result;
  }
}
