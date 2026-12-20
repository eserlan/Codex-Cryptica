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
  SoloAdventureSaveStore,
  SoloSaveError,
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
  type SoloPendingLaunchPrompt,
  type SoloSpoilerSafePackageCard,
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
  isOnline?: () => boolean;
  requireApiKey?: () => boolean;
  bootstrapStorage?: () => Promise<void>;
  getDefaultVaultId?: () => string | null;
  saveStore?: SoloAdventureSaveStore;
  isGuest?: () => boolean;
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

function resolveControllerConfig(
  deps: SoloAdventureSessionControllerDeps,
  repository: AdventureSessionRepository,
) {
  const isGuest = deps.isGuest ?? (() => sessionModeStore.isGuestMode);
  return {
    authority: deps.authority ?? adventureControlAuthority,
    policy: deps.policy ?? discoveryPolicyStore,
    settings: deps.settings ?? createDefaultSoloSettings(),
    isStorageAiEnabled: deps.isStorageAiEnabled ?? (() => isAIEnabled()),
    isOnline:
      deps.isOnline ??
      (() => typeof navigator === "undefined" || navigator.onLine !== false),
    requireApiKey: deps.requireApiKey ?? (() => false),
    bootstrapStorage: deps.bootstrapStorage ?? defaultBootstrapStorage,
    isGuest,
    saveStore:
      deps.saveStore ?? new SoloAdventureSaveStore({ repository, isGuest }),
  };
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
  recovery = $state<SoloRecoveryState | null>(null);
  savedAdventures = $state<SoloSavedAdventureItem[]>([]);
  missingSave = $state<SoloSessionIdentity | null>(null);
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
  handoffError = $state<string | null>(null);
  launchingId = $state<string | null>(null);

  private readonly derivedPlayerView = $derived.by<SoloPlayerView | null>(
    () => {
      const session = this.manager.session;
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
  private readonly isOnline: () => boolean;
  private readonly requireApiKey: () => boolean;
  private readonly bootstrapStorage: (hasTarget?: boolean) => Promise<void>;
  private readonly saveStore: SoloAdventureSaveStore;
  private readonly isGuest: () => boolean;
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
  private openRequest = 0;
  private boundVaultId: string | null = null;
  private activeSessionKey: string | null = null;
  private lastProviderError: unknown = null;
  private lastSaveError: unknown = null;
  private lastBootOptions: SoloAdventureBootOptions = {};
  private destroyPromise: Promise<void> | null = null;
  private startInFlight: Promise<boolean> | null = null;
  private startToken = 0;
  private activeStartSeed: SoloResolvedStartSeed | null = null;
  private storageBootstrapped = false;
  private activeTurnTask: Promise<void> | null = null;
  private switchAttempt = 0;
  private pendingOpening: {
    draftKey: string;
    vaultId: string;
    sessionId: string;
    seed: SoloResolvedStartSeed;
  } | null = null;

  constructor(deps: SoloAdventureSessionControllerDeps = {}) {
    this.repository = deps.repository ?? adventureSessionRepository;
    const config = resolveControllerConfig(deps, this.repository);
    this.policy = config.policy;
    this.settings = config.settings;
    this.isStorageAiEnabled = config.isStorageAiEnabled;
    this.isOnline = config.isOnline;
    this.requireApiKey = config.requireApiKey;
    this.bootstrapStorage = config.bootstrapStorage;
    this.isGuest = config.isGuest;
    this.saveStore = config.saveStore;
    this.packageRepository =
      deps.packageRepository ?? adventurePackageRepository;
    this.pendingPackages =
      deps.pendingPackages ?? pendingAdventurePackageService;
    this.fetchPublished =
      deps.fetchPublished ??
      ((packageId) => fetchPublishedAdventurePackage(packageId, basePath()));
    this.createNonce =
      deps.idGenerator ?? (() => globalThis.crypto.randomUUID());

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
        config.authority,
        (vaultId) => !this.disposed && this.boundVaultId === vaultId,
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
    return null;
  }

  get capabilities(): SoloAdventureCapabilities {
    if (this.isGuest()) return {};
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

  private evaluateEligibility() {
    return evaluateSoloAiEligibility({
      aiDisabled: this.policy.aiDisabled,
      storageAiEnabled: this.isStorageAiEnabled(),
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

  private async tryInitSettings(): Promise<void> {
    try {
      await this.settings.init?.();
    } catch (cause) {
      console.warn("[SoloAdventure] Failed to load AI settings", cause);
    }
  }

  private async tryBootstrapStorage(hasTarget: boolean): Promise<boolean> {
    try {
      await this.bootstrapStorage(hasTarget);
      this.storageBootstrapped = true;
      return true;
    } catch {
      if (this.disposed) return false;
      this.loadError =
        "Local storage on this device is unavailable right now. Check browser storage permissions and try again.";
      this.status = "error";
      return false;
    }
  }

  async boot(options: SoloAdventureBootOptions = {}): Promise<void> {
    if (this.disposed) return;
    if (this.isGuest()) {
      this.activeEntry = null;
      this.savedAdventures = [];
      this.missingSave = null;
      this.status = "ready";
      return;
    }
    this.lastBootOptions = options;
    this.loadError = null;
    this.status = "loading";

    await this.tryInitSettings();
    if (this.disposed) return;
    if (!(await this.tryBootstrapStorage(Boolean(options.target)))) return;
    if (this.disposed) return;

    if (options.target) {
      await this.openSession(options.target.vaultId, options.target.sessionId);
      return;
    }
    await this.refreshLibrary();
    if (!this.disposed && options.incomingLaunch) {
      await this.handleIncomingLaunch(options.incomingLaunch);
    }
  }

  async retryBoot(): Promise<void> {
    await this.boot(this.lastBootOptions);
  }

  private applyLibraryListing(
    listing: Awaited<ReturnType<SoloAdventureSaveStore["listSavedAdventures"]>>,
  ): void {
    this.savedAdventures = listing.items;
    this.missingSave = listing.missingLastPlayed;
    this.activeEntry = listing.continueItem
      ? {
          vaultId: listing.continueItem.vaultId,
          entry: listing.continueItem.entry,
        }
      : null;
    if (!this.manager.session) this.status = "ready";
  }

  async refreshLibrary(): Promise<void> {
    if (this.disposed || this.isGuest()) return;
    try {
      const listing = await this.saveStore.listSavedAdventures();
      if (!this.disposed) this.applyLibraryListing(listing);
    } catch (cause) {
      if (this.disposed) return;
      this.loadError =
        cause instanceof SoloSaveError
          ? cause.message
          : "Unable to read your saved solo adventures right now.";
      if (!this.manager.session) this.status = "error";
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

  private isOpenCurrent(request: number): boolean {
    return !this.disposed && request === this.openRequest;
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
  ): Promise<boolean> {
    const key = sessionKey(vaultId, sessionId);
    const pendingCleanup = pendingSameTabCleanups.get(key);
    if (pendingCleanup) {
      await pendingCleanup;
      if (!this.isOpenCurrent(request)) return false;
    }
    if (
      this.manager.session &&
      !this.matchesOpenedSession(vaultId, sessionId)
    ) {
      this.sourcePackage = null;
      await this.manager.close().catch(() => {});
      if (!this.isOpenCurrent(request)) return false;
    }
    this.boundVaultId = vaultId;
    this.activeSessionKey = key;
    return true;
  }

  private loadSourcePackageForOpen(
    vaultId: string,
    sessionId: string,
    request: number,
  ): void {
    this.sourcePackage = null;
    void this.manager
      .loadSourcePackage()
      .then((pkg) => {
        if (
          this.isOpenCurrent(request) &&
          this.matchesOpenedSession(vaultId, sessionId)
        ) {
          this.sourcePackage = pkg;
        }
      })
      .catch(() => {});
  }

  private finishOpenSession(
    vaultId: string,
    sessionId: string,
    request: number,
  ): boolean {
    if (!this.matchesOpenedSession(vaultId, sessionId)) {
      return this.failOpenSession();
    }
    this.missingSave = null;
    this.saveStore.recordSessionOpened(
      vaultId,
      sessionId,
      this.manager.session?.updatedAt,
    );
    this.loadSourcePackageForOpen(vaultId, sessionId, request);
    this.status = "playing";
    return true;
  }

  async openSession(vaultId: string, sessionId: string): Promise<boolean> {
    if (this.disposed || this.isGuest()) return false;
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
    this.recovery = null;
    this.status = "loading";

    if (!(await this.prepareOpen(vaultId, sessionId, request))) return false;
    try {
      await this.manager.open(vaultId, sessionId);
      if (!this.isOpenCurrent(request)) {
        if (this.disposed) await this.manager.destroy().catch(() => {});
        return false;
      }
      return this.finishOpenSession(vaultId, sessionId, request);
    } catch (cause) {
      return this.isOpenCurrent(request)
        ? this.failOpenSession(isMissingSessionError(cause))
        : false;
    }
  }

  private canRunTurnAction(): boolean {
    return (
      !this.disposed &&
      Boolean(this.manager.session) &&
      !this.manager.readOnly &&
      !this.isBusy()
    );
  }

  private canRetryOpening(): boolean {
    const session = this.manager.session;
    return (
      !this.disposed &&
      Boolean(session) &&
      !this.manager.readOnly &&
      session!.turns.length === 0 &&
      !session!.pendingRoll &&
      this.manager.phase !== "generating"
    );
  }

  private settlePhaseRecovery(target: SoloRecoveryTarget): void {
    if (this.disposed) return;
    if (this.manager.phase === "error" || this.manager.phase === "offline") {
      this.recovery = this.classifyFailure(target, this.manager.errorMessage);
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
      this.saveStore.markCampaignCommitted(
        current.vaultId,
        current.id,
        current.updatedAt,
      );
    }
  }

  get isTurnInFlight(): boolean {
    return Boolean(this.activeTurnTask) || this.isBusy();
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
    if (!this.canRunTurnAction()) return;
    const text = action ?? this.manager.draft;
    if (!text.trim()) return;
    this.manager.draft = text;
    if (!this.checkActionEligibility("play")) return;

    await this.runTrackedTurn(
      () => this.manager.submitAction(text, true),
      () => this.settlePhaseRecovery("play"),
    );
  }

  async submitAskGm(question?: string): Promise<void> {
    if (!this.canRunTurnAction()) return;
    const text = question ?? this.manager.oocDraft;
    if (!text.trim()) return;
    this.manager.oocDraft = text;
    if (!this.checkActionEligibility("ooc")) return;

    await this.runTrackedTurn(
      () => this.manager.submitOocQuestion(text, true),
      () => {
        if (!this.disposed && this.manager.oocErrorMessage) {
          this.recovery = this.classifyFailure(
            "ooc",
            this.manager.oocErrorMessage,
          );
        }
      },
    );
  }

  async retryOpening(): Promise<void> {
    if (!this.canRetryOpening()) return;
    if (!this.checkActionEligibility("opening")) return;

    await this.runTrackedTurn(
      () => this.manager.retryOpening(),
      () => this.settlePhaseRecovery("opening"),
    );
  }

  cancelPendingSwitch(): void {
    this.switchAttempt += 1;
  }

  private async settleInFlightForSwitch(
    mode: SoloSwitchMode,
    attempt: number,
    onWaitingChange?: (waiting: boolean) => void,
  ): Promise<boolean> {
    if (!this.isTurnInFlight) return true;
    if (mode === "cancel") {
      this.cancel();
      await this.activeTurnTask?.catch(() => {});
    } else {
      onWaitingChange?.(true);
      try {
        await this.activeTurnTask?.catch(() => {});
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
    identity: SoloSessionIdentity,
    draftSnapshot: {
      draft: string;
      oocDraft: string;
      composerMode: "play" | "ooc";
    },
    base: string,
    navigate: (url: string) => void | Promise<void>,
  ): Promise<SoloSwitchResult> {
    const failedMessage =
      "Couldn't open full AI GM right now. Your adventure is still open and saved.";
    const live = this.manager.session;
    if (!live) return { ok: false, error: failedMessage };

    let url: string;
    try {
      url = buildFullAiGmUrl(base, identity);
    } catch {
      return { ok: false, error: failedMessage };
    }

    this.saveStore.recordSessionOpened(live.vaultId, live.id, live.updatedAt);
    try {
      await this.manager.close();
      await navigate(url);
      return { ok: true, url };
    } catch {
      await this.recoverAfterFailedSwitch(identity, draftSnapshot);
      return { ok: false, error: failedMessage };
    }
  }

  async switchToFullAiGm(
    navigate: (url: string) => void | Promise<void>,
    options: {
      base?: string;
      mode?: SoloSwitchMode;
      onWaitingChange?: (waiting: boolean) => void;
    } = {},
  ): Promise<SoloSwitchResult> {
    const initial = this.manager.session;
    if (this.disposed || this.isGuest() || !initial) {
      return {
        ok: false,
        error: "No active solo adventure to open in full AI GM.",
      };
    }

    const attempt = ++this.switchAttempt;
    const identity: SoloSessionIdentity = {
      vaultId: initial.vaultId,
      sessionId: initial.id,
    };
    const draftSnapshot = this.captureDraftSnapshot();
    const settled = await this.settleInFlightForSwitch(
      options.mode ?? "wait",
      attempt,
      options.onWaitingChange,
    );
    if (!settled) return { ok: false, cancelled: true };

    return this.performFullAiGmNavigate(
      identity,
      draftSnapshot,
      options.base ?? "",
      navigate,
    );
  }

  cancel(): void {
    this.manager.cancel();
    this.lastProviderError = null;
    this.recovery = null;
  }

  async tryTakeControl(): Promise<boolean> {
    const snapshot = this.captureDraftSnapshot();
    const took = await this.manager.tryTakeControl();
    if (took && !this.disposed) {
      this.restoreDraftSnapshot(snapshot);
      if (this.recovery?.kind === "revision-conflict") {
        this.recovery = null;
      }
    }
    return took;
  }

  async reloadPreservingDraft(): Promise<boolean> {
    const identity = this.manager.session
      ? {
          vaultId: this.manager.session.vaultId,
          sessionId: this.manager.session.id,
        }
      : (this.lastBootOptions.target ?? null);
    if (!identity) return false;

    const snapshot = this.captureDraftSnapshot();
    await this.manager.close().catch(() => {});
    const ok = await this.openSession(identity.vaultId, identity.sessionId);
    if (!this.disposed) {
      this.restoreDraftSnapshot(snapshot);
      if (ok) this.recovery = null;
    }
    return ok;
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

  async launchContinuation(
    candidate: AdventureContinuationCandidate,
  ): Promise<AdventureSession> {
    const updated = await this.manager.launchContinuation(candidate);
    if (!this.disposed) {
      this.saveStore.markCampaignCommitted(
        updated.vaultId,
        updated.id,
        updated.updatedAt,
      );
    }
    return updated;
  }

  async acknowledgeCompletion(eventId: string): Promise<void> {
    if (this.disposed || this.manager.readOnly) return;
    const prevRevision = this.manager.session?.revision ?? -1;
    await this.manager.acknowledgeCompletion(eventId);
    this.recordCommitIfAdvanced(prevRevision);
  }

  openChooser(): void {
    if (this.disposed || this.isGuest()) return;
    this.chooserOpen = true;
    this.startViewOpen = false;
    this.recovery = null;
  }

  closeChooser(): void {
    this.chooserOpen = false;
    this.handoffPrompt = null;
    this.handoffError = null;
    this.recovery = null;
  }

  dismissHandoff(): void {
    this.handoffPrompt = null;
    this.handoffError = null;
  }

  async retryPackageCheck(): Promise<boolean> {
    if (this.disposed) return false;
    return this.manager.retryPackageCheck();
  }

  private async handleIncomingLaunch(intent: SoloLaunchIntent): Promise<void> {
    if (intent.kind === "invalid") {
      this.handoffError = intent.reason;
      this.chooserOpen = true;
      return;
    }
    if (intent.kind === "published") {
      await this.launchPublishedAdventure(intent.packageId);
      return;
    }
    await this.handlePendingGeneratedHandoff();
  }

  private async tryResumeLaunchedToken(ownerToken?: string): Promise<boolean> {
    if (!ownerToken) return false;
    const identity = this.saveStore.getLaunchedTokenSession(ownerToken);
    if (!identity) return false;
    const exists = this.savedAdventures.some(
      (item) =>
        item.vaultId === identity.vaultId &&
        item.entry.id === identity.sessionId &&
        item.entry.loadCondition !== "unreadable",
    );
    if (!exists) return false;
    return this.openSession(identity.vaultId, identity.sessionId);
  }

  private async handlePendingGeneratedHandoff(): Promise<void> {
    const staged = this.pendingPackages.peek();
    if (!staged) {
      this.handoffError =
        "No pending generated adventure was found. Generate one or choose an adventure below.";
      this.chooserOpen = true;
      return;
    }
    if (await this.tryResumeLaunchedToken(staged.ownerToken)) return;
    await this.prepareAndLaunchPackage(staged.pkg, "pending", {
      ownerToken: staged.ownerToken,
    });
  }

  private async prepareAndLaunchPackage(
    raw: unknown,
    source: "pending" | "published",
    options: { ownerToken?: string; forceFresh?: boolean } = {},
  ): Promise<boolean> {
    const prepared = await preparePackageLaunchData(
      raw,
      this.savedAdventures,
      source,
      options.ownerToken,
    );
    if (!prepared.ok) {
      this.handoffError = prepared.error;
      this.chooserOpen = true;
      return false;
    }
    if (!options.forceFresh && prepared.prompt) {
      this.handoffPrompt = prepared.prompt;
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
    });
  }

  async launchPublishedAdventure(
    packageId: string,
    options: { forceFresh?: boolean } = {},
  ): Promise<boolean> {
    if (
      this.disposed ||
      this.isGuest() ||
      this.launchingId ||
      this.startInFlight
    ) {
      return false;
    }
    this.launchingId = packageId;
    this.handoffError = null;
    try {
      const fetched = await this.fetchPublished(packageId);
      if (!fetched.ok) {
        this.handoffError = fetched.error;
        this.chooserOpen = true;
        return false;
      }
      return await this.prepareAndLaunchPackage(
        fetched.raw,
        "published",
        options,
      );
    } finally {
      this.launchingId = null;
    }
  }

  async launchPremiseStarter(starterId: string): Promise<boolean> {
    const seed = buildPremiseStarterSeed(starterId);
    if (!seed) {
      this.handoffError = "That story premise isn't available right now.";
      return false;
    }
    this.chooserOpen = false;
    this.handoffPrompt = null;
    this.handoffError = null;
    return this.runStartFlow(seed);
  }

  async confirmHandoffResume(): Promise<boolean> {
    const prompt = this.handoffPrompt;
    if (!prompt) return false;
    if (prompt.ownerToken) {
      this.pendingPackages.clearIfOwned(prompt.ownerToken);
    }
    this.handoffPrompt = null;
    this.chooserOpen = false;
    return this.openSession(
      prompt.match.item.vaultId,
      prompt.match.item.entry.id,
    );
  }

  async confirmHandoffFresh(): Promise<boolean> {
    const prompt = this.handoffPrompt;
    if (!prompt) return false;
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

  private async runPackageStart(input: {
    pkg: AdventureJsonV1;
    hash: string;
    entrySceneId: string;
    card: SoloSpoilerSafePackageCard;
    ownerToken?: string;
    forceFresh?: boolean;
  }): Promise<boolean> {
    const draftKey = buildPackageStartDraftKey(
      input.hash,
      Boolean(input.forceFresh),
      this.createNonce(),
    );
    const vaultId = await this.saveStore.provisionCampaignVault({
      title: input.pkg.title,
      draftKey,
    });
    const saved = await this.packageRepository.saveApprovedJson(
      vaultId,
      input.pkg,
    );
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
    });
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
    if (!this.hasCommittedOpening(current)) {
      this.recovery = this.classifyFailure(
        "opening",
        this.manager.errorMessage,
      );
      this.chooserOpen = true;
      return false;
    }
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

  private async startValidatedPackage(input: {
    pkg: AdventureJsonV1;
    hash: string;
    entrySceneId: string;
    card: SoloSpoilerSafePackageCard;
    ownerToken?: string;
    forceFresh?: boolean;
  }): Promise<boolean> {
    if (this.disposed || this.isGuest() || this.startInFlight) return false;
    if (!this.checkActionEligibility("opening")) {
      this.chooserOpen = true;
      return false;
    }
    this.handoffError = null;
    this.starting = true;
    try {
      return await this.runPackageStart(input);
    } catch (cause) {
      this.lastProviderError = cause;
      this.handoffError =
        cause instanceof SoloSaveError
          ? cause.message
          : "Couldn't launch this adventure right now. Your saved adventures are unchanged.";
      this.chooserOpen = true;
      return false;
    } finally {
      this.starting = false;
    }
  }

  openStartForm(): void {
    if (this.disposed || this.isGuest()) return;
    this.startViewOpen = true;
    this.startError = null;
    this.recovery = null;
  }

  closeStartForm(): void {
    if (this.starting) this.cancelStart();
    this.startViewOpen = false;
    this.startError = null;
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
    if (!this.isGuest()) this.startViewOpen = true;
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
    this.startToken += 1;
    this.startInFlight = null;
    this.activeStartSeed = null;
    this.manager.cancel();
    this.starting = false;
    this.startLoadingPreview = null;
    this.startError =
      "Opening cancelled. Your setup is still here when you're ready.";
  }

  private isStartCancelled(token: number): boolean {
    return this.disposed || token !== this.startToken;
  }

  private async applySeedDicePresets(
    seed: SoloResolvedStartSeed,
  ): Promise<void> {
    for (const preset of seed.dicePresets) {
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

  private async reopenOrDiscardStoredPending(pending: {
    vaultId: string;
    sessionId: string;
  }): Promise<{ vaultId: string; sessionId: string } | null> {
    const loaded = await this.repository
      .load(pending.vaultId, pending.sessionId)
      .catch(() => null);
    if (loaded?.condition !== "normal" || loaded.session.turns.length > 0) {
      return null;
    }
    if (loaded.session.status === "active") {
      this.boundVaultId = pending.vaultId;
      await this.manager.open(pending.vaultId, pending.sessionId);
      await this.manager.retryOpening();
      return { vaultId: pending.vaultId, sessionId: pending.sessionId };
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
  ): Promise<{ vaultId: string; sessionId: string } | null> {
    const pending = this.pendingOpening;
    if (!pending || pending.draftKey !== seed.draftKey) return null;
    if (this.isActiveOpenPending(pending.vaultId, pending.sessionId)) {
      await this.manager.retryOpening();
      return { vaultId: pending.vaultId, sessionId: pending.sessionId };
    }
    return this.reopenOrDiscardStoredPending(pending);
  }

  private async ensurePendingSession(
    seed: SoloResolvedStartSeed,
  ): Promise<{ vaultId: string; sessionId: string }> {
    const reused = await this.tryReusePendingOpening(seed);
    if (reused) return reused;
    if (!this.storageBootstrapped) {
      await this.bootstrapStorage(true);
      this.storageBootstrapped = true;
    }
    const vaultId = await this.saveStore.provisionCampaignVault({
      title: seed.title,
      draftKey: seed.draftKey,
    });
    this.boundVaultId = vaultId;
    const created = await this.manager.start({
      vaultId,
      title: seed.title,
      premise: seed.premise,
      playerCharacter: seed.playerCharacter,
      ...(seed.scenarioSeed ? { scenarioSeed: seed.scenarioSeed } : {}),
    });
    this.pendingOpening = {
      draftKey: seed.draftKey,
      vaultId,
      sessionId: created.id,
      seed,
    };
    return { vaultId, sessionId: created.id };
  }

  private async finalizeCommittedOpening(
    seed: SoloResolvedStartSeed,
    vaultId: string,
    session: NonNullable<AdventureManager["session"]>,
  ): Promise<true> {
    await this.applySeedDicePresets(seed);
    this.saveStore.markCampaignCommitted(
      vaultId,
      session.id,
      session.updatedAt,
    );
    this.pendingOpening = null;
    this.activeStartSeed = null;
    this.startViewOpen = false;
    this.startLoadingPreview = null;
    this.startError = null;
    this.recovery = null;
    this.startDraft = createDefaultSoloStartDraft();
    this.activeSessionKey = sessionKey(vaultId, session.id);
    this.status = "playing";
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

  private async executeStartFlow(
    seed: SoloResolvedStartSeed,
    token: number,
  ): Promise<boolean> {
    try {
      const { vaultId } = await this.ensurePendingSession(seed);
      if (this.isStartCancelled(token)) {
        await this.cleanupCancelledStart();
        return false;
      }
      const current = this.manager.session;
      if (this.hasCommittedOpening(current)) {
        return this.finalizeCommittedOpening(seed, vaultId, current);
      }
      this.recovery = this.classifyFailure(
        "opening",
        this.manager.errorMessage,
      );
      return false;
    } catch (cause) {
      if (this.isStartCancelled(token)) return false;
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
    if (this.disposed || this.isGuest()) return Promise.resolve(false);
    if (!this.checkActionEligibility("opening")) return Promise.resolve(false);

    const token = ++this.startToken;
    this.starting = true;
    this.startError = null;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.startLoadingPreview = seed.loadingPreview;

    const task = this.executeStartFlow(seed, token).finally(() => {
      if (this.startInFlight === task) this.startInFlight = null;
      if (token === this.startToken) this.activeStartSeed = null;
    });
    this.activeStartSeed = seed;
    this.startInFlight = task;
    return task;
  }

  async retryRecovery(): Promise<void> {
    const current = this.effectiveRecovery;
    if (!current) return;
    if (current.canReload) {
      await this.reloadPreservingDraft();
      return;
    }
    if (current.target === "ooc") {
      await this.submitAskGm(this.manager.oocDraft);
      return;
    }
    if (current.target === "opening") {
      if (this.startViewOpen && this.pendingOpening) {
        await this.runStartFlow(this.pendingOpening.seed);
        return;
      }
      if (this.startViewOpen) {
        await this.startCustomAdventure();
        return;
      }
      await this.retryOpening();
      return;
    }
    await this.submitPlayAction(this.manager.draft);
  }

  dismissRecovery(): void {
    this.resetErrorState();
    if (this.manager.phase === "offline") {
      this.manager.phase = recoverablePhaseFor(this.manager.session);
    }
  }

  async closeSession(): Promise<void> {
    this.openRequest += 1;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    this.sourcePackage = null;
    await this.manager.close();
    this.boundVaultId = null;
    this.activeSessionKey = null;
    this.lastBootOptions = { ...this.lastBootOptions, target: null };
    await this.refreshLibrary();
    this.status = "ready";
  }

  destroy(): Promise<void> {
    if (this.destroyPromise) return this.destroyPromise;
    this.disposed = true;
    this.openRequest += 1;
    this.startToken += 1;
    this.sourcePackage = null;
    const key = this.manager.session
      ? sessionKey(this.manager.session.vaultId, this.manager.session.id)
      : this.activeSessionKey;
    this.boundVaultId = null;
    this.activeSessionKey = null;

    const cleanup = this.manager.destroy().catch(() => {});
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
