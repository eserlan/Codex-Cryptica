import { isAIEnabled } from "@codex/ai-engine";
import { OracleSettingsService } from "@codex/oracle-engine";
import type {
  AdventureContinuationCandidate,
  AdventureJsonV1,
  AdventureSession,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import {
  adventureControlAuthority,
  type AdventureControlAuthority,
} from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureContextService } from "#lib/services/adventure/adventure-context-service.js";
import type { AdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.js";
import {
  adventurePackageRepository,
  type AdventurePackageRepository,
} from "#lib/services/adventure/adventure-package-storage.js";
import {
  pendingAdventurePackageService,
  type PendingAdventurePackageService,
} from "#lib/services/adventure/pending-adventure-package.js";
import { basePath } from "#lib/utils/base-path.js";
import {
  adventureSessionRepository,
  type AdventureArchiveEntry,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import {
  configureAdventureRepository,
  type VaultHandleSource,
} from "#lib/services/adventure/configure-adventure-repository.js";
import {
  clearDefaultGenerationInteraction,
  confirmDefaultGenerationInteraction,
  createAdventureVaultToolExecutor,
  defaultGenerationService,
  defaultOocService,
  defaultSummaryService,
  isAbort,
} from "#lib/stores/oracle/adventure-generation.svelte.js";
import {
  AdventureManager,
  type AdventureManagerDependencies,
} from "#lib/stores/oracle/adventure-manager.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import {
  SOLO_LIBRARY_PAGE_SIZE,
  SoloAdventureSaveStore,
  SoloSaveError,
  type SoloLibraryCursor,
  type SoloSavedAdventureItem,
} from "./solo-adventure-saves.js";
import {
  buildSoloRecoveryState,
  classifySoloAdventureError,
  evaluateSoloAiEligibility,
  resolveSoloAiRequestOptions,
  SoloAiEligibilityError,
  type SoloAiPolicyPort,
  type SoloAiSettingsPort,
  type SoloRecoveryState,
  type SoloRecoveryTarget,
  type SoloSessionIdentity,
} from "./solo-adventure-eligibility.js";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import {
  deriveSoloPlayerView,
  type SoloPlayerView,
} from "./solo-player-view.js";
import {
  areSoloStartSeedsEqual,
  buildSoloSurpriseSeed,
  createDefaultSoloStartDraft,
  resolveSoloCustomStart,
  SOLO_READY_CHARACTERS,
  type SoloResolvedStartSeed,
  type SoloStartDraft,
  type SoloStartLoadingPreview,
} from "./solo-adventure-start.js";
import {
  buildPackageStartDraftKey,
  buildPremiseStarterSeed,
  fetchPublishedAdventurePackage,
  preparePackageLaunchData,
  type SoloLaunchIntent,
  type SoloPendingConsentLaunch,
  type SoloPendingLaunchPrompt,
} from "./solo-adventure-launch.js";
import {
  buildFullAiGmUrl,
  type SoloSwitchMode,
  type SoloSwitchResult,
} from "./solo-full-gm-handoff.js";
import type {
  SoloAdventureCapabilities,
  SoloAdventureShellStatus,
} from "./solo-adventure-menu.js";

/**
 * Tracks in-flight same-tab unmount cleanups keyed by `vaultId:sessionId` so
 * an immediate remount waits for the departing component's lease release
 * without weakening cross-tab lease exclusion.
 */
const pendingSameTabCleanups = new Map<string, Promise<void>>();

const inertSoloEsserPort: AdventureEsserPort = {
  isActive: () => false,
  promptContext: () => undefined,
  runCheck: async () => ({ ok: false, reason: "esser-inactive" }),
  applyLedgerEntry: async () => ({ ok: false, reason: "esser-inactive" }),
};

function createEmptyContextService(): AdventureContextService {
  return new AdventureContextService({
    async getById() {
      return null;
    },
    async search() {
      return [];
    },
  });
}

function createIsolatedVaultToolExecutor(
  vaultId: string,
  session?: AdventureSession,
) {
  return createAdventureVaultToolExecutor(
    vaultId,
    {
      activeVaultId: vaultId,
      isInitialized: true,
      entities: {},
      allEntities: [],
      inboundConnections: {},
      defaultVisibility: "visible",
      isGuest: false,
    },
    null,
    undefined,
    session,
  );
}

/**
 * Non-creating OPFS handle resolver so visiting `/play/solo` never creates
 * empty vault directories on disk.
 */
function createSoloVaultHandleSource(
  getRoot: () => FileSystemDirectoryHandle | undefined = () =>
    vaultRegistry.rootHandle,
): VaultHandleSource {
  return {
    async getSpecificVaultHandle(vaultId) {
      const root = getRoot();
      if (!vaultId || !root) return undefined;
      try {
        const vaultsDir = await root.getDirectoryHandle("vaults", {
          create: false,
        });
        return await vaultsDir.getDirectoryHandle(vaultId, { create: false });
      } catch (cause) {
        if (
          cause &&
          typeof cause === "object" &&
          "name" in cause &&
          cause.name === "NotFoundError"
        ) {
          return undefined;
        }
        throw cause;
      }
    },
  };
}

/** Shared Oracle settings adapter persisted in IndexedDB and synced across tabs. */
function createDefaultSoloSettings(): SoloAiSettingsPort {
  const service = new OracleSettingsService();
  let initPromise: Promise<void> | null = null;
  return {
    get apiKey() {
      return service.apiKey;
    },
    get effectiveApiKey() {
      return service.effectiveApiKey;
    },
    get modelName() {
      return service.modelName;
    },
    get connectionMode() {
      return service.connectionMode;
    },
    init() {
      initPromise ??= service
        .init(entityDb as Parameters<OracleSettingsService["init"]>[0])
        .catch((error: unknown) => {
          initPromise = null;
          throw error;
        });
      return initPromise;
    },
    setKey(key) {
      return service.setKey(key);
    },
    clearKey() {
      return service.clearKey();
    },
  };
}

function wrapRepositoryForWriteErrors(
  repo: AdventureSessionRepository,
  onWriteStart: () => void,
  onWriteError: (error: unknown) => void,
): AdventureSessionRepository {
  const trackedMethods = new Set(["save", "savePinned", "archive"]);
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (typeof prop === "string" && trackedMethods.has(prop)) {
        return async (...args: unknown[]) => {
          onWriteStart();
          try {
            const result = await Reflect.apply(value, target, args);
            if (
              result &&
              typeof result === "object" &&
              "ok" in result &&
              "error" in result &&
              result.ok === false
            ) {
              onWriteError(result.error);
            }
            return result;
          } catch (cause) {
            onWriteError(cause);
            throw cause;
          }
        };
      }
      return value.bind(target);
    },
  });
}

async function defaultBootstrapStorage(hasTarget = false): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.getDirectory !== "function"
  ) {
    if (hasTarget) {
      throw new SoloSaveError(
        "storage-unavailable",
        "Local storage on this device is unavailable right now.",
      );
    }
    return;
  }
  await vaultRegistry.init({ createDefault: false });
  configureAdventureRepository(createSoloVaultHandleSource());
}

function recoverablePhaseFor(
  session: AdventureSession | null,
): AdventureManager["phase"] {
  if (!session) return "idle";
  if (session.pendingRoll?.suppliedOutcome) return "ready-to-resolve";
  if (session.pendingRoll) return "awaiting-roll";
  return "ready";
}

function sessionKey(vaultId: string, sessionId: string): string {
  return `${vaultId}:${sessionId}`;
}

export interface SoloAdventureBootOptions {
  target?: SoloSessionIdentity | null;
  vaultId?: string | null;
  incomingLaunch?: SoloLaunchIntent | null;
}

export interface SoloAdventureSessionControllerDeps {
  repository?: AdventureSessionRepository;
  authority?: AdventureControlAuthority;
  coordinator?: AdventureControlCoordinator;
  generation?: AdventureManagerDependencies["generation"];
  ooc?: AdventureManagerDependencies["ooc"];
  summary?: AdventureManagerDependencies["summary"];
  clearGenerationInteraction?: AdventureManagerDependencies["clearGenerationInteraction"];
  confirmGenerationInteraction?: AdventureManagerDependencies["confirmGenerationInteraction"];
  packages?: AdventureManagerDependencies["packages"];
  context?: AdventureContextService;
  now?: AdventureManagerDependencies["now"];
  dice?: AdventureManagerDependencies["dice"];
  idGenerator?: AdventureManagerDependencies["idGenerator"];
  artworkCatalogue?: AdventureManagerDependencies["artworkCatalogue"];
  warmArtworkCatalogue?: AdventureManagerDependencies["warmArtworkCatalogue"];
  createVaultToolExecutor?: AdventureManagerDependencies["createVaultToolExecutor"];
  esser?: AdventureEsserPort;
  policy?: SoloAiPolicyPort;
  settings?: SoloAiSettingsPort;
  isStorageAiEnabled?: () => boolean;
  isGuest?: () => boolean;
  isOnline?: () => boolean;
  requireApiKey?: () => boolean;
  bootstrapStorage?: (hasTarget?: boolean) => Promise<void>;
  getDefaultVaultId?: () => string | null;
  saveStore?: SoloAdventureSaveStore;
  packageRepository?: Pick<
    AdventurePackageRepository,
    "saveApprovedJson" | "loadStored"
  >;
  pendingPackages?: Pick<
    PendingAdventurePackageService,
    "peek" | "clear" | "clearIfOwned"
  >;
  fetchPublished?: (
    packageId: string,
  ) => Promise<{ ok: true; raw: unknown } | { ok: false; error: string }>;
}

function resolveOptionalManagerDeps(deps: SoloAdventureSessionControllerDeps) {
  return {
    ...(deps.packages ? { packages: deps.packages } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.dice ? { dice: deps.dice } : {}),
    ...(deps.idGenerator ? { idGenerator: deps.idGenerator } : {}),
  };
}

function resolveLaunchDeps(deps: SoloAdventureSessionControllerDeps) {
  return {
    packageRepository: deps.packageRepository ?? adventurePackageRepository,
    pendingPackages: deps.pendingPackages ?? pendingAdventurePackageService,
    fetchPublished:
      deps.fetchPublished ??
      ((packageId: string) =>
        fetchPublishedAdventurePackage(packageId, basePath())),
    createNonce: deps.idGenerator ?? (() => globalThis.crypto.randomUUID()),
  };
}

function buildCoreManagerDeps(
  deps: SoloAdventureSessionControllerDeps,
  repository: AdventureSessionRepository,
  authority: AdventureControlAuthority,
  isVaultCurrent: (vaultId: string) => boolean,
): AdventureManagerDependencies {
  return {
    repository,
    authority,
    coordinator: deps.coordinator ?? new AdventureControlCoordinator(authority),
    clearGenerationInteraction:
      deps.clearGenerationInteraction ?? clearDefaultGenerationInteraction,
    confirmGenerationInteraction:
      deps.confirmGenerationInteraction ?? confirmDefaultGenerationInteraction,
    context: deps.context ?? createEmptyContextService(),
    artworkCatalogue: deps.artworkCatalogue ?? (() => []),
    warmArtworkCatalogue: deps.warmArtworkCatalogue ?? (() => {}),
    createVaultToolExecutor:
      deps.createVaultToolExecutor ?? createIsolatedVaultToolExecutor,
    subscribeVaultSwitch: () => () => {},
    isVaultCurrent,
    esser: deps.esser ?? inertSoloEsserPort,
    autoResumeRecordedRoll: false,
    ...resolveOptionalManagerDeps(deps),
  };
}

function isMissingSessionError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const rec = cause as { name?: unknown; message?: unknown };
  return (
    String(rec.name ?? "") === "NotFoundError" ||
    /NotFoundError|not found|vault-not-open/i.test(String(rec.message ?? ""))
  );
}

/** Shared handler bindings for `SoloAdventureRecovery` across solo surfaces. */
export function buildSoloRecoveryHandlers(
  controller: SoloAdventureSessionController,
) {
  return {
    onEnableAi: () => controller.enableAi(),
    onSaveApiKey: (key: string) => controller.saveApiKey(key),
    onUseSharedAi: () => controller.useSharedAi(),
    onRetry: () => controller.retryRecovery(),
    onReload: async () => {
      await controller.reloadPreservingDraft();
    },
    onDismiss: () => controller.dismissRecovery(),
  };
}

/**
 * Binds the dedicated solo adventure view to `AdventureManager` and
 * `AdventureSessionRepository`, keeping manual `soloSessionStore` completely
 * separate from Oracle adventure persistence.
 */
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
  handoffError = $state<string | null>(null);
  launchingId = $state<string | null>(null);
  cancellingStart = $state(false);
  aiDisclosureAccepted = $state(false);

  private readonly derivedPlayerView = $derived.by<SoloPlayerView | null>(
    () => {
      const session = this.session;
      if (!session) return null;
      return deriveSoloPlayerView({
        session,
        sourcePackage: this.sourcePackage,
      });
    },
  );

  private readonly policy: SoloAiPolicyPort;
  private readonly settings: SoloAiSettingsPort;
  private readonly isStorageAiEnabled: () => boolean;
  private readonly isGuestMode: () => boolean;
  private readonly isOnline: () => boolean;
  private readonly requireApiKey: () => boolean;
  private readonly bootstrapStorage: (hasTarget?: boolean) => Promise<void>;
  private readonly saveStore: SoloAdventureSaveStore;
  private readonly packageRepository: Pick<
    AdventurePackageRepository,
    "saveApprovedJson" | "loadStored"
  >;
  private readonly pendingPackages: Pick<
    PendingAdventurePackageService,
    "peek" | "clear" | "clearIfOwned"
  >;
  private readonly fetchPublished: (
    packageId: string,
  ) => Promise<{ ok: true; raw: unknown } | { ok: false; error: string }>;
  private readonly createNonce: () => string;

  private disposed = false;
  private guestBlocked = false;
  private openRequest = 0;
  private reloadRequest = 0;
  private activeReloadToken: number | null = null;
  private activeReloadTask: Promise<boolean> | null = null;
  private activeReloadIdentity: SoloSessionIdentity | null = null;
  completionMutationPending = $state(false);
  switchingToFullGm = $state(false);
  private completionMutationTask: Promise<unknown> | null = null;
  private cancelledRecordedRollId: string | null = null;
  private settingsInitSucceeded = false;
  private boundVaultId: string | null = null;
  private activeSessionKey: string | null = null;
  private lastProviderError: unknown = null;
  private lastSaveError: unknown = null;
  private nextLibraryCursor: SoloLibraryCursor | null = null;
  private lastBootOptions: SoloAdventureBootOptions = {};
  private destroyPromise: Promise<void> | null = null;
  private startInFlight: Promise<boolean> | null = null;
  private startSettling: Promise<void> | null = null;
  private startCancelReason: "user" | "abort" | null = null;
  private startToken = 0;
  private startAbortController: AbortController | null = null;
  private activeStartSeed: SoloResolvedStartSeed | null = null;
  private lastStartSeed: SoloResolvedStartSeed | null = null;
  private storageBootstrapped = false;
  private activeTurnTask: Promise<void> | null = null;
  private switchAttempt = 0;
  private launchRequest = 0;
  private launchAbortController: AbortController | null = null;
  private pendingOpening: {
    draftKey: string;
    vaultId: string;
    sessionId: string;
    seed: SoloResolvedStartSeed;
  } | null = null;
  private pendingPackageOpening: {
    vaultId: string;
    sessionId: string | null;
    hash: string;
    pkg: AdventureJsonV1;
    ownerToken?: string;
  } | null = null;

  constructor(deps: SoloAdventureSessionControllerDeps = {}) {
    this.repository = deps.repository ?? adventureSessionRepository;
    const authority = deps.authority ?? adventureControlAuthority;
    this.policy = deps.policy ?? discoveryPolicyStore;
    this.settings = deps.settings ?? createDefaultSoloSettings();
    this.settingsInitSucceeded = typeof this.settings.init !== "function";
    this.isStorageAiEnabled = deps.isStorageAiEnabled ?? (() => isAIEnabled());
    this.isGuestMode = deps.isGuest ?? (() => sessionModeStore.isGuestMode);
    this.isOnline =
      deps.isOnline ??
      (() => typeof navigator === "undefined" || navigator.onLine !== false);
    this.requireApiKey = deps.requireApiKey ?? (() => false);
    this.bootstrapStorage = deps.bootstrapStorage ?? defaultBootstrapStorage;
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

    const trackedRepository = wrapRepositoryForWriteErrors(
      this.repository,
      () => {
        this.lastSaveError = null;
      },
      (error) => {
        this.lastSaveError = error;
      },
    );

    this.manager = new AdventureManager({
      ...buildCoreManagerDeps(
        deps,
        trackedRepository,
        authority,
        (vaultId) =>
          !this.disposed &&
          !this.isGuestBlocked() &&
          this.boundVaultId === vaultId,
      ),
      generation: this.wrapGeneration(
        deps.generation ?? defaultGenerationService(),
      ),
      ooc: this.wrapOoc(deps.ooc ?? defaultOocService()),
      summary: this.wrapSummary(deps.summary ?? defaultSummaryService()),
    });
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
    const session = this.manager.session;
    if (!session) return null;
    if (!artworkReveals || artworkReveals.size === 0) {
      return this.derivedPlayerView;
    }
    return deriveSoloPlayerView({
      session,
      sourcePackage: this.sourcePackage,
      artworkReveals,
    });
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

  setAiDisclosureAccepted(accepted: boolean): void {
    this.aiDisclosureAccepted = accepted;
    if (accepted) this.startError = null;
  }

  get hasUnsavedProgress(): boolean {
    return this.effectiveRecovery?.kind === "storage-write-failed";
  }

  private isAiBlocked(): boolean {
    return this.policy.aiDisabled || !this.isStorageAiEnabled();
  }

  get effectiveRecovery(): SoloRecoveryState | null {
    if (this.recovery) {
      return this.recovery.kind === "ai-disabled" && !this.isAiBlocked()
        ? null
        : this.recovery;
    }
    if (this.manager.session && !this.manager.readOnly && this.isAiBlocked()) {
      return buildSoloRecoveryState("ai-disabled", {
        target: this.manager.composerMode === "ooc" ? "ooc" : "play",
        hasPersonalKey: this.hasPersonalKey,
      });
    }
    if (
      this.manager.session &&
      !this.manager.readOnly &&
      this.settingsLoadFailed
    ) {
      return buildSoloRecoveryState("settings-unavailable", {
        target: this.manager.session.pendingRoll?.suppliedOutcome
          ? "roll"
          : "play",
        hasPersonalKey: false,
      });
    }
    return null;
  }

  get capabilities(): SoloAdventureCapabilities {
    if (this.isGuestBlocked()) return {};
    const active = this.activeEntry;
    return {
      ...(active
        ? {
            continueAdventure: {
              available: true,
              title: active.entry.title,
              location: active.entry.lastLocation,
              onSelect: () => {
                void this.openSession(active.vaultId, active.entry.id);
              },
            },
          }
        : {}),
      startNew: {
        available: true,
        onSelect: () => this.openStartForm(),
      },
      chooseAdventure: {
        available: true,
        onSelect: () => this.openChooser(),
      },
      surpriseMe: {
        available: true,
        onSelect: () => {
          void this.startSurpriseAdventure();
        },
      },
    };
  }

  private isGuestBlocked(): boolean {
    return this.guestBlocked || this.isGuestMode();
  }

  private cancelActiveReload(): void {
    this.reloadRequest += 1;
    this.activeReloadToken = null;
    this.reloading = false;
  }

  private isReloadCurrent(token: number): boolean {
    return (
      !this.disposed && !this.isGuestBlocked() && token === this.reloadRequest
    );
  }

  private evaluateEligibility() {
    return evaluateSoloAiEligibility({
      isGuest: this.isGuestBlocked(),
      aiDisabled: this.policy.aiDisabled,
      storageAiEnabled: this.isStorageAiEnabled(),
      settingsReady: !this.settingsLoadFailed && this.settingsInitSucceeded,
      online: this.isOnline(),
      connectionMode: this.settings.connectionMode,
      effectiveApiKey: this.settings.effectiveApiKey,
      requireApiKey: this.requireApiKey(),
    });
  }

  private async runGuarded<Options extends object, Result>(
    signal: AbortSignal | undefined,
    options: Options | undefined,
    invoke: (
      mergedOptions: Options & { apiKey?: string; modelName?: string },
    ) => Promise<Result>,
  ): Promise<Result> {
    if (this.isGuestBlocked()) {
      const err = new SoloAiEligibilityError("guest-mode");
      this.lastProviderError = err;
      throw err;
    }
    if (!this.settingsInitSucceeded) {
      await this.tryInitSettings();
    }
    const kind = this.evaluateEligibility();
    if (kind) {
      const err = new SoloAiEligibilityError(kind);
      this.lastProviderError = err;
      throw err;
    }
    const mergedOptions = {
      ...(options ?? ({} as Options)),
      ...resolveSoloAiRequestOptions(this.settings),
    };
    try {
      return await invoke(mergedOptions);
    } catch (cause) {
      if (!isAbort(cause, signal)) this.lastProviderError = cause;
      throw cause;
    }
  }

  private wrapGeneration(
    service: NonNullable<AdventureManagerDependencies["generation"]>,
  ): NonNullable<AdventureManagerDependencies["generation"]> {
    return {
      generate: (request, options) =>
        this.runGuarded(options?.signal ?? request.signal, options, (merged) =>
          service.generate(request, merged),
        ),
    };
  }

  private wrapOoc(
    service: NonNullable<AdventureManagerDependencies["ooc"]>,
  ): NonNullable<AdventureManagerDependencies["ooc"]> {
    return {
      ask: (request, options) =>
        this.runGuarded(options?.signal, options, (merged) =>
          service.ask(request, merged),
        ),
    };
  }

  private wrapSummary(
    service: NonNullable<AdventureManagerDependencies["summary"]>,
  ): NonNullable<AdventureManagerDependencies["summary"]> {
    return {
      summarize: async (request, options) => {
        if (this.isGuestBlocked()) {
          throw new SoloAiEligibilityError("guest-mode");
        }
        if (!this.settingsInitSucceeded) {
          await this.tryInitSettings();
        }
        const kind = this.evaluateEligibility();
        if (kind) throw new SoloAiEligibilityError(kind);
        const mergedOptions = {
          ...options,
          ...resolveSoloAiRequestOptions(this.settings),
        };
        return service.summarize(request, mergedOptions);
      },
    };
  }

  private classifyFailure(
    target: SoloRecoveryTarget,
    rawMessage: string | null,
  ): SoloRecoveryState {
    return classifySoloAdventureError({
      error: this.lastSaveError ?? this.lastProviderError,
      rawMessage,
      aiDisabled: this.policy.aiDisabled,
      storageAiEnabled: this.isStorageAiEnabled(),
      online: this.isOnline(),
      hasPersonalKey: this.hasPersonalKey,
      target,
    });
  }

  private resetErrorState(): void {
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.loadMoreError = null;
    this.confirmExitWithUnsaved = false;
    this.manager.errorMessage = null;
    this.manager.oocErrorMessage = null;
    if (this.manager.phase === "error") {
      this.manager.phase = recoverablePhaseFor(this.manager.session);
    }
  }

  private checkActionEligibility(target: SoloRecoveryTarget): boolean {
    const kind = this.evaluateEligibility();
    if (!kind) return true;
    this.recovery = buildSoloRecoveryState(kind, {
      target,
      hasPersonalKey: this.hasPersonalKey,
    });
    return false;
  }

  private isBusy(): boolean {
    return (
      this.reloading ||
      this.completionMutationPending ||
      this.manager.phase === "generating" ||
      Boolean(this.manager.oocGenerating) ||
      Boolean(this.manager.rollMutationPending)
    );
  }

  private captureDraftSnapshot() {
    return {
      draft: this.manager.draft,
      oocDraft: this.manager.oocDraft,
      composerMode: this.manager.composerMode,
    };
  }

  private restoreDraftSnapshot(snapshot: {
    draft: string;
    oocDraft: string;
    composerMode: "play" | "ooc";
  }): void {
    this.manager.draft = snapshot.draft;
    this.manager.oocDraft = snapshot.oocDraft;
    this.manager.setComposerMode(snapshot.composerMode);
  }

  private async tryInitSettings(): Promise<boolean> {
    if (!this.settings.init) {
      this.settingsInitSucceeded = true;
      this.settingsLoadFailed = false;
      return true;
    }
    try {
      await this.settings.init();
      this.settingsInitSucceeded = true;
      this.settingsLoadFailed = false;
      return true;
    } catch (cause) {
      console.warn("[SoloAdventure] Failed to load AI settings", cause);
      this.settingsInitSucceeded = false;
      this.settingsLoadFailed = true;
      return false;
    }
  }

  private async tryBootstrapStorage(
    request: number,
    hasTarget: boolean,
  ): Promise<boolean> {
    try {
      await this.bootstrapStorage(hasTarget);
      this.storageBootstrapped = true;
      return this.isOpenCurrent(request);
    } catch {
      if (!this.isOpenCurrent(request)) return false;
      if (this.manager.session) {
        await this.manager.close().catch(() => {});
        if (!this.isOpenCurrent(request)) return false;
        this.boundVaultId = null;
        this.activeSessionKey = null;
      }
      this.activeEntry = null;
      this.loadError =
        "Local storage on this device is unavailable right now. Check browser storage permissions and try again.";
      this.status = "error";
      return false;
    }
  }

  async enterGuestMode(): Promise<void> {
    this.guestBlocked = true;
    this.openRequest += 1;
    this.launchRequest += 1;
    this.pendingPackageOpening = null;
    this.abortLaunchController();
    this.cancelActiveReload();
    this.abortActiveStart({ clearPending: true, closeView: true });
    this.aiDisclosureAccepted = false;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.loadError = null;
    this.closeError = null;
    this.activeEntry = null;
    this.savedAdventures = [];
    this.hasMoreSavedAdventures = false;
    this.loadingMoreSavedAdventures = false;
    this.loadMoreError = null;
    this.confirmExitWithUnsaved = false;
    this.nextLibraryCursor = null;
    this.missingSave = null;
    this.boundVaultId = null;
    this.activeSessionKey = null;
    this.lastBootOptions = {};
    await this.manager.close().catch(() => {});
    this.sourcePackage = null;
  }

  async boot(options: SoloAdventureBootOptions = {}): Promise<void> {
    if (this.disposed) return;
    if (this.isGuestMode()) {
      await this.enterGuestMode();
      return;
    }
    this.guestBlocked = false;
    this.cancelActiveReload();
    this.abortActiveStart({ closeView: true });
    const request = ++this.openRequest;
    this.lastBootOptions = options;
    this.loadError = null;
    this.closeError = null;
    this.loadMoreError = null;
    this.confirmExitWithUnsaved = false;
    this.status = "loading";

    await this.tryInitSettings();
    if (!this.isOpenCurrent(request)) return;
    if (!(await this.tryBootstrapStorage(request, Boolean(options.target)))) {
      return;
    }
    if (!this.isOpenCurrent(request)) return;

    if (options.target) {
      await this.openSessionInternal(
        options.target.vaultId,
        options.target.sessionId,
      );
      return;
    }
    if (this.manager.session) {
      await this.manager.close().catch(() => {});
      this.sourcePackage = null;
      if (!this.isOpenCurrent(request)) return;
      this.boundVaultId = null;
      this.activeSessionKey = null;
    }
    await this.refreshLibrary(request);
    if (!this.isOpenCurrent(request)) return;
    if (options.incomingLaunch) {
      await this.handleIncomingLaunch(options.incomingLaunch, request);
    }
  }

  async retryBoot(): Promise<void> {
    await this.boot(this.lastBootOptions);
  }

  private isLibraryRequestCurrent(request?: number): boolean {
    if (this.disposed || this.isGuestBlocked()) return false;
    return request === undefined || this.isOpenCurrent(request);
  }

  private applyLibraryListing(
    listing: Awaited<ReturnType<SoloAdventureSaveStore["listSavedAdventures"]>>,
  ): void {
    this.savedAdventures = listing.items;
    this.hasMoreSavedAdventures = listing.hasMore;
    this.nextLibraryCursor = listing.nextCursor;
    this.loadMoreError = null;
    this.missingSave = listing.missingLastPlayed;
    this.activeEntry = listing.continueItem
      ? {
          vaultId: listing.continueItem.vaultId,
          entry: listing.continueItem.entry,
        }
      : null;
    if (!this.manager.session) this.status = "ready";
  }

  async refreshLibrary(request?: number): Promise<void> {
    if (!this.isLibraryRequestCurrent(request)) return;
    try {
      const listing = await this.saveStore.listSavedAdventures({
        cursor: null,
        limit: SOLO_LIBRARY_PAGE_SIZE,
      });
      if (!this.isLibraryRequestCurrent(request)) return;
      this.applyLibraryListing(listing);
    } catch (cause) {
      if (!this.isLibraryRequestCurrent(request)) return;
      this.activeEntry = null;
      this.hasMoreSavedAdventures = false;
      this.nextLibraryCursor = null;
      this.loadError =
        cause instanceof SoloSaveError
          ? cause.message
          : "Unable to read your saved solo adventures right now.";
      if (!this.manager.session) this.status = "error";
    }
  }

  async loadMoreSavedAdventures(): Promise<void> {
    if (
      this.loadingMoreSavedAdventures ||
      !this.hasMoreSavedAdventures ||
      !this.isLibraryRequestCurrent()
    ) {
      return;
    }
    const request = this.openRequest;
    this.loadingMoreSavedAdventures = true;
    this.loadMoreError = null;
    try {
      const page = await this.saveStore.listSavedAdventures({
        cursor: this.nextLibraryCursor,
        limit: SOLO_LIBRARY_PAGE_SIZE,
      });
      if (!this.isOpenCurrent(request)) return;
      const seen = new Set(
        this.savedAdventures.map((item) => `${item.vaultId}:${item.entry.id}`),
      );
      const appended = page.items.filter((item) => {
        const key = `${item.vaultId}:${item.entry.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      this.savedAdventures = [...this.savedAdventures, ...appended];
      this.hasMoreSavedAdventures = page.hasMore;
      this.nextLibraryCursor = page.nextCursor;
    } catch (cause) {
      if (!this.isOpenCurrent(request)) return;
      this.loadMoreError =
        cause instanceof SoloSaveError
          ? cause.message
          : "Unable to load more saved adventures right now.";
    } finally {
      this.loadingMoreSavedAdventures = false;
    }
  }

  async exportBackup(vaultId: string, sessionId: string) {
    return this.saveStore.exportSessionBackup(vaultId, sessionId);
  }

  dismissMissingSave(): void {
    if (!this.missingSave) return;
    this.saveStore.clearMissingLastPlayed(this.missingSave);
    this.missingSave = null;
  }

  private isOpenCurrent(request: number, reloadToken?: number): boolean {
    return (
      !this.disposed &&
      !this.isGuestBlocked() &&
      request === this.openRequest &&
      (reloadToken === undefined || this.isReloadCurrent(reloadToken))
    );
  }

  private matchesOpenedSession(vaultId: string, sessionId: string): boolean {
    return (
      this.manager.session?.id === sessionId &&
      this.manager.session.vaultId === vaultId
    );
  }

  private failOpenSession(missing = false): false {
    this.boundVaultId = null;
    this.activeSessionKey = null;
    this.loadError = missing
      ? "This saved adventure could not be found on this device. No replacement save was created."
      : "Unable to open this solo adventure. Check that the saved session is still available on this device and try again.";
    this.status = "error";
    return false;
  }

  private async prepareOpen(
    vaultId: string,
    sessionId: string,
    request: number,
    reloadToken?: number,
  ): Promise<boolean> {
    const key = sessionKey(vaultId, sessionId);
    const pendingCleanup = pendingSameTabCleanups.get(key);
    if (pendingCleanup) {
      await pendingCleanup;
      if (!this.isOpenCurrent(request, reloadToken)) return false;
    }
    if (
      this.manager.session &&
      !this.matchesOpenedSession(vaultId, sessionId)
    ) {
      await this.manager.close().catch(() => {});
      this.sourcePackage = null;
      if (!this.isOpenCurrent(request, reloadToken)) return false;
    }
    this.boundVaultId = vaultId;
    this.activeSessionKey = key;
    return true;
  }

  private async failUnavailablePackage(
    vaultId: string,
    sessionId: string,
    request: number,
    reloadToken?: number,
  ): Promise<false> {
    if (
      !this.isOpenCurrent(request, reloadToken) ||
      !this.matchesOpenedSession(vaultId, sessionId)
    ) {
      return false;
    }
    const expectedKey = sessionKey(vaultId, sessionId);
    await this.manager.close().catch(() => {});
    if (
      !this.isOpenCurrent(request, reloadToken) ||
      this.activeSessionKey !== expectedKey ||
      this.boundVaultId !== vaultId
    ) {
      return false;
    }
    this.sourcePackage = null;
    this.boundVaultId = null;
    this.activeSessionKey = null;
    this.loadError =
      "The adventure package for this saved session is unavailable on this device.";
    this.status = "error";
    return false;
  }

  private async loadSourcePackageForOpen(
    vaultId: string,
    sessionId: string,
    request: number,
    reloadToken?: number,
  ): Promise<boolean> {
    const pkg = await this.manager.loadSourcePackage().catch(() => null);
    if (
      !this.isOpenCurrent(request, reloadToken) ||
      !this.matchesOpenedSession(vaultId, sessionId)
    ) {
      return false;
    }
    this.sourcePackage = pkg;
    const session = this.manager.session;
    if ((session?.sourcePackage || session?.packageProgress) && !pkg) {
      return this.failUnavailablePackage(
        vaultId,
        sessionId,
        request,
        reloadToken,
      );
    }
    return true;
  }

  private async finishOpenSession(
    vaultId: string,
    sessionId: string,
    request: number,
    reloadToken?: number,
  ): Promise<boolean> {
    if (!this.matchesOpenedSession(vaultId, sessionId)) {
      return this.failOpenSession();
    }
    if (this.manager.phase === "package-unavailable") {
      return this.failUnavailablePackage(
        vaultId,
        sessionId,
        request,
        reloadToken,
      );
    }
    if (
      !(await this.loadSourcePackageForOpen(
        vaultId,
        sessionId,
        request,
        reloadToken,
      ))
    ) {
      return false;
    }
    this.missingSave = null;
    this.saveStore.recordSessionOpened(
      vaultId,
      sessionId,
      this.manager.session?.updatedAt,
    );
    this.status = "playing";
    return true;
  }

  async openSession(vaultId: string, sessionId: string): Promise<boolean> {
    if (this.disposed || this.isGuestBlocked()) return false;
    this.cancelActiveReload();
    this.abortActiveStart({ closeView: true });
    return this.openSessionInternal(vaultId, sessionId);
  }

  private async verifySoloVaultAccess(
    vaultId: string,
    request: number,
    reloadToken?: number,
  ): Promise<boolean> {
    const allowed = await this.saveStore
      .isSoloVault(vaultId)
      .catch(() => false);
    if (!this.isOpenCurrent(request, reloadToken)) return false;
    if (!allowed) return this.failOpenSession(true);
    return true;
  }

  private async openSessionInternal(
    vaultId: string,
    sessionId: string,
    reloadToken?: number,
  ): Promise<boolean> {
    if (this.disposed || this.isGuestBlocked()) return false;
    if (
      this.matchesOpenedSession(vaultId, sessionId) &&
      !this.manager.readOnly
    ) {
      this.status = "playing";
      return true;
    }

    const request = ++this.openRequest;
    this.lastBootOptions = {
      ...this.lastBootOptions,
      target: { vaultId, sessionId },
    };
    this.loadError = null;
    this.closeError = null;
    this.loadMoreError = null;
    this.confirmExitWithUnsaved = false;
    if (reloadToken === undefined) {
      this.cancelledRecordedRollId = null;
    }
    this.recovery = null;
    this.status = "loading";

    if (
      !(await this.verifySoloVaultAccess(vaultId, request, reloadToken)) ||
      !(await this.prepareOpen(vaultId, sessionId, request, reloadToken))
    ) {
      return false;
    }
    try {
      await this.manager.open(vaultId, sessionId, () =>
        this.isOpenCurrent(request, reloadToken),
      );
      if (!this.isOpenCurrent(request, reloadToken)) {
        if (this.disposed) await this.manager.destroy().catch(() => {});
        return false;
      }
      return await this.finishOpenSession(
        vaultId,
        sessionId,
        request,
        reloadToken,
      );
    } catch (cause) {
      return this.isOpenCurrent(request, reloadToken)
        ? this.failOpenSession(isMissingSessionError(cause))
        : false;
    }
  }

  private canRunTurnAction(): boolean {
    return (
      !this.disposed &&
      !this.isGuestBlocked() &&
      Boolean(this.manager.session) &&
      !this.manager.readOnly &&
      !this.isBusy()
    );
  }

  private canRetryOpening(): boolean {
    const session = this.manager.session;
    return (
      !this.disposed &&
      !this.isGuestBlocked() &&
      Boolean(session) &&
      !this.manager.readOnly &&
      session!.turns.length === 0 &&
      !session!.pendingRoll &&
      this.manager.phase !== "generating"
    );
  }

  private canResolvePendingRoll(): boolean {
    return (
      !this.disposed &&
      !this.isGuestBlocked() &&
      Boolean(this.manager.session?.pendingRoll?.suppliedOutcome) &&
      !this.manager.readOnly &&
      !this.isBusy()
    );
  }

  private settlePhaseRecovery(target: SoloRecoveryTarget): void {
    if (this.disposed) return;
    if (this.manager.phase === "error" || this.manager.phase === "offline") {
      this.recovery = this.classifyFailure(target, this.manager.errorMessage);
    }
  }

  private async ensureSettingsBeforeAction(): Promise<void> {
    if (!this.settingsInitSucceeded && !this.settingsLoadFailed) {
      await this.tryInitSettings();
    }
  }

  private recordCommitIfAdvanced(prevRevision: number): void {
    const current = this.manager.session;
    if (
      !this.disposed &&
      current &&
      current.revision > prevRevision &&
      !this.lastSaveError
    ) {
      this.confirmExitWithUnsaved = false;
      this.saveStore.markCampaignCommitted(
        current.vaultId,
        current.id,
        current.updatedAt,
      );
    }
  }

  get isTurnInFlight(): boolean {
    return (
      Boolean(this.activeTurnTask) ||
      Boolean(this.activeReloadTask) ||
      Boolean(this.completionMutationTask) ||
      this.isBusy()
    );
  }

  private async runTrackedTurn(
    action: () => Promise<void>,
    afterCommit?: () => void,
  ): Promise<void> {
    const run = (async () => {
      const prevRevision = this.manager.session?.revision ?? -1;
      this.recovery = null;
      this.lastProviderError = null;
      this.lastSaveError = null;
      await action();
      this.recordCommitIfAdvanced(prevRevision);
      afterCommit?.();
    })();
    this.activeTurnTask = run;
    try {
      await run;
    } finally {
      if (this.activeTurnTask === run) {
        this.activeTurnTask = null;
      }
    }
  }

  async submitPlayAction(action?: string): Promise<void> {
    if (!this.canRunTurnAction() || this.manager.session?.pendingRoll) return;
    const text = action ?? this.manager.draft;
    if (!text.trim()) return;
    this.manager.draft = text;
    await this.ensureSettingsBeforeAction();
    if (
      !this.canRunTurnAction() ||
      Boolean(this.manager.session?.pendingRoll) ||
      !this.checkActionEligibility("play")
    ) {
      return;
    }

    await this.runTrackedTurn(
      () => this.manager.submitAction(text, true),
      () => this.settlePhaseRecovery("play"),
    );
  }

  private async runOocAction(run: () => Promise<void>): Promise<void> {
    await this.ensureSettingsBeforeAction();
    if (!this.canRunTurnAction() || !this.checkActionEligibility("ooc")) {
      return;
    }

    await this.runTrackedTurn(run, () => {
      if (
        !this.disposed &&
        !this.isGuestBlocked() &&
        this.manager.oocErrorMessage
      ) {
        this.recovery = this.classifyFailure(
          "ooc",
          this.manager.oocErrorMessage,
        );
      }
    });
  }

  async submitAskGm(question?: string): Promise<void> {
    if (!this.canRunTurnAction()) return;
    const text = question ?? this.manager.oocDraft;
    if (!text.trim()) return;
    this.manager.oocDraft = text;
    await this.runOocAction(() => this.manager.submitOocQuestion(text, true));
  }

  async retryOocQuestion(exchangeId: string): Promise<void> {
    if (!this.canRunTurnAction()) return;
    await this.runOocAction(() => this.manager.retryOocQuestion(exchangeId));
  }

  async retryOpening(): Promise<void> {
    if (!this.canRetryOpening()) return;
    await this.ensureSettingsBeforeAction();
    if (!this.canRetryOpening() || !this.checkActionEligibility("opening")) {
      return;
    }

    await this.runTrackedTurn(
      () => this.manager.retryOpening(),
      () => {
        this.settlePhaseRecovery("opening");
        const pendingPkg = this.pendingPackageOpening;
        const current = this.manager.session;
        const matchesPending =
          pendingPkg &&
          current &&
          current.turns.length > 0 &&
          current.vaultId === pendingPkg.vaultId &&
          (pendingPkg.sessionId === null ||
            current.id === pendingPkg.sessionId) &&
          current.sourcePackage?.hash === pendingPkg.hash;
        if (matchesPending) {
          this.pendingPackageOpening = null;
          this.sourcePackage = pendingPkg.pkg;
          this.saveStore.markCampaignCommitted(
            pendingPkg.vaultId,
            current.id,
            current.updatedAt,
          );
          if (pendingPkg.ownerToken) {
            this.saveStore.recordLaunchedToken(pendingPkg.ownerToken, {
              vaultId: pendingPkg.vaultId,
              sessionId: current.id,
            });
            this.pendingPackages.clearIfOwned(pendingPkg.ownerToken);
          }
          this.chooserOpen = false;
          this.handoffPrompt = null;
          this.handoffError = null;
          this.recovery = null;
          this.activeSessionKey = sessionKey(pendingPkg.vaultId, current.id);
          this.status = "playing";
        }
      },
    );
  }

  cancelPendingSwitch(): void {
    this.switchAttempt += 1;
  }

  private async awaitRollMutationIfPending(
    attempt: number,
    cancelMode = false,
  ): Promise<void> {
    while (
      this.manager.rollMutationPending &&
      attempt === this.switchAttempt &&
      !this.disposed
    ) {
      if (cancelMode && this.manager.phase === "generating") {
        this.cancel();
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }

  private async settleInFlightForSwitch(
    mode: SoloSwitchMode,
    attempt: number,
    onWaitingChange?: (waiting: boolean) => void,
  ): Promise<boolean> {
    if (!this.isTurnInFlight) return true;
    if (mode === "cancel") {
      this.cancelActiveReload();
      this.cancel();
      await this.activeReloadTask?.catch(() => {});
      await this.activeTurnTask?.catch(() => {});
      await this.completionMutationTask?.catch(() => {});
      await this.awaitRollMutationIfPending(attempt, true);
    } else {
      onWaitingChange?.(true);
      try {
        await this.activeReloadTask?.catch(() => {});
        await this.activeTurnTask?.catch(() => {});
        await this.completionMutationTask?.catch(() => {});
        await this.awaitRollMutationIfPending(attempt, false);
      } finally {
        onWaitingChange?.(false);
      }
    }
    return attempt === this.switchAttempt && !this.disposed;
  }

  private async recoverAfterFailedSwitch(
    identity: SoloSessionIdentity,
    draftSnapshot: {
      draft: string;
      oocDraft: string;
      composerMode: "play" | "ooc";
    },
  ): Promise<void> {
    if (this.disposed) return;
    if (!this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
      await this.openSession(identity.vaultId, identity.sessionId).catch(
        () => false,
      );
    }
    if (!this.disposed) {
      this.restoreDraftSnapshot(draftSnapshot);
    }
  }

  private async performFullAiGmNavigate(
    attempt: number,
    identity: SoloSessionIdentity,
    draftSnapshot: {
      draft: string;
      oocDraft: string;
      composerMode: "play" | "ooc";
    },
    base: string,
    navigate: (url: string) => void | Promise<void>,
    options: {
      skipAutoResumeRoll?: boolean;
      onNavigateStart?: () => void;
      allowClosedSession?: boolean;
    } = {},
  ): Promise<SoloSwitchResult> {
    const failedMessage =
      "Couldn't open full AI GM right now. Your adventure is still open and saved.";
    const live = this.manager.session;
    if (!live && !options.allowClosedSession) {
      return { ok: false, error: failedMessage };
    }

    let url: string;
    try {
      url = buildFullAiGmUrl(base, identity, {
        skipAutoResumeRoll: options.skipAutoResumeRoll,
      });
    } catch {
      return { ok: false, error: failedMessage };
    }

    if (live) {
      this.saveStore.recordSessionOpened(live.vaultId, live.id, live.updatedAt);
    }
    try {
      if (live) {
        await this.manager.close();
      }
      if (attempt !== this.switchAttempt || this.disposed) {
        await this.recoverAfterFailedSwitch(identity, draftSnapshot);
        return { ok: false, cancelled: true };
      }
      options.onNavigateStart?.();
      await navigate(url);
      return { ok: true, url };
    } catch {
      await this.recoverAfterFailedSwitch(identity, draftSnapshot);
      return { ok: false, error: failedMessage };
    }
  }

  private async shouldSkipAutoResumeRoll(
    identity: SoloSessionIdentity,
    mode: SoloSwitchMode,
  ): Promise<boolean> {
    const liveSession = this.manager.session;
    const pendingRoll = liveSession
      ? liveSession.pendingRoll
      : await this.repository
          .load(identity.vaultId, identity.sessionId)
          .then((loaded) =>
            loaded.condition !== "unreadable"
              ? loaded.session.pendingRoll
              : undefined,
          )
          .catch(() => undefined);
    return Boolean(
      pendingRoll?.suppliedOutcome &&
      (mode === "cancel" || this.cancelledRecordedRollId === pendingRoll.id),
    );
  }

  async switchToFullAiGm(
    navigate: (url: string) => void | Promise<void>,
    options: {
      base?: string;
      mode?: SoloSwitchMode;
      onWaitingChange?: (waiting: boolean) => void;
      onNavigateStart?: () => void;
    } = {},
  ): Promise<SoloSwitchResult> {
    const initial = this.manager.session;
    const identity: SoloSessionIdentity | null = initial
      ? { vaultId: initial.vaultId, sessionId: initial.id }
      : this.activeReloadIdentity;
    if (this.disposed || this.isGuestBlocked() || !identity) {
      return {
        ok: false,
        error: "No active solo adventure to open in full AI GM.",
      };
    }

    const attempt = ++this.switchAttempt;
    this.switchingToFullGm = true;
    const mode = options.mode ?? "wait";
    const wasReloading = Boolean(this.activeReloadTask);
    const draftSnapshot = this.captureDraftSnapshot();
    try {
      const settled = await this.settleInFlightForSwitch(
        mode,
        attempt,
        options.onWaitingChange,
      );
      if (!settled) return { ok: false, cancelled: true };

      const skipAutoResumeRoll = await this.shouldSkipAutoResumeRoll(
        identity,
        mode,
      );
      if (attempt !== this.switchAttempt || this.disposed) {
        return { ok: false, cancelled: true };
      }
      return await this.performFullAiGmNavigate(
        attempt,
        identity,
        draftSnapshot,
        options.base ?? "",
        navigate,
        {
          skipAutoResumeRoll,
          onNavigateStart: options.onNavigateStart,
          allowClosedSession: wasReloading && mode === "cancel",
        },
      );
    } finally {
      if (attempt === this.switchAttempt) {
        this.switchingToFullGm = false;
      }
    }
  }

  async resolvePendingRoll(): Promise<void> {
    if (!this.canResolvePendingRoll()) return;
    await this.ensureSettingsBeforeAction();
    if (!this.canResolvePendingRoll() || !this.checkActionEligibility("roll")) {
      return;
    }
    this.cancelledRecordedRollId = null;

    await this.runTrackedTurn(
      () => this.manager.resolveRoll(),
      () => this.settlePhaseRecovery("roll"),
    );
  }

  cancel(): void {
    const pendingRoll = this.manager.session?.pendingRoll;
    if (
      pendingRoll?.id &&
      (pendingRoll.suppliedOutcome ||
        this.manager.phase === "generating" ||
        this.manager.rollMutationPending)
    ) {
      this.cancelledRecordedRollId = pendingRoll.id;
    }
    this.manager.cancel();
    this.lastProviderError = null;
    this.recovery = null;
  }

  async tryTakeControl(): Promise<boolean> {
    if (this.disposed || this.isGuestBlocked()) return false;
    const snapshot = this.captureDraftSnapshot();
    const took = await this.manager.tryTakeControl();
    if (took && !this.disposed && !this.isGuestBlocked()) {
      this.restoreDraftSnapshot(snapshot);
      if (this.recovery?.kind === "revision-conflict") {
        this.recovery = null;
      }
    }
    return took && !this.disposed && !this.isGuestBlocked();
  }

  async reloadPreservingDraft(): Promise<boolean> {
    if (this.reloading || this.disposed || this.isGuestBlocked()) return false;
    const identity = this.manager.session
      ? {
          vaultId: this.manager.session.vaultId,
          sessionId: this.manager.session.id,
        }
      : (this.lastBootOptions.target ?? null);
    if (!identity) return false;

    const token = ++this.reloadRequest;
    this.activeReloadToken = token;
    this.activeReloadIdentity = identity;
    this.reloading = true;
    const task = (async () => {
      try {
        const snapshot = this.captureDraftSnapshot();
        await this.manager.close().catch(() => {});
        if (!this.isReloadCurrent(token)) return false;
        const ok = await this.openSessionInternal(
          identity.vaultId,
          identity.sessionId,
          token,
        );
        if (!this.isReloadCurrent(token)) return false;
        this.restoreDraftSnapshot(snapshot);
        if (ok) this.recovery = null;
        return ok;
      } finally {
        if (this.activeReloadToken === token) {
          this.activeReloadToken = null;
          this.reloading = false;
        }
      }
    })();
    this.activeReloadTask = task;
    try {
      return await task;
    } finally {
      if (this.activeReloadTask === task) {
        this.activeReloadTask = null;
        this.activeReloadIdentity = null;
      }
    }
  }

  enableAi(): void {
    this.policy.toggleAiDisabled(false);
    if (this.recovery?.kind === "ai-disabled") {
      this.resetErrorState();
    }
  }

  async saveApiKey(rawKey: string): Promise<boolean> {
    const trimmed = rawKey.trim();
    if (!trimmed) return false;
    await this.settings.setKey(trimmed);
    if (
      this.recovery &&
      ["credentials", "rate-limit", "quota"].includes(this.recovery.kind)
    ) {
      this.resetErrorState();
    }
    return true;
  }

  async useSharedAi(): Promise<void> {
    await this.settings.clearKey();
    if (
      this.recovery &&
      ["credentials", "rate-limit", "quota"].includes(this.recovery.kind)
    ) {
      this.resetErrorState();
    }
  }

  private abortStartController(): void {
    this.startAbortController?.abort();
    this.startAbortController = null;
  }

  private abortActiveStart(options?: {
    clearPending?: boolean;
    closeView?: boolean;
  }): void {
    const wasStarting = this.starting;
    this.startCancelReason = "abort";
    this.cancellingStart = Boolean(this.startSettling);
    this.startToken += 1;
    this.startInFlight = null;
    this.activeStartSeed = null;
    this.starting = false;
    this.startLoadingPreview = null;
    if (options?.closeView) {
      this.startViewOpen = false;
      this.startError = null;
    }
    if (options?.clearPending) {
      this.pendingOpening = null;
      this.lastStartSeed = null;
    }
    this.abortStartController();
    if (wasStarting) this.manager.cancel();
  }

  private async runCompletionMutation<T>(work: () => Promise<T>): Promise<T> {
    if (this.isTurnInFlight) {
      throw new Error("adventure-session-busy");
    }
    this.completionMutationPending = true;
    const task = work();
    this.completionMutationTask = task;
    try {
      return await task;
    } finally {
      if (this.completionMutationTask === task) {
        this.completionMutationTask = null;
        this.completionMutationPending = false;
      }
    }
  }

  async launchContinuation(
    candidate: AdventureContinuationCandidate,
  ): Promise<AdventureSession> {
    if (this.disposed || this.manager.readOnly || !this.manager.session) {
      throw new Error("adventure-session-read-only");
    }
    return this.runCompletionMutation(async () => {
      const updated = await this.manager.launchContinuation(candidate);
      if (!this.disposed) {
        this.saveStore.markCampaignCommitted(
          updated.vaultId,
          updated.id,
          updated.updatedAt,
        );
      }
      return updated;
    });
  }

  async acknowledgeCompletion(
    eventId: string,
  ): Promise<"persisted" | "noop" | "failed"> {
    const session = this.manager.session;
    if (this.disposed || !session || this.manager.readOnly) return "noop";
    if (session.acknowledgedOutcomeIds?.includes(eventId)) return "noop";
    if (this.isTurnInFlight) return "failed";
    try {
      return await this.runCompletionMutation(async () => {
        const prevRevision = this.manager.session?.revision ?? -1;
        this.lastSaveError = null;
        await this.manager.acknowledgeCompletion(eventId);
        if (this.lastSaveError) return "failed";
        const current = this.manager.session;
        if (current && current.revision > prevRevision) {
          this.recordCommitIfAdvanced(prevRevision);
          return "persisted";
        }
        return "noop";
      });
    } catch {
      return "failed";
    }
  }

  openChooser(): void {
    if (this.disposed || this.isGuestBlocked()) return;
    this.chooserOpen = true;
    this.startViewOpen = false;
    this.recovery = null;
  }

  private abortLaunchController(): void {
    this.launchAbortController?.abort();
    this.launchAbortController = null;
  }

  closeChooser(): void {
    this.launchRequest += 1;
    this.abortLaunchController();
    this.pendingPackageOpening = null;
    this.chooserOpen = false;
    this.handoffPrompt = null;
    this.pendingLaunchConsent = null;
    this.handoffError = null;
    this.recovery = null;
  }

  dismissHandoff(): void {
    this.handoffPrompt = null;
    this.pendingLaunchConsent = null;
    this.handoffError = null;
  }

  async retryPackageCheck(): Promise<boolean> {
    if (this.disposed) return false;
    const beforeKey = this.activeSessionKey;
    const beforeId = this.manager.session?.id ?? null;
    const ok = await this.manager.retryPackageCheck();
    if (
      ok &&
      !this.disposed &&
      this.activeSessionKey === beforeKey &&
      (this.manager.session?.id ?? null) === beforeId
    ) {
      const loaded = await this.manager.loadSourcePackage().catch(() => null);
      if (
        !this.disposed &&
        this.activeSessionKey === beforeKey &&
        (this.manager.session?.id ?? null) === beforeId
      ) {
        this.sourcePackage = loaded;
      }
    }
    return ok;
  }

  private async ensureAllSavedAdventuresLoaded(): Promise<boolean> {
    const MAX_SCAN_PAGES = 5;
    let pages = 0;
    while (
      this.hasMoreSavedAdventures &&
      !this.disposed &&
      pages < MAX_SCAN_PAGES
    ) {
      pages += 1;
      const beforeCount = this.savedAdventures.length;
      await this.loadMoreSavedAdventures();
      if (this.loadMoreError) return false;
      if (this.savedAdventures.length === beforeCount) break;
    }
    return !this.loadMoreError;
  }

  private async handleIncomingLaunch(
    intent: SoloLaunchIntent,
    request?: number,
  ): Promise<void> {
    if (request !== undefined && !this.isOpenCurrent(request)) return;
    if (intent.kind === "invalid") {
      this.handoffError = intent.reason;
      this.chooserOpen = true;
      return;
    }
    if (intent.kind === "published") {
      await this.launchPublishedAdventure(intent.packageId, { request });
      return;
    }
    await this.handlePendingGeneratedHandoff(request);
  }

  private async tryResumeSavedLaunch(
    identity: SoloSessionIdentity | null,
    request?: number,
  ): Promise<boolean> {
    if (!identity) return false;
    const hasMatch = () =>
      this.savedAdventures.some(
        (item) =>
          item.vaultId === identity.vaultId &&
          item.entry.id === identity.sessionId &&
          item.entry.loadCondition !== "unreadable",
      );
    if (!hasMatch()) {
      await this.ensureAllSavedAdventuresLoaded();
      if (request !== undefined && !this.isOpenCurrent(request)) return false;
    }
    if (!hasMatch()) return false;
    return this.openSession(identity.vaultId, identity.sessionId);
  }

  private async tryResumeLaunchedToken(
    ownerToken?: string,
    request?: number,
  ): Promise<boolean> {
    if (!ownerToken) return false;
    return this.tryResumeSavedLaunch(
      this.saveStore.getLaunchedTokenSession(ownerToken),
      request,
    );
  }

  private async handlePendingGeneratedHandoff(request?: number): Promise<void> {
    const staged = this.pendingPackages.peek();
    if (!staged) {
      if (
        await this.tryResumeSavedLaunch(
          this.saveStore.getLastLaunchedTokenSession(),
          request,
        )
      ) {
        return;
      }
      if (request !== undefined && !this.isOpenCurrent(request)) return;
      this.handoffError =
        "No pending generated adventure was found. Generate one or choose an adventure below.";
      this.chooserOpen = true;
      return;
    }
    if (await this.tryResumeLaunchedToken(staged.ownerToken, request)) return;
    if (request !== undefined && !this.isOpenCurrent(request)) return;
    await this.prepareAndLaunchPackage(staged.pkg, "pending", {
      ownerToken: staged.ownerToken,
      request,
    });
  }

  private isLaunchStale(request?: number, launchToken?: number): boolean {
    return (
      this.disposed ||
      this.isGuestBlocked() ||
      (request !== undefined && !this.isOpenCurrent(request)) ||
      (launchToken !== undefined && launchToken !== this.launchRequest)
    );
  }

  private async prepareAndLaunchPackage(
    raw: unknown,
    source: "pending" | "published",
    options: {
      ownerToken?: string;
      forceFresh?: boolean;
      request?: number;
      launchToken?: number;
    } = {},
  ): Promise<boolean> {
    const scanOk = await this.ensureAllSavedAdventuresLoaded();
    if (this.isLaunchStale(options.request, options.launchToken)) return false;
    if (!scanOk) {
      this.handoffError =
        "Couldn't finish checking your saved adventures. Try again before launching.";
      this.chooserOpen = true;
      return false;
    }
    const prepared = await preparePackageLaunchData(
      raw,
      this.savedAdventures,
      source,
      options.ownerToken,
    );
    if (this.isLaunchStale(options.request, options.launchToken)) return false;
    if (!prepared.ok) {
      this.handoffError = prepared.error;
      this.chooserOpen = true;
      return false;
    }
    if (!options.forceFresh && prepared.prompt) {
      this.handoffPrompt = prepared.prompt;
      this.pendingLaunchConsent = null;
      this.chooserOpen = true;
      return false;
    }
    return this.startValidatedPackage({
      pkg: prepared.validated.pkg,
      hash: prepared.hash,
      entrySceneId: prepared.validated.entrySceneId,
      card: prepared.validated.card,
      ownerToken: options.ownerToken,
      forceFresh: options.forceFresh,
      launchToken: options.launchToken,
    });
  }

  async launchPublishedAdventure(
    packageId: string,
    options: { forceFresh?: boolean; request?: number } = {},
  ): Promise<boolean> {
    if (
      this.disposed ||
      this.isGuestBlocked() ||
      this.launchingId ||
      this.starting ||
      this.startInFlight
    ) {
      return false;
    }
    const launchToken = ++this.launchRequest;
    this.launchingId = packageId;
    this.handoffError = null;
    try {
      const fetched = await this.fetchPublished(packageId);
      if (this.isLaunchStale(options.request, launchToken)) return false;
      if (!fetched.ok) {
        this.handoffError = fetched.error;
        this.chooserOpen = true;
        return false;
      }
      return await this.prepareAndLaunchPackage(fetched.raw, "published", {
        ...options,
        launchToken,
      });
    } finally {
      if (this.launchingId === packageId) {
        this.launchingId = null;
      }
    }
  }

  async launchPremiseStarter(starterId: string): Promise<boolean> {
    if (
      this.disposed ||
      this.isGuestBlocked() ||
      this.launchingId ||
      this.starting ||
      this.startInFlight
    ) {
      return false;
    }
    const seed = buildPremiseStarterSeed(starterId);
    if (!seed) {
      this.handoffError = "That story premise isn't available right now.";
      return false;
    }
    if (!this.aiDisclosureAccepted) {
      this.handoffError =
        "Confirm the AI disclosure above before starting this adventure.";
      this.chooserOpen = true;
      return false;
    }
    this.chooserOpen = false;
    this.handoffPrompt = null;
    this.pendingLaunchConsent = null;
    this.handoffError = null;
    this.startViewOpen = true;
    return this.runStartFlow(seed);
  }

  async confirmHandoffResume(): Promise<boolean> {
    if (
      this.disposed ||
      this.isGuestBlocked() ||
      this.launchingId ||
      this.starting ||
      this.startInFlight
    ) {
      return false;
    }
    const prompt = this.handoffPrompt;
    if (!prompt) return false;
    const ok = await this.openSession(
      prompt.match.item.vaultId,
      prompt.match.item.entry.id,
    );
    if (this.disposed) return false;
    if (!ok) {
      this.handoffError =
        this.loadError ??
        "Could not open your saved adventure. You can still start a fresh run.";
      this.chooserOpen = true;
      return false;
    }
    if (prompt.ownerToken) {
      this.pendingPackages.clearIfOwned(prompt.ownerToken);
    }
    this.handoffPrompt = null;
    this.pendingLaunchConsent = null;
    this.chooserOpen = false;
    return true;
  }

  async confirmHandoffFresh(): Promise<boolean> {
    const prompt = this.handoffPrompt;
    if (!prompt) return false;
    if (!this.aiDisclosureAccepted) {
      this.handoffError =
        "Confirm the AI disclosure below before starting a fresh run.";
      this.chooserOpen = true;
      return false;
    }
    this.handoffPrompt = null;
    return this.startValidatedPackage({
      pkg: prompt.pkg,
      hash: prompt.hash,
      entrySceneId: prompt.entrySceneId,
      card: prompt.card,
      ownerToken: prompt.ownerToken,
      forceFresh: true,
    });
  }

  async continuePendingPackageLaunch(): Promise<boolean> {
    const pending = this.pendingLaunchConsent;
    if (!pending) return false;
    return this.startValidatedPackage(pending);
  }

  private async cleanupAbortedPackageStart(vaultId: string): Promise<void> {
    const current = this.manager.session;
    const sessionId = current?.vaultId === vaultId ? current.id : null;
    const committed = Boolean(current && current.turns.length > 0);
    if (current?.vaultId === vaultId) {
      await this.manager.close().catch(() => {});
    }
    if (sessionId && !committed) {
      await this.deleteUncommittedSession(vaultId, sessionId);
    }
    if (this.boundVaultId === vaultId) {
      this.boundVaultId = null;
    }
  }

  private async runPackageStart(
    input: SoloPendingConsentLaunch & {
      launchToken: number;
      signal: AbortSignal;
    },
  ): Promise<boolean> {
    const isStale = () =>
      this.isLaunchStale(undefined, input.launchToken) || input.signal.aborted;
    const draftKey = buildPackageStartDraftKey(
      input.hash,
      Boolean(input.forceFresh),
      this.createNonce(),
    );
    const vaultId = await this.saveStore.provisionCampaignVault({
      title: input.pkg.title,
      draftKey,
    });
    if (isStale()) return false;
    const saved = await this.packageRepository.saveApprovedJson(
      vaultId,
      input.pkg,
    );
    if (isStale()) return false;
    this.boundVaultId = vaultId;
    await this.manager.start({
      vaultId,
      title: input.pkg.title,
      premise:
        input.card.teaser ||
        input.pkg.premise.hook ||
        input.pkg.premise.background,
      playerCharacter: {
        kind: "provisional",
        name: SOLO_READY_CHARACTERS[0]!.name,
        description: SOLO_READY_CHARACTERS[0]!.description,
      },
      sourcePackage: {
        formatVersion: "adventure-json/v1",
        packageId: input.pkg.id,
        version: input.pkg.version,
        hash: saved.hash,
      },
      startSceneId: input.entrySceneId,
      signal: input.signal,
    });
    if (isStale()) {
      await this.cleanupAbortedPackageStart(vaultId);
      return false;
    }
    return this.completePackageOpening(vaultId, input);
  }

  private async completePackageOpening(
    vaultId: string,
    input: {
      pkg: AdventureJsonV1;
      hash: string;
      ownerToken?: string;
    },
  ): Promise<boolean> {
    const current = this.manager.session;
    if (!current || current.turns.length === 0) {
      this.pendingPackageOpening = {
        vaultId,
        sessionId: current?.id ?? null,
        hash: input.hash,
        pkg: input.pkg,
        ...(input.ownerToken ? { ownerToken: input.ownerToken } : {}),
      };
      this.recovery = this.classifyFailure(
        "opening",
        this.manager.errorMessage,
      );
      this.chooserOpen = true;
      return false;
    }
    this.pendingPackageOpening = null;
    this.pendingLaunchConsent = null;
    this.sourcePackage = input.pkg;
    this.saveStore.markCampaignCommitted(
      vaultId,
      current.id,
      current.updatedAt,
    );
    if (input.ownerToken) {
      this.saveStore.recordLaunchedToken(input.ownerToken, {
        vaultId,
        sessionId: current.id,
      });
      this.pendingPackages.clearIfOwned(input.ownerToken);
    }
    this.chooserOpen = false;
    this.handoffPrompt = null;
    this.handoffError = null;
    this.recovery = null;
    this.activeSessionKey = sessionKey(vaultId, current.id);
    this.status = "playing";
    return true;
  }

  private async executeValidatedPackageLaunch(
    input: SoloPendingConsentLaunch,
    launchToken: number,
    abortController: AbortController,
  ): Promise<boolean> {
    try {
      await this.ensureSettingsBeforeAction();
      if (this.isLaunchStale(undefined, launchToken)) return false;
      if (!this.checkActionEligibility("opening")) {
        this.chooserOpen = true;
        return false;
      }
      return await this.runPackageStart({
        ...input,
        launchToken,
        signal: abortController.signal,
      });
    } catch (cause) {
      if (
        this.isLaunchStale(undefined, launchToken) ||
        abortController.signal.aborted
      ) {
        return false;
      }
      this.lastProviderError = cause;
      this.handoffError =
        cause instanceof SoloSaveError
          ? cause.message
          : "Couldn't launch this adventure right now. Your saved adventures are unchanged.";
      this.chooserOpen = true;
      return false;
    } finally {
      if (this.launchAbortController === abortController) {
        this.launchAbortController = null;
      }
      this.starting = false;
    }
  }

  private async startValidatedPackage(
    input: SoloPendingConsentLaunch & { launchToken?: number },
  ): Promise<boolean> {
    if (
      this.disposed ||
      this.isGuestBlocked() ||
      this.starting ||
      this.startInFlight
    ) {
      return false;
    }
    if (!this.aiDisclosureAccepted) {
      this.pendingLaunchConsent = {
        pkg: input.pkg,
        hash: input.hash,
        entrySceneId: input.entrySceneId,
        card: input.card,
        ...(input.ownerToken ? { ownerToken: input.ownerToken } : {}),
        ...(input.forceFresh ? { forceFresh: true } : {}),
      };
      this.handoffError =
        "Confirm the AI disclosure below before starting this adventure.";
      this.chooserOpen = true;
      return false;
    }
    const launchToken = input.launchToken ?? ++this.launchRequest;
    this.abortLaunchController();
    const abortController = new AbortController();
    this.launchAbortController = abortController;
    this.pendingLaunchConsent = null;
    this.handoffError = null;
    this.starting = true;
    return this.executeValidatedPackageLaunch(
      input,
      launchToken,
      abortController,
    );
  }

  openStartForm(): void {
    if (this.disposed || this.isGuestBlocked()) return;
    this.launchRequest += 1;
    this.abortLaunchController();
    this.chooserOpen = false;
    this.pendingLaunchConsent = null;
    this.startViewOpen = true;
    this.startError = null;
    this.recovery = null;
  }

  closeStartForm(): void {
    if (this.starting) this.cancelStart();
    this.startViewOpen = false;
    this.startError = null;
    this.lastStartSeed = null;
  }

  selectCharacterPreset(presetId: string | null): void {
    this.startDraft.characterPresetId = presetId;
    if (!presetId) return;
    const preset = SOLO_READY_CHARACTERS.find((item) => item.id === presetId);
    if (!preset) return;
    this.startDraft.characterName = preset.name;
    this.startDraft.characterNotes = preset.description;
  }

  async startCustomAdventure(): Promise<boolean> {
    if (this.startInFlight) return this.startInFlight;
    const resolved = resolveSoloCustomStart(this.startDraft);
    if (!resolved.ok) {
      this.startError = resolved.message;
      return false;
    }
    return this.runStartFlow(resolved.seed);
  }

  private resolveSurpriseSeed(
    options?: Parameters<typeof buildSoloSurpriseSeed>[0],
  ): SoloResolvedStartSeed {
    if (!options && this.pendingOpening?.seed.scenarioSeed) {
      return this.pendingOpening.seed;
    }
    if (!options && this.lastStartSeed?.scenarioSeed) {
      return this.lastStartSeed;
    }
    return buildSoloSurpriseSeed({
      themeId: options?.themeId ?? this.startDraft.themeId,
      rulesId: options?.rulesId ?? this.startDraft.rulesId,
      ...options,
    });
  }

  async startSurpriseAdventure(
    options?: Parameters<typeof buildSoloSurpriseSeed>[0],
  ): Promise<boolean> {
    if (this.startInFlight) return this.startInFlight;
    if (!this.isGuestBlocked()) this.startViewOpen = true;
    return this.runStartFlow(this.resolveSurpriseSeed(options));
  }

  cancelStart(): void {
    const activeSeed = this.activeStartSeed;
    const session = this.manager.session;
    if (
      activeSeed &&
      session &&
      this.boundVaultId === session.vaultId &&
      session.turns.length === 0
    ) {
      this.pendingOpening = {
        draftKey: activeSeed.draftKey,
        vaultId: session.vaultId,
        sessionId: session.id,
        seed: activeSeed,
      };
    }
    this.startCancelReason = "user";
    this.startToken += 1;
    this.startInFlight = null;
    this.activeStartSeed = null;
    this.abortStartController();
    this.manager.cancel();
    this.starting = false;
    this.startLoadingPreview = null;
    if (this.startSettling) {
      this.cancellingStart = true;
      this.startError = null;
    } else {
      this.cancellingStart = false;
      this.startError =
        "Opening cancelled. Your setup is still here when you're ready.";
    }
  }

  private isStartCancelled(token: number): boolean {
    return this.disposed || this.isGuestBlocked() || token !== this.startToken;
  }

  private async applySeedDicePresets(
    seed: SoloResolvedStartSeed,
    token?: number,
  ): Promise<void> {
    for (const preset of seed.dicePresets) {
      if (token !== undefined && this.isStartCancelled(token)) break;
      const targetLabel = preset.label.trim().toLowerCase();
      const targetExpr = preset.expression.trim().toLowerCase();
      const alreadyExists = (this.manager.session?.dicePresets ?? []).some(
        (existing) =>
          existing.label.trim().toLowerCase() === targetLabel &&
          existing.expression.trim().toLowerCase() === targetExpr,
      );
      if (alreadyExists) continue;
      await this.manager
        .addDicePreset(preset.label, preset.expression)
        .catch(() => {});
    }
  }

  private isActiveOpenPending(vaultId: string, sessionId: string): boolean {
    const current = this.manager.session;
    return (
      this.matchesOpenedSession(vaultId, sessionId) &&
      current?.status === "active" &&
      !this.manager.readOnly &&
      current.turns.length === 0
    );
  }

  private async deleteUncommittedSession(
    vaultId: string,
    sessionId: string,
  ): Promise<void> {
    const loaded = await this.repository
      .load(vaultId, sessionId)
      .catch(() => null);
    if (loaded?.condition !== "normal" || loaded.session.turns.length > 0) {
      return;
    }
    let archivedRevision: number | null =
      loaded.session.status === "archived" ? loaded.session.revision : null;
    if (loaded.session.status === "active") {
      const archived = await this.repository
        .archive(vaultId, sessionId, loaded.session.revision)
        .catch(() => null);
      archivedRevision = archived?.ok ? archived.session.revision : null;
    }
    if (archivedRevision !== null) {
      await this.repository
        .deleteArchived(vaultId, sessionId, archivedRevision)
        .catch(() => {});
    }
  }

  private async discardStalePendingOpening(pending: {
    vaultId: string;
    sessionId: string;
  }): Promise<void> {
    if (this.isActiveOpenPending(pending.vaultId, pending.sessionId)) {
      await this.manager.close().catch(() => {});
    }
    await this.deleteUncommittedSession(pending.vaultId, pending.sessionId);
    if (this.pendingOpening?.sessionId === pending.sessionId) {
      this.pendingOpening = null;
    }
  }

  private async openPendingSession(
    vaultId: string,
    sessionId: string,
    token: number,
  ): Promise<boolean> {
    this.boundVaultId = vaultId;
    this.sourcePackage = null;
    await this.manager.open(
      vaultId,
      sessionId,
      () => !this.isStartCancelled(token),
    );
    return !this.isStartCancelled(token);
  }

  private async reopenCommittedPending(
    pending: SoloSessionIdentity,
    token: number,
  ): Promise<SoloSessionIdentity | null> {
    if (
      this.manager.session &&
      !this.matchesOpenedSession(pending.vaultId, pending.sessionId)
    ) {
      await this.manager.close().catch(() => {});
      if (this.isStartCancelled(token)) return null;
    }
    const opened = await this.openPendingSession(
      pending.vaultId,
      pending.sessionId,
      token,
    );
    return opened ? pending : null;
  }

  private async reopenOrDiscardStoredPending(
    pending: SoloSessionIdentity,
    token: number,
    signal: AbortSignal,
  ): Promise<SoloSessionIdentity | null> {
    const loaded = await this.repository
      .load(pending.vaultId, pending.sessionId)
      .catch(() => null);
    if (this.isStartCancelled(token) || loaded?.condition !== "normal") {
      return null;
    }
    if (loaded.session.turns.length > 0 || loaded.session.pendingRoll) {
      return this.reopenCommittedPending(pending, token);
    }
    if (loaded.session.status === "active") {
      const opened = await this.openPendingSession(
        pending.vaultId,
        pending.sessionId,
        token,
      );
      if (!opened) return null;
      await this.manager.retryOpening(signal);
      return this.isStartCancelled(token) ? null : pending;
    }
    if (loaded.session.status === "archived") {
      await this.repository
        .deleteArchived(
          pending.vaultId,
          pending.sessionId,
          loaded.session.revision,
        )
        .catch(() => {});
    }
    return null;
  }

  private async tryReusePendingOpening(
    seed: SoloResolvedStartSeed,
    token: number,
    signal: AbortSignal,
    onIdentity?: (identity: SoloSessionIdentity) => void,
  ): Promise<SoloSessionIdentity | null> {
    const pending = this.pendingOpening;
    if (!pending) return null;
    if (!areSoloStartSeedsEqual(pending.seed, seed)) {
      await this.discardStalePendingOpening(pending);
      return null;
    }
    onIdentity?.({ vaultId: pending.vaultId, sessionId: pending.sessionId });
    if (this.isActiveOpenPending(pending.vaultId, pending.sessionId)) {
      this.sourcePackage = null;
      await this.manager.retryOpening(signal);
      if (this.isStartCancelled(token)) return null;
      return { vaultId: pending.vaultId, sessionId: pending.sessionId };
    }
    return this.reopenOrDiscardStoredPending(pending, token, signal);
  }

  private async ensurePendingSession(
    seed: SoloResolvedStartSeed,
    token: number,
    signal: AbortSignal,
    onIdentity?: (identity: SoloSessionIdentity) => void,
  ): Promise<SoloSessionIdentity | null> {
    const reused = await this.tryReusePendingOpening(
      seed,
      token,
      signal,
      onIdentity,
    );
    if (this.isStartCancelled(token)) return null;
    if (reused) return reused;
    if (!this.storageBootstrapped) {
      await this.bootstrapStorage(true);
      this.storageBootstrapped = true;
      if (this.isStartCancelled(token)) return null;
    }
    const vaultId = await this.saveStore.provisionCampaignVault({
      title: seed.title,
      draftKey: seed.draftKey,
    });
    if (this.isStartCancelled(token)) return null;
    if (this.manager.session) {
      await this.manager.close().catch(() => {});
      if (this.isStartCancelled(token)) return null;
    }
    this.sourcePackage = null;
    this.boundVaultId = vaultId;
    const created = await this.manager.start({
      vaultId,
      title: seed.title,
      premise: seed.premise,
      playerCharacter: seed.playerCharacter,
      ...(seed.scenarioSeed ? { scenarioSeed: seed.scenarioSeed } : {}),
      signal,
    });
    onIdentity?.({ vaultId, sessionId: created.id });
    if (this.isStartCancelled(token)) return null;
    this.pendingOpening = {
      draftKey: seed.draftKey,
      vaultId,
      sessionId: created.id,
      seed,
    };
    return { vaultId, sessionId: created.id };
  }

  private commitStartViewState(vaultId: string, sessionId: string): void {
    this.pendingOpening = null;
    this.activeStartSeed = null;
    this.lastStartSeed = null;
    this.startViewOpen = false;
    this.startLoadingPreview = null;
    this.startError = null;
    this.recovery = null;
    this.startDraft = createDefaultSoloStartDraft();
    this.activeSessionKey = sessionKey(vaultId, sessionId);
    this.status = "playing";
  }

  private async finalizeCommittedOpening(
    seed: SoloResolvedStartSeed,
    vaultId: string,
    session: NonNullable<AdventureManager["session"]>,
    token: number,
  ): Promise<boolean> {
    await this.applySeedDicePresets(seed, token);
    if (this.isStartCancelled(token)) {
      const latestSession = this.manager.session ?? session;
      await this.finalizeCommittedOnCancel(
        seed,
        { vaultId, sessionId: latestSession.id },
        latestSession,
        this.startCancelReason,
      );
      return false;
    }
    const latestSession = this.manager.session ?? session;
    this.saveStore.markCampaignCommitted(
      vaultId,
      latestSession.id,
      latestSession.updatedAt,
    );
    this.commitStartViewState(vaultId, latestSession.id);
    return true;
  }

  private hasCommittedOpening(
    session: AdventureManager["session"],
  ): session is NonNullable<AdventureManager["session"]> {
    return Boolean(
      session && (session.turns.length > 0 || session.pendingRoll),
    );
  }

  private async cleanupCancelledStart(): Promise<void> {
    const shouldClose =
      !this.startInFlight &&
      this.manager.session &&
      this.manager.session.turns.length === 0;
    if (shouldClose) await this.manager.close().catch(() => {});
  }

  private resolveCancelledIdentity(
    seed: SoloResolvedStartSeed,
    trackedIdentity: SoloSessionIdentity | null,
  ): SoloSessionIdentity | null {
    if (trackedIdentity) return trackedIdentity;
    if (
      this.pendingOpening &&
      areSoloStartSeedsEqual(this.pendingOpening.seed, seed)
    ) {
      return {
        vaultId: this.pendingOpening.vaultId,
        sessionId: this.pendingOpening.sessionId,
      };
    }
    if (this.manager.session) {
      return {
        vaultId: this.manager.session.vaultId,
        sessionId: this.manager.session.id,
      };
    }
    return null;
  }

  private async closeIfOpened(identity: SoloSessionIdentity): Promise<void> {
    if (this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
      await this.manager.close().catch(() => {});
    }
  }

  private async resumeCommittedOnCancel(
    seed: SoloResolvedStartSeed,
    identity: SoloSessionIdentity,
    session: NonNullable<AdventureManager["session"]>,
  ): Promise<void> {
    if (this.manager.session) await this.manager.close().catch(() => {});
    if (this.disposed || this.isGuestBlocked()) return;
    this.boundVaultId = identity.vaultId;
    this.sourcePackage = null;
    await this.manager.open(identity.vaultId, identity.sessionId);
    if (this.disposed || this.isGuestBlocked()) {
      await this.manager.close().catch(() => {});
      return;
    }
    await this.applySeedDicePresets(seed);
    if (this.disposed || this.isGuestBlocked()) {
      await this.manager.close().catch(() => {});
      return;
    }
    this.saveStore.markCampaignCommitted(
      identity.vaultId,
      session.id,
      session.updatedAt,
    );
    this.commitStartViewState(identity.vaultId, session.id);
  }

  private async recordCommittedAndClose(
    identity: SoloSessionIdentity,
    session: NonNullable<AdventureManager["session"]>,
    cancelReason: "user" | "abort" | null,
  ): Promise<void> {
    this.saveStore.markCampaignCommitted(
      identity.vaultId,
      session.id,
      session.updatedAt,
    );
    if (this.pendingOpening?.sessionId === identity.sessionId) {
      this.pendingOpening = null;
    }
    await this.closeIfOpened(identity);
    const shouldRefresh =
      !this.disposed &&
      cancelReason === "user" &&
      !this.startViewOpen &&
      this.status === "ready";
    if (shouldRefresh) void this.refreshLibrary(this.openRequest);
  }

  private async finalizeCommittedOnCancel(
    seed: SoloResolvedStartSeed,
    identity: SoloSessionIdentity,
    session: NonNullable<AdventureManager["session"]>,
    cancelReason: "user" | "abort" | null,
  ): Promise<void> {
    if (this.isGuestBlocked()) {
      await this.closeIfOpened(identity);
      return;
    }
    if (!this.disposed && cancelReason === "user" && this.startViewOpen) {
      await this.resumeCommittedOnCancel(seed, identity, session);
      return;
    }
    await this.recordCommittedAndClose(identity, session, cancelReason);
  }

  private async reconcileCancelledStart(
    seed: SoloResolvedStartSeed,
    trackedIdentity: SoloSessionIdentity | null,
    cancelReason: "user" | "abort" | null,
  ): Promise<void> {
    const identity = this.resolveCancelledIdentity(seed, trackedIdentity);
    if (identity) {
      const loaded = await this.repository
        .load(identity.vaultId, identity.sessionId)
        .catch(() => null);
      if (
        loaded?.condition === "normal" &&
        this.hasCommittedOpening(loaded.session)
      ) {
        await this.finalizeCommittedOnCancel(
          seed,
          identity,
          loaded.session,
          cancelReason,
        );
        return;
      }
      if (this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
        await this.manager.close().catch(() => {});
      }
      await this.deleteUncommittedSession(identity.vaultId, identity.sessionId);
      if (this.pendingOpening?.sessionId === identity.sessionId) {
        this.pendingOpening = null;
      }
    } else {
      await this.cleanupCancelledStart();
    }
    if (
      !this.disposed &&
      !this.isGuestBlocked() &&
      cancelReason === "user" &&
      this.startViewOpen
    ) {
      this.startError =
        "Opening cancelled. Your setup is still here when you're ready.";
    }
  }

  private async executeStartFlow(
    seed: SoloResolvedStartSeed,
    token: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    let trackedIdentity: SoloSessionIdentity | null = null;
    try {
      if (!this.settingsInitSucceeded) {
        await this.ensureSettingsBeforeAction();
        if (this.isStartCancelled(token)) {
          await this.reconcileCancelledStart(
            seed,
            trackedIdentity,
            this.startCancelReason,
          );
          return false;
        }
        if (!this.checkActionEligibility("opening")) return false;
      }
      const pending = await this.ensurePendingSession(
        seed,
        token,
        signal,
        (identity) => {
          trackedIdentity = identity;
        },
      );
      if (!pending || this.isStartCancelled(token)) {
        await this.reconcileCancelledStart(
          seed,
          trackedIdentity,
          this.startCancelReason,
        );
        return false;
      }
      const current = this.manager.session;
      if (this.hasCommittedOpening(current)) {
        return this.finalizeCommittedOpening(
          seed,
          pending.vaultId,
          current,
          token,
        );
      }
      this.recovery = this.classifyFailure(
        "opening",
        this.manager.errorMessage,
      );
      return false;
    } catch (cause) {
      if (this.isStartCancelled(token)) {
        await this.reconcileCancelledStart(
          seed,
          trackedIdentity,
          this.startCancelReason,
        );
        return false;
      }
      this.lastProviderError = cause;
      this.recovery = this.classifyFailure(
        "opening",
        cause instanceof Error ? cause.message : null,
      );
      return false;
    } finally {
      if (token === this.startToken) {
        this.starting = false;
        this.startLoadingPreview = null;
      }
    }
  }

  private runStartFlow(seed: SoloResolvedStartSeed): Promise<boolean> {
    if (this.startInFlight) return this.startInFlight;
    if (this.startSettling) return Promise.resolve(false);
    if (this.disposed || this.isGuestBlocked()) return Promise.resolve(false);
    this.lastStartSeed = seed;
    if (!this.aiDisclosureAccepted) {
      this.startViewOpen = true;
      this.startError =
        "Review and confirm what leaves your device before generating the opening scene.";
      return Promise.resolve(false);
    }
    if (this.settingsInitSucceeded && !this.checkActionEligibility("opening")) {
      return Promise.resolve(false);
    }

    this.openRequest += 1;
    this.launchRequest += 1;
    this.pendingPackageOpening = null;
    this.abortLaunchController();
    this.cancelActiveReload();
    this.abortStartController();
    const abortController = new AbortController();
    this.startAbortController = abortController;
    const token = ++this.startToken;
    this.startCancelReason = null;
    this.cancellingStart = false;
    this.starting = true;
    this.startError = null;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.startLoadingPreview = seed.loadingPreview;

    const task = this.executeStartFlow(
      seed,
      token,
      abortController.signal,
    ).finally(() => {
      if (this.startAbortController === abortController) {
        this.startAbortController = null;
      }
      if (this.startInFlight === task) this.startInFlight = null;
      if (token === this.startToken) this.activeStartSeed = null;
    });
    const settling = task
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (this.startSettling === settling) {
          this.startSettling = null;
          this.cancellingStart = false;
        }
      });
    this.startSettling = settling;
    this.activeStartSeed = seed;
    this.startInFlight = task;
    return task;
  }

  private async retryRecoveryTarget(target: SoloRecoveryTarget): Promise<void> {
    if (target === "ooc") {
      if (this.manager.oocDraft.trim()) {
        await this.submitAskGm(this.manager.oocDraft);
      }
      return;
    }
    if (target === "opening") {
      if (this.startViewOpen && this.pendingOpening) {
        await this.runStartFlow(this.pendingOpening.seed);
        return;
      }
      if (this.startViewOpen && this.lastStartSeed) {
        await this.runStartFlow(this.lastStartSeed);
        return;
      }
      if (this.startViewOpen) {
        await this.startCustomAdventure();
        return;
      }
      await this.retryOpening();
      return;
    }
    if (target === "roll") {
      await this.resolvePendingRoll();
      return;
    }
    if (this.manager.draft.trim()) {
      await this.submitPlayAction(this.manager.draft);
    }
  }

  async retryRecovery(): Promise<void> {
    const current = this.effectiveRecovery;
    if (!current) return;
    if (current.canReload) {
      await this.reloadPreservingDraft();
      return;
    }
    if (current.kind === "settings-unavailable") {
      const ready = await this.tryInitSettings();
      if (!ready || this.disposed) return;
      this.resetErrorState();
    }
    await this.retryRecoveryTarget(current.target);
  }

  dismissRecovery(): void {
    this.resetErrorState();
    if (this.manager.phase === "offline") {
      this.manager.phase = recoverablePhaseFor(this.manager.session);
    }
  }

  cancelUnsavedExit(): void {
    this.confirmExitWithUnsaved = false;
  }

  async closeSession(options?: { discardUnsaved?: boolean }): Promise<void> {
    if (this.hasUnsavedProgress && !options?.discardUnsaved) {
      this.confirmExitWithUnsaved = true;
      return;
    }
    const request = ++this.openRequest;
    this.cancelActiveReload();
    await this.completionMutationTask?.catch(() => {});
    if (!this.isOpenCurrent(request)) return;
    this.confirmExitWithUnsaved = false;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.closeError = null;
    let cleanupError: unknown = null;
    try {
      await this.manager.close();
    } catch (cause) {
      cleanupError = cause;
    }
    this.sourcePackage = null;
    if (!this.isOpenCurrent(request)) return;
    this.boundVaultId = null;
    this.activeSessionKey = null;
    this.lastBootOptions = { ...this.lastBootOptions, target: null };
    await this.refreshLibrary(request);
    if (!this.isOpenCurrent(request)) return;
    if (this.status !== "error") this.status = "ready";
    if (cleanupError) {
      this.closeError =
        "Your progress is saved, though releasing session control hit a local storage error.";
    }
  }

  destroy(): Promise<void> {
    if (this.destroyPromise) return this.destroyPromise;
    this.disposed = true;
    this.openRequest += 1;
    this.launchRequest += 1;
    this.pendingPackageOpening = null;
    this.abortLaunchController();
    this.cancelActiveReload();
    this.startCancelReason = "abort";
    this.cancellingStart = false;
    this.startToken += 1;
    this.startInFlight = null;
    this.activeStartSeed = null;
    this.pendingOpening = null;
    this.lastStartSeed = null;
    this.aiDisclosureAccepted = false;
    this.abortStartController();
    const key = this.manager.session
      ? sessionKey(this.manager.session.vaultId, this.manager.session.id)
      : this.activeSessionKey;
    this.boundVaultId = null;
    this.activeSessionKey = null;

    const cleanup = this.manager
      .destroy()
      .catch(() => {})
      .finally(() => {
        this.sourcePackage = null;
      });
    this.destroyPromise = cleanup;
    if (key) {
      const tracked = cleanup.finally(() => {
        if (pendingSameTabCleanups.get(key) === tracked) {
          pendingSameTabCleanups.delete(key);
        }
      });
      pendingSameTabCleanups.set(key, tracked);
      return tracked;
    }
    return cleanup;
  }
}
