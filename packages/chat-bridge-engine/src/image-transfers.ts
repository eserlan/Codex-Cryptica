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
} from "schema";
import { isGrantCurrent } from "./answer";
import { Receipts } from "./edits";
import {
  computeSha256Hex,
  validateImageIntakeBytes,
  type ValidatedImageMeta,
} from "./image-validation";
import type { NoteSource, ShareGrant } from "./types";

export interface TransferSessionBinding {
  sessionKey: string;
  vaultId: string;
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
  ): { record: TransferSessionRecord; requestPayload?: string } | null;
  get(transferId: string, now: number): TransferSessionRecord | null;
  listActive(
    now: number,
    scope?: { sessionKey?: string; vaultId?: string },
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
    scope: { sessionKey: string; vaultId: string; entityId: string },
    now: number,
  ): ConsumeTransferResult;
  purgeScope(
    scope?: { sessionKey?: string; vaultId?: string },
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
  snapshot: TransferSessionRecord;
}

const isActiveState = (state: ImageTransferState): boolean =>
  state === "awaiting_upload" || state === "validating" || state === "ready";

function matchesScope(
  entry: Pick<InternalEntry, "sessionKey" | "vaultId">,
  scope?: { sessionKey?: string; vaultId?: string },
): boolean {
  if (scope?.sessionKey && entry.sessionKey !== scope.sessionKey) return false;
  if (scope?.vaultId && entry.vaultId !== scope.vaultId) return false;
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
  ): string {
    return `${sessionKey}\0${vaultId}\0${requestId}`;
  }

  private indexRequest(
    requestId: string | undefined,
    requestPayload: string | undefined,
    record: TransferSessionRecord,
  ): void {
    if (!requestId) return;
    const key = this.requestKey(record.sessionKey, record.vaultId, requestId);
    this.requestIndex.set(key, {
      transferId: record.transferId,
      requestPayload,
      expiresAt: record.expiresAt,
      sessionKey: record.sessionKey,
      vaultId: record.vaultId,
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
    requestId: string | undefined,
    now: number,
  ): boolean {
    if (!requestId) return true;
    const key = this.requestKey(sessionKey, vaultId, requestId);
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
        binding.requestId,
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
    this.indexRequest(binding.requestId, binding.requestPayload, record);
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
        record.requestId,
        now,
      )
    ) {
      return null;
    }
    const existing = this.entries.get(record.transferId);
    if (existing) {
      const current = toRecord(existing);
      this.indexRequest(record.requestId, record.requestPayload, current);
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
    this.indexRequest(record.requestId, record.requestPayload, inserted);
    return inserted;
  }

  findByRequestId(
    sessionKey: string,
    vaultId: string,
    requestId: string,
    now: number,
  ): { record: TransferSessionRecord; requestPayload?: string } | null {
    const key = this.requestKey(sessionKey, vaultId, requestId);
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
    scope?: { sessionKey?: string; vaultId?: string },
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
    scope: { sessionKey: string; vaultId: string; entityId: string },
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
    scope: { sessionKey: string; vaultId: string; entityId: string },
  ): ConsumeTransferResult | null {
    if (entry.state === "expired") {
      return { ok: false, reason: "expired", state: "expired" };
    }
    const sameScope =
      entry.sessionKey === scope.sessionKey &&
      entry.vaultId === scope.vaultId &&
      entry.entityId === scope.entityId;
    if (!sameScope) {
      return { ok: false, reason: "scope_mismatch", state: entry.state };
    }
    if (entry.state !== "ready" || !entry.stagedBytes || !entry.asset) {
      return { ok: false, reason: "not_ready", state: entry.state };
    }
    return null;
  }

  purgeScope(
    scope?: { sessionKey?: string; vaultId?: string },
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
    verifyPrepared?: (
      bytes: Uint8Array,
      meta: ValidatedImageMeta,
    ) => Promise<VerifyPreparedImageResult>;
  },
): Promise<SubmitTransferBytesResult> {
  const readNow = toClockReader(options?.now);
  const blocked = beginTransferValidation(store, transferId, readNow());
  if (blocked) return blocked;

  const validated = await validateImageIntakeBytes(bytes);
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
  if (!staged.ok) {
    return failOrExpire(
      store,
      transferId,
      staged.errorCode,
      staged.message,
      readNow(),
    );
  }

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
  sessionKey: string;
  appOrigin?: string;
  now?: () => number;
  onTransferRequested?: (transfer: TransferSessionRecord) => void;
}

const MAX_READY_RECEIPTS = 32;

export interface RelayIngestDependencies {
  relayUrl: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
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

async function readBoundedRelayStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<RelayByteFetchResult> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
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
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<RelayByteFetchResult> {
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
    return await readBoundedRelayStream(reader);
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
  private readonly receipts = new Receipts();
  private readonly readyReceipts = new Map<
    string,
    { payload: string; result: Promise<string>; expiresAt: number }
  >();
  private readonly now: () => number;

  constructor(private readonly deps: ImageTransfersDependencies) {
    this.now = deps.now ?? (() => Date.now());
  }

  async request(rawPayload: string, current: () => boolean): Promise<string> {
    if (
      !current() ||
      !isGrantCurrent(this.deps.grant, this.deps.source, this.now())
    ) {
      return statusReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const parsed = parseImageTransferRequest(parseJson(rawPayload));
    if (!parsed) {
      return statusReply(
        "invalid",
        "Nothing was changed. The image transfer request is not valid.",
      );
    }
    const canonical = sortedJson(parsed);
    const known = this.receipts.find(parsed.requestId, canonical);
    if (known) return known;

    const persisted = this.deps.store.findByRequestId?.(
      this.deps.sessionKey,
      this.deps.grant.vaultId,
      parsed.requestId,
      this.now(),
    );
    if (persisted) {
      if (
        persisted.requestPayload !== undefined &&
        persisted.requestPayload !== canonical
      ) {
        return statusReply(
          "conflict",
          "That requestId was used before with different arguments.",
        );
      }
      const reply = formatOpenedTransferReply(
        persisted.record,
        this.deps.appOrigin,
      );
      return this.receipts.add(
        parsed.requestId,
        canonical,
        Promise.resolve(reply),
      );
    }

    return this.receipts.add(
      parsed.requestId,
      canonical,
      this.openSession(parsed, canonical, current).catch(() =>
        statusReply(
          "unavailable",
          "Nothing was changed. Could not open image transfer.",
        ),
      ),
    );
  }

  status(rawPayload: string): string | null {
    const query = parseImageTransferStatusQuery(parseJson(rawPayload));
    if (!query) return null;
    const now = this.now();
    if (!isGrantCurrent(this.deps.grant, this.deps.source, now)) return null;
    const record = this.deps.store.get(query.transferId, now);
    if (
      !record ||
      record.sessionKey !== this.deps.sessionKey ||
      record.vaultId !== this.deps.grant.vaultId
    ) {
      return null;
    }
    return formatTransferStatusReply(record);
  }

  async ingestFromRelay(
    rawPayload: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
  ): Promise<string> {
    if (
      !current() ||
      !isGrantCurrent(this.deps.grant, this.deps.source, this.now())
    ) {
      return failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const parsed = parseRelayImageTransferPayload(parseJson(rawPayload));
    if (!parsed) {
      return failedIngestReply(
        "invalid",
        "invalid",
        "Nothing was changed. The direct image transfer payload is not valid.",
      );
    }
    const baseRequest = toBaseRequest(parsed);
    const canonical = sortedJson(baseRequest);
    const now = this.now();

    const replay = this.lookupIngestReplay(parsed.requestId, canonical, now);
    if (replay) return replay;

    const result = this.performRelayIngest(
      parsed,
      baseRequest,
      canonical,
      current,
      deps,
    ).catch(() =>
      failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. Could not ingest image from relay.",
      ),
    );
    return this.recordReadyReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      result,
    );
  }

  private lookupIngestReplay(
    requestId: string,
    canonical: string,
    now: number,
  ): Promise<string> | null {
    this.pruneReadyReceipts(now);
    const knownReady = this.readyReceipts.get(requestId);
    if (knownReady) {
      return knownReady.payload === canonical
        ? knownReady.result
        : Promise.resolve(
            statusReply(
              "conflict",
              "That requestId was used before with different arguments.",
            ),
          );
    }
    const knownPathB = this.receipts.find(requestId, canonical);
    if (knownPathB) return Promise.resolve(knownPathB);

    const persisted = this.deps.store.findByRequestId?.(
      this.deps.sessionKey,
      this.deps.grant.vaultId,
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
    if (
      (persisted.record.state === "ready" ||
        persisted.record.state === "consumed") &&
      persisted.record.asset
    ) {
      const reply = formatReadyTransferReply(persisted.record);
      return this.recordReadyReceipt(
        requestId,
        canonical,
        persisted.record.expiresAt,
        Promise.resolve(reply),
      );
    }
    return null;
  }

  private pruneReadyReceipts(now: number): void {
    for (const [key, item] of this.readyReceipts) {
      if (now >= item.expiresAt) this.readyReceipts.delete(key);
    }
  }

  private recordReadyReceipt(
    requestId: string,
    payload: string,
    expiresAt: number,
    result: Promise<string>,
  ): Promise<string> {
    this.pruneReadyReceipts(this.now());
    while (this.readyReceipts.size >= MAX_READY_RECEIPTS) {
      const oldest = this.readyReceipts.keys().next().value;
      if (!oldest) break;
      this.readyReceipts.delete(oldest);
    }
    this.readyReceipts.set(requestId, { payload, result, expiresAt });
    void result.then((answer) => {
      let ok: boolean;
      try {
        ok = JSON.parse(answer)?.status === "ready";
      } catch {
        ok = false;
      }
      if (!ok && this.readyReceipts.get(requestId)?.result === result) {
        this.readyReceipts.delete(requestId);
      }
    });
    return result;
  }

  private async performRelayIngest(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
  ): Promise<string> {
    const note = await this.deps.source.readNote(parsed.entityId);
    let now = this.now();
    if (!current() || !isGrantCurrent(this.deps.grant, this.deps.source, now)) {
      return failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    if (!note || note.id !== parsed.entityId) {
      return failedIngestReply(
        "invalid",
        "invalid",
        "Nothing was changed. No entity with that ID exists in the active vault.",
      );
    }

    const pulled = await fetchRelayTransferBytes({
      relayUrl: deps.relayUrl,
      transferId: parsed.transferId,
      sessionKey: this.deps.sessionKey,
      relayTransferToken: parsed.relayTransferToken,
      fetch: deps.fetch,
    });
    now = this.now();
    if (!current() || !isGrantCurrent(this.deps.grant, this.deps.source, now)) {
      return failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    if (!pulled.ok) {
      return failedIngestReply("unavailable", pulled.errorCode, pulled.message);
    }

    const adopted = this.deps.store.adopt(
      {
        transferId: parsed.transferId,
        requestId: parsed.requestId,
        requestPayload: canonical,
        ...this.toSessionBinding(baseRequest, note.title),
        state: "awaiting_upload",
        createdAt: now,
        expiresAt: now + IMAGE_TRANSFER_TTL_MS,
      },
      now,
    );
    if (!adopted) {
      return failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. Too many pending image transfers are already open.",
      );
    }

    const submitted = await submitTransferBytes(
      this.deps.store,
      adopted.transferId,
      pulled.bytes,
      {
        now: this.now,
        verifyPrepared: deps.verifyPreparedImage,
      },
    );
    if (!submitted.ok) {
      return failedIngestReply(
        "failed",
        submitted.errorCode,
        submitted.message,
        adopted.transferId,
      );
    }

    deps.onTransferReady?.(submitted.record);
    return formatReadyTransferReply(submitted.record);
  }

  private async openSession(
    parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
  ): Promise<string> {
    const note = await this.deps.source.readNote(parsed.entityId);
    const now = this.now();
    if (!current() || !isGrantCurrent(this.deps.grant, this.deps.source, now)) {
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
        ...this.toSessionBinding(parsed, note.title),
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
  ): TransferSessionBinding {
    return {
      sessionKey: this.deps.sessionKey,
      vaultId: this.deps.grant.vaultId,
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
  };
}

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
