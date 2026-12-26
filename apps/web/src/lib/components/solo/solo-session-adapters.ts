import {
  AdventureContextService,
  isEntityHidden,
} from "#lib/services/adventure/adventure-context-service.js";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import {
  adventureControlAuthority,
  type AdventureControlAuthority,
} from "#lib/services/adventure/adventure-control-lease.js";
import type { AdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.js";
import { adventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { type AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import {
  configureAdventureRepository,
  type VaultHandleSource,
} from "#lib/services/adventure/configure-adventure-repository.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import {
  clearDefaultGenerationInteraction,
  confirmDefaultGenerationInteraction,
  createAdventureVaultToolExecutor,
  defaultGenerationService,
  defaultOocService,
  defaultSummaryService,
} from "#lib/stores/oracle/adventure-generation.svelte.js";
import {
  AdventureManager,
  type AdventureManagerDependencies,
} from "#lib/stores/oracle/adventure-manager.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { basePath } from "#lib/utils/base-path.js";
import { entityDb } from "#lib/utils/entity-db.js";
import type { AdventureSession } from "@codex/adventure-engine";
import { isAIEnabled } from "@codex/ai-engine";
import { OracleSettingsService } from "@codex/oracle-engine";
import { type SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { fetchPublishedAdventurePackage } from "./solo-adventure-launch.js";
import { SoloSaveError } from "./solo-adventure-saves.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";
import type { SoloAdventureSessionControllerDeps } from "./solo-session-types.js";
const inertSoloEsserPort: AdventureEsserPort = {
  isActive: () => false,
  promptContext: () => undefined,
  runCheck: async () => ({ ok: false, reason: "esser-inactive" }),
  applyLedgerEntry: async () => ({ ok: false, reason: "esser-inactive" }),
};
function createSoloContextService(): AdventureContextService {
  return new AdventureContextService({
    async getById(_vaultId, id) {
      if (vault.isGuest || !vault.isInitialized) return null;
      const entity = vault.entities[id];
      if (!entity || entity.type !== "character" || isEntityHidden(entity)) {
        return null;
      }
      return {
        id: entity.id,
        title: entity.title,
        type: entity.type,
        text: entity.content || entity.title,
        visibility: entity.visibility,
        labels: entity.labels,
      };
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

export function createSoloVaultHandleSource(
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

export function wrapRepositoryForWriteErrors(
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

function resolveOptionalManagerDeps(deps: SoloAdventureSessionControllerDeps) {
  return {
    ...(deps.packages ? { packages: deps.packages } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.dice ? { dice: deps.dice } : {}),
    ...(deps.idGenerator ? { idGenerator: deps.idGenerator } : {}),
  };
}

export function resolveLaunchDeps(deps: SoloAdventureSessionControllerDeps) {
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
    context: deps.context ?? createSoloContextService(),
    ...(deps.artworkCatalogue
      ? { artworkCatalogue: deps.artworkCatalogue }
      : {}),
    ...(deps.warmArtworkCatalogue
      ? { warmArtworkCatalogue: deps.warmArtworkCatalogue }
      : {}),
    createVaultToolExecutor:
      deps.createVaultToolExecutor ?? createIsolatedVaultToolExecutor,
    subscribeVaultSwitch: () => () => {},
    isVaultCurrent,
    esser: deps.esser ?? inertSoloEsserPort,
    autoResumeRecordedRoll: false,
    ...resolveOptionalManagerDeps(deps),
  };
}

export function createSoloManager(
  controller: SoloAdventureSessionController,
  deps: SoloAdventureSessionControllerDeps,
): AdventureManager {
  const trackedRepository = wrapRepositoryForWriteErrors(
    controller.repository,
    () => {
      controller.lastSaveError = null;
    },
    (error) => {
      controller.lastSaveError = error;
    },
  );

  return new AdventureManager({
    ...buildCoreManagerDeps(
      deps,
      trackedRepository,
      deps.authority ?? adventureControlAuthority,
      (vaultId) =>
        !controller.disposed &&
        !controller.isGuestBlocked() &&
        controller.boundVaultId === vaultId,
    ),
    generation: controller.wrapGeneration(
      deps.generation ?? defaultGenerationService(),
    ),
    ooc: controller.wrapOoc(deps.ooc ?? defaultOocService()),
    summary: controller.wrapSummary(deps.summary ?? defaultSummaryService()),
  });
}

export function resolveSoloEnvironment(
  deps: SoloAdventureSessionControllerDeps,
) {
  return {
    policy: deps.policy ?? discoveryPolicyStore,
    settings: deps.settings ?? createDefaultSoloSettings(),
    isStorageAiEnabled: deps.isStorageAiEnabled ?? (() => isAIEnabled()),
    isGuestMode: deps.isGuest ?? (() => sessionModeStore.isGuestMode),
    isOnline:
      deps.isOnline ??
      (() => typeof navigator === "undefined" || navigator.onLine !== false),
    requireApiKey: deps.requireApiKey ?? (() => false),
    bootstrapStorage: deps.bootstrapStorage ?? defaultBootstrapStorage,
  };
}
