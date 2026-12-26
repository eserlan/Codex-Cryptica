import { type AdventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import {
  adventureSessionRepository,
  type AdventureArchiveEntry,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import { type PendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
import {
  type SoloAiPolicyPort,
  type SoloAiSettingsPort,
  type SoloRecoveryState,
  type SoloSessionIdentity,
} from "./solo-adventure-eligibility.js";
import {
  type SoloPendingConsentLaunch,
  type SoloPendingLaunchPrompt,
} from "./solo-adventure-launch.js";
import type { SoloPackageCharacterChoice } from "./solo-package-character.js";
import type {
  SoloAdventureCapabilities,
  SoloAdventureShellStatus,
} from "./solo-adventure-menu.js";
import {
  SoloAdventureSaveStore,
  type SoloLibraryCursor,
  type SoloSavedAdventureItem,
} from "./solo-adventure-saves.js";
import type { SoloAdventureBootOptions } from "./solo-adventure-session.svelte.js";
import {
  createDefaultSoloStartDraft,
  type SoloResolvedStartSeed,
  type SoloStartDraft,
  type SoloStartLoadingPreview,
} from "./solo-adventure-start.js";
import {
  deriveSoloPlayerView,
  type SoloPlayerView,
} from "./solo-player-view.js";
import {
  createSoloManager,
  resolveLaunchDeps,
  resolveSoloEnvironment,
} from "./solo-session-adapters.js";
import * as ai from "./solo-session-ai.svelte.js";
import * as gmSwitch from "./solo-session-gm-switch.svelte.js";
import * as launchIntake from "./solo-session-launch-intake.svelte.js";
import * as library from "./solo-session-library.svelte.js";
import * as lifecycle from "./solo-session-lifecycle.svelte.js";
import * as opening from "./solo-session-opening.svelte.js";
import * as packageStart from "./solo-session-package-start.svelte.js";
import * as pendingStart from "./solo-session-pending-start.svelte.js";
import * as recovery from "./solo-session-recovery.svelte.js";
import * as selectors from "./solo-session-selectors.js";
import * as startCancellation from "./solo-session-start-cancellation.svelte.js";
import * as startFlow from "./solo-session-start-flow.svelte.js";
import * as startForm from "./solo-session-start-form.svelte.js";
import * as turns from "./solo-session-turns.svelte.js";
import type { SoloAdventureSessionControllerDeps } from "./solo-session-types.js";

export class SoloAdventureSessionController {
  readonly manager: AdventureManager;
  readonly repository: AdventureSessionRepository;

  status = $state<SoloAdventureShellStatus>("loading");
  loadError = $state<string | null>(null);
  closeError = $state<string | null>(null);
  recovery = $state<SoloRecoveryState | null>(null);
  savedAdventures = $state<SoloSavedAdventureItem[]>([]);
  hasMoreSavedAdventures = $state(false);
  loadingMoreSavedAdventures = $state(false);
  loadMoreError = $state<string | null>(null);
  confirmExitWithUnsaved = $state(false);
  missingSave = $state<SoloSessionIdentity | null>(null);
  settingsLoadFailed = $state(false);
  reloading = $state(false);
  activeEntry = $state<{
    vaultId: string;
    entry: AdventureArchiveEntry;
  } | null>(null);
  sourcePackage = $state.raw<AdventureJsonV1 | null>(null);
  startDraft = $state<SoloStartDraft>(createDefaultSoloStartDraft());
  startViewOpen = $state(false);
  starting = $state(false);
  startError = $state<string | null>(null);
  startLoadingPreview = $state<SoloStartLoadingPreview | null>(null);
  chooserOpen = $state(false);
  handoffPrompt = $state.raw<SoloPendingLaunchPrompt | null>(null);
  pendingLaunchConsent = $state.raw<SoloPendingConsentLaunch | null>(null);
  selectedPackageCharacter = $state.raw<SoloPackageCharacterChoice | null>(
    null,
  );
  handoffError = $state<string | null>(null);
  launchingId = $state<string | null>(null);
  resumingHandoff = $state(false);
  cancellingStart = $state(false);
  aiDisclosureAccepted = $state(false);

  readonly derivedPlayerView = $derived.by<SoloPlayerView | null>(() => {
    const session = this.session;
    if (!session) return null;
    return deriveSoloPlayerView({
      session,
      sourcePackage: this.sourcePackage,
    });
  });

  readonly policy: SoloAiPolicyPort;
  readonly settings: SoloAiSettingsPort;
  readonly isStorageAiEnabled: () => boolean;
  readonly isGuestMode: () => boolean;
  readonly isOnline: () => boolean;
  readonly requireApiKey: () => boolean;
  readonly bootstrapStorage: (hasTarget?: boolean) => Promise<void>;
  readonly saveStore: SoloAdventureSaveStore;
  readonly packageRepository: Pick<
    AdventurePackageRepository,
    "saveApprovedJson" | "loadStored"
  >;
  readonly pendingPackages: Pick<
    PendingAdventurePackageService,
    "peek" | "clear" | "clearIfOwned"
  >;
  readonly fetchPublished: (
    packageId: string,
  ) => Promise<{ ok: true; raw: unknown } | { ok: false; error: string }>;
  readonly createNonce: () => string;

  disposed = false;
  guestBlocked = false;
  openRequest = 0;
  reloadRequest = 0;
  activeReloadToken: number | null = null;
  activeReloadTask: Promise<boolean> | null = null;
  activeReloadIdentity: SoloSessionIdentity | null = null;
  completionMutationPending = $state(false);
  switchingToFullGm = $state(false);
  completionMutationTask: Promise<unknown> | null = null;
  cancelledRecordedRollId: string | null = null;
  settingsInitSucceeded = false;
  boundVaultId: string | null = null;
  activeSessionKey: string | null = null;
  lastProviderError: unknown = null;
  lastSaveError: unknown = null;
  nextLibraryCursor: SoloLibraryCursor | null = null;
  lastBootOptions: SoloAdventureBootOptions = {};
  destroyPromise: Promise<void> | null = null;
  startInFlight: Promise<boolean> | null = null;
  startSettling: Promise<void> | null = null;
  startCancelReason: "user" | "abort" | null = null;
  startToken = 0;
  startAbortController: AbortController | null = null;
  activeStartSeed: SoloResolvedStartSeed | null = null;
  lastStartSeed: SoloResolvedStartSeed | null = null;
  storageBootstrapped = false;
  activeTurnTask: Promise<void> | null = null;
  switchAttempt = 0;
  launchRequest = 0;
  cancelledHandoffOpenRequest: number | null = null;
  pendingResumeCleanup: Promise<void> | null = null;
  launchAbortController: AbortController | null = null;
  pendingOpening: {
    draftKey: string;
    vaultId: string;
    sessionId: string;
    seed: SoloResolvedStartSeed;
  } | null = null;
  pendingPackageOpening: {
    vaultId: string;
    sessionId: string | null;
    hash: string;
    pkg: AdventureJsonV1;
    ownerToken?: string;
  } | null = null;

  constructor(deps: SoloAdventureSessionControllerDeps = {}) {
    this.repository = deps.repository ?? adventureSessionRepository;
    const environment = resolveSoloEnvironment(deps);
    this.policy = environment.policy;
    this.settings = environment.settings;
    this.settingsInitSucceeded = typeof this.settings.init !== "function";
    this.isStorageAiEnabled = environment.isStorageAiEnabled;
    this.isGuestMode = environment.isGuestMode;
    this.isOnline = environment.isOnline;
    this.requireApiKey = environment.requireApiKey;
    this.bootstrapStorage = environment.bootstrapStorage;
    this.saveStore =
      deps.saveStore ??
      new SoloAdventureSaveStore({
        repository: this.repository,
        isGuest: () => this.isGuestBlocked(),
      });
    const launchDeps = resolveLaunchDeps(deps);
    this.packageRepository = launchDeps.packageRepository;
    this.pendingPackages = launchDeps.pendingPackages;
    this.fetchPublished = launchDeps.fetchPublished;
    this.createNonce = launchDeps.createNonce;

    this.manager = createSoloManager(this, deps);
  }

  get session() {
    return this.manager.session;
  }

  get playerView(): SoloPlayerView | null {
    return this.derivedPlayerView;
  }

  projectPlayerView(
    artworkReveals?: ReadonlyMap<number, TurnArtworkReveal> | null,
  ): SoloPlayerView | null {
    return selectors.projectPlayerView.call(this, artworkReveals);
  }

  get activeTitle() {
    return this.derivedPlayerView?.headerTitle ?? "Solo adventure";
  }

  get hasPersonalKey() {
    return Boolean(this.settings.effectiveApiKey?.trim());
  }

  get aiProviderPathLabel(): string {
    return this.settings.connectionMode === "custom-key" || this.hasPersonalKey
      ? "Google's Gemini API using your personal API key"
      : "Google's Gemini API via Codex's shared AI proxy";
  }

  get hasUnsavedProgress(): boolean {
    return this.effectiveRecovery?.kind === "storage-write-failed";
  }

  get effectiveRecovery(): SoloRecoveryState | null {
    return selectors.effectiveRecovery.call(this);
  }

  get capabilities(): SoloAdventureCapabilities {
    return selectors.capabilities.call(this);
  }

  get isTurnInFlight(): boolean {
    return (
      Boolean(this.activeTurnTask) ||
      Boolean(this.activeReloadTask) ||
      Boolean(this.completionMutationTask) ||
      this.isBusy()
    );
  }

  declare isAiBlocked: typeof ai.isAiBlocked;
  declare isGuestBlocked: typeof ai.isGuestBlocked;
  declare evaluateEligibility: typeof ai.evaluateEligibility;
  declare runGuarded: typeof ai.runGuarded;
  declare wrapGeneration: typeof ai.wrapGeneration;
  declare wrapOoc: typeof ai.wrapOoc;
  declare wrapSummary: typeof ai.wrapSummary;
  declare classifyFailure: typeof ai.classifyFailure;
  declare resetErrorState: typeof ai.resetErrorState;
  declare checkActionEligibility: typeof ai.checkActionEligibility;
  declare tryInitSettings: typeof ai.tryInitSettings;
  declare ensureSettingsBeforeAction: typeof ai.ensureSettingsBeforeAction;
  declare enableAi: typeof ai.enableAi;
  declare saveApiKey: typeof ai.saveApiKey;
  declare useSharedAi: typeof ai.useSharedAi;
  declare setAiDisclosureAccepted: typeof ai.setAiDisclosureAccepted;
  declare cancelActiveReload: typeof lifecycle.cancelActiveReload;
  declare isReloadCurrent: typeof lifecycle.isReloadCurrent;
  declare tryBootstrapStorage: typeof lifecycle.tryBootstrapStorage;
  declare enterGuestMode: typeof lifecycle.enterGuestMode;
  declare boot: typeof lifecycle.boot;
  declare retryBoot: typeof lifecycle.retryBoot;
  declare cancelUnsavedExit: typeof lifecycle.cancelUnsavedExit;
  declare closeSession: typeof lifecycle.closeSession;
  declare destroy: typeof lifecycle.destroy;
  declare isBusy: typeof turns.isBusy;
  declare canRunTurnAction: typeof turns.canRunTurnAction;
  declare canRetryOpening: typeof turns.canRetryOpening;
  declare canResolvePendingRoll: typeof turns.canResolvePendingRoll;
  declare settlePhaseRecovery: typeof turns.settlePhaseRecovery;
  declare recordCommitIfAdvanced: typeof turns.recordCommitIfAdvanced;
  declare runTrackedTurn: typeof turns.runTrackedTurn;
  declare submitPlayAction: typeof turns.submitPlayAction;
  declare runOocAction: typeof turns.runOocAction;
  declare submitAskGm: typeof turns.submitAskGm;
  declare retryOocQuestion: typeof turns.retryOocQuestion;
  declare retryOpening: typeof turns.retryOpening;
  declare resolvePendingRoll: typeof turns.resolvePendingRoll;
  declare cancel: typeof turns.cancel;
  declare launchContinuation: typeof turns.launchContinuation;
  declare acknowledgeCompletion: typeof turns.acknowledgeCompletion;
  declare runCompletionMutation: typeof turns.runCompletionMutation;
  declare isOpenCurrent: typeof opening.isOpenCurrent;
  declare matchesOpenedSession: typeof opening.matchesOpenedSession;
  declare failOpenSession: typeof opening.failOpenSession;
  declare prepareOpen: typeof opening.prepareOpen;
  declare failUnavailablePackage: typeof opening.failUnavailablePackage;
  declare loadSourcePackageForOpen: typeof opening.loadSourcePackageForOpen;
  declare finishOpenSession: typeof opening.finishOpenSession;
  declare openSession: typeof opening.openSession;
  declare verifySoloVaultAccess: typeof opening.verifySoloVaultAccess;
  declare openSessionInternal: typeof opening.openSessionInternal;
  declare tryTakeControl: typeof opening.tryTakeControl;
  declare reloadPreservingDraft: typeof opening.reloadPreservingDraft;
  declare captureDraftSnapshot: typeof opening.captureDraftSnapshot;
  declare restoreDraftSnapshot: typeof opening.restoreDraftSnapshot;
  declare isLibraryRequestCurrent: typeof library.isLibraryRequestCurrent;
  declare applyLibraryListing: typeof library.applyLibraryListing;
  declare refreshLibrary: typeof library.refreshLibrary;
  declare loadMoreSavedAdventures: typeof library.loadMoreSavedAdventures;
  declare exportBackup: typeof library.exportBackup;
  declare dismissMissingSave: typeof library.dismissMissingSave;
  declare cancelPendingSwitch: typeof gmSwitch.cancelPendingSwitch;
  declare awaitRollMutationIfPending: typeof gmSwitch.awaitRollMutationIfPending;
  declare settleInFlightForSwitch: typeof gmSwitch.settleInFlightForSwitch;
  declare recoverAfterFailedSwitch: typeof gmSwitch.recoverAfterFailedSwitch;
  declare performFullAiGmNavigate: typeof gmSwitch.performFullAiGmNavigate;
  declare switchToFullAiGm: typeof gmSwitch.switchToFullAiGm;
  declare abortStartController: typeof startForm.abortStartController;
  declare abortActiveStart: typeof startForm.abortActiveStart;
  declare openStartForm: typeof startForm.openStartForm;
  declare closeStartForm: typeof startForm.closeStartForm;
  declare selectCharacterPreset: typeof startForm.selectCharacterPreset;
  declare startCustomAdventure: typeof startForm.startCustomAdventure;
  declare resolveSurpriseSeed: typeof startForm.resolveSurpriseSeed;
  declare startSurpriseAdventure: typeof startForm.startSurpriseAdventure;
  declare cancelStart: typeof startForm.cancelStart;
  declare isStartCancelled: typeof startForm.isStartCancelled;
  declare applySeedDicePresets: typeof startForm.applySeedDicePresets;
  declare openChooser: typeof launchIntake.openChooser;
  declare abortLaunchController: typeof launchIntake.abortLaunchController;
  declare closeChooser: typeof launchIntake.closeChooser;
  declare dismissHandoff: typeof launchIntake.dismissHandoff;
  declare retryPackageCheck: typeof launchIntake.retryPackageCheck;
  declare handleIncomingLaunch: typeof launchIntake.handleIncomingLaunch;
  declare tryResumeSavedLaunch: typeof launchIntake.tryResumeSavedLaunch;
  declare tryResumeLaunchedToken: typeof launchIntake.tryResumeLaunchedToken;
  declare handlePendingGeneratedHandoff: typeof launchIntake.handlePendingGeneratedHandoff;
  declare isLaunchStale: typeof launchIntake.isLaunchStale;
  declare prepareAndLaunchPackage: typeof launchIntake.prepareAndLaunchPackage;
  declare launchPublishedAdventure: typeof launchIntake.launchPublishedAdventure;
  declare launchPremiseStarter: typeof launchIntake.launchPremiseStarter;
  declare confirmHandoffResume: typeof launchIntake.confirmHandoffResume;
  declare confirmHandoffFresh: typeof launchIntake.confirmHandoffFresh;
  declare setPendingLaunchCharacter: typeof launchIntake.setPendingLaunchCharacter;
  declare continuePendingPackageLaunch: typeof launchIntake.continuePendingPackageLaunch;
  declare cleanupAbortedPackageStart: typeof packageStart.cleanupAbortedPackageStart;
  declare runPackageStart: typeof packageStart.runPackageStart;
  declare completePackageOpening: typeof packageStart.completePackageOpening;
  declare executeValidatedPackageLaunch: typeof packageStart.executeValidatedPackageLaunch;
  declare startValidatedPackage: typeof packageStart.startValidatedPackage;
  declare commitPackageOpening: typeof packageStart.commitPackageOpening;
  declare isActiveOpenPending: typeof pendingStart.isActiveOpenPending;
  declare deleteUncommittedSession: typeof pendingStart.deleteUncommittedSession;
  declare discardStalePendingOpening: typeof pendingStart.discardStalePendingOpening;
  declare openPendingSession: typeof pendingStart.openPendingSession;
  declare reopenCommittedPending: typeof pendingStart.reopenCommittedPending;
  declare reopenOrDiscardStoredPending: typeof pendingStart.reopenOrDiscardStoredPending;
  declare tryReusePendingOpening: typeof pendingStart.tryReusePendingOpening;
  declare ensurePendingSession: typeof pendingStart.ensurePendingSession;
  declare commitStartViewState: typeof pendingStart.commitStartViewState;
  declare finalizeCommittedOpening: typeof pendingStart.finalizeCommittedOpening;
  declare hasCommittedOpening: typeof pendingStart.hasCommittedOpening;
  declare cleanupCancelledStart: typeof startCancellation.cleanupCancelledStart;
  declare resolveCancelledIdentity: typeof startCancellation.resolveCancelledIdentity;
  declare closeIfOpened: typeof startCancellation.closeIfOpened;
  declare resumeCommittedOnCancel: typeof startCancellation.resumeCommittedOnCancel;
  declare recordCommittedAndClose: typeof startCancellation.recordCommittedAndClose;
  declare finalizeCommittedOnCancel: typeof startCancellation.finalizeCommittedOnCancel;
  declare reconcileCancelledStart: typeof startCancellation.reconcileCancelledStart;
  declare executeStartFlow: typeof startFlow.executeStartFlow;
  declare runStartFlow: typeof startFlow.runStartFlow;
  declare retryRecoveryTarget: typeof recovery.retryRecoveryTarget;
  declare retryRecovery: typeof recovery.retryRecovery;
  declare dismissRecovery: typeof recovery.dismissRecovery;
}

// Preserve class-method descriptors and receivers while composing sibling workflows.
for (const operations of [
  ai,
  lifecycle,
  turns,
  opening,
  library,
  gmSwitch,
  startForm,
  launchIntake,
  packageStart,
  pendingStart,
  startCancellation,
  startFlow,
  recovery,
]) {
  for (const [name, value] of Object.entries(operations)) {
    Object.defineProperty(SoloAdventureSessionController.prototype, name, {
      value,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
}
