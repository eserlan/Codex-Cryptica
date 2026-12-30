import type {
  PlayerCharacter,
  SourceRecordReference,
} from "@codex/adventure-engine";
import { type SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import {
  buildPremiseStarterSeed,
  preparePackageLaunchData,
  validateIncomingAdventurePackage,
  type SoloLaunchIntent,
} from "./solo-adventure-launch.js";
import {
  resolveDefaultPackageCharacter,
  resolvePackagePlayerCharacter,
  type SoloPackageCharacterChoice,
} from "./solo-package-character.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function openChooser(this: SoloAdventureSessionController): void {
  if (this.disposed || this.isGuestBlocked()) return;
  this.chooserOpen = true;
  this.startViewOpen = false;
  this.recovery = null;
}

export function abortLaunchController(
  this: SoloAdventureSessionController,
): void {
  this.launchAbortController?.abort();
  this.launchAbortController = null;
}

function cancelInFlightHandoffResume(
  controller: SoloAdventureSessionController,
): void {
  controller.launchRequest += 1;
  if (controller.resumingHandoff) {
    controller.cancelledHandoffOpenRequest = ++controller.openRequest;
    controller.resumingHandoff = false;
    if (controller.status === "loading") {
      controller.status = "ready";
    }
  }
}

export function closeChooser(this: SoloAdventureSessionController): void {
  cancelInFlightHandoffResume(this);
  this.abortLaunchController();
  this.pendingPackageOpening = null;
  this.chooserOpen = false;
  this.handoffPrompt = null;
  this.pendingLaunchConsent = null;
  this.selectedPackageCharacter = null;
  this.handoffError = null;
  this.recovery = null;
}

export function dismissHandoff(this: SoloAdventureSessionController): void {
  cancelInFlightHandoffResume(this);
  this.handoffPrompt = null;
  this.pendingLaunchConsent = null;
  this.selectedPackageCharacter = null;
  this.handoffError = null;
}

export async function retryPackageCheck(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (this.disposed) return false;
  const beforeKey = this.activeSessionKey;
  const beforeId = this.manager.session?.id ?? null;
  const ok = await this.manager.retryPackageCheck();
  if (ok && isPackageCheckCurrent(this, beforeKey, beforeId)) {
    const loaded = await this.manager.loadSourcePackage().catch(() => null);
    if (isPackageCheckCurrent(this, beforeKey, beforeId)) {
      this.sourcePackage = loaded;
    }
  }
  return ok;
}

export async function handleIncomingLaunch(
  this: SoloAdventureSessionController,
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

export async function tryResumeSavedLaunch(
  this: SoloAdventureSessionController,
  identity: SoloSessionIdentity | null,
  request?: number,
): Promise<boolean> {
  if (!identity) return false;
  const cachedMatch = this.savedAdventures.some(
    (item) =>
      item.vaultId === identity.vaultId &&
      item.entry.id === identity.sessionId &&
      item.entry.loadCondition !== "unreadable",
  );
  if (!cachedMatch) {
    const directMatch = await this.saveStore
      .findSavedAdventureByIdentity(identity)
      .catch(() => null);
    if (request !== undefined && !this.isOpenCurrent(request)) return false;
    if (!directMatch) return false;
  }
  return this.openSession(identity.vaultId, identity.sessionId);
}

export async function tryResumeLaunchedToken(
  this: SoloAdventureSessionController,
  ownerToken?: string,
  request?: number,
): Promise<boolean> {
  if (!ownerToken) return false;
  return this.tryResumeSavedLaunch(
    this.saveStore.getLaunchedTokenSession(ownerToken),
    request,
  );
}

export async function handlePendingGeneratedHandoff(
  this: SoloAdventureSessionController,
  request?: number,
): Promise<void> {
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

export function isLaunchStale(
  this: SoloAdventureSessionController,
  request?: number,
  launchToken?: number,
): boolean {
  return (
    this.disposed ||
    this.isGuestBlocked() ||
    (request !== undefined && !this.isOpenCurrent(request)) ||
    (launchToken !== undefined && launchToken !== this.launchRequest)
  );
}

export async function prepareAndLaunchPackage(
  this: SoloAdventureSessionController,
  raw: unknown,
  source: "pending" | "published",
  options: {
    ownerToken?: string;
    forceFresh?: boolean;
    request?: number;
    launchToken?: number;
    playerCharacter?: PlayerCharacter;
    sourceRecords?: SourceRecordReference[];
  } = {},
): Promise<boolean> {
  const prevalidated = validateIncomingAdventurePackage(raw);
  if (!prevalidated.ok) {
    this.handoffError = prevalidated.error;
    this.chooserOpen = true;
    return false;
  }
  let indexedMatches;
  try {
    indexedMatches = await this.saveStore.findActiveAdventuresByPackageId(
      prevalidated.pkg.id,
      {
        shouldContinue: () =>
          !this.isLaunchStale(options.request, options.launchToken),
      },
    );
  } catch {
    if (this.isLaunchStale(options.request, options.launchToken)) return false;
    this.handoffError =
      "Couldn't finish checking your saved adventures. Try again before launching.";
    this.chooserOpen = true;
    return false;
  }
  if (this.isLaunchStale(options.request, options.launchToken)) return false;
  const prepared = await preparePackageLaunchData(
    raw,
    indexedMatches,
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
    this.selectedPackageCharacter = null;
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
    ...(options.playerCharacter
      ? { playerCharacter: options.playerCharacter }
      : {}),
    ...(options.sourceRecords ? { sourceRecords: options.sourceRecords } : {}),
  });
}

export async function launchPublishedAdventure(
  this: SoloAdventureSessionController,
  packageId: string,
  options: { forceFresh?: boolean; request?: number } = {},
): Promise<boolean> {
  if (isHandoffBusy(this)) {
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

export async function launchPremiseStarter(
  this: SoloAdventureSessionController,
  starterId: string,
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
  this.selectedPackageCharacter = null;
  this.handoffError = null;
  this.startViewOpen = true;
  return this.runStartFlow(seed);
}

async function cleanupCancelledResume(
  controller: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): Promise<void> {
  const ownsCancelledOpen =
    controller.disposed ||
    (controller.cancelledHandoffOpenRequest !== null &&
      controller.openRequest === controller.cancelledHandoffOpenRequest);
  if (
    !ownsCancelledOpen ||
    !controller.matchesOpenedSession(vaultId, sessionId)
  ) {
    return;
  }
  const cancelledReq = controller.cancelledHandoffOpenRequest;
  const cleanup = (async () => {
    await controller.manager.close().catch(() => {});
    if (
      controller.disposed ||
      (cancelledReq !== null && controller.openRequest === cancelledReq)
    ) {
      controller.sourcePackage = null;
      controller.boundVaultId = null;
      controller.activeSessionKey = null;
      if (!controller.disposed && controller.status === "playing") {
        controller.status = "ready";
      }
    }
  })();
  controller.pendingResumeCleanup = cleanup;
  try {
    await cleanup;
  } finally {
    if (controller.pendingResumeCleanup === cleanup) {
      controller.pendingResumeCleanup = null;
    }
  }
}

export async function confirmHandoffResume(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (isHandoffBusy(this)) {
    return false;
  }
  const prompt = this.handoffPrompt;
  if (!prompt) return false;
  const launchToken = ++this.launchRequest;
  this.cancelledHandoffOpenRequest = null;
  this.resumingHandoff = true;
  this.handoffError = null;
  try {
    const ok = await this.openSession(
      prompt.match.item.vaultId,
      prompt.match.item.entry.id,
    );
    if (this.isLaunchStale(undefined, launchToken)) {
      await cleanupCancelledResume(
        this,
        prompt.match.item.vaultId,
        prompt.match.item.entry.id,
      );
      return false;
    }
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
    this.selectedPackageCharacter = null;
    this.chooserOpen = false;
    return true;
  } finally {
    if (launchToken === this.launchRequest) {
      this.resumingHandoff = false;
    }
  }
}

export function setPendingLaunchCharacter(
  this: SoloAdventureSessionController,
  choice: SoloPackageCharacterChoice | null,
): void {
  this.selectedPackageCharacter = choice;
  if (this.handoffError) {
    this.handoffError = null;
  }
}

export async function confirmHandoffFresh(
  this: SoloAdventureSessionController,
  selection?: {
    playerCharacter?: PlayerCharacter;
    sourceRecords?: SourceRecordReference[];
  },
): Promise<boolean> {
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
    ...(selection?.playerCharacter
      ? { playerCharacter: selection.playerCharacter }
      : {}),
    ...(selection?.sourceRecords
      ? { sourceRecords: selection.sourceRecords }
      : {}),
  });
}

export async function continuePendingPackageLaunch(
  this: SoloAdventureSessionController,
  selection?: SoloPackageCharacterChoice,
): Promise<boolean> {
  const pending = this.pendingLaunchConsent;
  if (!pending) return false;
  if (!this.aiDisclosureAccepted) {
    this.handoffError =
      "Confirm the AI disclosure below before starting this adventure.";
    this.chooserOpen = true;
    return false;
  }
  const activeChoice = selection ?? this.selectedPackageCharacter;
  if (activeChoice) {
    const resolved = resolvePackagePlayerCharacter(activeChoice, pending.pkg);
    if (!resolved.ok) {
      this.handoffError = resolved.message;
      this.chooserOpen = true;
      return false;
    }
    return this.startValidatedPackage({
      ...pending,
      playerCharacter: resolved.playerCharacter,
      ...(resolved.sourceRecords
        ? { sourceRecords: resolved.sourceRecords }
        : {}),
    });
  }
  return this.startValidatedPackage({
    ...pending,
    playerCharacter: resolveDefaultPackageCharacter(pending.pkg),
  });
}

function isPackageCheckCurrent(
  controller: SoloAdventureSessionController,
  key: string | null,
  id: string | null,
): boolean {
  return (
    !controller.disposed &&
    controller.activeSessionKey === key &&
    (controller.manager.session?.id ?? null) === id
  );
}

function isHandoffBusy(controller: SoloAdventureSessionController): boolean {
  return Boolean(
    controller.disposed ||
    controller.isGuestBlocked() ||
    controller.launchingId ||
    controller.resumingHandoff ||
    controller.starting ||
    controller.startInFlight,
  );
}
