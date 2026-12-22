import { type SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import { type SoloResolvedStartSeed } from "./solo-adventure-start.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export async function executeStartFlow(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token: number,
  signal: AbortSignal,
): Promise<boolean> {
  let trackedIdentity: SoloSessionIdentity | null = null;
  try {
    if (
      !this.settingsInitSucceeded &&
      !(await prepareStartSettings.call(this, seed, token, trackedIdentity))
    )
      return false;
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
    this.recovery = this.classifyFailure("opening", this.manager.errorMessage);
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

export function runStartFlow(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
): Promise<boolean> {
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

async function prepareStartSettings(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token: number,
  identity: SoloSessionIdentity | null,
): Promise<boolean> {
  await this.ensureSettingsBeforeAction();
  if (this.isStartCancelled(token)) {
    await this.reconcileCancelledStart(seed, identity, this.startCancelReason);
    return false;
  }
  return this.checkActionEligibility("opening");
}
