import {
  isMissingSessionError,
  pendingSameTabCleanups,
  sessionKey,
} from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function isOpenCurrent(
  this: SoloAdventureSessionController,
  request: number,
  reloadToken?: number,
): boolean {
  return (
    !this.disposed &&
    !this.isGuestBlocked() &&
    request === this.openRequest &&
    (reloadToken === undefined || this.isReloadCurrent(reloadToken))
  );
}

export function matchesOpenedSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): boolean {
  return (
    this.manager.session?.id === sessionId &&
    this.manager.session.vaultId === vaultId
  );
}

export function failOpenSession(
  this: SoloAdventureSessionController,
  missing = false,
): false {
  this.boundVaultId = null;
  this.activeSessionKey = null;
  this.loadError = missing
    ? "This saved adventure could not be found on this device. No replacement save was created."
    : "Unable to open this solo adventure. Check that the saved session is still available on this device and try again.";
  this.status = "error";
  return false;
}

export async function prepareOpen(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  request: number,
  reloadToken?: number,
): Promise<boolean> {
  const key = sessionKey(vaultId, sessionId);
  const pendingCleanup = pendingSameTabCleanups.get(key);
  if (pendingCleanup) {
    await pendingCleanup;
    if (!this.isOpenCurrent(request, reloadToken)) return false;
  }
  if (this.manager.session && !this.matchesOpenedSession(vaultId, sessionId)) {
    await this.manager.close().catch(() => {});
    this.sourcePackage = null;
    if (!this.isOpenCurrent(request, reloadToken)) return false;
  }
  this.boundVaultId = vaultId;
  this.activeSessionKey = key;
  return true;
}

export async function failUnavailablePackage(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  request: number,
  reloadToken?: number,
): Promise<false> {
  if (
    !this.isOpenCurrent(request, reloadToken) ||
    !this.matchesOpenedSession(vaultId, sessionId)
  ) {
    return false;
  }
  const expectedKey = sessionKey(vaultId, sessionId);
  await this.manager.close().catch(() => {});
  if (
    !this.isOpenCurrent(request, reloadToken) ||
    this.activeSessionKey !== expectedKey ||
    this.boundVaultId !== vaultId
  ) {
    return false;
  }
  this.sourcePackage = null;
  this.boundVaultId = null;
  this.activeSessionKey = null;
  this.loadError =
    "The adventure package for this saved session is unavailable on this device.";
  this.status = "error";
  return false;
}

export async function loadSourcePackageForOpen(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  request: number,
  reloadToken?: number,
): Promise<boolean> {
  const pkg = await this.manager.loadSourcePackage().catch(() => null);
  if (
    !this.isOpenCurrent(request, reloadToken) ||
    !this.matchesOpenedSession(vaultId, sessionId)
  ) {
    return false;
  }
  this.sourcePackage = pkg;
  const session = this.manager.session;
  if ((session?.sourcePackage || session?.packageProgress) && !pkg) {
    return this.failUnavailablePackage(
      vaultId,
      sessionId,
      request,
      reloadToken,
    );
  }
  return true;
}

export async function finishOpenSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  request: number,
  reloadToken?: number,
): Promise<boolean> {
  if (!this.matchesOpenedSession(vaultId, sessionId)) {
    return this.failOpenSession();
  }
  if (this.manager.phase === "package-unavailable") {
    return this.failUnavailablePackage(
      vaultId,
      sessionId,
      request,
      reloadToken,
    );
  }
  if (
    !(await this.loadSourcePackageForOpen(
      vaultId,
      sessionId,
      request,
      reloadToken,
    ))
  ) {
    return false;
  }
  this.missingSave = null;
  this.saveStore.recordSessionOpened(
    vaultId,
    sessionId,
    this.manager.session?.updatedAt,
  );
  this.status = "playing";
  return true;
}

export async function openSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): Promise<boolean> {
  if (this.disposed || this.isGuestBlocked()) return false;
  this.cancelActiveReload();
  this.abortActiveStart({ closeView: true });
  return this.openSessionInternal(vaultId, sessionId);
}

export async function verifySoloVaultAccess(
  this: SoloAdventureSessionController,
  vaultId: string,
  request: number,
  reloadToken?: number,
): Promise<boolean> {
  const allowed = await this.saveStore.isSoloVault(vaultId).catch(() => false);
  if (!this.isOpenCurrent(request, reloadToken)) return false;
  if (!allowed) return this.failOpenSession(true);
  return true;
}

export async function openSessionInternal(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  reloadToken?: number,
): Promise<boolean> {
  if (this.disposed || this.isGuestBlocked()) return false;
  this.cancelledHandoffOpenRequest = null;
  if (this.pendingResumeCleanup) {
    const beforeCleanup = this.openRequest;
    await this.pendingResumeCleanup;
    if (
      this.disposed ||
      this.isGuestBlocked() ||
      this.openRequest !== beforeCleanup
    ) {
      return false;
    }
  }
  if (this.matchesOpenedSession(vaultId, sessionId) && !this.manager.readOnly) {
    const request = ++this.openRequest;
    const openedSession = this.manager.session;
    const packageReady =
      !(openedSession?.sourcePackage || openedSession?.packageProgress) ||
      Boolean(this.sourcePackage);
    if (packageReady) {
      this.status = "playing";
      return true;
    }
    this.status = "loading";
    return finishOpenSession.call(
      this,
      vaultId,
      sessionId,
      request,
      reloadToken,
    );
  }

  const request = ++this.openRequest;
  this.lastBootOptions = {
    ...this.lastBootOptions,
    target: { vaultId, sessionId },
  };
  this.loadError = null;
  this.closeError = null;
  this.loadMoreError = null;
  this.confirmExitWithUnsaved = false;
  this.recovery = null;
  this.status = "loading";

  if (
    !(await this.verifySoloVaultAccess(vaultId, request, reloadToken)) ||
    !(await this.prepareOpen(vaultId, sessionId, request, reloadToken))
  ) {
    return false;
  }
  return openPreparedSession.call(
    this,
    vaultId,
    sessionId,
    request,
    reloadToken,
  );
}

export async function tryTakeControl(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (this.disposed || this.isGuestBlocked()) return false;
  const snapshot = this.captureDraftSnapshot();
  const took = await this.manager.tryTakeControl();
  if (took && canKeepControl(this)) {
    this.restoreDraftSnapshot(snapshot);
    if (this.recovery?.kind === "revision-conflict") {
      this.recovery = null;
    }
  }
  return took && canKeepControl(this);
}

export async function reloadPreservingDraft(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (this.reloading || this.disposed || this.isGuestBlocked()) return false;
  const identity = this.manager.session
    ? {
        vaultId: this.manager.session.vaultId,
        sessionId: this.manager.session.id,
      }
    : (this.lastBootOptions.target ?? null);
  if (!identity) return false;

  const token = ++this.reloadRequest;
  this.activeReloadToken = token;
  this.activeReloadIdentity = identity;
  this.reloading = true;
  const task = reloadSessionDraft.call(this, identity, token).finally(() => {
    if (this.activeReloadToken === token) {
      this.activeReloadToken = null;
      this.reloading = false;
    }
  });
  this.activeReloadTask = task;
  try {
    return await task;
  } finally {
    if (this.activeReloadTask === task) {
      this.activeReloadTask = null;
      this.activeReloadIdentity = null;
    }
  }
}

export function captureDraftSnapshot(this: SoloAdventureSessionController) {
  return {
    draft: this.manager.draft,
    oocDraft: this.manager.oocDraft,
    composerMode: this.manager.composerMode,
  };
}

export function restoreDraftSnapshot(
  this: SoloAdventureSessionController,
  snapshot: {
    draft: string;
    oocDraft: string;
    composerMode: "play" | "ooc";
  },
): void {
  this.manager.draft = snapshot.draft;
  this.manager.oocDraft = snapshot.oocDraft;
  this.manager.setComposerMode(snapshot.composerMode);
}

async function openPreparedSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  request: number,
  reloadToken?: number,
): Promise<boolean> {
  try {
    await this.manager.open(vaultId, sessionId, () =>
      this.isOpenCurrent(request, reloadToken),
    );
    if (!this.isOpenCurrent(request, reloadToken)) {
      if (this.disposed) await this.manager.destroy().catch(() => {});
      return false;
    }
    return await this.finishOpenSession(
      vaultId,
      sessionId,
      request,
      reloadToken,
    );
  } catch (cause) {
    return this.isOpenCurrent(request, reloadToken)
      ? this.failOpenSession(isMissingSessionError(cause))
      : false;
  }
}

function canKeepControl(controller: SoloAdventureSessionController): boolean {
  return !controller.disposed && !controller.isGuestBlocked();
}

async function reloadSessionDraft(
  this: SoloAdventureSessionController,
  identity: { vaultId: string; sessionId: string },
  token: number,
): Promise<boolean> {
  const snapshot = this.captureDraftSnapshot();
  await this.manager.close().catch(() => {});
  if (!this.isReloadCurrent(token)) return false;
  const ok = await this.openSessionInternal(
    identity.vaultId,
    identity.sessionId,
    token,
  );
  if (!this.isReloadCurrent(token)) return false;
  this.restoreDraftSnapshot(snapshot);
  if (ok) this.recovery = null;
  return ok;
}
