import type {
  AdventureJsonV1,
  AdventureSession,
} from "@codex/adventure-engine";
import {
  buildPackageStartDraftKey,
  type SoloPendingConsentLaunch,
} from "./solo-adventure-launch.js";
import { SoloSaveError } from "./solo-adventure-saves.js";
import {
  createDefaultPackageCharacterChoice,
  resolveDefaultPackageCharacter,
} from "./solo-package-character.js";
import { sessionKey } from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export async function cleanupAbortedPackageStart(
  this: SoloAdventureSessionController,
  vaultId: string,
): Promise<void> {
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

export async function runPackageStart(
  this: SoloAdventureSessionController,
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
  const playerCharacter =
    input.playerCharacter ?? resolveDefaultPackageCharacter(input.pkg);
  await this.manager.start({
    vaultId,
    title: input.pkg.title,
    premise:
      input.card.teaser ||
      input.pkg.premise.hook ||
      input.pkg.premise.background,
    playerCharacter,
    ...(input.sourceRecords?.length
      ? { sourceRecords: input.sourceRecords }
      : {}),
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

export async function completePackageOpening(
  this: SoloAdventureSessionController,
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
    this.recovery = this.classifyFailure("opening", this.manager.errorMessage);
    this.chooserOpen = true;
    return false;
  }
  this.pendingLaunchConsent = null;
  this.selectedPackageCharacter = null;
  commitPackageOpening.call(this, vaultId, current, input);
  return true;
}

export async function executeValidatedPackageLaunch(
  this: SoloAdventureSessionController,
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

export async function startValidatedPackage(
  this: SoloAdventureSessionController,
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
  if (!this.aiDisclosureAccepted || !input.playerCharacter) {
    this.pendingLaunchConsent = {
      pkg: input.pkg,
      hash: input.hash,
      entrySceneId: input.entrySceneId,
      card: input.card,
      ...(input.ownerToken ? { ownerToken: input.ownerToken } : {}),
      ...(input.forceFresh ? { forceFresh: true } : {}),
    };
    this.selectedPackageCharacter = createDefaultPackageCharacterChoice(
      input.pkg,
    );
    this.handoffError = this.aiDisclosureAccepted
      ? null
      : "Confirm the AI disclosure below before starting this adventure.";
    this.chooserOpen = true;
    return false;
  }
  const launchToken = input.launchToken ?? ++this.launchRequest;
  this.abortLaunchController();
  const abortController = new AbortController();
  this.launchAbortController = abortController;
  this.pendingLaunchConsent = null;
  this.selectedPackageCharacter = null;
  this.handoffError = null;
  this.starting = true;
  return this.executeValidatedPackageLaunch(
    input,
    launchToken,
    abortController,
  );
}

export function commitPackageOpening(
  this: SoloAdventureSessionController,
  vaultId: string,
  current: AdventureSession,
  input: { pkg: AdventureJsonV1; ownerToken?: string },
): void {
  this.pendingPackageOpening = null;
  this.sourcePackage = input.pkg;
  this.saveStore.markCampaignCommitted(vaultId, current.id, current.updatedAt);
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
}
