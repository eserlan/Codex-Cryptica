import { convertToWebP } from "#lib/utils/image-processing.js";
import {
  type ValidatedImageMeta,
  type VerifyPreparedImageResult,
} from "chat-bridge-engine";
import { MAX_IMAGE_TRANSFER_STORED_BYTES } from "schema";

let verifyQueue: Promise<void> = Promise.resolve();

export function runSerializedVerify<T>(task: () => Promise<T>): Promise<T> {
  const next = verifyQueue.then(task, task);
  verifyQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function defaultVerifyPreparedImage(
  bytes: Uint8Array,
  meta: ValidatedImageMeta,
): Promise<VerifyPreparedImageResult> {
  if (!canDecodeImage()) return { ok: true };
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const converted = await convertToWebP(
      new Blob([copy], { type: meta.mimeType }),
    );
    if (converted.size > MAX_IMAGE_TRANSFER_STORED_BYTES) {
      return {
        ok: false,
        errorCode: "converted_exceeds_backup_limit",
        message: "Converted image exceeds the 5 MiB vault backup limit.",
      };
    }
    return await preparedImage(converted);
  } catch {
    return {
      ok: false,
      errorCode: "decode_failed",
      message: "Could not decode this image file in the browser.",
    };
  }
}

function canDecodeImage(): boolean {
  const canUseBitmap = typeof createImageBitmap === "function";
  const canUseImage =
    typeof Image !== "undefined" &&
    typeof document !== "undefined" &&
    typeof URL.createObjectURL === "function";
  return canUseBitmap || canUseImage;
}

async function preparedImage(
  converted: Blob,
): Promise<VerifyPreparedImageResult> {
  const convertedBytes = new Uint8Array(await converted.arrayBuffer());
  const mimeType =
    converted.type === "image/png" ||
    converted.type === "image/jpeg" ||
    converted.type === "image/webp"
      ? converted.type
      : "image/webp";
  return {
    ok: true,
    prepared: {
      bytes: convertedBytes,
      mimeType,
    },
  };
}
