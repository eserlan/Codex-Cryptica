import type {
  AdventureOocService,
  AdventureSummaryService,
  AdventureTurnGenerationService,
  AdventureVaultToolExecutor,
} from "@codex/ai-engine";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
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
import { diceEngine as defaultDiceEngine } from "dice-engine";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";
import {
  defaultExecuteVaultTool,
  defaultGenerationService,
  defaultOocService,
  defaultSummaryService,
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
  /** Already-loaded public metadata; turn commits never wait for a catalogue fetch. */
  artworkCatalogue?: () => readonly ArtworkAsset[];
  /** Optional read-only local vault tool executor for AI GM turns. */
  executeVaultTool?: AdventureVaultToolExecutor;
}

export function resolveAdventureDependencies({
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
  artworkCatalogue = () => defaultArtworkCatalogue.peek() ?? [],
  executeVaultTool = defaultExecuteVaultTool(),
}: AdventureManagerDependencies = {}): Required<AdventureManagerDependencies> {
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
    executeVaultTool,
  };
}
