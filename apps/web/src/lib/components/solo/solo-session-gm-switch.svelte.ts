import { type SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import {
  buildFullAiGmUrl,
  type SoloSwitchMode,
  type SoloSwitchResult,
} from "./solo-full-gm-handoff.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function cancelPendingSwitch(
  this: SoloAdventureSessionController,
): void {
  this.switchAttempt += 1;
}

export async function awaitRollMutationIfPending(
  this: SoloAdventureSessionController,
  attempt: number,
  cancelMode = false,
): Promise<void> {
  while (
    this.manager.rollMutationPending &&
    attempt === this.switchAttempt &&
    !this.disposed
  ) {
    if (cancelMode && this.manager.phase === "generating") {
      this.cancel();
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

export async function settleInFlightForSwitch(
  this: SoloAdventureSessionController,
  mode: SoloSwitchMode,
  attempt: number,
  onWaitingChange?: (waiting: boolean) => void,
): Promise<boolean> {
  if (!this.isTurnInFlight) return true;
  if (mode === "cancel") {
    this.cancel();
    await this.activeTurnTask?.catch(() => {});
    await this.awaitRollMutationIfPending(attempt, true);
  } else {
    onWaitingChange?.(true);
    try {
      await this.activeTurnTask?.catch(() => {});
      await this.awaitRollMutationIfPending(attempt, false);
    } finally {
      onWaitingChange?.(false);
    }
  }
  return attempt === this.switchAttempt && !this.disposed;
}

export async function recoverAfterFailedSwitch(
  this: SoloAdventureSessionController,
  identity: SoloSessionIdentity,
  draftSnapshot: {
    draft: string;
    oocDraft: string;
    composerMode: "play" | "ooc";
  },
): Promise<void> {
  if (this.disposed) return;
  if (!this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
    await this.openSession(identity.vaultId, identity.sessionId).catch(
      () => false,
    );
  }
  if (!this.disposed) {
    this.restoreDraftSnapshot(draftSnapshot);
  }
}

export async function performFullAiGmNavigate(
  this: SoloAdventureSessionController,
  attempt: number,
  identity: SoloSessionIdentity,
  draftSnapshot: {
    draft: string;
    oocDraft: string;
    composerMode: "play" | "ooc";
  },
  base: string,
  navigate: (url: string) => void | Promise<void>,
): Promise<SoloSwitchResult> {
  const failedMessage =
    "Couldn't open full AI GM right now. Your adventure is still open and saved.";
  const live = this.manager.session;
  if (!live) return { ok: false, error: failedMessage };

  let url: string;
  try {
    url = buildFullAiGmUrl(base, identity);
  } catch {
    return { ok: false, error: failedMessage };
  }

  this.saveStore.recordSessionOpened(live.vaultId, live.id, live.updatedAt);
  try {
    await this.manager.close();
    if (attempt !== this.switchAttempt || this.disposed) {
      await this.recoverAfterFailedSwitch(identity, draftSnapshot);
      return { ok: false, cancelled: true };
    }
    await navigate(url);
    return { ok: true, url };
  } catch {
    await this.recoverAfterFailedSwitch(identity, draftSnapshot);
    return { ok: false, error: failedMessage };
  }
}

export async function switchToFullAiGm(
  this: SoloAdventureSessionController,
  navigate: (url: string) => void | Promise<void>,
  options: {
    base?: string;
    mode?: SoloSwitchMode;
    onWaitingChange?: (waiting: boolean) => void;
  } = {},
): Promise<SoloSwitchResult> {
  const initial = this.manager.session;
  if (this.disposed || this.isGuestBlocked() || !initial) {
    return {
      ok: false,
      error: "No active solo adventure to open in full AI GM.",
    };
  }

  const attempt = ++this.switchAttempt;
  const identity: SoloSessionIdentity = {
    vaultId: initial.vaultId,
    sessionId: initial.id,
  };
  const draftSnapshot = this.captureDraftSnapshot();
  const settled = await this.settleInFlightForSwitch(
    options.mode ?? "wait",
    attempt,
    options.onWaitingChange,
  );
  if (!settled) return { ok: false, cancelled: true };

  return this.performFullAiGmNavigate(
    attempt,
    identity,
    draftSnapshot,
    options.base ?? "",
    navigate,
  );
}
