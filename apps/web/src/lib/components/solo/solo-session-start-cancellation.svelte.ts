import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { type SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import {
  areSoloStartSeedsEqual,
  type SoloResolvedStartSeed,
} from "./solo-adventure-start.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export async function cleanupCancelledStart(
  this: SoloAdventureSessionController,
): Promise<void> {
  const shouldClose =
    !this.startInFlight &&
    this.manager.session &&
    this.manager.session.turns.length === 0;
  if (shouldClose) await this.manager.close().catch(() => {});
}

export function resolveCancelledIdentity(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  trackedIdentity: SoloSessionIdentity | null,
): SoloSessionIdentity | null {
  if (trackedIdentity) return trackedIdentity;
  if (
    this.pendingOpening &&
    areSoloStartSeedsEqual(this.pendingOpening.seed, seed)
  ) {
    return {
      vaultId: this.pendingOpening.vaultId,
      sessionId: this.pendingOpening.sessionId,
    };
  }
  if (this.manager.session) {
    return {
      vaultId: this.manager.session.vaultId,
      sessionId: this.manager.session.id,
    };
  }
  return null;
}

export async function closeIfOpened(
  this: SoloAdventureSessionController,
  identity: SoloSessionIdentity,
): Promise<void> {
  if (this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
    await this.manager.close().catch(() => {});
  }
}

export async function resumeCommittedOnCancel(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  identity: SoloSessionIdentity,
  session: NonNullable<AdventureManager["session"]>,
): Promise<void> {
  if (this.manager.session) await this.manager.close().catch(() => {});
  if (this.disposed || this.isGuestBlocked()) return;
  this.boundVaultId = identity.vaultId;
  this.sourcePackage = null;
  await this.manager.open(identity.vaultId, identity.sessionId);
  if (this.disposed || this.isGuestBlocked()) {
    await this.manager.close().catch(() => {});
    return;
  }
  await this.applySeedDicePresets(seed);
  if (this.disposed || this.isGuestBlocked()) {
    await this.manager.close().catch(() => {});
    return;
  }
  this.saveStore.markCampaignCommitted(
    identity.vaultId,
    session.id,
    session.updatedAt,
  );
  this.commitStartViewState(identity.vaultId, session.id);
}

export async function recordCommittedAndClose(
  this: SoloAdventureSessionController,
  identity: SoloSessionIdentity,
  session: NonNullable<AdventureManager["session"]>,
  cancelReason: "user" | "abort" | null,
): Promise<void> {
  this.saveStore.markCampaignCommitted(
    identity.vaultId,
    session.id,
    session.updatedAt,
  );
  if (this.pendingOpening?.sessionId === identity.sessionId) {
    this.pendingOpening = null;
  }
  await this.closeIfOpened(identity);
  const shouldRefresh =
    !this.disposed &&
    cancelReason === "user" &&
    !this.startViewOpen &&
    this.status === "ready";
  if (shouldRefresh) void this.refreshLibrary(this.openRequest);
}

export async function finalizeCommittedOnCancel(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  identity: SoloSessionIdentity,
  session: NonNullable<AdventureManager["session"]>,
  cancelReason: "user" | "abort" | null,
): Promise<void> {
  if (this.isGuestBlocked()) {
    await this.closeIfOpened(identity);
    return;
  }
  if (!this.disposed && cancelReason === "user" && this.startViewOpen) {
    await this.resumeCommittedOnCancel(seed, identity, session);
    return;
  }
  await this.recordCommittedAndClose(identity, session, cancelReason);
}

export async function reconcileCancelledStart(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  trackedIdentity: SoloSessionIdentity | null,
  cancelReason: "user" | "abort" | null,
): Promise<void> {
  const identity = this.resolveCancelledIdentity(seed, trackedIdentity);
  if (identity) {
    if (
      await reconcileStoredCancellation.call(this, seed, identity, cancelReason)
    )
      return;
  } else {
    await this.cleanupCancelledStart();
  }
  if (
    !this.disposed &&
    !this.isGuestBlocked() &&
    cancelReason === "user" &&
    this.startViewOpen
  ) {
    this.startError =
      "Opening cancelled. Your setup is still here when you're ready.";
  }
}

async function reconcileStoredCancellation(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  identity: SoloSessionIdentity,
  cancelReason: "user" | "abort" | null,
): Promise<boolean> {
  const loaded = await this.repository
    .load(identity.vaultId, identity.sessionId)
    .catch(() => null);
  if (
    loaded?.condition === "normal" &&
    this.hasCommittedOpening(loaded.session)
  ) {
    await this.finalizeCommittedOnCancel(
      seed,
      identity,
      loaded.session,
      cancelReason,
    );
    return true;
  }
  if (this.matchesOpenedSession(identity.vaultId, identity.sessionId)) {
    await this.manager.close().catch(() => {});
  }
  await this.deleteUncommittedSession(identity.vaultId, identity.sessionId);
  if (this.pendingOpening?.sessionId === identity.sessionId) {
    this.pendingOpening = null;
  }
  return false;
}
