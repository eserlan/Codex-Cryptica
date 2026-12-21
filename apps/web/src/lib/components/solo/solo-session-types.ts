import { AdventureContextService } from "#lib/services/adventure/adventure-context-service.js";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { type AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import type { AdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.js";
import { type AdventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { type AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { type PendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import { type AdventureManagerDependencies } from "#lib/stores/oracle/adventure-manager.svelte.js";
import {
  type SoloAiPolicyPort,
  type SoloAiSettingsPort,
  type SoloSessionIdentity,
} from "./solo-adventure-eligibility.js";
import { type SoloLaunchIntent } from "./solo-adventure-launch.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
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
