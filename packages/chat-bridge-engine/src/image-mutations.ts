import {
  computeImageRevision,
  computeScopedImageRevision,
  MAX_ENTITY_IMAGES,
  normalizeEntityImagesForWrite,
  parseAddEntityImage,
  parseDetachEntityImage,
  parseSetEntityMapImage,
  parseUpdateEntityImage,
  resolveEntityImages,
  SCOPED_REVISION_PREFIX,
  type AddEntityImageErrorCode,
  type AddEntityImageInput,
  type AddEntityImageOutput,
  type DetachEntityImageInput,
  type DetachEntityImageOutput,
  type EntityImageMutationErrorCode,
  type EntityImageSource,
  type RequestEnvelope,
  type SetEntityMapImageInput,
  type SetMapImageErrorCode,
  type UpdateEntityImageInput,
  type UpdateEntityImageOutput,
} from "schema";
import { isGrantCurrent } from "./answer";
import { attachVaultIdToReply, type ReceiptScope } from "./edits";
import type {
  StagedTransferPayload,
  TransferSessionStore,
} from "./image-transfers";
import { mapRevision, type SharedMap } from "./map-reads";
import { makeScopedReceiptKey, resolveRequestScope } from "./scope";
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
      code?: EntityImageMutationErrorCode;
      message: string;
    };

export type UpdateEntityImage = (
  snapshot: EntityImageSnapshot,
  command: UpdateEntityImageInput,
  staged: StagedTransferPayload | undefined,
  current: () => boolean,
) => Promise<UpdateEntityImageOutput>;

export type DetachEntityImage = (
  snapshot: EntityImageSnapshot,
  command: DetachEntityImageInput,
  current: () => boolean,
) => Promise<DetachEntityImageOutput>;

export type CommitMapImageResult =
  | { ok: true; map: SharedMap; replaced: boolean }
  | {
      ok: false;
      outcome: "invalid" | "conflict" | "unavailable";
      code?: SetMapImageErrorCode;
      message: string;
    };

/** Sets the picture of an entry's map. `isExpected` checks its revision. */
export type CommitMapImage = (
  edit: SetEntityMapImageInput,
  current: () => boolean,
  isExpected: (map: SharedMap) => Promise<boolean>,
) => Promise<CommitMapImageResult>;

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
  /** Updates attachment metadata or replaces bytes atomically, rolling back new files on failure. */
  commitUpdate?: UpdateEntityImage;
  /** Soft-unlinks an attachment without deleting OPFS bytes. */
  commitDetach?: DetachEntityImage;
  /** Makes an attached image the picture of the entry's map. */
  commitMapImage?: CommitMapImage;
}

export interface ImageMutationsDependencies {
  store: TransferSessionStore;
  source: Pick<NoteSource, "activeVaultId">;
  grant: ShareGrant;
  getGrant?: () => ShareGrant;
  sessionKey: string;
  commitEntityImage: CommitEntityImage;
  now?: () => number;
  isMultiVault?: boolean;
}

const MAX_OUTCOME_RECEIPTS = 32;
const RETAINED_OUTCOMES = new Set(["saved", "stored", "no_change", "unknown"]);
const SUCCESS_OUTCOMES = new Set(["saved", "stored", "no_change"]);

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

function canonicalOperationPayload(tool: string, input: unknown): string {
  return JSON.stringify([tool, canonicalizeJson(input)]);
}

function projectFailure<
  T extends {
    outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown";
    code?: EntityImageMutationErrorCode;
    message: string;
  },
>(result: T): T {
  return {
    outcome: result.outcome,
    ...(result.code ? { code: result.code } : {}),
    message: result.message,
  } as T;
}

function projectSafeAddImageResult(
  result: EntityImageMutationResult,
): AddEntityImageOutput {
  if (!SUCCESS_OUTCOMES.has(result.outcome)) {
    return projectFailure(
      result as Extract<AddEntityImageOutput, { message: string }>,
    );
  }
  const ok = result as Extract<AddEntityImageOutput, { entityId: string }>;
  return {
    outcome: ok.outcome,
    entityId: ok.entityId,
    imageId: ok.imageId,
    imageRevision: ok.imageRevision,
    isPrimary: ok.isPrimary,
    role: ok.role,
    visibility: ok.visibility,
    mimeType: ok.mimeType,
    width: ok.width,
    height: ok.height,
    sourceSha256: ok.sourceSha256,
    sha256: ok.sha256,
  };
}

function projectSafeUpdateImageResult(
  result: UpdateEntityImageOutput,
): UpdateEntityImageOutput {
  if (!SUCCESS_OUTCOMES.has(result.outcome)) {
    return projectFailure(
      result as Extract<UpdateEntityImageOutput, { message: string }>,
    );
  }
  const ok = result as Extract<UpdateEntityImageOutput, { entityId: string }>;
  return {
    outcome: ok.outcome,
    entityId: ok.entityId,
    imageId: ok.imageId,
    imageRevision: ok.imageRevision,
    replacedBytes: ok.replacedBytes,
    ...(ok.provenanceReset !== undefined
      ? { provenanceReset: ok.provenanceReset }
      : {}),
    isPrimary: ok.isPrimary,
    role: ok.role,
    visibility: ok.visibility,
    ...(ok.mimeType !== undefined ? { mimeType: ok.mimeType } : {}),
    ...(ok.width !== undefined ? { width: ok.width } : {}),
    ...(ok.height !== undefined ? { height: ok.height } : {}),
    ...(ok.sourceSha256 !== undefined ? { sourceSha256: ok.sourceSha256 } : {}),
    ...(ok.sha256 !== undefined ? { sha256: ok.sha256 } : {}),
    ...(ok.message !== undefined ? { message: ok.message } : {}),
  };
}

function projectSafeDetachImageResult(
  result: DetachEntityImageOutput,
): DetachEntityImageOutput {
  if (!SUCCESS_OUTCOMES.has(result.outcome)) {
    return projectFailure(
      result as Extract<DetachEntityImageOutput, { message: string }>,
    );
  }
  const ok = result as Extract<DetachEntityImageOutput, { entityId: string }>;
  return {
    outcome: ok.outcome,
    entityId: ok.entityId,
    detachedImageId: ok.detachedImageId,
    clearedPrimary: ok.clearedPrimary,
    imageRevision: ok.imageRevision,
    remainingCount: ok.remainingCount,
  };
}

function failReply<
  TCode extends EntityImageMutationErrorCode = EntityImageMutationErrorCode,
>(
  outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown",
  message: string,
  code?: TCode,
): {
  outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown";
  code?: TCode;
  message: string;
} {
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

  find(
    requestId: string,
    canonicalPayload: string,
    scope?: ReceiptScope,
  ): Promise<string> | null {
    const key = makeScopedReceiptKey(requestId, scope);
    const known = this.byId.get(key);
    if (!known) return null;
    return known.payload === canonicalPayload
      ? known.result
      : Promise.resolve(
          JSON.stringify({
            ...failReply(
              "conflict",
              "That requestId was used before with different arguments.",
            ),
            ...(scope?.scoped && scope.vaultId
              ? { vaultId: scope.vaultId }
              : {}),
          }),
        );
  }

  add(
    requestId: string,
    canonicalPayload: string,
    result: Promise<string>,
    scope?: ReceiptScope,
  ): Promise<string> {
    const key = makeScopedReceiptKey(requestId, scope);
    if (this.byId.size >= MAX_OUTCOME_RECEIPTS) {
      const oldest = this.byId.keys().next().value;
      if (oldest !== undefined) this.byId.delete(oldest);
    }
    this.byId.set(key, { payload: canonicalPayload, result });
    void result.then((answer) => {
      let outcome: string | undefined;
      try {
        outcome = (JSON.parse(answer) as { outcome?: string })?.outcome;
      } catch {
        outcome = undefined;
      }
      if (
        (!outcome || !RETAINED_OUTCOMES.has(outcome)) &&
        this.byId.get(key)?.result === result
      ) {
        this.byId.delete(key);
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

interface ExpectedTransferTarget {
  transferId: string;
  entityId: string;
  intent: "add" | "replace";
  targetImageId?: string;
}

/** Coordinates `add_entity_image`, `update_entity_image`, and `detach_entity_image` preflight, atomic transfer consumption, and persistence. */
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

  private hasActiveShare(
    current: () => boolean,
    at = this.now(),
    envelope?: RequestEnvelope,
  ): boolean {
    return (
      current() &&
      isGrantCurrent(this.currentGrant(), this.deps.source, at, envelope)
    );
  }

  private scopeFor(envelope?: RequestEnvelope): {
    isScoped: boolean;
    vaultId: string;
    grantId?: string;
    clientId?: string;
    receiptScope?: ReceiptScope;
  } {
    const grant = this.currentGrant();
    const isScoped = Boolean(
      this.deps.isMultiVault || envelope?.contractVersion === 2,
    );
    const vaultId = envelope?.vaultId ?? grant.vaultId;
    const grantId = envelope?.grantId ?? grant.grantId;
    const clientId = envelope?.clientId ?? grant.clientId;
    return {
      isScoped,
      vaultId,
      grantId,
      clientId,
      receiptScope: isScoped ? { vaultId, grantId, scoped: true } : undefined,
    };
  }

  private validateEnvelopeOrExpected(
    expectedVaultId: string | undefined,
    envelope?: RequestEnvelope,
  ): string | null {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    if (!envelope && !isScoped && expectedVaultId === undefined) return null;
    const resolved = resolveRequestScope({
      envelope,
      grant: this.currentGrant(),
      expectedVaultId,
      requireWrite: true,
      requireExpectedVaultId: isScoped,
      now: this.now(),
    });
    if (resolved.ok) return null;
    const outcome =
      resolved.errorCode === "expected_vault_required" ||
      resolved.errorCode === "vault_mismatch"
        ? "invalid"
        : "unavailable";
    return JSON.stringify({
      outcome,
      errorCode: resolved.errorCode,
      ...(isScoped ? { vaultId } : {}),
      message: resolved.message,
    });
  }

  private runQueued<T>(
    requestId: string,
    canonical: string,
    execute: () => Promise<T>,
    project: (result: T) => unknown,
    envelope?: RequestEnvelope,
    readBackWith = "list_entity_images",
  ): Promise<string> {
    const { isScoped, vaultId, receiptScope } = this.scopeFor(envelope);
    const responseVaultId = isScoped ? vaultId : undefined;
    const known = this.receipts.find(requestId, canonical, receiptScope);
    if (known) return known;

    const queued = this.tail.then(execute, execute).then(
      (result) =>
        attachVaultIdToReply(JSON.stringify(project(result)), responseVaultId),
      () =>
        attachVaultIdToReply(
          JSON.stringify(
            failReply(
              "unknown",
              `The image change may have been saved. Read ${readBackWith} before retrying.`,
            ),
          ),
          responseVaultId,
        ),
    );
    this.tail = queued;
    return this.receipts.add(requestId, canonical, queued, receiptScope);
  }

  dispatch(
    name: string,
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> | undefined {
    if (name === "add_entity_image")
      return this.apply(rawPayload, current, envelope);
    if (name === "update_entity_image")
      return this.update(rawPayload, current, envelope);
    if (name === "detach_entity_image")
      return this.detach(rawPayload, current, envelope);
    if (name === "set_entity_map_image")
      return this.setMapImage(rawPayload, current, envelope);
    return undefined;
  }

  private async setMapImage(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    const refuse = (outcome: "invalid" | "unavailable", message: string) =>
      attachVaultIdToReply(
        JSON.stringify(failReply(outcome, `Nothing was changed. ${message}`)),
        isScoped ? vaultId : undefined,
      );
    const isActive = () => this.hasActiveShare(current, this.now(), envelope);
    if (!isActive()) {
      return refuse("unavailable", "The vault share is not active.");
    }
    const parsed = parseSetEntityMapImage(parseJson(rawPayload));
    if (!parsed)
      return refuse("invalid", "The map image request is not valid.");
    const scopeError = this.validateEnvelopeOrExpected(
      parsed.expectedVaultId,
      envelope,
    );
    if (scopeError) return scopeError;
    const commit = this.deps.commitEntityImage.commitMapImage;
    if (!commit) {
      return refuse("unavailable", "Maps cannot be changed on this device.");
    }
    const revisionOf = (map: SharedMap) =>
      mapRevision(map, isScoped ? vaultId : undefined);
    return this.runQueued(
      parsed.requestId,
      canonicalOperationPayload("set_entity_map_image", parsed),
      async () => {
        const result = await commit(
          parsed,
          isActive,
          async (map) => (await revisionOf(map)) === parsed.expectedRevision,
        );
        if (!result.ok) {
          const { outcome, code, message } = result;
          return { outcome, ...(code ? { code } : {}), message };
        }
        const { map, replaced } = result;
        return {
          outcome: "saved",
          entityId: parsed.entityId,
          mapId: map.id,
          replaced,
          hiddenFromPlayers: map.hiddenFromPlayers,
          revision: await revisionOf(map),
        };
      },
      (reply) => reply,
      envelope,
      "list_entity_maps",
    );
  }

  async apply(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    const wrap = (raw: string) =>
      attachVaultIdToReply(raw, isScoped ? vaultId : undefined);
    if (!this.hasActiveShare(current, this.now(), envelope)) {
      return wrap(
        JSON.stringify(
          failReply(
            "unavailable",
            "Nothing was changed. The vault share is not active.",
          ),
        ),
      );
    }
    const parsed = parseAddEntityImage(parseJson(rawPayload));
    if (!parsed) {
      return wrap(
        JSON.stringify(
          failReply(
            "invalid",
            "Nothing was changed. The image attachment request is not valid.",
          ),
        ),
      );
    }
    const scopeError = this.validateEnvelopeOrExpected(
      parsed.expectedVaultId,
      envelope,
    );
    if (scopeError) return scopeError;
    return this.runQueued(
      parsed.requestId,
      canonicalOperationPayload("add_entity_image", parsed),
      () => this.executeAdd(parsed, current, envelope),
      projectSafeAddImageResult,
      envelope,
    );
  }

  async update(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    const wrap = (raw: string) =>
      attachVaultIdToReply(raw, isScoped ? vaultId : undefined);
    if (!this.hasActiveShare(current, this.now(), envelope)) {
      return wrap(
        JSON.stringify(
          failReply(
            "unavailable",
            "Nothing was changed. The vault share is not active.",
          ),
        ),
      );
    }
    const parsed = parseUpdateEntityImage(parseJson(rawPayload));
    if (!parsed) {
      return wrap(
        JSON.stringify(
          failReply(
            "invalid",
            "Nothing was changed. The image update request is not valid.",
          ),
        ),
      );
    }
    const scopeError = this.validateEnvelopeOrExpected(
      parsed.expectedVaultId,
      envelope,
    );
    if (scopeError) return scopeError;
    return this.runQueued(
      parsed.requestId,
      canonicalOperationPayload("update_entity_image", parsed),
      () => this.executeUpdate(parsed, current, envelope),
      projectSafeUpdateImageResult,
      envelope,
    );
  }

  async detach(
    rawPayload: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string> {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    const wrap = (raw: string) =>
      attachVaultIdToReply(raw, isScoped ? vaultId : undefined);
    if (!this.hasActiveShare(current, this.now(), envelope)) {
      return wrap(
        JSON.stringify(
          failReply(
            "unavailable",
            "Nothing was changed. The vault share is not active.",
          ),
        ),
      );
    }
    const parsed = parseDetachEntityImage(parseJson(rawPayload));
    if (!parsed) {
      return wrap(
        JSON.stringify(
          failReply(
            "invalid",
            "Nothing was changed. The image detach request is not valid.",
          ),
        ),
      );
    }
    const scopeError = this.validateEnvelopeOrExpected(
      parsed.expectedVaultId,
      envelope,
    );
    if (scopeError) return scopeError;
    return this.runQueued(
      parsed.requestId,
      canonicalOperationPayload("detach_entity_image", parsed),
      () => this.executeDetach(parsed, current, envelope),
      projectSafeDetachImageResult,
      envelope,
    );
  }

  private checkTransferScope(
    record: NonNullable<ReturnType<TransferSessionStore["get"]>>,
    expected: ExpectedTransferTarget,
    envelope?: RequestEnvelope,
  ): Extract<UpdateEntityImageOutput, { message: string }> | null {
    const { vaultId, grantId, clientId } = this.scopeFor(envelope);
    const grantMismatch =
      (record.grantId !== undefined || grantId !== undefined) &&
      record.grantId !== grantId;
    const clientMismatch =
      record.clientId !== undefined &&
      clientId !== undefined &&
      record.clientId !== clientId;
    if (
      record.sessionKey !== this.deps.sessionKey ||
      record.vaultId !== vaultId ||
      grantMismatch ||
      clientMismatch
    ) {
      return failReply(
        "unavailable",
        "Nothing was changed. This transfer belongs to a different session, grant, or vault.",
        "scope_mismatch",
      );
    }
    if (record.entityId !== expected.entityId) {
      return failReply(
        "invalid",
        "Nothing was changed. This transfer was staged for a different entity.",
        "scope_mismatch",
      );
    }
    if (record.intent !== expected.intent) {
      return failReply(
        "invalid",
        expected.intent === "add"
          ? "Nothing was changed. This transfer was requested for replacement, not adding a new image."
          : "Nothing was changed. This transfer was requested for adding a new image, not replacement.",
        "intent_mismatch",
      );
    }
    if (
      expected.intent === "replace" &&
      record.targetImageId !== expected.targetImageId
    ) {
      return failReply(
        "invalid",
        "Nothing was changed. This transfer was requested for a different target image.",
        "intent_mismatch",
      );
    }
    return null;
  }

  private checkTransferPeek(
    expected: ExpectedTransferTarget,
    now: number,
    envelope?: RequestEnvelope,
  ): Extract<UpdateEntityImageOutput, { message: string }> | null {
    const record = this.deps.store.get(expected.transferId, now);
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
    const scopeError = this.checkTransferScope(record, expected, envelope);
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

  private async checkRevisionMatches(
    snapshot: EntityImageSnapshot,
    expectedImageRevision: string,
    envelope?: RequestEnvelope,
  ): Promise<Extract<UpdateEntityImageOutput, { message: string }> | null> {
    const { isScoped, vaultId } = this.scopeFor(envelope);
    const useScoped =
      isScoped || expectedImageRevision.startsWith(SCOPED_REVISION_PREFIX);
    const currentRevision = useScoped
      ? await computeScopedImageRevision(vaultId, snapshot)
      : await computeImageRevision(snapshot);
    if (currentRevision !== expectedImageRevision.toLowerCase()) {
      return failReply(
        "conflict",
        "Nothing was changed. Entity images changed since last read; call list_entity_images again and retry with the new imageRevision.",
      );
    }
    return null;
  }

  private async checkRevisionAndCapacity(
    snapshot: EntityImageSnapshot,
    expectedImageRevision: string,
    envelope?: RequestEnvelope,
  ): Promise<AddEntityImageOutput | null> {
    const revError = await this.checkRevisionMatches(
      snapshot,
      expectedImageRevision,
      envelope,
    );
    if (revError) return revError as AddEntityImageOutput;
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

  private async checkTargetImageRevision(
    snapshot: EntityImageSnapshot,
    expectedImageRevision: string,
    imageId: string,
    allowLegacyVirtualAtMax: boolean,
    envelope?: RequestEnvelope,
  ): Promise<Extract<UpdateEntityImageOutput, { message: string }> | null> {
    const revError = await this.checkRevisionMatches(
      snapshot,
      expectedImageRevision,
      envelope,
    );
    if (revError) return revError;
    const resolved = resolveEntityImages(snapshot);
    const target = resolved.find((item) => item.id === imageId);
    if (!target) {
      return failReply(
        "invalid",
        "Nothing was changed. No image attachment with that ID exists on this entry.",
        "image_not_found",
      );
    }
    if (!(allowLegacyVirtualAtMax && target.isLegacyVirtual)) {
      try {
        normalizeEntityImagesForWrite(snapshot, this.now());
      } catch {
        return failReply(
          "conflict",
          `Nothing was changed. Entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
          "capacity_exceeded",
        );
      }
    }
    return null;
  }

  private mapConsumeFailure(
    reason: "not_found" | "scope_mismatch" | "not_ready" | "expired",
    state?: string,
  ): Extract<UpdateEntityImageOutput, { message: string }> {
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
    expected: ExpectedTransferTarget,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ):
    | { ok: true; payload: StagedTransferPayload }
    | {
        ok: false;
        reply: Extract<UpdateEntityImageOutput, { message: string }>;
      } {
    // Synchronous final re-check + single-use consume with zero awaits between them.
    const consumeNow = this.now();
    if (!this.hasActiveShare(current, consumeNow, envelope)) {
      return {
        ok: false,
        reply: failReply(
          "unavailable",
          "Nothing was changed. The vault share is not active.",
        ),
      };
    }
    const postPrepPeekError = this.checkTransferPeek(
      expected,
      consumeNow,
      envelope,
    );
    if (postPrepPeekError) return { ok: false, reply: postPrepPeekError };

    const { vaultId, grantId, clientId } = this.scopeFor(envelope);
    const consumed = this.deps.store.consume(
      expected.transferId,
      {
        sessionKey: this.deps.sessionKey,
        vaultId,
        entityId: expected.entityId,
        ...(grantId !== undefined ? { grantId } : {}),
        ...(clientId !== undefined ? { clientId } : {}),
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

  private async executeAdd(
    command: AddEntityImageInput,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<EntityImageMutationResult> {
    const grantScopeActive = () =>
      this.hasActiveShare(current, this.now(), envelope);
    if (!grantScopeActive()) {
      return failReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const expected: ExpectedTransferTarget = {
      transferId: command.transferId,
      entityId: command.entityId,
      intent: "add",
    };
    const peekError = this.checkTransferPeek(expected, this.now(), envelope);
    if (peekError) return peekError as AddEntityImageOutput;

    const prepared = await this.deps.commitEntityImage.prepareEntity(
      command.entityId,
      grantScopeActive,
    );
    if (!prepared.ok) {
      return failReply(
        prepared.outcome,
        prepared.message,
        prepared.code as AddEntityImageErrorCode | undefined,
      );
    }

    const guardError = await this.checkRevisionAndCapacity(
      prepared.snapshot,
      command.expectedImageRevision,
      envelope,
    );
    if (guardError) return guardError;

    const consumed = this.consumeSynchronously(expected, current, envelope);
    if (!consumed.ok) return consumed.reply as AddEntityImageOutput;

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

  private async prepareTargetForMutation(
    command: {
      entityId: string;
      imageId: string;
      expectedImageRevision: string;
    },
    allowLegacyVirtualAtMax: boolean,
    grantScopeActive: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<
    | { ok: true; snapshot: EntityImageSnapshot }
    | {
        ok: false;
        reply: Extract<UpdateEntityImageOutput, { message: string }>;
      }
  > {
    const prepared = await this.deps.commitEntityImage.prepareEntity(
      command.entityId,
      grantScopeActive,
    );
    if (!prepared.ok) {
      return {
        ok: false,
        reply: failReply(prepared.outcome, prepared.message, prepared.code),
      };
    }
    const guardError = await this.checkTargetImageRevision(
      prepared.snapshot,
      command.expectedImageRevision,
      command.imageId,
      allowLegacyVirtualAtMax,
      envelope,
    );
    if (guardError) return { ok: false, reply: guardError };
    return { ok: true, snapshot: prepared.snapshot };
  }

  private resolveUpdateTransfer(
    command: UpdateEntityImageInput,
    envelope?: RequestEnvelope,
  ):
    | { ok: true; expected: ExpectedTransferTarget | null }
    | { ok: false; reply: UpdateEntityImageOutput } {
    if (command.transferId === undefined) return { ok: true, expected: null };
    const expected: ExpectedTransferTarget = {
      transferId: command.transferId,
      entityId: command.entityId,
      intent: "replace",
      targetImageId: command.imageId,
    };
    const peekError = this.checkTransferPeek(expected, this.now(), envelope);
    return peekError ? { ok: false, reply: peekError } : { ok: true, expected };
  }

  private async executeUpdate(
    command: UpdateEntityImageInput,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<UpdateEntityImageOutput> {
    const grantScopeActive = () =>
      this.hasActiveShare(current, this.now(), envelope);
    if (!grantScopeActive()) {
      return failReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const commitUpdate = this.deps.commitEntityImage.commitUpdate;
    if (!commitUpdate) {
      return failReply(
        "unavailable",
        "Nothing was changed. Image updates are not supported in this context.",
        "persistence_failed",
      );
    }

    const xfer = this.resolveUpdateTransfer(command, envelope);
    if (!xfer.ok) return xfer.reply;

    const prepared = await this.prepareTargetForMutation(
      command,
      false,
      grantScopeActive,
      envelope,
    );
    if (!prepared.ok) return prepared.reply;

    let staged: StagedTransferPayload | undefined;
    if (xfer.expected) {
      const consumed = this.consumeSynchronously(
        xfer.expected,
        current,
        envelope,
      );
      if (!consumed.ok) return consumed.reply;
      staged = consumed.payload;
    }

    try {
      return await commitUpdate(
        prepared.snapshot,
        command,
        staged,
        grantScopeActive,
      );
    } catch {
      return failReply(
        "unavailable",
        staged
          ? "Could not persist the image replacement. Stage a new image transfer and try again."
          : "Could not persist the image metadata update.",
        "persistence_failed",
      );
    }
  }

  private async executeDetach(
    command: DetachEntityImageInput,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<DetachEntityImageOutput> {
    const grantScopeActive = () =>
      this.hasActiveShare(current, this.now(), envelope);
    if (!grantScopeActive()) {
      return failReply(
        "unavailable",
        "Nothing was changed. The vault share is not active.",
      );
    }
    const commitDetach = this.deps.commitEntityImage.commitDetach;
    if (!commitDetach) {
      return failReply(
        "unavailable",
        "Nothing was changed. Image detach is not supported in this context.",
        "persistence_failed",
      );
    }

    const prepared = await this.prepareTargetForMutation(
      command,
      true,
      grantScopeActive,
      envelope,
    );
    if (!prepared.ok) return prepared.reply;

    try {
      return await commitDetach(prepared.snapshot, command, grantScopeActive);
    } catch {
      return failReply(
        "unavailable",
        "Could not detach the image attachment.",
        "persistence_failed",
      );
    }
  }
}
