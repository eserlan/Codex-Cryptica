import type {
  AcceptedImageTransferMimeType,
  ImageTransferErrorCode,
  ImageTransferIntent,
  ImageTransferRole,
  ImageTransferState,
} from "schema";
import type { ValidatedImageMeta } from "./image-validation";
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
