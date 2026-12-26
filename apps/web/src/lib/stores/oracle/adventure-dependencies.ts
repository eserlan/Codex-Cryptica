import type { AdventureSession } from "@codex/adventure-engine";
import type {
  AdventureOocService,
  AdventureSummaryService,
  AdventureTurnGenerationService,
  AdventureVaultToolExecutor,
} from "@codex/ai-engine";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import {
  adventureControlAuthority,
  type AdventureControlAuthority,
} from "#lib/services/adventure/adventure-control-lease.js";
import {
  adventureControlCoordinator,
  type AdventureControlCoordinator,
} from "#lib/services/adventure/adventure-control-coordinator.js";
import {
  adventureSessionRepository,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import {
  adventureContextService,
  type AdventureContextService,
} from "#lib/services/adventure/adventure-context-service.js";
import {
  adventurePackageContextCache,
  type AdventurePackageContextCache,
} from "#lib/services/adventure/adventure-package-context.js";
import { defaultAdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.default.js";
import type { AdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.js";
import {
  defaultAdventureUndoStore,
  type AdventureUndoStore,
} from "#lib/services/adventure/adventure-undo-storage.js";
import { diceEngine as defaultDiceEngine } from "dice-engine";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import {
  defaultExecuteVaultTool,
  defaultExecuteVaultToolIfEligible,
  defaultGenerationService,
  defaultOocService,
  defaultSummaryService,
  isAdventureVaultCurrent,
  clearDefaultGenerationInteraction,
  confirmDefaultGenerationInteraction,
} from "./adventure-generation.svelte";
export interface AdventureManagerDependencies {
  repository?: AdventureSessionRepository;
  generation?: Pick<AdventureTurnGenerationService, "generate">;
  /** Folds older turns into the rolling story notes. */
  summary?: Pick<AdventureSummaryService, "summarize">;
  /** Stateless read-only OOC clarification service. */
  ooc?: Pick<AdventureOocService, "ask">;
  clearGenerationInteraction?: (sessionId: string) => Promise<void>;
  confirmGenerationInteraction?: (
    sessionId: string,
    revision?: number,
  ) => Promise<void>;
  context?: AdventureContextService;
  /** Loads and caches the pinned adventure package of a package session. */
  packages?: Pick<AdventurePackageContextCache, "load" | "peek" | "verifyPin">;
  authority?: AdventureControlAuthority;
  coordinator?: AdventureControlCoordinator;
  now?: () => string;
  dice?: Pick<typeof defaultDiceEngine, "evaluate">;
  idGenerator?: () => string;
  /** Public metadata for turn commits; waits briefly when artwork is enabled and still warming. */
  artworkCatalogue?: () =>
    | readonly ArtworkAsset[]
    | Promise<readonly ArtworkAsset[]>;
  /** Non-blocking warm-up called when an adventure opens or starts. */
  warmArtworkCatalogue?: () => void;
  /** Optional read-only local vault tool executor for AI GM turns. */
  executeVaultTool?: AdventureVaultToolExecutor;
  /** Creates a vault-bound tool executor scoped to the active turn session's vault and period. */
  createVaultToolExecutor?: (
    vaultId: string,
    session?: AdventureSession,
  ) => AdventureVaultToolExecutor | undefined;
  /** Subscribes to vault switch events so active generations abort synchronously. */
  subscribeVaultSwitch?: (listener: (vaultId: string) => void) => () => void;
  /** Checks that the live active vault still matches the turn session's vault. */
  isVaultCurrent?: (vaultId: string) => boolean;
  /** Native ESSER adjudication (#5841); inert outside ESSER vaults. */
  esser?: AdventureEsserPort;
  /** Whether opening a session with a recorded pending roll auto-dispatches AI resolution (defaults to true). */
  autoResumeRecordedRoll?: boolean;
  /** Latest-turn undo sidecar store (OPFS root with in-memory fallback). */
  undoStore?: AdventureUndoStore;
}

let vaultSwitchSubscriptionSeq = 0;

function defaultSubscribeVaultSwitch(listener: (vaultId: string) => void) {
  vaultSwitchSubscriptionSeq += 1;
  return vaultEventBus.subscribe((event) => {
    if (event.type === "VAULT_SWITCHED" || event.type === "VAULT_OPENING") {
      listener(event.vaultId);
    }
  }, `adventure-runtime-vault-switch-${vaultSwitchSubscriptionSeq}`);
}

export const DEFAULT_CATALOGUE_COMMIT_WAIT_MS = 250;

export interface ArtworkCatalogueResolverDeps {
  catalogue?: Pick<typeof defaultArtworkCatalogue, "peek" | "get">;
  isFlagEnabled?: () => boolean;
  isArtworkEnabled?: () => boolean;
  waitMs?: number;
}

async function waitForArtworkCatalogue(
  catalogue: Pick<typeof defaultArtworkCatalogue, "get">,
  waitMs: number,
): Promise<readonly ArtworkAsset[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    const assets = await Promise.race([
      catalogue.get().catch(() => null),
      timeout,
    ]);
    return assets ?? [];
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Returns already-loaded catalogue assets synchronously, skips loading when
 * artwork is flagged off or disabled, and otherwise bounds cold-start waits.
 */
export function createDefaultArtworkCatalogueResolver(
  deps: ArtworkCatalogueResolverDeps = {},
): () => readonly ArtworkAsset[] | Promise<readonly ArtworkAsset[]> {
  const catalogue = deps.catalogue ?? defaultArtworkCatalogue;
  const isFlagEnabled =
    deps.isFlagEnabled ?? (() => featureFlags.isEnabled("adventureArtwork"));
  const isArtworkEnabled =
    deps.isArtworkEnabled ?? (() => artworkPreferences.enabled);
  const waitMs = deps.waitMs ?? DEFAULT_CATALOGUE_COMMIT_WAIT_MS;

  return () => {
    if (!isFlagEnabled() || !isArtworkEnabled()) return [];
    const peeked = catalogue.peek();
    if (peeked !== null) return peeked;
    return waitForArtworkCatalogue(catalogue, waitMs);
  };
}

function createDefaultArtworkCatalogueWarmer(
  deps: Pick<
    ArtworkCatalogueResolverDeps,
    "catalogue" | "isFlagEnabled" | "isArtworkEnabled"
  > = {},
): () => void {
  const catalogue = deps.catalogue ?? defaultArtworkCatalogue;
  const isFlagEnabled =
    deps.isFlagEnabled ?? (() => featureFlags.isEnabled("adventureArtwork"));
  const isArtworkEnabled =
    deps.isArtworkEnabled ?? (() => artworkPreferences.enabled);

  return () => {
    if (catalogue.peek() !== null) return;
    if (!isFlagEnabled() || !isArtworkEnabled()) return;
    void catalogue.get().catch(() => {});
  };
}

export function resolveAdventureDependencies(
  dependencies: AdventureManagerDependencies = {},
): Required<AdventureManagerDependencies> {
  const {
    repository = adventureSessionRepository,
    generation = defaultGenerationService(),
    summary = defaultSummaryService(),
    ooc = defaultOocService(),
    clearGenerationInteraction = clearDefaultGenerationInteraction,
    confirmGenerationInteraction = confirmDefaultGenerationInteraction,
    context = adventureContextService,
    packages = adventurePackageContextCache,
    authority = adventureControlAuthority,
    coordinator = adventureControlCoordinator,
    now = () => new Date().toISOString(),
    dice = defaultDiceEngine,
    idGenerator = systemIdGenerator.uuid,
    artworkCatalogue = createDefaultArtworkCatalogueResolver(),
    warmArtworkCatalogue = dependencies.artworkCatalogue
      ? () => {}
      : createDefaultArtworkCatalogueWarmer(),
    executeVaultTool = defaultExecuteVaultTool(),
    createVaultToolExecutor = dependencies.executeVaultTool
      ? () => dependencies.executeVaultTool!
      : (vaultId: string, session?: AdventureSession) =>
          defaultExecuteVaultToolIfEligible(vaultId, session),
    subscribeVaultSwitch = defaultSubscribeVaultSwitch,
    isVaultCurrent = isAdventureVaultCurrent,
    esser = defaultAdventureEsserPort,
    autoResumeRecordedRoll = true,
    undoStore = defaultAdventureUndoStore,
  } = dependencies;
  return {
    repository,
    generation,
    summary,
    ooc,
    clearGenerationInteraction,
    confirmGenerationInteraction,
    context,
    packages,
    authority,
    coordinator,
    now,
    dice,
    idGenerator,
    artworkCatalogue,
    warmArtworkCatalogue,
    executeVaultTool,
    createVaultToolExecutor,
    subscribeVaultSwitch,
    isVaultCurrent,
    esser,
    autoResumeRecordedRoll,
    undoStore,
  };
}
