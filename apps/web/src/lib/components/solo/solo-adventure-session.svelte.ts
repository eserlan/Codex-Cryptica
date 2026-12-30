import { SoloAdventureSessionController as SoloSessionRuntime } from "./solo-session-runtime.svelte.js";
import type * as turns from "./solo-session-turns.svelte.js";
import type { SoloAdventureSessionControllerDeps } from "./solo-session-types.js";
export { buildSoloRecoveryHandlers } from "./solo-session-recovery-handlers.js";
export type {
  SoloAdventureBootOptions,
  SoloAdventureSessionControllerDeps,
} from "./solo-session-types.js";

declare module "./solo-session-runtime.svelte.js" {
  interface SoloAdventureSessionController {
    undoLatestTurn: typeof turns.undoLatestTurn;
    editAndRerunLatestTurn: typeof turns.editAndRerunLatestTurn;
    regenerateLatestTurn: typeof turns.regenerateLatestTurn;
  }
}

// Keep implementation ports private to sibling workflows and preserve the public facade.
type PublicSession = Pick<
  SoloSessionRuntime,
  | "manager"
  | "repository"
  | "status"
  | "loadError"
  | "closeError"
  | "recovery"
  | "savedAdventures"
  | "hasMoreSavedAdventures"
  | "loadingMoreSavedAdventures"
  | "loadMoreError"
  | "confirmExitWithUnsaved"
  | "missingSave"
  | "settingsLoadFailed"
  | "reloading"
  | "activeEntry"
  | "sourcePackage"
  | "startDraft"
  | "startViewOpen"
  | "starting"
  | "startError"
  | "startLoadingPreview"
  | "chooserOpen"
  | "handoffPrompt"
  | "pendingLaunchConsent"
  | "selectedPackageCharacter"
  | "handoffError"
  | "launchingId"
  | "resumingHandoff"
  | "cancellingStart"
  | "aiDisclosureAccepted"
  | "session"
  | "playerView"
  | "projectPlayerView"
  | "activeTitle"
  | "hasPersonalKey"
  | "aiProviderPathLabel"
  | "setAiDisclosureAccepted"
  | "hasUnsavedProgress"
  | "effectiveRecovery"
  | "capabilities"
  | "enterGuestMode"
  | "boot"
  | "retryBoot"
  | "refreshLibrary"
  | "loadMoreSavedAdventures"
  | "exportBackup"
  | "dismissMissingSave"
  | "openSession"
  | "isTurnInFlight"
  | "submitPlayAction"
  | "undoLatestTurn"
  | "editAndRerunLatestTurn"
  | "regenerateLatestTurn"
  | "submitAskGm"
  | "retryOocQuestion"
  | "retryOpening"
  | "cancelPendingSwitch"
  | "switchToFullAiGm"
  | "resolvePendingRoll"
  | "cancel"
  | "tryTakeControl"
  | "reloadPreservingDraft"
  | "enableAi"
  | "saveApiKey"
  | "useSharedAi"
  | "launchContinuation"
  | "acknowledgeCompletion"
  | "completionMutationPending"
  | "switchingToFullGm"
  | "openChooser"
  | "closeChooser"
  | "dismissHandoff"
  | "retryPackageCheck"
  | "launchPublishedAdventure"
  | "launchPremiseStarter"
  | "confirmHandoffResume"
  | "confirmHandoffFresh"
  | "setPendingLaunchCharacter"
  | "continuePendingPackageLaunch"
  | "openStartForm"
  | "closeStartForm"
  | "selectCharacterPreset"
  | "startCustomAdventure"
  | "startSurpriseAdventure"
  | "cancelStart"
  | "retryRecovery"
  | "dismissRecovery"
  | "cancelUnsavedExit"
  | "closeSession"
  | "destroy"
>;
export type SoloAdventureSessionController = {
  [K in keyof PublicSession]: OmitThisParameter<PublicSession[K]>;
};
export const SoloAdventureSessionController: {
  new (
    deps?: SoloAdventureSessionControllerDeps,
  ): SoloAdventureSessionController;
  readonly prototype: SoloAdventureSessionController;
} = SoloSessionRuntime;
