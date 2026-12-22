import { type SoloRecoveryTarget } from "./solo-adventure-eligibility.js";
import { recoverablePhaseFor } from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export async function retryRecoveryTarget(
  this: SoloAdventureSessionController,
  target: SoloRecoveryTarget,
): Promise<void> {
  if (target === "ooc") {
    if (this.manager.oocDraft.trim()) {
      await this.submitAskGm(this.manager.oocDraft);
    }
    return;
  }
  if (target === "opening") {
    await retryOpeningRecovery.call(this);
    return;
  }
  if (target === "roll") {
    await this.resolvePendingRoll();
    return;
  }
  if (this.manager.draft.trim()) {
    await this.submitPlayAction(this.manager.draft);
  }
}

export async function retryRecovery(
  this: SoloAdventureSessionController,
): Promise<void> {
  const current = this.effectiveRecovery;
  if (!current) return;
  if (current.canReload) {
    await this.reloadPreservingDraft();
    return;
  }
  if (current.kind === "settings-unavailable") {
    const ready = await this.tryInitSettings();
    if (!ready || this.disposed) return;
    this.resetErrorState();
  }
  await this.retryRecoveryTarget(current.target);
}

export function dismissRecovery(this: SoloAdventureSessionController): void {
  this.resetErrorState();
  if (this.manager.phase === "offline") {
    this.manager.phase = recoverablePhaseFor(this.manager.session);
  }
}

async function retryOpeningRecovery(
  this: SoloAdventureSessionController,
): Promise<void> {
  if (this.startViewOpen && this.pendingOpening) {
    await this.runStartFlow(this.pendingOpening.seed);
    return;
  }
  if (this.startViewOpen && this.lastStartSeed) {
    await this.runStartFlow(this.lastStartSeed);
    return;
  }
  if (this.startViewOpen) {
    await this.startCustomAdventure();
    return;
  }
  await this.retryOpening();
}
