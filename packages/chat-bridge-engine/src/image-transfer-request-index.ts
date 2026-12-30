import {
  isActiveState,
  matchesScope,
  toRecord,
  type InternalEntry,
} from "./image-transfer-records";
import type { TransferSessionRecord } from "./image-transfer-types";

const MAX_REQUEST_INDEX = 128;
interface RequestIndexEntry {
  transferId: string;
  requestPayload?: string;
  expiresAt: number;
  sessionKey: string;
  vaultId: string;
  grantId?: string;
  snapshot: TransferSessionRecord;
}

/** Bounded request identity index, including snapshots retained after history eviction. */
export class TransferRequestIndex {
  private requestIndex = new Map<string, RequestIndexEntry>();
  constructor(
    private readonly entries: Map<string, InternalEntry>,
    private readonly expireIfNeeded: (
      entry: InternalEntry,
      now: number,
    ) => boolean,
    private readonly onChange?: () => void,
  ) {}
  private requestKey(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    grantId?: string,
  ): string {
    return `${sessionKey}\0${vaultId}\0${grantId ?? ""}\0${requestId}`;
  }

  hasActiveRequestConflict(
    sessionKey: string,
    vaultId: string,
    requestId: string | undefined,
    transferId: string,
    now: number,
    grantId?: string,
  ): boolean {
    if (!requestId) return false;
    const key = this.requestKey(sessionKey, vaultId, requestId, grantId);
    const indexed = this.requestIndex.get(key);
    if (!indexed || now >= indexed.expiresAt) return false;
    if (indexed.transferId === transferId) return false;
    const entry = this.entries.get(indexed.transferId);
    if (!entry) return isActiveState(indexed.snapshot.state);
    if (this.expireIfNeeded(entry, now)) {
      this.onChange?.();
      return false;
    }
    return isActiveState(entry.state);
  }

  indexRequest(
    requestId: string | undefined,
    requestPayload: string | undefined,
    record: TransferSessionRecord,
    now: number,
  ): void {
    if (!requestId) return;
    if (
      this.hasActiveRequestConflict(
        record.sessionKey,
        record.vaultId,
        requestId,
        record.transferId,
        now,
        record.grantId,
      )
    ) {
      return;
    }
    const key = this.requestKey(
      record.sessionKey,
      record.vaultId,
      requestId,
      record.grantId,
    );
    this.requestIndex.set(key, {
      transferId: record.transferId,
      requestPayload,
      expiresAt: record.expiresAt,
      sessionKey: record.sessionKey,
      vaultId: record.vaultId,
      ...(record.grantId !== undefined ? { grantId: record.grantId } : {}),
      snapshot: record,
    });
    this.trimRequestIndex();
  }

  trimRequestIndex(now?: number): void {
    if (now !== undefined) {
      for (const [key, item] of this.requestIndex) {
        if (now >= item.expiresAt) this.requestIndex.delete(key);
      }
    }
  }

  canAcceptRequestId(
    sessionKey: string,
    vaultId: string,
    requestId: string | undefined,
    now: number,
    grantId?: string,
  ): boolean {
    if (!requestId) return true;
    const key = this.requestKey(sessionKey, vaultId, requestId, grantId);
    if (this.requestIndex.has(key)) return true;
    this.trimRequestIndex(now);
    return this.requestIndex.size < MAX_REQUEST_INDEX;
  }

  syncRequestSnapshots(entry: InternalEntry): void {
    const snapshot = toRecord(entry);
    for (const item of this.requestIndex.values()) {
      if (item.transferId === entry.transferId) {
        item.snapshot = snapshot;
      }
    }
  }

  findByRequestId(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    now: number,
    grantId?: string,
  ): { record: TransferSessionRecord; requestPayload?: string } | null {
    const key = this.requestKey(sessionKey, vaultId, requestId, grantId);
    const indexed = this.requestIndex.get(key);
    if (!indexed) return null;
    if (now >= indexed.expiresAt) {
      this.requestIndex.delete(key);
      return null;
    }
    const entry = this.entries.get(indexed.transferId);
    if (!entry) {
      return {
        record: indexed.snapshot,
        requestPayload: indexed.requestPayload,
      };
    }
    if (this.expireIfNeeded(entry, now)) this.onChange?.();
    const record = toRecord(entry);
    indexed.snapshot = record;
    return { record, requestPayload: indexed.requestPayload };
  }

  purgeScope(
    scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
    now?: number,
  ): void {
    for (const [key, item] of this.requestIndex) {
      if (
        matchesScope(item, scope) ||
        (now !== undefined && now >= item.expiresAt)
      ) {
        this.requestIndex.delete(key);
      }
    }
  }
}
