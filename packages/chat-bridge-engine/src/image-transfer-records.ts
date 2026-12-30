import type { ImageTransferState, ImageTransferErrorCode } from "schema";
import type {
  TransferSessionBinding,
  TransferSessionRecord,
  TransferAssetMetadata,
} from "./image-transfer-types";

export interface InternalEntry extends TransferSessionBinding {
  transferId: string;
  state: ImageTransferState;
  createdAt: number;
  expiresAt: number;
  asset?: TransferAssetMetadata;
  errorCode?: ImageTransferErrorCode;
  errorMessage?: string;
  stagedBytes?: Uint8Array;
}

export const isActiveState = (state: ImageTransferState): boolean =>
  state === "awaiting_upload" || state === "validating" || state === "ready";

export function matchesScope(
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

export function toRecord(entry: InternalEntry): TransferSessionRecord {
  const { stagedBytes, ...rest } = entry;
  return {
    ...rest,
    ...(entry.asset ? { asset: { ...entry.asset } } : {}),
    hasStagedBytes: Boolean(stagedBytes && stagedBytes.byteLength > 0),
  };
}

export function pickBinding(
  binding: TransferSessionBinding,
): TransferSessionBinding {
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
    ...pickTransferHints(binding),
  };
}

export function pickTransferHints(
  binding: Pick<
    TransferSessionBinding,
    "targetImageId" | "roleHint" | "labelHint"
  >,
) {
  return {
    ...(binding.targetImageId !== undefined
      ? { targetImageId: binding.targetImageId }
      : {}),
    ...(binding.roleHint !== undefined ? { roleHint: binding.roleHint } : {}),
    ...(binding.labelHint !== undefined
      ? { labelHint: binding.labelHint }
      : {}),
  };
}
