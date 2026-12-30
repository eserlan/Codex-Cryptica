import { pickTransferHints } from "./image-transfer-records";
import { TransferReceipts } from "./image-transfer-receipts";
import { RelayTransferIngest } from "./image-transfer-relay-ingest";
import {
  IMAGE_TRANSFER_TTL_MS,
  parseImageTransferRequest,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  type RelayImageTransferPayload,
} from "schema";
import { isGrantCurrent } from "./answer";
import type { ShareGrant } from "./types";
import type {
  TransferSessionBinding,
  ImageTransfersDependencies,
  RelayIngestDependencies,
} from "./image-transfer-types";
import {
  formatTransferStatusReply,
  formatOpenedTransferReply,
  failedIngestReply,
  CONSENT_REQUIRED_MESSAGE,
  statusReply,
} from "./image-transfer-replies";
export { createTransferId } from "./image-transfer-records";
export { InMemoryTransferSessionStore } from "./image-transfer-store";
export type * from "./image-transfer-types";
export { submitTransferBytes } from "./image-transfer-submission";
export {
  buildImageTransferHandoffUrl,
  formatStoredTransferRequestReply,
  formatTransferStatusReply,
} from "./image-transfer-replies";

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const sortedJson = (value: object) =>
  JSON.stringify(value, Object.keys(value).sort());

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
      (parsed, title) => this.toSessionBinding(parsed, title),
    );
  }

  private currentGrant(): ShareGrant {
    return this.deps.getGrant ? this.deps.getGrant() : this.deps.grant;
  }

  async request(rawPayload: string, current: () => boolean): Promise<string> {
    if (
      !current() ||
      !isGrantCurrent(this.currentGrant(), this.deps.source, this.now())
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
    const now = this.now();
    const known = this.receipts.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "handoff",
      now,
    );
    if (known) return known;

    return this.receipts.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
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
    const grant = this.currentGrant();
    if (!isGrantCurrent(grant, this.deps.source, now)) return null;
    const record = this.deps.store.get(query.transferId, now);
    if (
      !record ||
      record.sessionKey !== this.deps.sessionKey ||
      record.vaultId !== grant.vaultId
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
    if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
      return failedIngestReply(
        "unavailable",
        "consent_required",
        CONSENT_REQUIRED_MESSAGE,
      );
    }
    if (
      !current() ||
      !isGrantCurrent(this.currentGrant(), this.deps.source, this.now())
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

    const replay = this.receipts.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "direct",
      now,
    );
    if (replay) return replay;

    const result = this.relayIngest
      .performRelayIngest(parsed, baseRequest, canonical, current, deps)
      .catch(() =>
        failedIngestReply(
          "unavailable",
          "unavailable",
          "Nothing was changed. Could not ingest image from relay.",
        ),
      );
    return this.receipts.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      result,
    );
  }

  private async openSession(
    parsed: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
  ): Promise<string> {
    const note = await this.deps.source.readNote(parsed.entityId);
    const now = this.now();
    if (
      !current() ||
      !isGrantCurrent(this.currentGrant(), this.deps.source, now)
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
      vaultId: this.currentGrant().vaultId,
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
  };
}
