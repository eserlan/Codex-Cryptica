import {
  IMAGE_TRANSFER_TTL_MS,
  MAX_CONCURRENT_IMAGE_TRANSFERS,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  type ImageTransferErrorCode,
} from "schema";
import {
  isActiveState,
  matchesScope,
  toRecord,
  pickBinding,
  createTransferId,
  type InternalEntry,
} from "./image-transfer-records";
import { TransferRequestIndex } from "./image-transfer-request-index";
import type {
  TransferSessionStore,
  TransferSessionBinding,
  TransferSessionRecord,
  TransferAssetMetadata,
  ConsumeTransferResult,
} from "./image-transfer-types";

const MAX_TERMINAL_HISTORY = 64;

/** In-memory `TransferSessionStore` with strict TTL, concurrency cap, and immediate byte purging. */
export class InMemoryTransferSessionStore implements TransferSessionStore {
  private entries = new Map<string, InternalEntry>();
  private readonly requests: TransferRequestIndex;
  private readonly maxConcurrentPerSession: number;
  private readonly ttlMs: number;
  private readonly onChange?: () => void;

  constructor(options?: {
    maxConcurrentPerSession?: number;
    ttlMs?: number;
    onChange?: () => void;
  }) {
    this.maxConcurrentPerSession =
      options?.maxConcurrentPerSession ?? MAX_CONCURRENT_IMAGE_TRANSFERS;
    this.ttlMs = options?.ttlMs ?? IMAGE_TRANSFER_TTL_MS;
    this.onChange = options?.onChange;
    this.requests = new TransferRequestIndex(
      this.entries,
      (entry, now) => this.expireIfNeeded(entry, now),
      this.onChange,
    );
  }

  create(
    binding: TransferSessionBinding & {
      requestId?: string;
      requestPayload?: string;
    },
    now: number,
  ): TransferSessionRecord | null {
    this.sweepExpired(now);
    if (
      !this.hasSessionSlot(binding.sessionKey) ||
      !this.requests.canAcceptRequestId(
        binding.sessionKey,
        binding.vaultId,
        binding.requestId,
        now,
        binding.grantId,
      ) ||
      this.requests.hasActiveRequestConflict(
        binding.sessionKey,
        binding.vaultId,
        binding.requestId,
        "",
        now,
        binding.grantId,
      )
    ) {
      return null;
    }

    const transferId = createTransferId();
    const record = this.insertActive({
      ...pickBinding(binding),
      transferId,
      state: "awaiting_upload",
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
    this.requests.indexRequest(
      binding.requestId,
      binding.requestPayload,
      record,
      now,
    );
    return record;
  }

  adopt(
    record: Omit<TransferSessionRecord, "hasStagedBytes"> & {
      requestId?: string;
      requestPayload?: string;
    },
    now: number,
  ): TransferSessionRecord | null {
    this.sweepExpired(now);
    if (
      !this.requests.canAcceptRequestId(
        record.sessionKey,
        record.vaultId,
        record.requestId,
        now,
        record.grantId,
      ) ||
      this.requests.hasActiveRequestConflict(
        record.sessionKey,
        record.vaultId,
        record.requestId,
        record.transferId,
        now,
        record.grantId,
      )
    ) {
      return null;
    }
    const existing = this.entries.get(record.transferId);
    if (existing) {
      const current = toRecord(existing);
      this.requests.indexRequest(
        record.requestId,
        record.requestPayload,
        current,
        now,
      );
      return current;
    }
    if (now >= record.expiresAt || !this.hasSessionSlot(record.sessionKey)) {
      return null;
    }
    const inserted = this.insertActive({
      ...pickBinding(record),
      transferId: record.transferId,
      state: "awaiting_upload",
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    });
    this.requests.indexRequest(
      record.requestId,
      record.requestPayload,
      inserted,
      now,
    );
    return inserted;
  }

  findByRequestId(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    now: number,
    grantId?: string,
  ) {
    return this.requests.findByRequestId(
      sessionKey,
      vaultId,
      requestId,
      now,
      grantId,
    );
  }

  get(transferId: string, now: number): TransferSessionRecord | null {
    const entry = this.entries.get(transferId);
    if (!entry) return null;
    if (this.expireIfNeeded(entry, now)) this.onChange?.();
    return toRecord(entry);
  }

  listActive(
    now: number,
    scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
  ): TransferSessionRecord[] {
    this.sweepExpired(now);
    const active: TransferSessionRecord[] = [];
    for (const entry of this.entries.values()) {
      if (isActiveState(entry.state) && matchesScope(entry, scope)) {
        active.push(toRecord(entry));
      }
    }
    return active;
  }

  markValidating(
    transferId: string,
    now: number,
  ): TransferSessionRecord | null {
    const entry = this.activeEntry(transferId, now);
    if (!entry || entry.state !== "awaiting_upload") return null;
    entry.state = "validating";
    this.requests.syncRequestSnapshots(entry);
    this.onChange?.();
    return toRecord(entry);
  }

  markReady(
    transferId: string,
    asset: TransferAssetMetadata,
    stagedBytes: Uint8Array,
    now: number,
  ): TransferSessionRecord | null {
    const entry = this.activeEntry(transferId, now);
    if (
      !entry ||
      (entry.state !== "awaiting_upload" && entry.state !== "validating") ||
      stagedBytes.byteLength > MAX_IMAGE_TRANSFER_STORED_BYTES
    ) {
      return null;
    }
    const copy = new Uint8Array(stagedBytes.byteLength);
    copy.set(stagedBytes);
    entry.state = "ready";
    entry.asset = { ...asset };
    entry.stagedBytes = copy;
    delete entry.errorCode;
    delete entry.errorMessage;
    this.requests.syncRequestSnapshots(entry);
    this.onChange?.();
    return toRecord(entry);
  }

  markFailed(
    transferId: string,
    errorCode: ImageTransferErrorCode,
    errorMessage: string,
    now: number,
  ): TransferSessionRecord | null {
    return this.terminateEntry(transferId, now, "failed", {
      errorCode,
      errorMessage,
    });
  }

  cancel(transferId: string, now: number): TransferSessionRecord | null {
    return this.terminateEntry(transferId, now, "cancelled");
  }

  private terminateEntry(
    transferId: string,
    now: number,
    nextState: "failed" | "cancelled",
    error?: { errorCode: ImageTransferErrorCode; errorMessage: string },
  ): TransferSessionRecord | null {
    const entry = this.activeEntry(transferId, now, true);
    if (!entry) return null;
    if (!isActiveState(entry.state)) return toRecord(entry);
    entry.state = nextState;
    if (error) {
      entry.errorCode = error.errorCode;
      entry.errorMessage = error.errorMessage;
    }
    delete entry.asset;
    this.purgeBytes(entry);
    this.requests.syncRequestSnapshots(entry);
    this.onChange?.();
    return toRecord(entry);
  }

  consume(
    transferId: string,
    scope: {
      sessionKey: string;
      vaultId: string;
      entityId: string;
      grantId?: string;
      clientId?: string;
    },
    now: number,
  ): ConsumeTransferResult {
    const entry = this.entries.get(transferId);
    if (!entry) return { ok: false, reason: "not_found" };
    if (this.expireIfNeeded(entry, now)) this.onChange?.();
    const blocked = this.checkConsumable(entry, scope);
    if (blocked) return blocked;

    const bytes = entry.stagedBytes!;
    const asset = { ...entry.asset! };
    entry.state = "consumed";
    this.purgeBytes(entry);
    this.requests.syncRequestSnapshots(entry);
    this.onChange?.();
    return {
      ok: true,
      payload: {
        transferId: entry.transferId,
        binding: pickBinding(entry),
        bytes,
        asset,
      },
    };
  }

  private checkConsumable(
    entry: InternalEntry,
    scope: {
      sessionKey: string;
      vaultId: string;
      entityId: string;
      grantId?: string;
      clientId?: string;
    },
  ): ConsumeTransferResult | null {
    if (entry.state === "expired") {
      return { ok: false, reason: "expired", state: "expired" };
    }
    const grantMatches =
      entry.grantId === undefined && scope.grantId === undefined
        ? true
        : entry.grantId === scope.grantId;
    const clientMatches =
      entry.clientId === undefined || scope.clientId === undefined
        ? true
        : entry.clientId === scope.clientId;
    const sameScope =
      entry.sessionKey === scope.sessionKey &&
      entry.vaultId === scope.vaultId &&
      entry.entityId === scope.entityId &&
      grantMatches &&
      clientMatches;
    if (!sameScope) {
      return { ok: false, reason: "scope_mismatch", state: entry.state };
    }
    if (entry.state !== "ready" || !entry.stagedBytes || !entry.asset) {
      return { ok: false, reason: "not_ready", state: entry.state };
    }
    return null;
  }

  purgeScope(
    scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
    reason: "cancelled" | "expired" = "cancelled",
    now?: number,
  ): number {
    let purged = 0;
    for (const entry of this.entries.values()) {
      if (!matchesScope(entry, scope)) continue;
      if (this.purgeScopedEntry(entry, reason)) purged++;
    }
    this.requests.purgeScope(scope, now);
    if (purged > 0) this.onChange?.();
    return purged;
  }

  private purgeScopedEntry(
    entry: InternalEntry,
    reason: "cancelled" | "expired",
  ): boolean {
    const wasActive = isActiveState(entry.state);
    if (wasActive) {
      entry.state = reason;
      delete entry.asset;
    }
    this.purgeBytes(entry);
    return wasActive;
  }

  private hasSessionSlot(sessionKey: string): boolean {
    let activeCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.sessionKey === sessionKey && isActiveState(entry.state)) {
        activeCount++;
      }
    }
    return activeCount < this.maxConcurrentPerSession;
  }

  private insertActive(entry: InternalEntry): TransferSessionRecord {
    this.entries.set(entry.transferId, entry);
    this.trimTerminalHistory();
    this.onChange?.();
    return toRecord(entry);
  }

  private activeEntry(
    transferId: string,
    now: number,
    returnExpired = false,
  ): InternalEntry | null {
    const entry = this.entries.get(transferId);
    if (!entry) return null;
    if (this.expireIfNeeded(entry, now)) {
      this.onChange?.();
      return returnExpired ? entry : null;
    }
    return entry;
  }

  sweepExpired(now: number): number {
    let expired = 0;
    for (const entry of this.entries.values()) {
      if (this.expireIfNeeded(entry, now)) expired++;
    }
    this.requests.trimRequestIndex(now);
    if (expired > 0) this.onChange?.();
    return expired;
  }

  private expireIfNeeded(entry: InternalEntry, now: number): boolean {
    if (!isActiveState(entry.state) || now < entry.expiresAt) return false;
    entry.state = "expired";
    delete entry.asset;
    this.purgeBytes(entry);
    this.requests.syncRequestSnapshots(entry);
    return true;
  }

  private purgeBytes(entry: InternalEntry): void {
    entry.stagedBytes = undefined;
  }

  private trimTerminalHistory(): void {
    const terminalIds: string[] = [];
    for (const entry of this.entries.values()) {
      if (!isActiveState(entry.state)) terminalIds.push(entry.transferId);
    }
    while (terminalIds.length > MAX_TERMINAL_HISTORY) {
      const oldest = terminalIds.shift();
      if (oldest) this.entries.delete(oldest);
    }
  }
}
