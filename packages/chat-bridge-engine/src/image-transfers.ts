import {
  IMAGE_TRANSFER_TTL_MS,
  parseImageTransferRequest,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  type RelayImageTransferPayload,
  type RequestEnvelope,
} from "schema";
import { isGrantCurrent } from "./answer";
import { attachVaultIdToReply, type ReceiptScope } from "./edits";
import { TransferReceipts } from "./image-transfer-receipts";
import { pickTransferHints } from "./image-transfer-records";
import { RelayTransferIngest } from "./image-transfer-relay-ingest";
import {
  CONSENT_REQUIRED_MESSAGE,
  failedIngestReply,
  formatOpenedTransferReply,
  formatTransferStatusReply,
  statusReply,
} from "./image-transfer-replies";
import type {
  ImageTransfersDependencies,
  RelayIngestDependencies,
  TransferSessionBinding,
} from "./image-transfer-types";
import { resolveRequestScope } from "./scope";
import type { ShareGrant } from "./types";

export { createTransferId } from "./image-transfer-records";
export {
  buildImageTransferHandoffUrl,
  formatStoredTransferRequestReply,
  formatTransferStatusReply,
} from "./image-transfer-replies";
export { InMemoryTransferSessionStore } from "./image-transfer-store";
export { submitTransferBytes } from "./image-transfer-submission";
export type * from "./image-transfer-types";

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const sortedJson = (value: object) =>
  JSON.stringify(value, Object.keys(value).sort());

function resolveReceiptScope(
  isScoped: boolean,
  vaultId: string,
  grantId: string | undefined,
): ReceiptScope | undefined {
  return isScoped ? { vaultId, grantId, scoped: true } : undefined;
}

function resolveTransferScopeError(
  envelope: RequestEnvelope | undefined,
  grant: ShareGrant,
  expectedVaultId: string | undefined,
  isScoped: boolean,
  now: number,
  responseVaultId: string | undefined,
  includeFailedState: boolean,
): string | null {
  if (!envelope && expectedVaultId === undefined) return null;
  const resolved = resolveRequestScope({
    envelope,
    grant,
    expectedVaultId,
    requireWrite: true,
    requireExpectedVaultId: isScoped,
    now,
  });
  if (resolved.ok) return null;
  const isInvalid =
    resolved.errorCode === "expected_vault_required" ||
    resolved.errorCode === "vault_mismatch";
  return JSON.stringify({
    status: isInvalid ? "invalid" : "unavailable",
    ...(includeFailedState ? { transferState: "failed" } : {}),
    errorCode: resolved.errorCode,
    ...(responseVaultId ? { vaultId: responseVaultId } : {}),
    message: resolved.message,
  });
}

function formatScopedUnavailable(
  isScoped: boolean,
  errorCode: string,
  vaultId: string,
  message: string,
): string | null {
  if (!isScoped) return null;
  return JSON.stringify({
    status: "unavailable",
    errorCode,
    vaultId,
    message,
  });
}

function matchesTransferScope(
  record: { sessionKey: string; vaultId: string; grantId?: string },
  sessionKey: string,
  targetVaultId: string,
  targetGrantId: string | undefined,
): boolean {
  if (record.sessionKey !== sessionKey || record.vaultId !== targetVaultId) {
    return false;
  }
  return record.grantId === targetGrantId;
}

function hasRelayScopeMismatch(
  parsed: RelayImageTransferPayload,
  targetVaultId: string,
  grantId: string | undefined,
): boolean {
  if (parsed.vaultId !== undefined && parsed.vaultId !== targetVaultId) {
    return true;
  }
  return (
    parsed.grantId !== undefined &&
    grantId !== undefined &&
    parsed.grantId !== grantId
  );
}

/** Coordinates `request_image_transfer`, `ingest_image_transfer`, and `get_image_transfer_status` for one paired share. */
export class ImageTransfers {
  private readonly receipts: TransferReceipts;
  private readonly relayIngest: RelayTransferIngest;
  private readonly now: () => number;

  constructor(private readonly deps: ImageTransfersDependencies) {
    this.now = deps.now ?? (() => Date.now());
    this.receipts = new TransferReceipts(deps, this.now, () =>
      this.currentGrant(),
    );
    this.relayIngest = new RelayTransferIngest(
      deps,
      this.now,
      () => this.currentGrant(),
      (parsed, title, envelope) =>
        this.toSessionBinding(parsed, title, envelope),
    );
  }

  private currentGrant(): ShareGrant {
    return this.deps.getGrant ? this.deps.getGrant() : this.deps.grant;
  }

  private resolveTransferContext(envelope?: RequestEnvelope) {
    const now = this.now();
    const grant = this.currentGrant();
    const isScoped = envelope?.contractVersion === 2;
    const targetVaultId = envelope?.vaultId ?? grant.vaultId;
    const grantId = envelope?.grantId ?? grant.grantId;
    const responseVaultId = isScoped ? targetVaultId : undefined;
    const wrap = (raw: string) => attachVaultIdToReply(raw, responseVaultId);
    return {
      now,
      grant,
      isScoped,
      targetVaultId,
      grantId,
      responseVaultId,
      wrap,
    };
  }

  async request(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const {
      now,
      grant,
      isScoped,
      targetVaultId,
      grantId,
      responseVaultId,
      wrap,
    } = this.resolveTransferContext(envelope);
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
    const scopeError = resolveTransferScopeError(
      envelope,
      grant,
      parsed.expectedVaultId,
      isScoped,
      now,
      responseVaultId,
      false,
    );
    if (scopeError) return scopeError;

    const receiptScope = resolveReceiptScope(isScoped, targetVaultId, grantId);
    const canonical = sortedJson(parsed);
    const known = this.receipts.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "handoff",
      now,
      receiptScope,
      targetVaultId,
      grantId,
    );
    if (known) return known.then(wrap);

    return this.receipts.recordTransferReceipt(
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
    const { now, grant, isScoped, targetVaultId, grantId, responseVaultId } =
      this.resolveTransferContext(envelope);
    if (!isGrantCurrent(grant, this.deps.source, now, envelope)) {
      const errorCode =
        now >= grant.expiresAt ? "grant_expired" : "vault_unavailable";
      return formatScopedUnavailable(
        isScoped,
        errorCode,
        targetVaultId,
        "The vault share is not active.",
      );
    }
    const record = this.deps.store.get(query.transferId, now);
    if (!record) return null;
    if (
      !matchesTransferScope(
        record,
        this.deps.sessionKey,
        targetVaultId,
        grantId,
      )
    ) {
      return formatScopedUnavailable(
        isScoped,
        "scope_mismatch",
        targetVaultId,
        "This image transfer belongs to a different vault or grant.",
      );
    }
    return attachVaultIdToReply(
      formatTransferStatusReply(record),
      responseVaultId,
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

    const validated = this.validateRelayIngest(
      rawPayload,
      current,
      deps,
      grant,
      now,
      targetVaultId,
      grantId,
      isScoped,
      responseVaultId,
      envelope,
    );
    if (!validated.ok) return validated.reply;

    const { parsed } = validated;
    const baseRequest = toBaseRequest(parsed);
    const canonical = sortedJson(baseRequest);
    const receiptScope = resolveReceiptScope(isScoped, targetVaultId, grantId);

    const replay = this.receipts.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "direct",
      now,
      receiptScope,
      targetVaultId,
      grantId,
    );
    if (replay) return replay.then(wrap);

    const result = this.relayIngest
      .performRelayIngest(
        parsed,
        baseRequest,
        canonical,
        current,
        deps,
        envelope,
      )
      .then(wrap, () =>
        wrap(
          failedIngestReply(
            "unavailable",
            "unavailable",
            "Nothing was changed. Could not ingest image from relay.",
          ),
        ),
      );
    return this.receipts.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      result,
      receiptScope,
    );
  }

  private validateRelayIngest(
    rawPayload: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
    grant: ShareGrant,
    now: number,
    targetVaultId: string,
    grantId: string | undefined,
    isScoped: boolean,
    responseVaultId: string | undefined,
    envelope?: RequestEnvelope,
  ):
    | { ok: true; parsed: RelayImageTransferPayload }
    | { ok: false; reply: string } {
    const wrap = (raw: string) => attachVaultIdToReply(raw, responseVaultId);
    if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
      return {
        ok: false,
        reply: wrap(
          failedIngestReply(
            "unavailable",
            "consent_required",
            CONSENT_REQUIRED_MESSAGE,
          ),
        ),
      };
    }
    if (!current() || !isGrantCurrent(grant, this.deps.source, now, envelope)) {
      return {
        ok: false,
        reply: wrap(
          failedIngestReply(
            "unavailable",
            "unavailable",
            "Nothing was changed. The vault share is not active.",
          ),
        ),
      };
    }
    const parsed = parseRelayImageTransferPayload(parseJson(rawPayload));
    if (!parsed) {
      return {
        ok: false,
        reply: wrap(
          failedIngestReply(
            "invalid",
            "invalid",
            "Nothing was changed. The direct image transfer payload is not valid.",
          ),
        ),
      };
    }
    if (hasRelayScopeMismatch(parsed, targetVaultId, grantId)) {
      return {
        ok: false,
        reply: wrap(
          failedIngestReply(
            "unavailable",
            "scope_mismatch",
            "Nothing was changed. The direct image transfer scope did not match the authorised vault.",
          ),
        ),
      };
    }
    const scopeError = resolveTransferScopeError(
      envelope,
      grant,
      parsed.expectedVaultId,
      isScoped,
      now,
      responseVaultId,
      true,
    );
    if (scopeError) return { ok: false, reply: scopeError };
    return { ok: true, parsed };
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
      ...pickTransferHints(parsed),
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
    ...pickTransferHints(parsed),
    ...(parsed.expectedVaultId !== undefined
      ? { expectedVaultId: parsed.expectedVaultId }
      : {}),
  };
}
