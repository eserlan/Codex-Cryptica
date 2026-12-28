import {
  computeImageRevision,
  MAX_ENTITY_IMAGES,
  normalizeEntityImagesForWrite,
  parseAddEntityImage,
  type AddEntityImageErrorCode,
  type AddEntityImageInput,
  type AddEntityImageOutput,
  type EntityImageSource,
} from "schema";
import { isGrantCurrent } from "./answer";
import type {
  StagedTransferPayload,
  TransferSessionStore,
} from "./image-transfers";
import type { NoteSource, ShareGrant } from "./types";

export interface EntityImageSnapshot extends EntityImageSource {
  id: string;
  title: string;
  hidden: boolean;
}

export type EntityImageMutationResult = AddEntityImageOutput;

export type PrepareEntityImageResult =
  | { ok: true; snapshot: EntityImageSnapshot }
  | {
      ok: false;
      outcome: "invalid" | "editing" | "unavailable";
      code?: AddEntityImageErrorCode;
      message: string;
    };

export interface CommitEntityImage {
  /** Loads/verifies entity content and checks editing lock without mutating or consuming transfer. */
  prepareEntity(
    entityId: string,
    current: () => boolean,
  ): Promise<PrepareEntityImageResult>;
  /** Persists the consumed staged payload and updates the entity, rolling back on failure. */
  commitAdd(
    snapshot: EntityImageSnapshot,
    command: AddEntityImageInput,
    staged: StagedTransferPayload,
    current: () => boolean,
  ): Promise<EntityImageMutationResult>;
}

export interface ImageMutationsDependencies {
  store: TransferSessionStore;
  source: Pick<NoteSource, "activeVaultId">;
  grant: ShareGrant;
  getGrant?: () => ShareGrant;
  sessionKey: string;
  commitEntityImage: CommitEntityImage;
  now?: () => number;
}

const MAX_OUTCOME_RECEIPTS = 32;
const RETAINED_OUTCOMES = new Set(["saved", "stored", "no_change", "unknown"]);

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const next = (value as Record<string, unknown>)[key];
      if (next !== undefined) out[key] = canonicalizeJson(next);
    }
    return out;
  }
  return value;
}

export function canonicalAddImagePayload(input: AddEntityImageInput): string {
  return JSON.stringify(canonicalizeJson(input));
}

function projectSafeAddImageResult(
  result: EntityImageMutationResult,
): AddEntityImageOutput {
  if ("message" in result) {
    return {
      outcome: result.outcome,
      ...(result.code ? { code: result.code } : {}),
      message: result.message,
    };
  }
  return {
    outcome: result.outcome,
    entityId: result.entityId,
    imageId: result.imageId,
    imageRevision: result.imageRevision,
    isPrimary: result.isPrimary,
    role: result.role,
    visibility: result.visibility,
    mimeType: result.mimeType,
    width: result.width,
    height: result.height,
    sourceSha256: result.sourceSha256,
    sha256: result.sha256,
  };
}

function failReply(
  outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown",
  message: string,
  code?: AddEntityImageErrorCode,
): AddEntityImageOutput {
  return {
    outcome,
    ...(code ? { code } : {}),
    message,
  };
}

class OutcomeReceipts {
  private byId = new Map<
    string,
    { payload: string; result: Promise<string> }
  >();

  find(requestId: string, canonicalPayload: string): Promise<string> | null {
    const known = this.byId.get(requestId);
    if (!known) return null;
    return known.payload === canonicalPayload
      ? known.result
      : Promise.resolve(
          JSON.stringify(
            failReply(
              "conflict",
              "That requestId was used before with different arguments.",
            ),
          ),
        );
  }

  add(
    requestId: string,
    canonicalPayload: string,
    result: Promise<string>,
  ): Promise<string> {
    if (this.byId.size >= MAX_OUTCOME_RECEIPTS) {
      const oldest = this.byId.keys().next().value;
      if (oldest !== undefined) this.byId.delete(oldest);
    }
    this.byId.set(requestId, { payload: canonicalPayload, result });
    void result.then((answer) => {
      let outcome: string | undefined;
      try {
        outcome = (JSON.parse(answer) as { outcome?: string })?.outcome;
      } catch {
        outcome = undefined;
      }
      if (
        (!outcome || !RETAINED_OUTCOMES.has(outcome)) &&
        this.byId.get(requestId)?.result === result
      ) {
        this.byId.delete(requestId);
      }
    });
    return result;
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Coordinates `add_entity_image` preflight, atomic transfer consumption, and persistence. */
export class ImageMutations {
  private readonly receipts = new OutcomeReceipts();
  private readonly now: () => number;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: ImageMutationsDependencies) {
    this.now = deps.now ?? (() => Date.now());
  }

  private currentGrant(): ShareGrant {
    return this.deps.getGrant ? this.deps.getGrant() : this.deps.grant;
  }

  private hasActiveShare(current: () => boolean, at = this.now()): boolean {
    return (
      current() && isGrantCurrent(this.currentGrant(), this.deps.source, at)
    );
  }

  async apply(rawPayload: string, current: () => boolean): Promise<string> {
    if (!this.hasActiveShare(current)) {
      return JSON.stringify(
        failReply(
          "unavailable",
          "Nothing was changed. The vault share is not active.",
        ),
      );
    }
    const parsed = parseAddEntityImage(parseJson(rawPayload));
    if (!parsed) {
      return JSON.stringify(
        failReply(
          "invalid",
          "Nothing was changed. The image attachment request is not valid.",
        ),
      );
    }
    const canonical = canonicalAddImagePayload(parsed);
    const known = this.receipts.find(parsed.requestId, canonical);
    if (known) return known;

    const queued = this.tail
      .then(
        () => this.execute(parsed, current),
        () => this.execute(parsed, current),
      )
      .then(
        (result) => JSON.stringify(projectSafeAddImageResult(result)),
        () =>
          JSON.stringify(
            failReply(
              "unknown",
              "The image attachment may have been saved. Read list_entity_images before retrying.",
            ),
          ),
      );
    this.tail = queued;
    return this.receipts.add(parsed.requestId, canonical, queued);
  }

  private checkTransferScope(
    record: NonNullable<ReturnType<TransferSessionStore["get"]>>,
    command: AddEntityImageInput,
  ): AddEntityImageOutput | null {
    if (
      record.sessionKey !== this.deps.sessionKey ||
      record.vaultId !== this.currentGrant().vaultId
    ) {
      return failReply(
        "unavailable",
        "Nothing was changed. This transfer belongs to a different session or vault.",
        "scope_mismatch",
      );
    }
    if (record.entityId !== command.entityId) {
      return failReply(
        "invalid",
        "Nothing was changed. This transfer was staged for a different entity.",
        "scope_mismatch",
      );
    }
    if (record.intent !== "add") {
      return failReply(
        "invalid",
        "Nothing was changed. This transfer was requested for replacement, not adding a new image.",
        "intent_mismatch",
      );
    }
    return null;
  }

  private checkTransferPeek(
    command: AddEntityImageInput,
    now: number,
  ): AddEntityImageOutput | null {
    const record = this.deps.store.get(command.transferId, now);
    if (!record) {
      return failReply(
        "invalid",
        "Nothing was changed. This image transfer was not found.",
        "transfer_not_found",
      );
    }
    if (record.state === "expired") {
      return failReply(
        "unavailable",
        "Nothing was changed. This image transfer has expired; request a new transfer.",
        "transfer_expired",
      );
    }
    const scopeError = this.checkTransferScope(record, command);
    if (scopeError) return scopeError;
    if (record.state !== "ready" || !record.hasStagedBytes || !record.asset) {
      return failReply(
        record.state === "consumed" ? "conflict" : "unavailable",
        `Nothing was changed. This image transfer is ${record.state} and not ready to attach.`,
        "transfer_not_ready",
      );
    }
    return null;
  }

  private async checkRevisionAndCapacity(
    snapshot: EntityImageSnapshot,
    expectedImageRevision: string,
  ): Promise<AddEntityImageOutput | null> {
    const currentRevision = await computeImageRevision(snapshot);
    if (currentRevision !== expectedImageRevision.toLowerCase()) {
      return failReply(
        "conflict",
        "Nothing was changed. Entity images changed since last read; call list_entity_images again and retry with the new imageRevision.",
      );
    }
    try {
      const normalized = normalizeEntityImagesForWrite(snapshot, this.now());
      if (normalized.length < MAX_ENTITY_IMAGES) return null;
    } catch {
      // Fall through to capacity_exceeded.
    }
    return failReply(
      "conflict",
      `Nothing was changed. Entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
      "capacity_exceeded",
    );
  }

  private mapConsumeFailure(
    reason: "not_found" | "scope_mismatch" | "not_ready" | "expired",
    state?: string,
  ): AddEntityImageOutput {
    if (reason === "expired") {
      return failReply(
        "unavailable",
        "Nothing was changed. This image transfer has expired.",
        "transfer_expired",
      );
    }
    if (reason === "scope_mismatch") {
      return failReply(
        "unavailable",
        "Nothing was changed. Transfer scope no longer matches.",
        "scope_mismatch",
      );
    }
    if (reason === "not_found") {
      return failReply(
        "invalid",
        "Nothing was changed. This image transfer was not found.",
        "transfer_not_found",
      );
    }
    return failReply(
      state === "consumed" ? "conflict" : "unavailable",
      `Nothing was changed. This image transfer is ${state ?? "not ready"}.`,
      "transfer_not_ready",
    );
  }

  private consumeSynchronously(
    command: AddEntityImageInput,
    current: () => boolean,
  ):
    | { ok: true; payload: StagedTransferPayload }
    | { ok: false; reply: AddEntityImageOutput } {
    // Synchronous final re-check + single-use consume with zero awaits between them.
    const consumeNow = this.now();
    if (!this.hasActiveShare(current, consumeNow)) {
      return {
        ok: false,
        reply: failReply(
          "unavailable",
          "Nothing was changed. The vault share is not active.",
        ),
      };
    }
    const postPrepPeekError = this.checkTransferPeek(command, consumeNow);
    if (postPrepPeekError) return { ok: false, reply: postPrepPeekError };

    const consumed = this.deps.store.consume(
      command.transferId,
      {
        sessionKey: this.deps.sessionKey,
        vaultId: this.currentGrant().vaultId,
        entityId: command.entityId,
      },
      consumeNow,
    );
    if (!consumed.ok) {
      return {
        ok: false,
        reply: this.mapConsumeFailure(consumed.reason, consumed.state),
      };
    }
    return { ok: true, payload: consumed.payload };
  }

  private async execute(
    command: AddEntityImageInput,
    current: () => boolean,
  ): Promise<EntityImageMutationResult> {
    const grantScopeActive = () => this.hasActiveShare(current);
    if (!grantScopeActive()) {
      return failReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const peekError = this.checkTransferPeek(command, this.now());
    if (peekError) return peekError;

    const prepared = await this.deps.commitEntityImage.prepareEntity(
      command.entityId,
      grantScopeActive,
    );
    if (!prepared.ok) {
      return failReply(prepared.outcome, prepared.message, prepared.code);
    }

    const guardError = await this.checkRevisionAndCapacity(
      prepared.snapshot,
      command.expectedImageRevision,
    );
    if (guardError) return guardError;

    const consumed = this.consumeSynchronously(command, current);
    if (!consumed.ok) return consumed.reply;

    try {
      return await this.deps.commitEntityImage.commitAdd(
        prepared.snapshot,
        command,
        consumed.payload,
        grantScopeActive,
      );
    } catch {
      return failReply(
        "unavailable",
        "Could not persist the image attachment. Stage a new image transfer and try again.",
        "persistence_failed",
      );
    }
  }
}
