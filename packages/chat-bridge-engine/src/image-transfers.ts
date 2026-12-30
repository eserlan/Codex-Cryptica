import {
  ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
  IMAGE_TRANSFER_TTL_MS,
  MAX_CONCURRENT_IMAGE_TRANSFERS,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_PIXELS,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  parseImageTransferRequest,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  type AcceptedImageTransferMimeType,
  type ImageTransferErrorCode,
  type ImageTransferIntent,
  type ImageTransferRole,
  type ImageTransferState,
  type RelayImageTransferPayload,
  type RequestEnvelope,
} from "schema";
import { isGrantCurrent } from "./answer";
import { attachVaultIdToReply, type ReceiptScope } from "./edits";
import {
  computeSha256Hex,
  validateImageIntakeBytes,
  type ValidatedImageMeta,
} from "./image-validation";
import { makeScopedReceiptKey, resolveRequestScope } from "./scope";
import type { NoteSource, ShareGrant } from "./types";

export interface TransferSessionBinding {
  sessionKey: string;
  vaultId: string;
  grantId?: string;
  clientId?: string;
  entityId: string;
  entityTitle?: string;
  intent: ImageTransferIntent;
  targetImageId?: string;
  roleHint?: ImageTransferRole;
  labelHint?: string;
}

export interface TransferAssetMetadata {
  mimeType: AcceptedImageTransferMimeType;
  bytes: number;
  width: number;
  height: number;
  sourceSha256: string;
}

export interface TransferSessionRecord extends TransferSessionBinding {
  transferId: string;
  state: ImageTransferState;
  createdAt: number;
  expiresAt: number;
  asset?: TransferAssetMetadata;
  errorCode?: ImageTransferErrorCode;
  errorMessage?: string;
  hasStagedBytes: boolean;
}

export interface StagedTransferPayload {
  transferId: string;
  binding: TransferSessionBinding;
  bytes: Uint8Array;
  asset: TransferAssetMetadata;
}

export type ConsumeTransferResult =
  | { ok: true; payload: StagedTransferPayload }
  | {
      ok: false;
      reason: "not_found" | "scope_mismatch" | "not_ready" | "expired";
      state?: ImageTransferState;
    };

/** Pluggable store for bounded private image handoff sessions (Path B or future Path A). */
export interface TransferSessionStore {
  create(
    binding: TransferSessionBinding & {
      requestId?: string;
      requestPayload?: string;
    },
    now: number,
  ): TransferSessionRecord | null;
  adopt(
    record: Omit<TransferSessionRecord, "hasStagedBytes"> & {
      requestId?: string;
      requestPayload?: string;
    },
    now: number,
  ): TransferSessionRecord | null;
  findByRequestId?(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    now: number,
    grantId?: string,
  ): { record: TransferSessionRecord; requestPayload?: string } | null;
  get(transferId: string, now: number): TransferSessionRecord | null;
  listActive(
    now: number,
    scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
  ): TransferSessionRecord[];
  markValidating(transferId: string, now: number): TransferSessionRecord | null;
  markReady(
    transferId: string,
    asset: TransferAssetMetadata,
    stagedBytes: Uint8Array,
    now: number,
  ): TransferSessionRecord | null;
  markFailed(
    transferId: string,
    errorCode: ImageTransferErrorCode,
    errorMessage: string,
    now: number,
  ): TransferSessionRecord | null;
  cancel(transferId: string, now: number): TransferSessionRecord | null;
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
  ): ConsumeTransferResult;
  purgeScope(
    scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
    reason?: "cancelled" | "expired",
    now?: number,
  ): number;
  sweepExpired(now: number): number;
}

interface InternalEntry extends TransferSessionBinding {
  transferId: string;
  state: ImageTransferState;
  createdAt: number;
  expiresAt: number;
  asset?: TransferAssetMetadata;
  errorCode?: ImageTransferErrorCode;
  errorMessage?: string;
  stagedBytes?: Uint8Array;
}

const MAX_TERMINAL_HISTORY = 64;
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

const isActiveState = (state: ImageTransferState): boolean =>
  state === "awaiting_upload" || state === "validating" || state === "ready";

function matchesScope(
  entry: Pick<InternalEntry, "sessionKey" | "vaultId" | "grantId">,
  scope?: { sessionKey?: string; vaultId?: string; grantId?: string },
): boolean {
  if (scope?.sessionKey && entry.sessionKey !== scope.sessionKey) return false;
  if (scope?.vaultId && entry.vaultId !== scope.vaultId) return false;
  if (scope?.grantId && entry.grantId !== scope.grantId) return false;
  return true;
}

export function createTransferId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return (
    "tr_" +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function toRecord(entry: InternalEntry): TransferSessionRecord {
  const { stagedBytes, ...rest } = entry;
  return {
    ...rest,
    ...(entry.asset ? { asset: { ...entry.asset } } : {}),
    hasStagedBytes: Boolean(stagedBytes && stagedBytes.byteLength > 0),
  };
}

function pickBinding(binding: TransferSessionBinding): TransferSessionBinding {
  return {
    sessionKey: binding.sessionKey,
    vaultId: binding.vaultId,
    ...(binding.grantId !== undefined ? { grantId: binding.grantId } : {}),
    ...(binding.clientId !== undefined ? { clientId: binding.clientId } : {}),
    entityId: binding.entityId,
    ...(binding.entityTitle !== undefined
      ? { entityTitle: binding.entityTitle }
      : {}),
    intent: binding.intent,
    ...(binding.targetImageId !== undefined
      ? { targetImageId: binding.targetImageId }
      : {}),
    ...(binding.roleHint !== undefined ? { roleHint: binding.roleHint } : {}),
    ...(binding.labelHint !== undefined
      ? { labelHint: binding.labelHint }
      : {}),
  };
}

function extractBinding(entry: InternalEntry): TransferSessionBinding {
  return pickBinding(entry);
}

/** In-memory `TransferSessionStore` with strict TTL, concurrency cap, and immediate byte purging. */
export class InMemoryTransferSessionStore implements TransferSessionStore {
  private entries = new Map<string, InternalEntry>();
  private requestIndex = new Map<string, RequestIndexEntry>();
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
  }

  private requestKey(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    grantId?: string,
  ): string {
    return `${sessionKey}\0${vaultId}\0${grantId ?? ""}\0${requestId}`;
  }

  private hasActiveRequestConflict(
    sessionKey: string,
    vaultId: string,
    grantId: string | undefined,
    requestId: string | undefined,
    transferId: string,
    now: number,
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

  private indexRequest(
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
        record.grantId,
        requestId,
        record.transferId,
        now,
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

  private trimRequestIndex(now?: number): void {
    if (now !== undefined) {
      for (const [key, item] of this.requestIndex) {
        if (now >= item.expiresAt) this.requestIndex.delete(key);
      }
    }
  }

  private canAcceptRequestId(
    sessionKey: string,
    vaultId: string,
    grantId: string | undefined,
    requestId: string | undefined,
    now: number,
  ): boolean {
    if (!requestId) return true;
    const key = this.requestKey(sessionKey, vaultId, requestId, grantId);
    if (this.requestIndex.has(key)) return true;
    this.trimRequestIndex(now);
    return this.requestIndex.size < MAX_REQUEST_INDEX;
  }

  private syncRequestSnapshots(entry: InternalEntry): void {
    const snapshot = toRecord(entry);
    for (const item of this.requestIndex.values()) {
      if (item.transferId === entry.transferId) {
        item.snapshot = snapshot;
      }
    }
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
      !this.canAcceptRequestId(
        binding.sessionKey,
        binding.vaultId,
        binding.grantId,
        binding.requestId,
        now,
      ) ||
      this.hasActiveRequestConflict(
        binding.sessionKey,
        binding.vaultId,
        binding.grantId,
        binding.requestId,
        "",
        now,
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
    this.indexRequest(binding.requestId, binding.requestPayload, record, now);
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
      !this.canAcceptRequestId(
        record.sessionKey,
        record.vaultId,
        record.grantId,
        record.requestId,
        now,
      ) ||
      this.hasActiveRequestConflict(
        record.sessionKey,
        record.vaultId,
        record.grantId,
        record.requestId,
        record.transferId,
        now,
      )
    ) {
      return null;
    }
    const existing = this.entries.get(record.transferId);
    if (existing) {
      const current = toRecord(existing);
      this.indexRequest(record.requestId, record.requestPayload, current, now);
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
    this.indexRequest(record.requestId, record.requestPayload, inserted, now);
    return inserted;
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
    this.syncRequestSnapshots(entry);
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
    this.syncRequestSnapshots(entry);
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
    this.syncRequestSnapshots(entry);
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
    this.syncRequestSnapshots(entry);
    this.onChange?.();
    return {
      ok: true,
      payload: {
        transferId: entry.transferId,
        binding: extractBinding(entry),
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
      if (isActiveState(entry.state)) {
        entry.state = reason;
        delete entry.asset;
        purged++;
      }
      this.purgeBytes(entry);
    }
    for (const [key, item] of this.requestIndex) {
      if (
        matchesScope(item, scope) ||
        (now !== undefined && now >= item.expiresAt)
      ) {
        this.requestIndex.delete(key);
      }
    }
    if (purged > 0) this.onChange?.();
    return purged;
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
    this.trimRequestIndex(now);
    if (expired > 0) this.onChange?.();
    return expired;
  }

  private expireIfNeeded(entry: InternalEntry, now: number): boolean {
    if (!isActiveState(entry.state) || now < entry.expiresAt) return false;
    entry.state = "expired";
    delete entry.asset;
    this.purgeBytes(entry);
    this.syncRequestSnapshots(entry);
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

export type VerifyPreparedImageResult =
  | {
      ok: true;
      prepared?: {
        bytes: Uint8Array;
        mimeType?: AcceptedImageTransferMimeType;
        width?: number;
        height?: number;
      };
    }
  | { ok: false; errorCode: ImageTransferErrorCode; message: string };

export type SubmitTransferBytesResult =
  | { ok: true; record: TransferSessionRecord }
  | {
      ok: false;
      errorCode: ImageTransferErrorCode | "unavailable";
      message: string;
    };

function failOrExpire(
  store: TransferSessionStore,
  transferId: string,
  errorCode: ImageTransferErrorCode,
  message: string,
  now: number,
): SubmitTransferBytesResult {
  const failed = store.markFailed(transferId, errorCode, message, now);
  if (!failed || failed.state === "expired") {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "This image transfer expired during validation.",
    };
  }
  return { ok: false, errorCode, message };
}

const toClockReader = (now?: number | (() => number)): (() => number) => {
  if (typeof now === "function") return now;
  if (now !== undefined) return () => now;
  return () => Date.now();
};

function beginTransferValidation(
  store: TransferSessionStore,
  transferId: string,
  now: number,
): SubmitTransferBytesResult | null {
  const existing = store.get(transferId, now);
  if (!existing) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "This image transfer request could not be found.",
    };
  }
  if (existing.state !== "awaiting_upload") {
    return {
      ok: false,
      errorCode: "unavailable",
      message: `This image transfer is already ${existing.state}.`,
    };
  }
  if (!store.markValidating(transferId, now)) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "This image transfer expired before validation started.",
    };
  }
  return null;
}

async function resolveStagedPayload(
  rawBytes: Uint8Array,
  validated: ValidatedImageMeta,
  prepared: VerifyPreparedImageResult | undefined,
): Promise<
  | { ok: true; stagedBytes: Uint8Array; asset: TransferAssetMetadata }
  | { ok: false; errorCode: ImageTransferErrorCode; message: string }
> {
  const converted = prepared?.ok ? prepared.prepared : undefined;
  const stagedBytes = converted ? converted.bytes : rawBytes;
  if (stagedBytes.byteLength > MAX_IMAGE_TRANSFER_STORED_BYTES) {
    return {
      ok: false,
      errorCode: "converted_exceeds_backup_limit",
      message: converted
        ? "Converted image exceeds the 5 MiB vault backup limit."
        : "Image exceeds the 5 MiB vault backup limit.",
    };
  }
  if (!converted) {
    return {
      ok: true,
      stagedBytes,
      asset: {
        mimeType: validated.mimeType,
        bytes: validated.bytes,
        width: validated.width,
        height: validated.height,
        sourceSha256: validated.sourceSha256,
      },
    };
  }
  const sourceSha256 = await computeSha256Hex(converted.bytes);
  return {
    ok: true,
    stagedBytes,
    asset: {
      mimeType: converted.mimeType ?? validated.mimeType,
      bytes: stagedBytes.byteLength,
      width: converted.width ?? validated.width,
      height: converted.height ?? validated.height,
      sourceSha256,
    },
  };
}

/**
 * Runs magic-byte, dimension, pixel, and optional browser decode/transcode checks
 * before transitioning a pending transfer session to `ready`.
 */
export async function submitTransferBytes(
  store: TransferSessionStore,
  transferId: string,
  bytes: Uint8Array,
  options?: {
    now?: number | (() => number);
    signal?: AbortSignal;
    canCommit?: () => boolean;
    verifyPrepared?: (
      bytes: Uint8Array,
      meta: ValidatedImageMeta,
    ) => Promise<VerifyPreparedImageResult>;
  },
): Promise<SubmitTransferBytesResult> {
  const readNow = toClockReader(options?.now);
  const isCancelled = () =>
    Boolean(options?.signal?.aborted) ||
    (options?.canCommit ? !options.canCommit() : false);
  const cancelledResult = (): SubmitTransferBytesResult => ({
    ok: false,
    errorCode: "unavailable",
    message: "This image transfer was cancelled or timed out.",
  });
  if (isCancelled()) return cancelledResult();
  const blocked = beginTransferValidation(store, transferId, readNow());
  if (blocked) return blocked;

  const validated = await validateImageIntakeBytes(bytes);
  if (isCancelled()) return cancelledResult();
  if (!validated.ok) {
    return failOrExpire(
      store,
      transferId,
      validated.errorCode,
      validated.message,
      readNow(),
    );
  }

  const prepared = options?.verifyPrepared
    ? await options.verifyPrepared(bytes, validated)
    : undefined;
  if (isCancelled()) return cancelledResult();
  if (prepared && !prepared.ok) {
    return failOrExpire(
      store,
      transferId,
      prepared.errorCode,
      prepared.message,
      readNow(),
    );
  }

  const staged = await resolveStagedPayload(bytes, validated, prepared);
  if (isCancelled()) return cancelledResult();
  if (!staged.ok) {
    return failOrExpire(
      store,
      transferId,
      staged.errorCode,
      staged.message,
      readNow(),
    );
  }

  if (isCancelled()) return cancelledResult();
  const ready = store.markReady(
    transferId,
    staged.asset,
    staged.stagedBytes,
    readNow(),
  );
  if (!ready) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "This image transfer expired before the file could be staged.",
    };
  }
  return { ok: true, record: ready };
}

export function buildImageTransferHandoffUrl(
  appOrigin: string | undefined,
  transferId: string,
): string {
  const param = `?imageTransfer=${encodeURIComponent(transferId)}`;
  if (!appOrigin) return `/${param}`;
  return `${appOrigin.replace(/\/+$/, "")}/${param}`;
}

export function formatStoredTransferRequestReply(params: {
  transferId: string;
  entityId: string;
  expiresAt: number;
  appOrigin?: string;
}): string {
  return JSON.stringify({
    status: "stored",
    transferId: params.transferId,
    transferState: "awaiting_upload",
    entityId: params.entityId,
    handoffUrl: buildImageTransferHandoffUrl(
      params.appOrigin,
      params.transferId,
    ),
    expiresAt: params.expiresAt,
    maxInputBytes: MAX_IMAGE_TRANSFER_INPUT_BYTES,
    maxStoredBytes: MAX_IMAGE_TRANSFER_STORED_BYTES,
    maxPixels: MAX_IMAGE_TRANSFER_PIXELS,
    acceptedMimeTypes: ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
    message:
      "Stored on the user's device. A notification was sent so the user can open Codex Cryptica and choose the image. Poll get_image_transfer_status after they open the app.",
  });
}

export function formatTransferStatusReply(
  record: Pick<
    TransferSessionRecord,
    | "transferId"
    | "state"
    | "entityId"
    | "intent"
    | "expiresAt"
    | "asset"
    | "errorCode"
    | "errorMessage"
  >,
): string {
  return JSON.stringify({
    transferId: record.transferId,
    transferState: record.state,
    entityId: record.entityId,
    intent: record.intent,
    expiresAt: record.expiresAt,
    ...(record.asset &&
    (record.state === "ready" || record.state === "consumed")
      ? { asset: record.asset }
      : {}),
    ...(record.state === "failed" && record.errorCode
      ? {
          errorCode: record.errorCode,
          message: record.errorMessage ?? "Image validation failed.",
        }
      : {}),
  });
}

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const sortedJson = (value: object) =>
  JSON.stringify(value, Object.keys(value).sort());

const statusReply = (status: string, message: string) =>
  JSON.stringify({ status, message });

export interface ImageTransfersDependencies {
  store: TransferSessionStore;
  source: Pick<NoteSource, "activeVaultId" | "readNote">;
  grant: ShareGrant;
  getGrant?: () => ShareGrant;
  sessionKey: string;
  appOrigin?: string;
  now?: () => number;
  onTransferRequested?: (transfer: TransferSessionRecord) => void;
}

const MAX_TRANSFER_RECEIPTS = 32;
// Slightly below the relay's PULL_HOLD_MS (15s) so local timeout wins cleanly.
const DIRECT_TRANSFER_INGEST_TIMEOUT_MS = 14_500;

interface TransferReceipt {
  payload: string;
  result: Promise<string>;
  expiresAt: number;
  settled: boolean;
}

export interface RelayIngestDependencies {
  relayUrl: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  signal?: AbortSignal;
  timeoutMs?: number;
  isConsentAllowed?: () => boolean;
  verifyPreparedImage?: (
    bytes: Uint8Array,
    meta: ValidatedImageMeta,
  ) => Promise<VerifyPreparedImageResult>;
  onTransferReady?: (transfer: TransferSessionRecord) => void;
}

type RelayByteFetchResult =
  | { ok: true; bytes: Uint8Array }
  | {
      ok: false;
      errorCode: ImageTransferErrorCode | "unavailable";
      message: string;
    };

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<{ aborted: false; value: T } | { aborted: true }> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    return Promise.resolve({ aborted: true });
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      promise.catch(() => undefined);
      resolve({ aborted: true });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve({ aborted: false, value });
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function readBoundedRelayStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): Promise<RelayByteFetchResult> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      return {
        ok: false,
        errorCode: "unavailable",
        message: "Direct image download was cancelled or timed out.",
      };
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      await reader.cancel().catch(() => undefined);
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

/** Pulls single-use staged bytes from the relay with a hard 10 MiB streaming cap. */
async function fetchRelayTransferBytes(options: {
  relayUrl: string;
  transferId: string;
  sessionKey: string;
  relayTransferToken: string;
  signal?: AbortSignal;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<RelayByteFetchResult> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Direct image download was cancelled or timed out.",
    };
  }
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const url = `${options.relayUrl.replace(/\/+$/, "")}/transfer/${options.transferId}`;
  let response: Response;
  try {
    response = await send(url, {
      method: "GET",
      headers: {
        "X-Browser-Secret": options.sessionKey,
        "X-Relay-Transfer-Token": options.relayTransferToken,
      },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: options.signal,
    });
  } catch {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
  const declared = response.headers.get("Content-Length");
  if (declared !== null && declared !== "") {
    const length = Number(declared);
    if (Number.isFinite(length) && length > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      await response.body?.cancel?.().catch(() => undefined);
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
  }
  if (!response.body) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        errorCode: "unavailable",
        message: "Direct image download was cancelled or timed out.",
      };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > MAX_IMAGE_TRANSFER_INPUT_BYTES
      ? {
          ok: false,
          errorCode: "too_large",
          message: "Image exceeds the 10 MiB transfer limit.",
        }
      : { ok: true, bytes };
  }
  const reader = response.body.getReader();
  try {
    return await readBoundedRelayStream(reader, options.signal);
  } catch {
    await reader.cancel().catch(() => undefined);
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
}

/** Coordinates `request_image_transfer`, `ingest_image_transfer`, and `get_image_transfer_status` for one paired share. */
export class ImageTransfers {
  private readonly transferReceipts = new Map<string, TransferReceipt>();
  private readonly now: () => number;

  constructor(private readonly deps: ImageTransfersDependencies) {
    this.now = deps.now ?? (() => Date.now());
  }

  private currentGrant(): ShareGrant {
    return this.deps.getGrant ? this.deps.getGrant() : this.deps.grant;
  }

  async request(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const now = this.now();
    const grant = this.currentGrant();
    const isScoped = envelope?.contractVersion === 2;
    const responseVaultId = isScoped
      ? (envelope?.vaultId ?? grant.vaultId)
      : undefined;
    const wrap = (raw: string) => attachVaultIdToReply(raw, responseVaultId);
    if (!current() || !isGrantCurrent(grant, this.deps.source, now, envelope)) {
      return wrap(
        statusReply(
          "unavailable",
          "Nothing was changed. The vault share is not active.",
        ),
      );
    }
    const parsed = parseImageTransferRequest(parseJson(rawPayload));
    if (!parsed) {
      return wrap(
        statusReply(
          "invalid",
          "Nothing was changed. The image transfer request is not valid.",
        ),
      );
    }
    if (envelope || parsed.expectedVaultId !== undefined) {
      const resolved = resolveRequestScope({
        envelope,
        grant,
        expectedVaultId: parsed.expectedVaultId,
        requireWrite: true,
        requireExpectedVaultId: isScoped,
        now,
      });
      if (!resolved.ok) {
        return JSON.stringify({
          status:
            resolved.errorCode === "expected_vault_required" ||
            resolved.errorCode === "vault_mismatch"
              ? "invalid"
              : "unavailable",
          errorCode: resolved.errorCode,
          ...(responseVaultId ? { vaultId: responseVaultId } : {}),
          message: resolved.message,
        });
      }
    }
    const targetVaultId = envelope?.vaultId ?? grant.vaultId;
    const grantId = envelope?.grantId ?? grant.grantId;
    const receiptScope: ReceiptScope | undefined = isScoped
      ? { vaultId: targetVaultId, grantId, scoped: true }
      : undefined;
    const canonical = sortedJson(parsed);
    const known = this.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "handoff",
      now,
      receiptScope,
      targetVaultId,
      grantId,
    );
    if (known) return known.then(wrap);

    return this.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      this.openSession(parsed, canonical, current, envelope).then(wrap, () =>
        wrap(
          statusReply(
            "unavailable",
            "Nothing was changed. Could not open image transfer.",
          ),
        ),
      ),
      receiptScope,
    );
  }

  status(rawPayload: string, envelope?: RequestEnvelope): string | null {
    const query = parseImageTransferStatusQuery(parseJson(rawPayload));
    if (!query) return null;
    const now = this.now();
    const grant = this.currentGrant();
    const isScoped = envelope?.contractVersion === 2;
    const targetVaultId = envelope?.vaultId ?? grant.vaultId;
    const targetGrantId = envelope?.grantId ?? grant.grantId;
    if (!isGrantCurrent(grant, this.deps.source, now, envelope)) {
      return isScoped
        ? JSON.stringify({
            status: "unavailable",
            errorCode:
              now >= grant.expiresAt ? "grant_expired" : "vault_unavailable",
            vaultId: targetVaultId,
            message: "The vault share is not active.",
          })
        : null;
    }
    const record = this.deps.store.get(query.transferId, now);
    if (!record) return null;
    const grantMatches =
      record.grantId === undefined && targetGrantId === undefined
        ? true
        : record.grantId === targetGrantId;
    if (
      record.sessionKey !== this.deps.sessionKey ||
      record.vaultId !== targetVaultId ||
      !grantMatches
    ) {
      return isScoped
        ? JSON.stringify({
            status: "unavailable",
            errorCode: "scope_mismatch",
            vaultId: targetVaultId,
            message:
              "This image transfer belongs to a different vault or grant.",
          })
        : null;
    }
    return attachVaultIdToReply(
      formatTransferStatusReply(record),
      isScoped ? targetVaultId : undefined,
    );
  }

  async ingestFromRelay(
    rawPayload: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const now = this.now();
    const grant = this.currentGrant();
    const isScoped = envelope?.contractVersion === 2;
    const targetVaultId = envelope?.vaultId ?? grant.vaultId;
    const grantId = envelope?.grantId ?? grant.grantId;
    const responseVaultId = isScoped ? targetVaultId : undefined;
    const wrap = (raw: string) => attachVaultIdToReply(raw, responseVaultId);

    if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
      return wrap(
        failedIngestReply(
          "unavailable",
          "consent_required",
          CONSENT_REQUIRED_MESSAGE,
        ),
      );
    }
    if (!current() || !isGrantCurrent(grant, this.deps.source, now, envelope)) {
      return wrap(
        failedIngestReply(
          "unavailable",
          "unavailable",
          "Nothing was changed. The vault share is not active.",
        ),
      );
    }
    const parsed = parseRelayImageTransferPayload(parseJson(rawPayload));
    if (!parsed) {
      return wrap(
        failedIngestReply(
          "invalid",
          "invalid",
          "Nothing was changed. The direct image transfer payload is not valid.",
        ),
      );
    }
    if (
      (parsed.vaultId !== undefined && parsed.vaultId !== targetVaultId) ||
      (parsed.grantId !== undefined &&
        grantId !== undefined &&
        parsed.grantId !== grantId)
    ) {
      return wrap(
        failedIngestReply(
          "unavailable",
          "scope_mismatch",
          "Nothing was changed. The direct image transfer scope did not match the authorised vault.",
        ),
      );
    }
    if (envelope || parsed.expectedVaultId !== undefined) {
      const resolved = resolveRequestScope({
        envelope,
        grant,
        expectedVaultId: parsed.expectedVaultId,
        requireWrite: true,
        requireExpectedVaultId: isScoped,
        now,
      });
      if (!resolved.ok) {
        return JSON.stringify({
          status:
            resolved.errorCode === "expected_vault_required" ||
            resolved.errorCode === "vault_mismatch"
              ? "invalid"
              : "unavailable",
          transferState: "failed",
          errorCode: resolved.errorCode,
          ...(responseVaultId ? { vaultId: responseVaultId } : {}),
          message: resolved.message,
        });
      }
    }
    const baseRequest = toBaseRequest(parsed);
    const canonical = sortedJson(baseRequest);
    const receiptScope: ReceiptScope | undefined = isScoped
      ? { vaultId: targetVaultId, grantId, scoped: true }
      : undefined;

    const replay = this.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "direct",
      now,
      receiptScope,
      targetVaultId,
      grantId,
    );
    if (replay) return replay.then(wrap);

    const result = this.performRelayIngest(
      parsed,
      baseRequest,
      canonical,
      current,
      deps,
      envelope,
    ).then(wrap, () =>
      wrap(
        failedIngestReply(
          "unavailable",
          "unavailable",
          "Nothing was changed. Could not ingest image from relay.",
        ),
      ),
    );
    return this.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      result,
      receiptScope,
    );
  }

  private lookupSharedReceipt(
    requestId: string,
    canonical: string,
    callerKind: "handoff" | "direct",
    now: number,
    receiptScope?: ReceiptScope,
    targetVaultId?: string,
    grantId?: string,
  ): Promise<string> | null {
    this.pruneTransferReceipts(now);
    const key = makeScopedReceiptKey(requestId, receiptScope);
    const known = this.transferReceipts.get(key);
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
      targetVaultId ?? this.currentGrant().vaultId,
      requestId,
      now,
      grantId,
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
    if (
      (persisted.record.state === "ready" ||
        persisted.record.state === "consumed") &&
      persisted.record.asset
    ) {
      const reply = formatReadyTransferReply(persisted.record);
      return this.recordTransferReceipt(
        requestId,
        canonical,
        persisted.record.expiresAt,
        Promise.resolve(reply),
        receiptScope,
      );
    }
    if (callerKind === "handoff" || isActiveState(persisted.record.state)) {
      const reply = formatOpenedTransferReply(
        persisted.record,
        this.deps.appOrigin,
      );
      return this.recordTransferReceipt(
        requestId,
        canonical,
        persisted.record.expiresAt,
        Promise.resolve(reply),
        receiptScope,
      );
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

  private recordTransferReceipt(
    requestId: string,
    payload: string,
    expiresAt: number,
    result: Promise<string>,
    receiptScope?: ReceiptScope,
  ): Promise<string> {
    this.pruneTransferReceipts(this.now());
    while (this.transferReceipts.size >= MAX_TRANSFER_RECEIPTS) {
      const before = this.transferReceipts.size;
      this.evictOldestSettledReceipt();
      if (this.transferReceipts.size === before) break;
    }
    const key = makeScopedReceiptKey(requestId, receiptScope);
    const entry: TransferReceipt = {
      payload,
      result,
      expiresAt,
      settled: false,
    };
    this.transferReceipts.set(key, entry);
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
        if (!accepted && this.transferReceipts.get(key) === entry) {
          this.transferReceipts.delete(key);
        }
      },
      () => {
        entry.settled = true;
        if (this.transferReceipts.get(key) === entry) {
          this.transferReceipts.delete(key);
        }
      },
    );
    return result;
  }

  private formatAbortIngestReply(
    reason: "consent_required" | "timeout" | "cancelled" | null,
    transferId?: string,
  ): string {
    if (reason === "consent_required") {
      return failedIngestReply(
        "unavailable",
        "consent_required",
        CONSENT_REQUIRED_MESSAGE,
        transferId,
      );
    }
    if (reason === "timeout") {
      return failedIngestReply(
        "unavailable",
        "fetch_timeout",
        "Timed out while downloading or validating the image from the relay.",
        transferId,
      );
    }
    return failedIngestReply(
      "unavailable",
      "unavailable",
      "Nothing was changed. The direct image transfer was cancelled.",
      transferId,
    );
  }

  private createIngestGuard(
    current: () => boolean,
    deps: RelayIngestDependencies,
    envelope?: RequestEnvelope,
  ) {
    const controller = new AbortController();
    let adoptedTransferId: string | undefined;
    let abortReason: "consent_required" | "timeout" | "cancelled" | null = null;

    const cancelAdopted = () => {
      if (adoptedTransferId) {
        this.deps.store.cancel(adoptedTransferId, this.now());
      }
    };
    const abortWith = (
      reason: "consent_required" | "timeout" | "cancelled",
    ) => {
      if (abortReason !== null) return;
      abortReason = reason;
      controller.abort(reason);
      cancelAdopted();
    };
    const checkAllowed = (): boolean => {
      if (controller.signal.aborted) return false;
      if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
        abortWith("consent_required");
        return false;
      }
      if (
        !current() ||
        !isGrantCurrent(
          this.currentGrant(),
          this.deps.source,
          this.now(),
          envelope,
        )
      ) {
        abortWith("cancelled");
        return false;
      }
      return true;
    };
    const onExternalAbort = () => {
      const reason = deps.signal?.reason;
      abortWith(
        reason === "consent_revoked"
          ? "consent_required"
          : reason === "timeout"
            ? "timeout"
            : "cancelled",
      );
    };
    if (deps.signal?.aborted) onExternalAbort();
    else
      deps.signal?.addEventListener("abort", onExternalAbort, { once: true });

    const deadline = setTimeout(
      () => abortWith("timeout"),
      deps.timeoutMs ?? DIRECT_TRANSFER_INGEST_TIMEOUT_MS,
    );
    return {
      signal: controller.signal,
      checkAllowed,
      cancelAdopted,
      setAdopted: (id: string) => {
        adoptedTransferId = id;
      },
      abortReply: () =>
        this.formatAbortIngestReply(abortReason, adoptedTransferId),
      dispose: () => {
        clearTimeout(deadline);
        deps.signal?.removeEventListener("abort", onExternalAbort);
      },
    };
  }

  private async pullAndAdoptDirectTransfer(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    deps: RelayIngestDependencies,
    guard: ReturnType<ImageTransfers["createIngestGuard"]>,
    envelope?: RequestEnvelope,
  ): Promise<
    | { ok: true; transferId: string; bytes: Uint8Array }
    | { ok: false; reply: string }
  > {
    const noteStep = await raceWithAbort(
      this.deps.source.readNote(parsed.entityId),
      guard.signal,
    );
    if (noteStep.aborted || !guard.checkAllowed()) {
      return { ok: false, reply: guard.abortReply() };
    }
    const note = noteStep.value;
    if (!note || note.id !== parsed.entityId) {
      return {
        ok: false,
        reply: failedIngestReply(
          "invalid",
          "invalid",
          "Nothing was changed. No entity with that ID exists in the active vault.",
        ),
      };
    }

    const pulledStep = await raceWithAbort(
      fetchRelayTransferBytes({
        relayUrl: deps.relayUrl,
        transferId: parsed.transferId,
        sessionKey: this.deps.sessionKey,
        relayTransferToken: parsed.relayTransferToken,
        signal: guard.signal,
        fetch: deps.fetch,
      }),
      guard.signal,
    );
    if (pulledStep.aborted || !guard.checkAllowed()) {
      return { ok: false, reply: guard.abortReply() };
    }
    const pulled = pulledStep.value;
    if (!pulled.ok) {
      return {
        ok: false,
        reply: failedIngestReply(
          "unavailable",
          pulled.errorCode,
          pulled.message,
        ),
      };
    }

    const now = this.now();
    const adopted = this.deps.store.adopt(
      {
        transferId: parsed.transferId,
        requestId: parsed.requestId,
        requestPayload: canonical,
        ...this.toSessionBinding(baseRequest, note.title, envelope),
        state: "awaiting_upload",
        createdAt: now,
        expiresAt: now + IMAGE_TRANSFER_TTL_MS,
      },
      now,
    );
    if (!adopted) {
      return {
        ok: false,
        reply: failedIngestReply(
          "unavailable",
          "unavailable",
          "Nothing was changed. Too many pending image transfers are already open.",
        ),
      };
    }
    guard.setAdopted(adopted.transferId);
    return { ok: true, transferId: adopted.transferId, bytes: pulled.bytes };
  }

  private async performRelayIngest(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const guard = this.createIngestGuard(current, deps, envelope);
    try {
      if (!guard.checkAllowed()) return guard.abortReply();
      const pulled = await this.pullAndAdoptDirectTransfer(
        parsed,
        baseRequest,
        canonical,
        deps,
        guard,
        envelope,
      );
      if (!pulled.ok) return pulled.reply;
      if (!guard.checkAllowed()) {
        guard.cancelAdopted();
        return guard.abortReply();
      }
      const submittedStep = await raceWithAbort(
        submitTransferBytes(this.deps.store, pulled.transferId, pulled.bytes, {
          now: this.now,
          signal: guard.signal,
          canCommit: guard.checkAllowed,
          verifyPrepared: deps.verifyPreparedImage,
        }),
        guard.signal,
      );
      if (submittedStep.aborted || !guard.checkAllowed()) {
        guard.cancelAdopted();
        return guard.abortReply();
      }
      const submitted = submittedStep.value;
      if (!submitted.ok) {
        return failedIngestReply(
          "failed",
          submitted.errorCode,
          submitted.message,
          pulled.transferId,
        );
      }
      deps.onTransferReady?.(submitted.record);
      return formatReadyTransferReply(submitted.record);
    } finally {
      guard.dispose();
    }
  }

  private async openSession(
    parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const note = await this.deps.source.readNote(parsed.entityId);
    const now = this.now();
    if (
      !current() ||
      !isGrantCurrent(this.currentGrant(), this.deps.source, now, envelope)
    ) {
      return statusReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    if (!note || note.id !== parsed.entityId) {
      return statusReply(
        "invalid",
        "Nothing was changed. No entity with that ID exists in the active vault.",
      );
    }

    const record = this.deps.store.create(
      {
        ...this.toSessionBinding(parsed, note.title, envelope),
        requestId: parsed.requestId,
        requestPayload: canonical,
      },
      now,
    );
    if (!record) {
      return statusReply(
        "unavailable",
        "Nothing was changed. Too many pending image transfers are already open.",
      );
    }

    this.deps.onTransferRequested?.(record);
    return formatOpenedTransferReply(record, this.deps.appOrigin);
  }

  private toSessionBinding(
    parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    entityTitle: string,
    envelope?: RequestEnvelope,
  ): TransferSessionBinding {
    const grant = this.currentGrant();
    const grantId = envelope?.grantId ?? grant.grantId;
    const clientId = envelope?.clientId ?? grant.clientId;
    return {
      sessionKey: this.deps.sessionKey,
      vaultId: envelope?.vaultId ?? grant.vaultId,
      ...(grantId !== undefined ? { grantId } : {}),
      ...(clientId !== undefined ? { clientId } : {}),
      entityId: parsed.entityId,
      entityTitle,
      intent: parsed.intent,
      ...(parsed.targetImageId !== undefined
        ? { targetImageId: parsed.targetImageId }
        : {}),
      ...(parsed.roleHint !== undefined ? { roleHint: parsed.roleHint } : {}),
      ...(parsed.labelHint !== undefined
        ? { labelHint: parsed.labelHint }
        : {}),
    };
  }
}

function toBaseRequest(
  parsed: RelayImageTransferPayload,
): NonNullable<ReturnType<typeof parseImageTransferRequest>> {
  return {
    requestId: parsed.requestId,
    entityId: parsed.entityId,
    intent: parsed.intent,
    ...(parsed.targetImageId !== undefined
      ? { targetImageId: parsed.targetImageId }
      : {}),
    ...(parsed.roleHint !== undefined ? { roleHint: parsed.roleHint } : {}),
    ...(parsed.labelHint !== undefined ? { labelHint: parsed.labelHint } : {}),
    ...(parsed.expectedVaultId !== undefined
      ? { expectedVaultId: parsed.expectedVaultId }
      : {}),
  };
}

const CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect ChatGPT again, or use browser-local handoff without file.";

function failedIngestReply(
  status: string,
  errorCode: string,
  message: string,
  transferId?: string,
): string {
  return JSON.stringify({
    status,
    transferState: "failed",
    ...(transferId ? { transferId } : {}),
    errorCode,
    message,
  });
}

function formatReadyTransferReply(record: TransferSessionRecord): string {
  const asset = record.asset!;
  return JSON.stringify({
    status: "ready",
    transferId: record.transferId,
    transferState: "ready",
    entityId: record.entityId,
    sourceSha256: asset.sourceSha256,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.bytes,
    expiresAt: record.expiresAt,
  });
}

function formatOpenedTransferReply(
  record: TransferSessionRecord,
  appOrigin?: string,
): string {
  return JSON.stringify({
    status: "saved",
    transferId: record.transferId,
    transferState: record.state,
    entityId: record.entityId,
    handoffUrl: buildImageTransferHandoffUrl(appOrigin, record.transferId),
    expiresAt: record.expiresAt,
    maxInputBytes: MAX_IMAGE_TRANSFER_INPUT_BYTES,
    maxStoredBytes: MAX_IMAGE_TRANSFER_STORED_BYTES,
    maxPixels: MAX_IMAGE_TRANSFER_PIXELS,
    acceptedMimeTypes: ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
    message:
      "Ask the user to drop or choose the image in Codex Cryptica using the toast or handoffUrl, then poll get_image_transfer_status until transferState is 'ready'.",
  });
}
