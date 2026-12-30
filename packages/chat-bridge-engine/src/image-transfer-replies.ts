import {
  ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  MAX_IMAGE_TRANSFER_PIXELS,
} from "schema";
import type { TransferSessionRecord } from "./image-transfer-types";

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

export const CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect ChatGPT again, or use browser-local handoff without file.";

export function failedIngestReply(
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

export function formatReadyTransferReply(
  record: TransferSessionRecord,
): string {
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

export function formatOpenedTransferReply(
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

export const statusReply = (status: string, message: string): string =>
  JSON.stringify({ status, message });
