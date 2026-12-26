import {
  genreForTheme,
  worldStyleForTheme,
} from "#lib/services/adventure/world-style.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import {
  AdventureGroundingError,
  AdventureGroundingService,
} from "#lib/services/adventure/adventure-grounding-service.js";
import {
  packageProgressIndex,
  adventureJsonGmOnlyReferenceIds,
  adventureJsonGmOnlyText,
  adventureJsonHiddenRecordIds,
  adventureJsonNonSecretRecordIds,
  adventureJsonPlayerVisibleRecordIds,
  authorisedPackageRevelationScope,
  detectHiddenTextLeakage,
  detectPackageTextLeakage,
  type AdventureJsonV1,
  type AdventureSession,
  type AdventureTurnProposal,
  type CommitMetadata,
  type GenerationMetadata,
  type GenerationResetReason,
  type GenerationThreadMode,
  type LocalSaveOperation,
} from "@codex/adventure-engine";
import type {
  AdventureGenerationInfo,
  AdventureTurnGenerationRequest,
} from "@codex/ai-engine";
import type { AdventureManagerDependencies } from "./adventure-dependencies";
import type { AdventureState } from "./adventure-state.svelte";
import { AdventureBackground } from "./adventure-background";
import { AdventureScenarios } from "./adventure-scenarios";
import { AdventurePlaceLinker } from "./adventure-places";
import { AdventureSummarizer } from "./adventure-summary";
import {
  AdventureTurnRejectedError,
  turnErrorCopy,
} from "./adventure-turn-retry";
import { AdventureArtworkSession } from "#lib/services/adventure/artwork/adventure-artwork-session.js";
import { assignCommittedPlaceArtwork } from "#lib/services/adventure/artwork/committed-place-artwork.js";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";

function hasPreviewLeak(
  session: AdventureSession,
  text: string,
  guardMeta: ReturnType<AdventureRuntime["packageMetadata"]>,
  revealSecretIds?: readonly string[],
): boolean {
  const context = revealSecretIds
    ? { revealSecretIds: [...revealSecretIds] }
    : undefined;
  return (
    detectHiddenTextLeakage(session, text, context).length > 0 ||
    detectPackageTextLeakage(text, guardMeta, session, context).length > 0
  );
}

/**
 * #5112: builds the committed-turn generation descriptor from the actual
 * transport decision recorded on the generation result. Fields this layer
 * cannot observe stay absent (`unknown`), never guessed.
 */
// fallow-ignore-next-line complexity
function addThreadDiagnostics(
  metadata: GenerationMetadata,
  info: AdventureGenerationInfo | undefined,
  extras: {
    threadMode?: GenerationThreadMode;
    resetReason?: GenerationResetReason;
  },
): void {
  metadata.threadMode =
    extras.threadMode ??
    (info?.transport === "stateless"
      ? "new"
      : extras.resetReason || info?.resetReason
        ? "reset"
        : info?.threadMode);
  const resetReason =
    info?.transport === "stateless"
      ? undefined
      : (extras.resetReason ?? info?.resetReason);
  if (resetReason) metadata.resetReason = resetReason;
  if (info?.contextDiagnostics)
    metadata.contextDiagnostics = info.contextDiagnostics;
  if (info?.directorDelivery) metadata.directorDelivery = info.directorDelivery;
  if (info?.toolCalls?.length) metadata.toolCalls = info.toolCalls;
}

// fallow-ignore-next-line complexity
function addPromptDiagnostics(
  metadata: GenerationMetadata,
  info: AdventureGenerationInfo | undefined,
  extras: {
    requestChars?: number;
    sourceCounts?: Record<string, number>;
    scenarioIds?: string[];
  },
): void {
  const requestChars = extras.requestChars ?? info?.requestChars;
  const sourceCounts = extras.sourceCounts ?? info?.sourceCounts;
  const scenarioIds = extras.scenarioIds ?? info?.scenarioIds;
  if (requestChars !== undefined) metadata.requestChars = requestChars;
  if (sourceCounts) metadata.sourceCounts = sourceCounts;
  if (scenarioIds) metadata.scenarioIds = scenarioIds;
}

export function generationDescriptorFor(
  proposal:
    | (AdventureTurnProposal & { generationInfo?: AdventureGenerationInfo })
    | undefined,
  extras: {
    modelKey?: string;
    requestChars?: number;
    sourceCounts?: Record<string, number>;
    scenarioIds?: string[];
    threadMode?: GenerationThreadMode;
    resetReason?: GenerationResetReason;
  } = {},
): GenerationMetadata | undefined {
  const info = proposal?.generationInfo;
  if (!info && !extras.resetReason && !extras.threadMode) return undefined;
  const metadata: GenerationMetadata = {};
  const modelKey = extras.modelKey ?? info?.modelKey;
  if (modelKey) metadata.modelKey = modelKey;
  if (info?.reasoningEffort) metadata.reasoningEffort = info.reasoningEffort;
  if (info?.transport) metadata.transport = info.transport;
  addThreadDiagnostics(metadata, info, extras);
  addPromptDiagnostics(metadata, info, extras);
  return metadata;
}

/**
 * #5112: the proposal declares a move to a different package scene, which is
 * exactly when `saveTurn` discards retained provider history.
 */
export function sceneBoundaryResetReason(
  session: AdventureSession,
  proposal: AdventureTurnProposal,
  sourcePackage?: Parameters<typeof packageProgressIndex>[0],
): GenerationResetReason | undefined {
  const sceneId =
    proposal.kind === "complete"
      ? proposal.visiblePatch.packageSceneId
      : undefined;
  if (
    sceneId !== undefined &&
    sourcePackage !== undefined &&
    packageProgressIndex(sourcePackage).packageSceneIds.includes(sceneId) &&
    sceneId !== session.packageProgress?.sceneId
  ) {
    return "scene-boundary";
  }
  return undefined;
}

/** Shared generation lifetime and persistence boundary for all workflows. */
export class AdventureRuntime {
  activeRestoreRequest = 0;
  generationController: AbortController | null = null;
  oocController: AbortController | null = null;
  private unsubscribeVaultSwitch: (() => void) | null = null;
  private lastLocalSave: {
    sessionId: string;
    revision: number;
    op: LocalSaveOperation;
  } | null = null;
  private cachedStaticPackageMetadata: {
    pkg: AdventureJsonV1;
    hash: string;
    base: Pick<
      CommitMetadata,
      | "packageSceneIds"
      | "packageRecordIds"
      | "packageVisibleRecordIds"
      | "packageNonSecretRecordIds"
      | "packageSecretTexts"
      | "packageRecordKinds"
      | "packageSceneBranches"
      | "packageActorIds"
      | "packageEndingIds"
    >;
  } | null = null;
  private cachedScopedPackageMetadata: {
    base: Pick<
      CommitMetadata,
      | "packageSceneIds"
      | "packageRecordIds"
      | "packageVisibleRecordIds"
      | "packageNonSecretRecordIds"
      | "packageSecretTexts"
      | "packageRecordKinds"
      | "packageSceneBranches"
      | "packageActorIds"
      | "packageEndingIds"
    >;
    scopeKey: string;
    metadata: ReturnType<AdventureRuntime["packageMetadata"]>;
  } | null = null;
  readonly grounding: AdventureGroundingService;
  readonly background: AdventureBackground;
  readonly scenarios: AdventureScenarios;
  readonly summarizer: AdventureSummarizer;
  readonly placeLinker: AdventurePlaceLinker;
  readonly artwork: AdventureArtworkSession;
  onTurnSaved?: (
    previous: AdventureSession,
    saved: AdventureSession,
  ) => Promise<void>;
  constructor(
    readonly state: AdventureState,
    readonly deps: Required<AdventureManagerDependencies>,
  ) {
    const grounding = new AdventureGroundingService(
      deps.context,
      (session) => this.verifyGenerationSession(session),
      () => worldStyleForTheme(themeStore.worldThemeId),
      deps.packages,
    );
    this.grounding = grounding;
    const groundedGeneration = grounding.wrap(deps.generation);
    deps.generation = {
      generate: (request, options) => {
        const {
          executeVaultTool: requestedVaultTool,
          onToolStatus: requestedToolStatus,
          ...baseRequest
        } = request;
        const executeVaultTool =
          requestedVaultTool ??
          deps.createVaultToolExecutor(
            request.session.vaultId,
            request.session,
          );
        const esserContext =
          request.esserContext ?? deps.esser.promptContext(request.session);
        const onToolStatus =
          requestedToolStatus ??
          (executeVaultTool
            ? (searching: boolean) => {
                this.state.consultingVault = searching;
              }
            : undefined);
        return groundedGeneration.generate(
          {
            ...baseRequest,
            ...(esserContext ? { esserContext } : {}),
            ...(executeVaultTool ? { executeVaultTool } : {}),
            ...(onToolStatus ? { onToolStatus } : {}),
          },
          options,
        );
      },
    };
    this.unsubscribeVaultSwitch = deps.subscribeVaultSwitch((vaultId) => {
      this.handleVaultSwitch(vaultId);
    });
    this.background = new AdventureBackground(deps.idGenerator, grounding, () =>
      genreForTheme(themeStore.worldThemeId),
    );
    this.summarizer = new AdventureSummarizer(state, deps);
    this.placeLinker = new AdventurePlaceLinker(deps);
    this.artwork = new AdventureArtworkSession(state, {
      verify: (lease) => deps.authority.verify(lease),
      save: async (revision, session) => {
        const res = await deps.repository.save(revision, session);
        if (res.ok) {
          await this.reconcileLocalSave("artwork-save", res.session, true);
        }
        return res;
      },
    });
    this.scenarios = new AdventureScenarios(
      state,
      deps,
      (session) => this.verifySession(session),
      (saved) => this.reconcileLocalSave("scenario-update", saved, true),
    );
  }

  /**
   * Records a local persistence operation and, when it does not invalidate
   * retained provider history, advances `confirmGenerationInteraction` to the
   * saved revision so subsequent Play turns stay `continued`.
   */
  async reconcileLocalSave(
    op: LocalSaveOperation,
    saved: AdventureSession,
    reconcileInteraction = true,
  ): Promise<void> {
    this.lastLocalSave = {
      sessionId: saved.id,
      revision: saved.revision,
      op,
    };
    if (!reconcileInteraction) return;
    try {
      await this.deps.confirmGenerationInteraction(saved.id, saved.revision);
    } catch {
      await this.deps.clearGenerationInteraction(saved.id).catch(() => {});
    }
  }

  revisionMismatchCauseFor(
    session: AdventureSession | null,
    resetReason: GenerationResetReason | undefined,
  ): LocalSaveOperation | undefined {
    if (resetReason !== "revision-mismatch" || !session) return undefined;
    if (!this.lastLocalSave || this.lastLocalSave.sessionId !== session.id) {
      return "unknown";
    }
    return this.lastLocalSave.revision === session.revision
      ? this.lastLocalSave.op
      : "external-or-concurrent";
  }

  dispose(): void {
    this.unsubscribeVaultSwitch?.();
    this.unsubscribeVaultSwitch = null;
    this.state.consultingVault = false;
  }

  async verifyControl(): Promise<void> {
    if (
      !this.state.lease ||
      !(await this.deps.authority.verify(this.state.lease))
    ) {
      throw new Error("control-lost");
    }
  }

  assertCurrentSession(session: AdventureSession): void {
    const current = this.state.session;
    if (
      this.state.readOnly ||
      !current ||
      current.id !== session.id ||
      current.vaultId !== session.vaultId ||
      current.revision !== session.revision ||
      !this.deps.isVaultCurrent(session.vaultId)
    )
      throw new Error("stale-adventure-context");
  }

  async verifySession(session: AdventureSession): Promise<void> {
    this.assertCurrentSession(session);
    await this.verifyControl();
    this.assertCurrentSession(session);
  }

  private async verifyGenerationSession(
    session: AdventureSession,
  ): Promise<void> {
    await this.verifySession(session);
    if (!session.sourcePackage) return;
    const pin = await this.deps.packages.verifyPin(session);
    if (pin.status === "available") return;
    await this.enterPackageUnavailable(pin.otherVersionAvailable);
    throw new Error("adventure-package-unavailable");
  }

  private recoverablePhaseFor(
    session: AdventureSession | null,
  ): AdventureState["phase"] {
    if (!session) return "idle";
    if (session.pendingRoll?.suppliedOutcome) return "ready-to-resolve";
    if (session.pendingRoll) return "awaiting-roll";
    return "ready";
  }

  /** True while the active session, write lease scope, and signal all belong to `session`. */
  isGenerationWriteCurrent(
    session: AdventureSession,
    signal: AbortSignal,
  ): boolean {
    const current = this.state.session;
    return Boolean(
      !signal.aborted &&
      !this.state.readOnly &&
      this.generationController?.signal === signal &&
      current &&
      current.id === session.id &&
      current.vaultId === session.vaultId &&
      this.deps.isVaultCurrent(session.vaultId),
    );
  }

  private handleVaultSwitch(nextVaultId: string): void {
    const previousSession = this.state.session;
    if (!previousSession || previousSession.vaultId === nextVaultId) {
      return;
    }
    const wasGenerating =
      this.state.phase === "generating" || this.state.phase === "starting";
    const wasOocGenerating = this.state.oocGenerating;
    this.summarizer.cancel();
    this.generationController?.abort(
      new DOMException(
        "Turn cancelled because the active vault changed.",
        "AbortError",
      ),
    );
    this.generationController = null;
    this.oocController?.abort(
      new DOMException(
        "Question cancelled because the active vault changed.",
        "AbortError",
      ),
    );
    this.oocController = null;
    this.state.consultingVault = false;
    this.state.streamedNarration = "";
    this.state.oocGenerating = false;
    this.state.readOnly = true;
    if (wasGenerating) {
      this.state.phase = this.recoverablePhaseFor(previousSession);
      this.state.errorMessage =
        "Turn cancelled because the active vault changed.";
    }
    if (wasOocGenerating) {
      this.state.oocErrorMessage =
        "Question cancelled because the active vault changed.";
    }
    const capturedLease = this.state.lease;
    this.state.lease = null;
    void this.deps
      .clearGenerationInteraction(previousSession.id)
      .catch(() => {});
    void this.deps.coordinator.stop().catch(() => {});
    if (capturedLease) {
      void this.deps.authority.release(capturedLease).catch(() => {});
    }
  }

  narrationPreview(
    sessionId: string,
    signal?: AbortSignal,
  ): NonNullable<AdventureTurnGenerationRequest["onNarration"]> {
    const session = this.state.session;
    const guardMeta = session?.id === sessionId ? this.packageMetadata() : {};
    let suppressed = false;
    return (text, meta) => {
      const currentSession = this.state.session;
      if (
        signal?.aborted ||
        !currentSession ||
        currentSession.id !== sessionId ||
        this.state.phase !== "generating" ||
        suppressed
      ) {
        return;
      }
      if (!hasPreviewLeak(currentSession, text, guardMeta)) {
        this.state.streamedNarration = text;
        return;
      }
      if (
        !meta?.revealSecretIds?.length ||
        hasPreviewLeak(currentSession, text, guardMeta, meta.revealSecretIds)
      ) {
        suppressed = true;
        this.state.streamedNarration = "";
      }
    };
  }

  private staticPackageMetadataFor(pkg: AdventureJsonV1, hash: string) {
    const cached = this.cachedStaticPackageMetadata;
    if (cached && cached.pkg === pkg && cached.hash === hash) {
      return cached.base;
    }
    const hiddenRecordIds = adventureJsonHiddenRecordIds(pkg);
    const gmOnlyReferenceIds = adventureJsonGmOnlyReferenceIds(pkg);
    const base = {
      ...packageProgressIndex(pkg),
      packageSceneIds: pkg.scenes.map((scene) => scene.id),
      packageEndingIds: pkg.endings.map((ending) => ending.id),
      packageRecordIds:
        gmOnlyReferenceIds.length === 0
          ? hiddenRecordIds
          : [...new Set([...hiddenRecordIds, ...gmOnlyReferenceIds])],
      packageVisibleRecordIds: adventureJsonPlayerVisibleRecordIds(pkg),
      packageNonSecretRecordIds: adventureJsonNonSecretRecordIds(pkg),
      packageSecretTexts: Object.fromEntries(
        pkg.secrets.map((secret) => [secret.id, secret.text]),
      ),
    };
    this.cachedStaticPackageMetadata = { pkg, hash, base };
    return base;
  }

  /** Package guards, scene IDs and progress-ledger indexes for the cached package. */
  packageMetadata(): Pick<
    CommitMetadata,
    | "packageSceneIds"
    | "packageRecordIds"
    | "packageVisibleRecordIds"
    | "packageNonSecretRecordIds"
    | "packageGmOnlyText"
    | "packageSecretTexts"
    | "packageRecordKinds"
    | "packageSceneBranches"
    | "packageActorIds"
    | "packageEndingIds"
  > {
    const session = this.state.session;
    const pkg = session && this.deps.packages.peek(session);
    if (!pkg) return {};
    const base = this.staticPackageMetadataFor(
      pkg,
      session.sourcePackage?.hash ?? "",
    );
    const scope = authorisedPackageRevelationScope(session.packageProgress);
    const scopeKey = [
      [...(scope.revealedReadAloudSceneIds ?? [])].sort().join("\0"),
      [...(scope.revealedEndingIds ?? [])].sort().join("\0"),
    ].join("\x1f");
    const scopedCache = this.cachedScopedPackageMetadata;
    if (
      scopedCache &&
      scopedCache.base === base &&
      scopedCache.scopeKey === scopeKey
    ) {
      return scopedCache.metadata;
    }

    const metadata = {
      ...base,
      packageGmOnlyText: adventureJsonGmOnlyText(pkg, scope),
    };
    this.cachedScopedPackageMetadata = { base, scopeKey, metadata };
    return metadata;
  }

  /**
   * Persists an OOC exchange update and reconciles the retained Play
   * interaction revision for the `+1` local save without writing OOC turns
   * into remote provider history, artwork reveals, or story-so-far summaries.
   */
  async saveOocExchange(
    previous: AdventureSession,
    next: AdventureSession,
  ): Promise<AdventureSession> {
    await this.verifySession(previous);
    const saved = await this.deps.repository.save(previous.revision, next);
    if (!saved.ok) throw saved.error;
    this.assertCurrentSession(previous);
    this.lastLocalSave = {
      sessionId: saved.session.id,
      revision: saved.session.revision,
      op: "turn-commit",
    };
    try {
      await this.onTurnSaved?.(previous, saved.session);
    } catch {
      // Sidecar persistence is supplementary and must never fail a committed turn.
    }
    this.state.session = saved.session;
    this.lastLocalSave = {
      sessionId: saved.session.id,
      revision: saved.session.revision,
      op: "ooc-exchange",
    };
    await this.deps.confirmGenerationInteraction(
      saved.session.id,
      saved.session.revision,
    );
    return saved.session;
  }

  private withMismatchCause(
    generation?: GenerationMetadata,
  ): GenerationMetadata | undefined {
    if (
      !generation ||
      generation.resetReason !== "revision-mismatch" ||
      generation.revisionMismatchCause
    ) {
      return generation;
    }
    const cause =
      this.revisionMismatchCauseFor(this.state.session, "revision-mismatch") ??
      "unknown";
    return { ...generation, revisionMismatchCause: cause };
  }

  newTurnMetadata(
    playerAction: string,
    generation?: GenerationMetadata,
  ): CommitMetadata {
    const enriched = this.withMismatchCause(generation);
    return {
      turnId: this.deps.idGenerator(),
      inputId: this.deps.idGenerator(),
      playerAction,
      now: this.deps.now(),
      ...this.packageMetadata(),
      ...this.esserMetadata(),
      ...(enriched ? { generation: enriched } : {}),
    };
  }

  /** ESSER vaults honour ESSER checks and Strike declarations; others ignore them. */
  esserMetadata(): Pick<CommitMetadata, "esserEnabled"> {
    return this.deps.esser.isActive() ? { esserEnabled: true } : {};
  }

  rollMetadata(
    inputId: string,
    generation?: GenerationMetadata,
  ): CommitMetadata {
    const enriched = this.withMismatchCause(generation);
    return {
      turnId: this.deps.idGenerator(),
      inputId,
      now: this.deps.now(),
      ...this.packageMetadata(),
      ...this.esserMetadata(),
      ...(enriched ? { generation: enriched } : {}),
    };
  }

  async saveTurn(
    previous: AdventureSession,
    next: AdventureSession,
  ): Promise<AdventureSession> {
    const summaryLifecycle = this.summarizer.lifecycleToken();
    await this.verifySession(previous);
    let candidate = next;
    try {
      const catalogue = await Promise.resolve(this.deps.artworkCatalogue());
      candidate = assignCommittedPlaceArtwork(
        previous,
        next,
        catalogue,
        themeStore.worldThemeId,
        featureFlags.isEnabled("adventureArtwork") &&
          artworkPreferences.enabled,
      );
    } catch {
      // Artwork is supplementary and cannot reject a valid narrative turn.
    }
    this.assertCurrentSession(previous);
    const saved = await this.deps.repository.save(previous.revision, candidate);
    if (!saved.ok) throw saved.error;
    this.assertCurrentSession(previous);
    this.lastLocalSave = {
      sessionId: saved.session.id,
      revision: saved.session.revision,
      op: "turn-commit",
    };
    try {
      await this.onTurnSaved?.(previous, saved.session);
    } catch {
      // Sidecar persistence is supplementary and must never fail a committed turn.
    }
    // A provider reply is provisional until the OPFS write has succeeded.
    // A failed acknowledgement cannot undo a saved turn; discard the remote
    // optimization and reconstruct from saved local state on the next action.
    // Also discard retained provider history when the package scene changes so
    // GM-only context from the previous scene does not persist on the provider.
    const sceneChanged =
      previous.packageProgress?.sceneId !==
      saved.session.packageProgress?.sceneId;
    if (sceneChanged) {
      await this.deps
        .clearGenerationInteraction(saved.session.id)
        .catch(() => {});
    } else {
      try {
        await this.deps.confirmGenerationInteraction(
          saved.session.id,
          saved.session.revision,
        );
      } catch {
        await this.deps
          .clearGenerationInteraction(saved.session.id)
          .catch(() => {});
      }
    }
    // Fold older turns into the story notes while the player reads.
    this.summarizer.schedule(saved.session, summaryLifecycle);
    this.state.lastTurnRejection = null;
    return saved.session;
  }

  startTurnGeneration(): AbortSignal {
    this.generationController?.abort();
    this.generationController = new AbortController();
    this.state.phase = "generating";
    this.state.streamedNarration = "";
    this.state.consultingVault = false;
    this.state.errorMessage = null;
    return this.generationController.signal;
  }

  endTurnGeneration(signal: AbortSignal): void {
    if (this.generationController?.signal === signal) {
      this.generationController = null;
      this.state.consultingVault = false;
      this.state.streamedNarration = "";
      if (signal.aborted && this.state.phase === "generating") {
        this.state.phase = this.recoverablePhaseFor(this.state.session);
      }
    } else if (!this.generationController) {
      this.state.consultingVault = false;
      if (signal.aborted && this.state.phase === "generating") {
        this.state.phase = this.recoverablePhaseFor(this.state.session);
      }
    }
  }

  private toTurnRejection(cause: unknown) {
    if (
      cause instanceof AdventureGroundingError &&
      cause.retrievalDiagnostics
    ) {
      return {
        reason: "grounding-" + cause.code,
        retrievalFailure: cause.retrievalDiagnostics,
        revision: this.state.session?.revision ?? 0,
        recordedAt: this.deps.now(),
      };
    }
    if (!(cause instanceof AdventureTurnRejectedError)) return null;
    return {
      reason: cause.reason,
      ...(cause.diagnostic ? { diagnostic: cause.diagnostic } : {}),
      actionResolution: {
        outcome: "unresolved" as const,
        validation: "rejected" as const,
        evidenceCategory: "rejected-turn" as const,
      },
      revision: this.state.session?.revision ?? 0,
      recordedAt: this.deps.now(),
    };
  }

  recordTurnGenerationError(
    cause: unknown,
    signal: AbortSignal,
    retryPhase: "ready" | "ready-to-resolve",
  ): void {
    if (
      signal.aborted ||
      (this.generationController && this.generationController.signal !== signal)
    ) {
      return;
    }
    this.state.streamedNarration = "";
    this.state.consultingVault = false;
    const message = cause instanceof Error ? cause.message : String(cause);
    const cancelled =
      (cause instanceof DOMException && cause.name === "AbortError") ||
      message === "cancelled";
    const turnRejection = this.toTurnRejection(cause);
    if (turnRejection) this.state.lastTurnRejection = turnRejection;
    this.state.errorMessage = turnErrorCopy(cause, message);
    this.state.phase =
      retryPhase === "ready" && message === "offline"
        ? "offline"
        : cancelled
          ? retryPhase
          : "error";
  }

  private async handleTurnGenerationFailure(
    cause: unknown,
    signal: AbortSignal,
    retryPhase: "ready" | "ready-to-resolve",
    originSession: AdventureSession | null,
  ): Promise<void> {
    if (
      originSession &&
      (this.state.session?.id !== originSession.id ||
        this.state.session?.vaultId !== originSession.vaultId)
    ) {
      return;
    }
    const isCurrentGeneration =
      !signal.aborted && this.generationController?.signal === signal;
    if (isCurrentGeneration && this.state.session) {
      await this.deps
        .clearGenerationInteraction(this.state.session.id)
        .catch(() => {});
    }
    if (
      cause instanceof Error &&
      cause.message === "adventure-package-unavailable" &&
      this.state.phase === "package-unavailable"
    )
      return;
    this.recordTurnGenerationError(cause, signal, retryPhase);
  }

  /**
   * Re-checks a package session's pin. On failure, enters the recoverable
   * `package-unavailable` state (when the signal is still current) and returns
   * false so the caller makes no model call.
   */
  async packageStillAvailable(signal: AbortSignal): Promise<boolean> {
    const session = this.state.session;
    if (!session?.sourcePackage) return true;
    const check = await this.deps.packages.verifyPin(session);
    if (check.status === "available") return true;
    if (!signal.aborted && this.generationController?.signal === signal) {
      await this.enterPackageUnavailable(check.otherVersionAvailable);
    }
    return false;
  }

  async enterPackageUnavailable(
    otherVersionAvailable: boolean | null,
  ): Promise<void> {
    this.state.phase = "package-unavailable";
    this.state.errorCause = "package-unavailable";
    this.state.packageUnavailable = { otherVersionAvailable };
    this.state.readOnly = true;
    this.state.streamedNarration = "";
    this.state.errorMessage = null;
    try {
      await this.deps.coordinator.stop();
    } finally {
      if (this.state.lease) {
        try {
          await this.deps.authority.release(this.state.lease);
        } finally {
          this.state.lease = null;
        }
      }
    }
  }

  async runTurnGeneration(
    generate: (signal: AbortSignal) => Promise<void>,
    retryPhase: "ready" | "ready-to-resolve",
  ): Promise<void> {
    const originSession = this.state.session;
    const signal = this.startTurnGeneration();
    try {
      if (!(await this.packageStillAvailable(signal))) return;
      await generate(signal);
    } catch (cause) {
      // Discard any uncommitted remote response after a rejected patch,
      // cancelled generation, lost lease or failed local save.
      // An older cancelled turn may settle after a newer one has started.
      // Never clear the newer turn's provider context from that stale catch.
      await this.handleTurnGenerationFailure(
        cause,
        signal,
        retryPhase,
        originSession,
      );
    } finally {
      this.endTurnGeneration(signal);
    }
  }
}
