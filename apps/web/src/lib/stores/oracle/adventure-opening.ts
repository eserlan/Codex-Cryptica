import { AdventureGroundingError } from "#lib/services/adventure/adventure-grounding-service.js";
import {
  createEventClockFromSpec,
  entrySceneId,
  startSceneCandidates,
  parseAdventureSession,
  readScenarioExtension,
  type AdventureSession,
  type AdventureSourcePackageRef,
  type PlayerCharacter,
  type ScenarioState,
  type WorldEntryContext,
  type applyCompletedTurn,
  type applyRollRequest,
} from "@codex/adventure-engine";
import type { AdventureStartFailure } from "#lib/services/adventure/adventure-start-failure.js";
import {
  hasCommittedOpening,
  initialSession,
  proposedSession,
  validateRollExpression,
} from "./adventure-session";
import {
  AdventureTurnRejectedError,
  generateAcceptedTurn,
  turnErrorCopy,
} from "./adventure-turn-retry";

import {
  generationDescriptorFor,
  sceneBoundaryResetReason,
  type AdventureRuntime,
} from "./adventure-runtime";

function storageFailure(cause: unknown): AdventureStartFailure | null {
  const name =
    cause !== null && typeof cause === "object" && "name" in cause
      ? String((cause as { name: unknown }).name)
      : "";
  if (name === "QuotaExceededError") return "storage-full";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "storage-permission";
  return null;
}

function createAbortError(): Error {
  const err = new Error("Adventure start cancelled.");
  err.name = "AbortError";
  return err;
}

/** Tags an opening failure with the stage it happened in. */
class OpeningStageError extends Error {
  constructor(
    readonly failure: AdventureStartFailure,
    readonly original: unknown,
  ) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "OpeningStageError";
  }
}

function classifyOpeningFailure(cause: unknown): AdventureStartFailure {
  if (cause instanceof OpeningStageError) return cause.failure;
  const message = cause instanceof Error ? cause.message : String(cause);
  if (message === "offline") return "offline";
  if (message === "control-lost") return "control-lost";
  return storageFailure(cause) ?? "opening-failed";
}

function hasSourcePackageValidationIssue(cause: unknown): boolean {
  if (!cause || typeof cause !== "object" || !("issues" in cause)) return false;
  const issues = (cause as { issues?: unknown }).issues;
  return (
    Array.isArray(issues) &&
    issues.some(
      (issue) =>
        issue &&
        typeof issue === "object" &&
        Array.isArray((issue as { path?: unknown }).path) &&
        (issue as { path: unknown[] }).path[0] === "sourcePackage",
    )
  );
}

export class AdventureOpening {
  private readonly state;
  /** Aborted by `cancelStart()`, for the start currently in flight. */
  private startController: AbortController | null = null;
  constructor(private readonly runtime: AdventureRuntime) {
    this.state = runtime.state;
  }

  async start(input: {
    vaultId: string;
    title: string;
    premise: string;
    playerCharacter: PlayerCharacter;
    sourceRecords?: AdventureSession["sourceRecords"];
    sourcePackage?: AdventureSourcePackageRef;
    startSceneId?: string;
    scenarioSeed?: ScenarioState;
    worldEntry?: WorldEntryContext;
    signal?: AbortSignal;
  }): Promise<AdventureSession> {
    if (!input.premise.trim() || !input.title.trim()) {
      throw new Error("premise-and-title-required");
    }
    // Validate with the reader's schema before archiving anything or writing,
    // so an invalid seed can never be saved and then fail to load.
    if (this.state.starting) throw new Error("start-in-progress");
    const { startSceneId, signal: externalSignal, ...sessionInput } = input;
    const validated = this.validatedNewSession(sessionInput);
    this.state.starting = true;
    const cancelled = new AbortController();
    this.startController = cancelled;
    const forwardAbort = () => cancelled.abort();
    externalSignal?.addEventListener("abort", forwardAbort, { once: true });
    if (externalSignal?.aborted) forwardAbort();
    const isPlayerCancel = () =>
      cancelled.signal.aborted && !externalSignal?.aborted;
    try {
      return await this.runStart(
        validated,
        startSceneId,
        cancelled.signal,
        isPlayerCancel,
      );
    } catch (cause) {
      if (isPlayerCancel() && !this.state.session)
        this.state.errorCause = "cancelled";
      throw cause;
    } finally {
      externalSignal?.removeEventListener("abort", forwardAbort);
      if (this.startController === cancelled) this.startController = null;
      this.state.starting = false;
    }
  }

  private async runStart(
    validated: AdventureSession,
    startSceneId: string | undefined,
    signal: AbortSignal,
    isPlayerCancel: () => boolean,
  ): Promise<AdventureSession> {
    if (signal.aborted) throw createAbortError();
    try {
      this.runtime.deps.warmArtworkCatalogue();
    } catch {
      // Artwork warming is optional and non-blocking.
    }
    const created = await this.withStartScene(validated, startSceneId);
    if (signal.aborted) throw createAbortError();
    this.runtime.activeRestoreRequest += 1;
    this.state.composerMode = "play";
    this.state.oocDraft = "";
    this.state.oocGenerating = false;
    this.state.oocErrorMessage = null;
    this.state.phase = "starting";
    this.state.errorMessage = null;
    this.state.errorCause = null;
    const saved = await this.persistNewAdventure(created);
    if (signal.aborted) return this.discardAbortedStart(saved);
    await this.takeControlOfNewAdventure(saved);
    if (signal.aborted) return this.discardAbortedStart(saved);
    const openingStarted = await this.startOpeningIfOnline(saved, signal);
    if (isPlayerCancel()) {
      if (!(await this.keepCommittedOpening(saved)))
        return this.discardAbortedStart(saved);
    } else if (signal.aborted && !openingStarted) {
      return this.discardAbortedStart(saved);
    }
    return this.state.session ?? saved;
  }

  private async discardAbortedStart(session: AdventureSession): Promise<never> {
    await this.cleanupAbortedStart(session);
    throw createAbortError();
  }

  /**
   * Cancels the start in flight and removes the unfinished adventure, so the
   * player returns to their setup. An opening that was already saved is kept.
   */
  cancelStart(): void {
    this.startController?.abort();
  }

  /** True when the opening reached storage before the cancel took effect. */
  private async keepCommittedOpening(
    session: AdventureSession,
  ): Promise<boolean> {
    const current = this.state.session;
    if (current?.id === session.id && hasCommittedOpening(current)) return true;
    const loaded = await this.runtime.deps.repository
      .load(session.vaultId, session.id)
      .catch(() => null);
    if (
      loaded?.condition !== "normal" ||
      loaded.session.id !== session.id ||
      !hasCommittedOpening(loaded.session)
    )
      return false;
    // The player may have opened another adventure in the meantime.
    if (current && current.id !== session.id) return true;
    this.state.session = loaded.session;
    this.state.errorMessage = null;
    this.state.errorCause = null;
    this.state.phase = loaded.session.pendingRoll ? "awaiting-roll" : "ready";
    return true;
  }

  async retryOpening(signal?: AbortSignal): Promise<void> {
    const session = this.state.session;
    if (
      signal?.aborted ||
      !session ||
      session.turns.length ||
      session.pendingRoll ||
      this.state.readOnly ||
      this.state.phase === "generating"
    )
      return;
    this.state.errorMessage = null;
    this.state.errorCause = null;
    await this.startOpeningIfOnline(session, signal);
  }

  /** Loads the pinned package before anything is saved and starts at the chosen start candidate, else the entry scene. */
  private async withStartScene(
    created: AdventureSession,
    startSceneId: string | undefined,
  ): Promise<AdventureSession> {
    if (!created.sourcePackage) return created;
    const check = await this.runtime.deps.packages.verifyPin(created);
    if (check.status === "unavailable") {
      this.state.errorCause = "package-unavailable";
      throw new Error("adventure-package-unavailable");
    }
    const pkg = await this.runtime.deps.packages.load(created);
    const chosen = startSceneCandidates(pkg).find(
      (scene) => scene.id === startSceneId,
    );
    const sceneId = chosen?.id ?? entrySceneId(pkg);
    if (sceneId === undefined) {
      throw new Error("adventure-package-has-no-scenes");
    }
    const clockSpec = readScenarioExtension(pkg)?.clockSpec;
    const eventClock =
      created.eventClock ?? createEventClockFromSpec(clockSpec);
    return parseAdventureSession({
      ...created,
      ...(eventClock ? { eventClock } : {}),
      packageProgress: { sceneId },
    });
  }

  private validatedNewSession(input: {
    vaultId: string;
    title: string;
    premise: string;
    playerCharacter: PlayerCharacter;
    sourceRecords?: AdventureSession["sourceRecords"];
    sourcePackage?: AdventureSourcePackageRef;
    scenarioSeed?: ScenarioState;
    worldEntry?: WorldEntryContext;
  }): AdventureSession {
    const candidate = initialSession({
      ...input,
      now: this.runtime.deps.now(),
      idGenerator: this.runtime.deps.idGenerator,
    });
    try {
      return parseAdventureSession(candidate);
    } catch (cause) {
      throw new Error(
        hasSourcePackageValidationIssue(cause)
          ? "invalid-adventure-package"
          : "invalid-adventure-setup",
        { cause },
      );
    }
  }

  private async persistNewAdventure(
    created: AdventureSession,
  ): Promise<AdventureSession> {
    const saved = created.sourcePackage?.hash
      ? await this.runtime.deps.repository.savePinned(created)
      : await this.runtime.deps.repository.save(null, created);
    if (!saved.ok) {
      this.state.phase = "error";
      this.state.errorMessage = saved.error.message;
      this.state.errorCause = "save-failed";
      throw saved.error;
    }
    this.state.session = saved.session;
    return saved.session;
  }

  private async takeControlOfNewAdventure(session: AdventureSession) {
    const acquired = await this.runtime.deps.authority.acquire({
      vaultId: session.vaultId,
      sessionId: session.id,
    });
    this.state.readOnly = !acquired.ok;
    if (acquired.ok) {
      this.state.lease = acquired.lease;
      this.runtime.deps.coordinator.start(acquired.lease);
    }
    this.state.phase = "ready";
  }

  private async startOpeningIfOnline(
    session: AdventureSession,
    externalSignal?: AbortSignal,
  ): Promise<boolean> {
    if (this.state.readOnly || externalSignal?.aborted) return false;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.state.phase = "offline";
      return false;
    }
    return this.generateOpening(session, externalSignal);
  }

  private async generateOpening(
    session: AdventureSession,
    externalSignal?: AbortSignal,
  ): Promise<boolean> {
    if (
      externalSignal?.aborted ||
      !this.state.lease ||
      !(await this.runtime.deps.authority.verify(this.state.lease)) ||
      externalSignal?.aborted
    ) {
      return false;
    }
    const signal = this.runtime.startTurnGeneration();
    const onAbort = () => this.runtime.generationController?.abort();
    if (externalSignal?.aborted) {
      onAbort();
    } else {
      externalSignal?.addEventListener("abort", onAbort, { once: true });
    }
    try {
      if (!(await this.runtime.packageStillAvailable(signal))) return true;
      await this.persistOpeningTurn(session, signal);
    } catch (cause) {
      if (!signal.aborted)
        await this.handleFailedOpening(session, cause, signal);
    } finally {
      externalSignal?.removeEventListener("abort", onAbort);
      this.runtime.endTurnGeneration(signal);
    }
    return true;
  }

  private async cleanupAbortedStart(session: AdventureSession): Promise<void> {
    const capturedLease = this.state.lease;
    if (this.state.session?.id === session.id) {
      this.state.session = null;
      this.state.readOnly = false;
      this.state.streamedNarration = "";
      this.state.errorMessage = null;
      this.state.errorCause = null;
      this.state.phase = "idle";
    }
    // Never release the lease of another adventure opened in the meantime.
    if (!capturedLease || capturedLease.sessionId === session.id) {
      await this.runtime.deps.coordinator.stop().catch(() => {});
      if (capturedLease) {
        await this.runtime.deps.authority
          .release(capturedLease)
          .catch(() => {});
        this.state.lease = null;
      }
    }
    const archived = await this.runtime.deps.repository
      .archive(session.vaultId, session.id, session.revision)
      .catch(() => null);
    if (archived?.ok) {
      void this.runtime.deps.clearGenerationInteraction(session.id);
      await this.runtime.deps.repository
        .deleteArchived(session.vaultId, session.id, archived.session.revision)
        .catch(() => {});
    }
  }

  private async persistOpeningTurn(
    session: AdventureSession,
    signal: AbortSignal,
  ): Promise<void> {
    const next = await this.generateAcceptedOpening(session, signal);
    signal.throwIfAborted();
    if (this.state.session?.id !== session.id) return;
    const saved = await this.saveOpening(session, next);
    if (!this.runtime.isGenerationWriteCurrent(session, signal)) return;
    this.state.session = saved;
    this.state.streamedNarration = "";
    this.state.errorCause = null;
    this.state.phase = saved.pendingRoll ? "awaiting-roll" : "ready";
  }

  private async generateAcceptedOpening(
    session: AdventureSession,
    signal: AbortSignal,
  ): Promise<AdventureSession> {
    try {
      return await generateAcceptedTurn({
        generate: (correction) =>
          this.generateOpeningProposal(session, signal, correction),
        apply: ({ prepared, proposal }, attempt) => {
          if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
          return this.openingSession(prepared, proposal, attempt);
        },
        signal,
        resetProviderContext: () =>
          this.runtime.deps.clearGenerationInteraction(session.id),
      });
    } catch (cause) {
      if (cause instanceof AdventureTurnRejectedError) {
        throw new OpeningStageError("opening-rejected", cause);
      }
      throw cause;
    }
  }

  private async generateOpeningProposal(
    session: AdventureSession,
    signal: AbortSignal,
    correction?: string,
  ) {
    // Commit the background together with the opening turn, not as a
    // half-created separate save if Oracle fails.
    const prepared = await this.runtime.background.prepare(session, signal);
    const proposal = await this.runtime.deps.generation.generate({
      session: prepared,
      phase: "opening",
      anchors: [],
      relevant: [],
      ...(correction ? { correction } : {}),
      signal,
      onNarration: this.runtime.narrationPreview(session.id, signal),
    });
    return { prepared, proposal };
  }

  /** Applies the opening proposal; validation errors trigger retry via generateAcceptedTurn. */
  private openingSession(
    session: AdventureSession,
    proposal:
      | Parameters<typeof applyCompletedTurn>[1]
      | Parameters<typeof applyRollRequest>[1],
    attempt: 1 | 2 = 1,
  ): AdventureSession {
    validateRollExpression(proposal);
    return proposedSession(
      session,
      proposal,
      this.runtime.newTurnMetadata(
        "",
        generationDescriptorFor(proposal, {
          resetReason:
            attempt === 2
              ? "rejected-turn"
              : sceneBoundaryResetReason(
                  session,
                  proposal,
                  this.runtime.deps.packages.peek(session),
                ),
        }),
      ),
      "opening-rejected",
    );
  }

  /** Saves the opening, classifying lease loss and storage failures. */
  private async saveOpening(
    session: AdventureSession,
    next: AdventureSession,
  ): Promise<AdventureSession> {
    try {
      return await this.runtime.saveTurn(session, next);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      throw new OpeningStageError(
        message === "control-lost"
          ? "control-lost"
          : (storageFailure(cause) ?? "save-failed"),
        cause,
      );
    }
  }

  private async handleFailedOpening(
    session: AdventureSession,
    cause: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (cause instanceof AdventureGroundingError) {
      this.retainIncompleteOpening(session, cause.message, "opening-failed");
      return;
    }
    if (
      cause instanceof OpeningStageError &&
      cause.failure === "opening-rejected"
    ) {
      await this.runtime.deps
        .clearGenerationInteraction(session.id)
        .catch(() => {});
      if (signal.aborted) return;
      this.retainIncompleteOpening(
        session,
        turnErrorCopy(cause.original, cause.message),
        "opening-rejected",
      );
      return;
    }
    await this.archiveFailedOpening(session, cause);
  }

  private retainIncompleteOpening(
    session: AdventureSession,
    message: string,
    errorCause: AdventureStartFailure,
  ): void {
    if (this.state.session?.id !== session.id) return;
    this.state.errorMessage = message;
    this.state.streamedNarration = "";
    this.state.errorCause = errorCause;
    this.state.phase = "error";
  }

  private async archiveFailedOpening(
    session: AdventureSession,
    cause: unknown,
  ): Promise<void> {
    const message = cause instanceof Error ? cause.message : String(cause);
    const failure = classifyOpeningFailure(cause);
    this.state.streamedNarration = "";
    const archived = await this.runtime.deps.repository.archive(
      session.vaultId,
      session.id,
      session.revision,
    );
    if (
      this.state.session?.id !== session.id ||
      this.state.session?.vaultId !== session.vaultId ||
      !this.runtime.deps.isVaultCurrent(session.vaultId)
    ) {
      if (archived.ok)
        void this.runtime.deps.clearGenerationInteraction(session.id);
      return;
    }
    if (archived.ok) {
      void this.runtime.deps.clearGenerationInteraction(session.id);
      this.state.session = null;
      this.state.readOnly = false;
      try {
        await this.runtime.deps.coordinator.stop();
      } finally {
        this.state.lease = null;
      }
    } else {
      this.state.errorMessage = `${message}; failed to clean up the incomplete adventure: ${archived.error.message}`;
    }
    this.state.errorMessage ??= message;
    this.state.errorCause = archived.ok ? failure : "cleanup-failed";
    this.state.phase =
      this.state.errorMessage === "offline" ? "offline" : "error";
  }
}
