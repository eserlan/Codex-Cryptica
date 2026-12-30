import {
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  type ImageTransferErrorCode,
} from "schema";
import {
  computeSha256Hex,
  validateImageIntakeBytes,
  type ValidatedImageMeta,
} from "./image-validation";
import type {
  TransferSessionStore,
  TransferAssetMetadata,
  VerifyPreparedImageResult,
  SubmitTransferBytesResult,
} from "./image-transfer-types";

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

function convertedAsset(
  converted: NonNullable<
    Extract<VerifyPreparedImageResult, { ok: true }>["prepared"]
  >,
  validated: ValidatedImageMeta,
  sourceSha256: string,
  byteLength: number,
): TransferAssetMetadata {
  return {
    mimeType: converted.mimeType ?? validated.mimeType,
    bytes: byteLength,
    width: converted.width ?? validated.width,
    height: converted.height ?? validated.height,
    sourceSha256,
  };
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
    asset: convertedAsset(
      converted,
      validated,
      sourceSha256,
      stagedBytes.byteLength,
    ),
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
