import {
  buildSoloSurpriseSeed,
  resolveSoloCustomStart,
  SOLO_READY_CHARACTERS,
  type SoloResolvedStartSeed,
} from "./solo-adventure-start.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function abortStartController(
  this: SoloAdventureSessionController,
): void {
  this.startAbortController?.abort();
  this.startAbortController = null;
}

export function abortActiveStart(
  this: SoloAdventureSessionController,
  options?: {
    clearPending?: boolean;
    closeView?: boolean;
  },
): void {
  const wasStarting = this.starting;
  this.startCancelReason = "abort";
  this.cancellingStart = Boolean(this.startSettling);
  this.startToken += 1;
  this.startInFlight = null;
  this.activeStartSeed = null;
  this.starting = false;
  this.startLoadingPreview = null;
  if (options?.closeView) {
    this.startViewOpen = false;
    this.startError = null;
  }
  if (options?.clearPending) {
    this.pendingOpening = null;
    this.lastStartSeed = null;
  }
  this.abortStartController();
  if (wasStarting) this.manager.cancel();
}

export function openStartForm(this: SoloAdventureSessionController): void {
  if (this.disposed || this.isGuestBlocked()) return;
  this.launchRequest += 1;
  this.abortLaunchController();
  this.chooserOpen = false;
  this.pendingLaunchConsent = null;
  this.startViewOpen = true;
  this.startError = null;
  this.recovery = null;
}

export function closeStartForm(this: SoloAdventureSessionController): void {
  if (this.starting) this.cancelStart();
  this.startViewOpen = false;
  this.startError = null;
  this.lastStartSeed = null;
}

export function selectCharacterPreset(
  this: SoloAdventureSessionController,
  presetId: string | null,
): void {
  this.startDraft.characterPresetId = presetId;
  if (!presetId) return;
  const preset = SOLO_READY_CHARACTERS.find((item) => item.id === presetId);
  if (!preset) return;
  this.startDraft.characterName = preset.name;
  this.startDraft.characterNotes = preset.description;
}

export async function startCustomAdventure(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (this.startInFlight) return this.startInFlight;
  const resolved = resolveSoloCustomStart(this.startDraft);
  if (!resolved.ok) {
    this.startError = resolved.message;
    return false;
  }
  return this.runStartFlow(resolved.seed);
}

export function resolveSurpriseSeed(
  this: SoloAdventureSessionController,
  options?: Parameters<typeof buildSoloSurpriseSeed>[0],
): SoloResolvedStartSeed {
  const reusable = options ? null : reusableSurpriseSeed(this);
  if (reusable) return reusable;
  return buildSoloSurpriseSeed({
    themeId: options?.themeId ?? this.startDraft.themeId,
    rulesId: options?.rulesId ?? this.startDraft.rulesId,
    ...options,
  });
}

export async function startSurpriseAdventure(
  this: SoloAdventureSessionController,
  options?: Parameters<typeof buildSoloSurpriseSeed>[0],
): Promise<boolean> {
  if (this.startInFlight) return this.startInFlight;
  if (!this.isGuestBlocked()) this.startViewOpen = true;
  return this.runStartFlow(this.resolveSurpriseSeed(options));
}

export function cancelStart(this: SoloAdventureSessionController): void {
  const activeSeed = this.activeStartSeed;
  const session = this.manager.session;
  if (
    activeSeed &&
    session &&
    this.boundVaultId === session.vaultId &&
    session.turns.length === 0
  ) {
    this.pendingOpening = {
      draftKey: activeSeed.draftKey,
      vaultId: session.vaultId,
      sessionId: session.id,
      seed: activeSeed,
    };
  }
  this.startCancelReason = "user";
  this.startToken += 1;
  this.startInFlight = null;
  this.activeStartSeed = null;
  this.abortStartController();
  this.manager.cancel();
  this.starting = false;
  this.startLoadingPreview = null;
  if (this.startSettling) {
    this.cancellingStart = true;
    this.startError = null;
  } else {
    this.cancellingStart = false;
    this.startError =
      "Opening cancelled. Your setup is still here when you're ready.";
  }
}

export function isStartCancelled(
  this: SoloAdventureSessionController,
  token: number,
): boolean {
  return this.disposed || this.isGuestBlocked() || token !== this.startToken;
}

export async function applySeedDicePresets(
  this: SoloAdventureSessionController,
  seed: SoloResolvedStartSeed,
  token?: number,
): Promise<void> {
  for (const preset of seed.dicePresets) {
    if (token !== undefined && this.isStartCancelled(token)) break;
    const targetLabel = preset.label.trim().toLowerCase();
    const targetExpr = preset.expression.trim().toLowerCase();
    if (
      (this.manager.session?.dicePresets ?? []).some(
        (existing) =>
          existing.label.trim().toLowerCase() === targetLabel &&
          existing.expression.trim().toLowerCase() === targetExpr,
      )
    )
      continue;
    await this.manager
      .addDicePreset(preset.label, preset.expression)
      .catch(() => {});
  }
}

function reusableSurpriseSeed(
  controller: SoloAdventureSessionController,
): SoloResolvedStartSeed | null {
  if (controller.pendingOpening?.seed.scenarioSeed) {
    return controller.pendingOpening.seed;
  }
  if (controller.lastStartSeed?.scenarioSeed) {
    return controller.lastStartSeed;
  }

  return null;
}
