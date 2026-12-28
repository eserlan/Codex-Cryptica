import {
  ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
  IMAGE_TRANSFER_TTL_MS,
  MAX_CONCURRENT_IMAGE_TRANSFERS,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_PIXELS,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  parseImageTransferRequest,
  parseImageTransferStatusQuery,
  type AcceptedImageTransferMimeType,
  type ImageTransferErrorCode,
  type ImageTransferIntent,
  type ImageTransferRole,
  type ImageTransferState,
} from "schema";
import { isGrantCurrent } from "./answer";
import { Receipts } from "./edits";
import {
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
    binding: TransferSessionBinding,
    now: number,
  ): TransferSessionRecord | null;
  adopt(
    record: Omit<TransferSessionRecord, "hasStagedBytes">,
    now: number,
  ): TransferSessionRecord | null;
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

  create(
    binding: TransferSessionBinding,
    now: number,
  ): TransferSessionRecord | null {
    this.sweepExpired(now);
    if (!this.hasSessionSlot(binding.sessionKey)) return null;

    const transferId = createTransferId();
    return this.insertActive({
      ...pickBinding(binding),
      transferId,
      state: "awaiting_upload",
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
  }

  adopt(
    record: Omit<TransferSessionRecord, "hasStagedBytes">,
    now: number,
  ): TransferSessionRecord | null {
    this.sweepExpired(now);
    const existing = this.entries.get(record.transferId);
    if (existing) return toRecord(existing);
    if (now >= record.expiresAt || !this.hasSessionSlot(record.sessionKey)) {
      return null;
    }
    return this.insertActive({
      ...pickBinding(record),
      transferId: record.transferId,
      state: "awaiting_upload",
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    });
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
      (entry.state !== "awaiting_upload" && entry.state !== "validating")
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
    if (expired > 0) this.onChange?.();
    return expired;
  }

  private expireIfNeeded(entry: InternalEntry, now: number): boolean {
    if (!isActiveState(entry.state) || now < entry.expiresAt) return false;
    entry.state = "expired";
    delete entry.asset;
    this.purgeBytes(entry);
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

export type SubmitTransferBytesResult =
  | { ok: true; record: TransferSessionRecord }
  | {
      ok: false;
      errorCode: ImageTransferErrorCode | "unavailable";
      message: string;
    };

/**
 * Runs magic-byte, dimension, pixel, and optional browser decode/transcode checks
 * before transitioning a pending transfer session to `ready`.
 */
export async function submitTransferBytes(
  store: TransferSessionStore,
  transferId: string,
  bytes: Uint8Array,
  options?: {
    now?: number;
    verifyPrepared?: (
      bytes: Uint8Array,
      meta: ValidatedImageMeta,
    ) => Promise<
      | { ok: true }
      | { ok: false; errorCode: ImageTransferErrorCode; message: string }
    >;
  },
): Promise<SubmitTransferBytesResult> {
  const now = options?.now ?? Date.now();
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

  const validated = await validateImageIntakeBytes(bytes);
  if (!validated.ok) {
    store.markFailed(transferId, validated.errorCode, validated.message, now);
    return validated;
  }

  if (options?.verifyPrepared) {
    const prepared = await options.verifyPrepared(bytes, validated);
    if (!prepared.ok) {
      store.markFailed(transferId, prepared.errorCode, prepared.message, now);
      return prepared;
    }
  }

  const ready = store.markReady(
    transferId,
    {
      mimeType: validated.mimeType,
      bytes: validated.bytes,
      width: validated.width,
      height: validated.height,
      sourceSha256: validated.sourceSha256,
    },
    bytes,
    now,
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
  return `${appOrigin.replace(/\/$/, "")}/${param}`;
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

/** Coordinates `request_image_transfer` and `get_image_transfer_status` for one paired share. */
export class ImageTransfers {
  private readonly receipts = new Receipts();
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

    return this.receipts.add(
      parsed.requestId,
      canonical,
      this.openSession(parsed, current).catch(() =>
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

  private async openSession(
    parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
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
      this.toSessionBinding(parsed, note.title),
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
