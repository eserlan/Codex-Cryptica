import {
  submitTransferBytes,
  type SavedShare,
  type StoredChange,
  type SubmitTransferBytesResult,
  type TransferSessionRecord,
  type TransferSessionStore,
} from "chat-bridge-engine";
import { IMAGE_TRANSFER_TTL_MS, MAX_IMAGE_TRANSFER_INPUT_BYTES } from "schema";
import { runSerializedVerify } from "./chat-bridge-image-preparation";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
interface TransferHost {
  share: () => SavedShare | null;
  clientName: () => string;
  allowsDirectImages: () => boolean;
  openImageTransfer: (transferId: string) => void;
  setPending: (pending: TransferSessionRecord[]) => void;
}
export class ChatBridgeTransfers {
  constructor(
    private readonly deps: ChatBridgeStoreDependencies,
    private readonly transfers: TransferSessionStore,
    private readonly host: TransferHost,
  ) {}
  getImageTransfer(transferId: string): TransferSessionRecord | null {
    const record = this.transfers.get(transferId, Date.now());
    this.syncPendingTransfers();
    return record;
  }

  openImageTransfer(transferId: string): void {
    this.syncPendingTransfers();
    this.deps.openTransferDialog(transferId);
  }

  dismissImageTransferDialog(transferId?: string): void {
    this.deps.closeTransferDialog();
    if (!transferId) return;
    const record = this.getImageTransfer(transferId);
    if (record?.state === "awaiting_upload") {
      const target = record.entityTitle || record.entityId;
      this.deps.notify(
        `${this.host.clientName()} is waiting for an image for ${target}.`,
        "info",
        {
          label: "Choose image",
          run: () => this.host.openImageTransfer(transferId),
        },
      );
    }
  }

  handleHandoffParam(transferId: string): void {
    const clean = transferId.trim();
    if (!clean) return;
    this.host.openImageTransfer(clean);
  }

  async submitImageTransferFile(
    transferId: string,
    file: Blob,
  ): Promise<SubmitTransferBytesResult> {
    const now = Date.now();
    const existing = this.transfers.get(transferId, now);
    if (!existing) {
      this.syncPendingTransfers();
      return {
        ok: false,
        errorCode: "unavailable",
        message: "This image transfer request could not be found.",
      };
    }
    if (existing.state !== "awaiting_upload") {
      this.syncPendingTransfers();
      return {
        ok: false,
        errorCode: "unavailable",
        message: `This image transfer is already ${existing.state}.`,
      };
    }
    if (file.size === 0) {
      const message = "The selected file is empty.";
      this.transfers.markFailed(
        transferId,
        "invalid_magic_bytes",
        message,
        now,
      );
      this.syncPendingTransfers();
      return { ok: false, errorCode: "invalid_magic_bytes", message };
    }
    if (file.size > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      const message = "Image exceeds the 10 MiB transfer limit.";
      this.transfers.markFailed(transferId, "too_large", message, now);
      this.syncPendingTransfers();
      return { ok: false, errorCode: "too_large", message };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await submitTransferBytes(
      this.transfers,
      transferId,
      bytes,
      {
        now: () => Date.now(),
        verifyPrepared: this.deps.verifyPreparedImage
          ? (rawBytes, meta) =>
              runSerializedVerify(() =>
                this.deps.verifyPreparedImage!(rawBytes, meta),
              )
          : undefined,
      },
    );
    this.syncPendingTransfers();
    if (result.ok) {
      this.deps.notify(
        `Image validated and ready for ${this.host.clientName()}.`,
        "success",
      );
    }
    return result;
  }

  cancelImageTransfer(transferId: string): void {
    this.transfers.cancel(transferId, Date.now());
    this.syncPendingTransfers();
    this.deps.closeTransferDialog();
  }

  adoptPendingTransfer(
    change: Extract<StoredChange, { kind: "image-transfer" }>,
  ): boolean {
    const now = Date.now();
    if (now >= change.expiresAt) return true;
    const share = this.host.share();
    if (!share) return false;
    const activeVaultId = this.deps.source.activeVaultId();
    if (!activeVaultId || share.grant.vaultId !== activeVaultId) {
      return false;
    }
    const adopted = this.transfers.adopt(
      {
        transferId: change.transferId,
        requestId: change.requestId,
        requestPayload: change.payload,
        sessionKey: share.key,
        vaultId: activeVaultId,
        entityId: change.command.entityId,
        entityTitle: change.title,
        intent: change.command.intent,
        ...(change.command.targetImageId !== undefined
          ? { targetImageId: change.command.targetImageId }
          : {}),
        ...(change.command.roleHint !== undefined
          ? { roleHint: change.command.roleHint }
          : {}),
        ...(change.command.labelHint !== undefined
          ? { labelHint: change.command.labelHint }
          : {}),
        state: "awaiting_upload",
        createdAt: change.expiresAt - IMAGE_TRANSFER_TTL_MS,
        expiresAt: change.expiresAt,
      },
      now,
    );
    if (!adopted) return false;
    this.handleTransferRequested(adopted);
    return true;
  }

  handleTransferRequested(transfer: TransferSessionRecord): void {
    this.syncPendingTransfers();
    const target = transfer.entityTitle || transfer.entityId;
    this.deps.notify(
      `${this.host.clientName()} wants an image for ${target}.`,
      "info",
      {
        label: "Choose image",
        run: () => this.host.openImageTransfer(transfer.transferId),
      },
    );
    this.deps.openTransferDialog(transfer.transferId);
  }

  handleTransferReady(transfer: TransferSessionRecord): void {
    if (!this.host.allowsDirectImages()) return;
    this.syncPendingTransfers();
    const target = transfer.entityTitle || transfer.entityId;
    this.deps.notify(
      `Image received from ${this.host.clientName()} for ${target}.`,
      "success",
    );
  }

  syncPendingTransfers(): void {
    const share = this.host.share();
    const scope = share
      ? {
          sessionKey: share.key,
          vaultId: share.grant.vaultId,
        }
      : undefined;
    this.host.setPending(
      scope ? this.transfers.listActive(Date.now(), scope) : [],
    );
  }

  purgeActiveTransfers(reason: "cancelled" | "expired"): void {
    const share = this.host.share();
    this.transfers.purgeScope(
      share ? { sessionKey: share.key } : undefined,
      reason,
      Date.now(),
    );
    this.host.setPending([]);
    this.deps.closeTransferDialog();
  }
}
