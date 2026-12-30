import {
  IMAGE_TRANSFER_TTL_MS,
  type parseImageTransferRequest,
  type RelayImageTransferPayload,
  type RequestEnvelope,
} from "schema";
import { attachVaultIdToReply } from "./edits";
import { isGrantCurrent } from "./answer";
import type { ShareGrant } from "./types";
import type {
  ImageTransfersDependencies,
  RelayIngestDependencies,
  TransferSessionBinding,
} from "./image-transfer-types";
import {
  createIngestGuard,
  raceWithAbort,
} from "./image-transfer-ingest-guard";
import { fetchRelayTransferBytes } from "./image-transfer-relay-bytes";
import { submitTransferBytes } from "./image-transfer-submission";
import {
  failedIngestReply,
  formatReadyTransferReply,
} from "./image-transfer-replies";

/** Downloads, adopts and validates a direct relay transfer under one cancellation guard. */
export class RelayTransferIngest {
  constructor(
    private readonly deps: ImageTransfersDependencies,
    private readonly now: () => number,
    private readonly currentGrant: () => ShareGrant,
    private readonly toSessionBinding: (
      parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
      title: string,
      envelope?: RequestEnvelope,
    ) => TransferSessionBinding,
  ) {}
  private async pullAndAdoptDirectTransfer(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    deps: RelayIngestDependencies,
    guard: ReturnType<typeof createIngestGuard>,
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

  async performRelayIngest(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const responseVaultId =
      envelope?.contractVersion === 2 ? envelope.vaultId : undefined;
    const guard = createIngestGuard(
      current,
      deps,
      this.deps.store,
      this.now,
      () => isGrantCurrent(this.currentGrant(), this.deps.source, this.now()),
    );
    try {
      if (!guard.checkAllowed()) {
        return attachVaultIdToReply(guard.abortReply(), responseVaultId);
      }
      const pulled = await this.pullAndAdoptDirectTransfer(
        parsed,
        baseRequest,
        canonical,
        deps,
        guard,
        envelope,
      );
      if (!pulled.ok) {
        return attachVaultIdToReply(pulled.reply, responseVaultId);
      }
      if (!guard.checkAllowed()) {
        guard.cancelAdopted();
        return attachVaultIdToReply(guard.abortReply(), responseVaultId);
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
        return attachVaultIdToReply(guard.abortReply(), responseVaultId);
      }
      const submitted = submittedStep.value;
      if (!submitted.ok) {
        return attachVaultIdToReply(
          failedIngestReply(
            "failed",
            submitted.errorCode,
            submitted.message,
            pulled.transferId,
          ),
          responseVaultId,
        );
      }
      deps.onTransferReady?.(submitted.record);
      return attachVaultIdToReply(
        formatReadyTransferReply(submitted.record),
        responseVaultId,
      );
    } finally {
      guard.dispose();
    }
  }
}
