import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { type SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import {
  areSoloStartSeedsEqual,
  createDefaultSoloStartDraft,
  type SoloResolvedStartSeed,
} from "./solo-adventure-start.js";
import { sessionKey } from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function isActiveOpenPending(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): boolean {
  const current = this.manager.session;
  return (
    this.matchesOpenedSession(vaultId, sessionId) &&
    current?.status === "active" &&
    !this.manager.readOnly &&
    current.turns.length === 0
  );
}

export async function deleteUncommittedSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): Promise<void> {
  const loaded = await this.repository
    .load(vaultId, sessionId)
    .catch(() => null);
  if (loaded?.condition !== "normal" || loaded.session.turns.length > 0) {
    return;
  }
  let archivedRevision: number | null =
    loaded.session.status === "archived" ? loaded.session.revision : null;
  if (loaded.session.status === "active") {
    const archived = await this.repository
      .archive(vaultId, sessionId, loaded.session.revision)
      .catch(() => null);
    archivedRevision = archived?.ok ? archived.session.revision : null;
  }
  if (archivedRevision !== null) {
    await this.repository
      .deleteArchived(vaultId, sessionId, archivedRevision)
      .catch(() => {});
  }
}

export async function discardStalePendingOpening(
  this: SoloAdventureSessionController,
  pending: {
    vaultId: string;
    sessionId: string;
  },
): Promise<void> {
  if (this.isActiveOpenPending(pending.vaultId, pending.sessionId)) {
    await this.manager.close().catch(() => {});
  }
  await this.deleteUncommittedSession(pending.vaultId, pending.sessionId);
  if (this.pendingOpening?.sessionId === pending.sessionId) {
    this.pendingOpening = null;
  }
}

export async function openPendingSession(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
  token: number,
): Promise<boolean> {
  this.boundVaultId = vaultId;
  this.sourcePackage = null;
  await this.manager.open(
    vaultId,
    sessionId,
    () => !this.isStartCancelled(token),
  );
  return !this.isStartCancelled(token);
}

export async function reopenCommittedPending(
  this: SoloAdventureSessionController,
  pending: SoloSessionIdentity,
  token: number,
): Promise<SoloSessionIdentity | null> {
  if (
    this.manager.session &&
    !this.matchesOpenedSession(pending.vaultId, pending.sessionId)
  ) {
    await this.manager.close().catch(() => {});
    if (this.isStartCancelled(token)) return null;
  }
  const opened = await this.openPendingSession(
    pending.vaultId,
    pending.sessionId,
    token,
  );
  return opened ? pending : null;
}

export async function reopenOrDiscardStoredPending(
  this: SoloAdventureSessionController,
  pending: SoloSessionIdentity,
  token: number,
  signal: AbortSignal,
): Promise<SoloSessionIdentity | null> {
  const loaded = await this.repository
    .load(pending.vaultId, pending.sessionId)
    .catch(() => null);
  if (this.isStartCancelled(token) || loaded?.condition !== "normal") {
    return null;
  }
  if (loaded.session.turns.length > 0 || loaded.session.pendingRoll) {
    return this.reopenCommittedPending(pending, token);
  }
  if (loaded.session.status === "active") {
    return retryStoredOpening.call(this, pending, token, signal);
  }
  if (loaded.session.status === "archived") {
    await this.repository
      .deleteArchived(
        pending.vaultId,
        pending.sessionId,
        loaded.session.revision,
      )
      .catch(() => {});
  }
  return null;
}

export async function tryReusePendingOpening(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token: number,
  signal: AbortSignal,
  onIdentity?: (identity: SoloSessionIdentity) => void,
): Promise<SoloSessionIdentity | null> {
  const pending = this.pendingOpening;
  if (!pending) return null;
  if (!areSoloStartSeedsEqual(pending.seed, seed)) {
    await this.discardStalePendingOpening(pending);
    return null;
  }
  onIdentity?.({ vaultId: pending.vaultId, sessionId: pending.sessionId });
  if (this.isActiveOpenPending(pending.vaultId, pending.sessionId)) {
    this.sourcePackage = null;
    await this.manager.retryOpening(signal);
    if (this.isStartCancelled(token)) return null;
    return { vaultId: pending.vaultId, sessionId: pending.sessionId };
  }
  return this.reopenOrDiscardStoredPending(pending, token, signal);
}

export async function ensurePendingSession(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token: number,
  signal: AbortSignal,
  onIdentity?: (identity: SoloSessionIdentity) => void,
): Promise<SoloSessionIdentity | null> {
  const reused = await this.tryReusePendingOpening(
    seed,
    token,
    signal,
    onIdentity,
  );
  if (this.isStartCancelled(token)) return null;
  if (reused) return reused;
  return createPendingSession.call(this, seed, token, signal, onIdentity);
}

export function commitStartViewState(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
): void {
  this.pendingOpening = null;
  this.activeStartSeed = null;
  this.lastStartSeed = null;
  this.startViewOpen = false;
  this.startLoadingPreview = null;
  this.startError = null;
  this.recovery = null;
  this.startDraft = createDefaultSoloStartDraft();
  this.activeSessionKey = sessionKey(vaultId, sessionId);
  this.status = "playing";
}

export async function finalizeCommittedOpening(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  vaultId: string,
  session: NonNullable<AdventureManager["session"]>,
  token: number,
): Promise<boolean> {
  await this.applySeedDicePresets(seed);
  if (this.isStartCancelled(token)) {
    if (this.disposed || this.isGuestBlocked()) {
      await this.manager.close().catch(() => {});
    }
    return false;
  }
  this.saveStore.markCampaignCommitted(vaultId, session.id, session.updatedAt);
  this.commitStartViewState(vaultId, session.id);
  return true;
}

export function hasCommittedOpening(
  this: SoloAdventureSessionController,
  session: AdventureManager["session"],
): session is NonNullable<AdventureManager["session"]> {
  return Boolean(session && (session.turns.length > 0 || session.pendingRoll));
}

async function createPendingSession(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token: number,
  signal: AbortSignal,
  onIdentity?: (identity: SoloSessionIdentity) => void,
): Promise<SoloSessionIdentity | null> {
  if (!this.storageBootstrapped) {
    await this.bootstrapStorage(true);
    this.storageBootstrapped = true;
    if (this.isStartCancelled(token)) return null;
  }
  const vaultId = await this.saveStore.provisionCampaignVault({
    title: seed.title,
    draftKey: seed.draftKey,
  });
  if (this.isStartCancelled(token)) return null;
  if (this.manager.session) {
    await this.manager.close().catch(() => {});
    if (this.isStartCancelled(token)) return null;
  }
  this.sourcePackage = null;
  this.boundVaultId = vaultId;
  const created = await this.manager.start({
    vaultId,
    title: seed.title,
    premise: seed.premise,
    playerCharacter: seed.playerCharacter,
    ...(seed.scenarioSeed ? { scenarioSeed: seed.scenarioSeed } : {}),
    signal,
  });
  onIdentity?.({ vaultId, sessionId: created.id });
  if (this.isStartCancelled(token)) return null;
  this.pendingOpening = {
    draftKey: seed.draftKey,
    vaultId,
    sessionId: created.id,
    seed,
  };
  return { vaultId, sessionId: created.id };
}

async function retryStoredOpening(
  this: SoloAdventureSessionController,
  pending: SoloSessionIdentity,
  token: number,
  signal: AbortSignal,
): Promise<SoloSessionIdentity | null> {
  const opened = await this.openPendingSession(
    pending.vaultId,
    pending.sessionId,
    token,
  );
  if (!opened) return null;
  await this.manager.retryOpening(signal);
  return this.isStartCancelled(token) ? null : pending;
}
