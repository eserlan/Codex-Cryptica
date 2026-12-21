import { pendingSameTabCleanups, sessionKey } from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";
import type { SoloAdventureBootOptions } from "./solo-session-types.js";

export function cancelActiveReload(this: SoloAdventureSessionController): void {
  this.reloadRequest += 1;
  this.activeReloadToken = null;
  this.reloading = false;
}

export function isReloadCurrent(
  this: SoloAdventureSessionController,
  token: number,
): boolean {
  return (
    !this.disposed && !this.isGuestBlocked() && token === this.reloadRequest
  );
}

export async function tryBootstrapStorage(
  this: SoloAdventureSessionController,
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

export async function enterGuestMode(
  this: SoloAdventureSessionController,
): Promise<void> {
  this.guestBlocked = true;
  this.openRequest += 1;
  this.launchRequest += 1;
  this.resumingHandoff = false;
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

export async function boot(
  this: SoloAdventureSessionController,
  options: SoloAdventureBootOptions = {},
): Promise<void> {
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
  await bootLibrary.call(this, options, request);
}

export async function retryBoot(
  this: SoloAdventureSessionController,
): Promise<void> {
  await this.boot(this.lastBootOptions);
}

export function cancelUnsavedExit(this: SoloAdventureSessionController): void {
  this.confirmExitWithUnsaved = false;
}

export async function closeSession(
  this: SoloAdventureSessionController,
  options?: { discardUnsaved?: boolean },
): Promise<void> {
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

export function destroy(this: SoloAdventureSessionController): Promise<void> {
  if (this.destroyPromise) return this.destroyPromise;
  this.disposed = true;
  this.openRequest += 1;
  this.launchRequest += 1;
  this.resumingHandoff = false;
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

async function bootLibrary(
  this: SoloAdventureSessionController,
  options: SoloAdventureBootOptions,
  request: number,
): Promise<void> {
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
