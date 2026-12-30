import {
  IMAGE_TRANSFER_TTL_MS,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  parseImageTransferRequest,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  type ImageTransferErrorCode,
  type RelayImageTransferPayload,
} from "schema";
import { isGrantCurrent } from "./answer";
import type { ShareGrant } from "./types";
import type {
  TransferSessionBinding,
  ImageTransfersDependencies,
  RelayIngestDependencies,
} from "./image-transfer-types";
import { isActiveState } from "./image-transfer-records";
export { createTransferId } from "./image-transfer-records";
export { InMemoryTransferSessionStore } from "./image-transfer-store";
import { submitTransferBytes } from "./image-transfer-submission";
import {
  formatTransferStatusReply,
  formatOpenedTransferReply,
  formatReadyTransferReply,
  failedIngestReply,
  CONSENT_REQUIRED_MESSAGE,
} from "./image-transfer-replies";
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

const statusReply = (status: string, message: string) =>
  JSON.stringify({ status, message });

const MAX_TRANSFER_RECEIPTS = 32;
// Slightly below the relay's PULL_HOLD_MS (15s) so local timeout wins cleanly.
const DIRECT_TRANSFER_INGEST_TIMEOUT_MS = 14_500;

interface TransferReceipt {
  payload: string;
  result: Promise<string>;
  expiresAt: number;
  settled: boolean;
}

type RelayByteFetchResult =
  | { ok: true; bytes: Uint8Array }
  | {
      ok: false;
      errorCode: ImageTransferErrorCode | "unavailable";
      message: string;
    };

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<{ aborted: false; value: T } | { aborted: true }> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    return Promise.resolve({ aborted: true });
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      promise.catch(() => undefined);
      resolve({ aborted: true });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve({ aborted: false, value });
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function readBoundedRelayStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): Promise<RelayByteFetchResult> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      return {
        ok: false,
        errorCode: "unavailable",
        message: "Direct image download was cancelled or timed out.",
      };
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      await reader.cancel().catch(() => undefined);
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

/** Pulls single-use staged bytes from the relay with a hard 10 MiB streaming cap. */
async function fetchRelayTransferBytes(options: {
  relayUrl: string;
  transferId: string;
  sessionKey: string;
  relayTransferToken: string;
  signal?: AbortSignal;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<RelayByteFetchResult> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Direct image download was cancelled or timed out.",
    };
  }
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const url = `${options.relayUrl.replace(/\/+$/, "")}/transfer/${options.transferId}`;
  let response: Response;
  try {
    response = await send(url, {
      method: "GET",
      headers: {
        "X-Browser-Secret": options.sessionKey,
        "X-Relay-Transfer-Token": options.relayTransferToken,
      },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: options.signal,
    });
  } catch {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
  const declared = response.headers.get("Content-Length");
  if (declared !== null && declared !== "") {
    const length = Number(declared);
    if (Number.isFinite(length) && length > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      await response.body?.cancel?.().catch(() => undefined);
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
  }
  if (!response.body) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        errorCode: "unavailable",
        message: "Direct image download was cancelled or timed out.",
      };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > MAX_IMAGE_TRANSFER_INPUT_BYTES
      ? {
          ok: false,
          errorCode: "too_large",
          message: "Image exceeds the 10 MiB transfer limit.",
        }
      : { ok: true, bytes };
  }
  const reader = response.body.getReader();
  try {
    return await readBoundedRelayStream(reader, options.signal);
  } catch {
    await reader.cancel().catch(() => undefined);
    return {
      ok: false,
      errorCode: "unavailable",
      message: "Could not download the staged image from the relay.",
    };
  }
}

/** Coordinates `request_image_transfer`, `ingest_image_transfer`, and `get_image_transfer_status` for one paired share. */
export class ImageTransfers {
  private readonly transferReceipts = new Map<string, TransferReceipt>();
  private readonly now: () => number;

  constructor(private readonly deps: ImageTransfersDependencies) {
    this.now = deps.now ?? (() => Date.now());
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
    const known = this.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "handoff",
      now,
    );
    if (known) return known;

    return this.recordTransferReceipt(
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

    const replay = this.lookupSharedReceipt(
      parsed.requestId,
      canonical,
      "direct",
      now,
    );
    if (replay) return replay;

    const result = this.performRelayIngest(
      parsed,
      baseRequest,
      canonical,
      current,
      deps,
    ).catch(() =>
      failedIngestReply(
        "unavailable",
        "unavailable",
        "Nothing was changed. Could not ingest image from relay.",
      ),
    );
    return this.recordTransferReceipt(
      parsed.requestId,
      canonical,
      now + IMAGE_TRANSFER_TTL_MS,
      result,
    );
  }

  private lookupSharedReceipt(
    requestId: string,
    canonical: string,
    callerKind: "handoff" | "direct",
    now: number,
  ): Promise<string> | null {
    this.pruneTransferReceipts(now);
    const known = this.transferReceipts.get(requestId);
    if (known) {
      return known.payload === canonical
        ? known.result
        : Promise.resolve(
            statusReply(
              "conflict",
              "That requestId was used before with different arguments.",
            ),
          );
    }

    const persisted = this.deps.store.findByRequestId?.(
      this.deps.sessionKey,
      this.currentGrant().vaultId,
      requestId,
      now,
    );
    if (!persisted) return null;
    if (
      persisted.requestPayload !== undefined &&
      persisted.requestPayload !== canonical
    ) {
      return Promise.resolve(
        statusReply(
          "conflict",
          "That requestId was used before with different arguments.",
        ),
      );
    }
    if (
      (persisted.record.state === "ready" ||
        persisted.record.state === "consumed") &&
      persisted.record.asset
    ) {
      const reply = formatReadyTransferReply(persisted.record);
      return this.recordTransferReceipt(
        requestId,
        canonical,
        persisted.record.expiresAt,
        Promise.resolve(reply),
      );
    }
    if (callerKind === "handoff" || isActiveState(persisted.record.state)) {
      const reply = formatOpenedTransferReply(
        persisted.record,
        this.deps.appOrigin,
      );
      return this.recordTransferReceipt(
        requestId,
        canonical,
        persisted.record.expiresAt,
        Promise.resolve(reply),
      );
    }
    return null;
  }

  private pruneTransferReceipts(now: number): void {
    for (const [key, item] of this.transferReceipts) {
      if (item.settled && now >= item.expiresAt) {
        this.transferReceipts.delete(key);
      }
    }
  }

  private evictOldestSettledReceipt(): void {
    for (const [key, item] of this.transferReceipts) {
      if (item.settled) {
        this.transferReceipts.delete(key);
        return;
      }
    }
  }

  private recordTransferReceipt(
    requestId: string,
    payload: string,
    expiresAt: number,
    result: Promise<string>,
  ): Promise<string> {
    this.pruneTransferReceipts(this.now());
    while (this.transferReceipts.size >= MAX_TRANSFER_RECEIPTS) {
      const before = this.transferReceipts.size;
      this.evictOldestSettledReceipt();
      if (this.transferReceipts.size === before) break;
    }
    const entry: TransferReceipt = {
      payload,
      result,
      expiresAt,
      settled: false,
    };
    this.transferReceipts.set(requestId, entry);
    void result.then(
      (answer) => {
        entry.settled = true;
        let accepted: boolean;
        try {
          const status = JSON.parse(answer)?.status;
          accepted = status === "saved" || status === "ready";
        } catch {
          accepted = false;
        }
        if (!accepted && this.transferReceipts.get(requestId) === entry) {
          this.transferReceipts.delete(requestId);
        }
      },
      () => {
        entry.settled = true;
        if (this.transferReceipts.get(requestId) === entry) {
          this.transferReceipts.delete(requestId);
        }
      },
    );
    return result;
  }

  private formatAbortIngestReply(
    reason: "consent_required" | "timeout" | "cancelled" | null,
    transferId?: string,
  ): string {
    if (reason === "consent_required") {
      return failedIngestReply(
        "unavailable",
        "consent_required",
        CONSENT_REQUIRED_MESSAGE,
        transferId,
      );
    }
    if (reason === "timeout") {
      return failedIngestReply(
        "unavailable",
        "fetch_timeout",
        "Timed out while downloading or validating the image from the relay.",
        transferId,
      );
    }
    return failedIngestReply(
      "unavailable",
      "unavailable",
      "Nothing was changed. The direct image transfer was cancelled.",
      transferId,
    );
  }

  private createIngestGuard(
    current: () => boolean,
    deps: RelayIngestDependencies,
  ) {
    const controller = new AbortController();
    let adoptedTransferId: string | undefined;
    let abortReason: "consent_required" | "timeout" | "cancelled" | null = null;

    const cancelAdopted = () => {
      if (adoptedTransferId) {
        this.deps.store.cancel(adoptedTransferId, this.now());
      }
    };
    const abortWith = (
      reason: "consent_required" | "timeout" | "cancelled",
    ) => {
      if (abortReason !== null) return;
      abortReason = reason;
      controller.abort(reason);
      cancelAdopted();
    };
    const checkAllowed = (): boolean => {
      if (controller.signal.aborted) return false;
      if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
        abortWith("consent_required");
        return false;
      }
      if (
        !current() ||
        !isGrantCurrent(this.currentGrant(), this.deps.source, this.now())
      ) {
        abortWith("cancelled");
        return false;
      }
      return true;
    };
    const onExternalAbort = () => {
      const reason = deps.signal?.reason;
      abortWith(
        reason === "consent_revoked"
          ? "consent_required"
          : reason === "timeout"
            ? "timeout"
            : "cancelled",
      );
    };
    if (deps.signal?.aborted) onExternalAbort();
    else
      deps.signal?.addEventListener("abort", onExternalAbort, { once: true });

    const deadline = setTimeout(
      () => abortWith("timeout"),
      deps.timeoutMs ?? DIRECT_TRANSFER_INGEST_TIMEOUT_MS,
    );
    return {
      signal: controller.signal,
      checkAllowed,
      cancelAdopted,
      setAdopted: (id: string) => {
        adoptedTransferId = id;
      },
      abortReply: () =>
        this.formatAbortIngestReply(abortReason, adoptedTransferId),
      dispose: () => {
        clearTimeout(deadline);
        deps.signal?.removeEventListener("abort", onExternalAbort);
      },
    };
  }

  private async pullAndAdoptDirectTransfer(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    deps: RelayIngestDependencies,
    guard: ReturnType<ImageTransfers["createIngestGuard"]>,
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
        ...this.toSessionBinding(baseRequest, note.title),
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

  private async performRelayIngest(
    parsed: RelayImageTransferPayload,
    baseRequest: NonNullable<ReturnType<typeof parseImageTransferRequest>>,
    canonical: string,
    current: () => boolean,
    deps: RelayIngestDependencies,
  ): Promise<string> {
    const guard = this.createIngestGuard(current, deps);
    try {
      if (!guard.checkAllowed()) return guard.abortReply();
      const pulled = await this.pullAndAdoptDirectTransfer(
        parsed,
        baseRequest,
        canonical,
        deps,
        guard,
      );
      if (!pulled.ok) return pulled.reply;
      if (!guard.checkAllowed()) {
        guard.cancelAdopted();
        return guard.abortReply();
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
        return guard.abortReply();
      }
      const submitted = submittedStep.value;
      if (!submitted.ok) {
        return failedIngestReply(
          "failed",
          submitted.errorCode,
          submitted.message,
          pulled.transferId,
        );
      }
      deps.onTransferReady?.(submitted.record);
      return formatReadyTransferReply(submitted.record);
    } finally {
      guard.dispose();
    }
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

function toBaseRequest(
  parsed: RelayImageTransferPayload,
): NonNullable<ReturnType<typeof parseImageTransferRequest>> {
  return {
    requestId: parsed.requestId,
    entityId: parsed.entityId,
    intent: parsed.intent,
    ...(parsed.targetImageId !== undefined
      ? { targetImageId: parsed.targetImageId }
      : {}),
    ...(parsed.roleHint !== undefined ? { roleHint: parsed.roleHint } : {}),
    ...(parsed.labelHint !== undefined ? { labelHint: parsed.labelHint } : {}),
  };
}
