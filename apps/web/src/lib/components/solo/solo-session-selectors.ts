import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import {
  buildSoloRecoveryState,
  type SoloRecoveryState,
} from "./solo-adventure-eligibility.js";
import type { SoloAdventureCapabilities } from "./solo-adventure-menu.js";
import {
  deriveSoloPlayerView,
  type SoloPlayerView,
} from "./solo-player-view.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";
export function effectiveRecovery(
  this: SoloAdventureSessionController,
): SoloRecoveryState | null {
  if (this.recovery) {
    return this.recovery.kind === "ai-disabled" && !this.isAiBlocked()
      ? null
      : this.recovery;
  }
  if (!this.manager.session || this.manager.readOnly) return null;
  return blockingRecovery.call(this);
}

export function capabilities(
  this: SoloAdventureSessionController,
): SoloAdventureCapabilities {
  if (this.isGuestBlocked()) return {};
  const active = this.activeEntry;
  return {
    ...(active
      ? {
          continueAdventure: {
            available: true,
            title: active.entry.title,
            location: active.entry.lastLocation,
            onSelect: () => {
              void this.openSession(active.vaultId, active.entry.id);
            },
          },
        }
      : {}),
    startNew: {
      available: true,
      onSelect: () => this.openStartForm(),
    },
    chooseAdventure: {
      available: true,
      onSelect: () => this.openChooser(),
    },
    surpriseMe: {
      available: true,
      onSelect: () => {
        void this.startSurpriseAdventure();
      },
    },
  };
}

export function projectPlayerView(
  this: SoloAdventureSessionController,
  artworkReveals?: ReadonlyMap<number, TurnArtworkReveal> | null,
): SoloPlayerView | null {
  const session = this.manager.session;
  if (!session) return null;
  if (!artworkReveals || artworkReveals.size === 0) {
    return this.derivedPlayerView;
  }
  return deriveSoloPlayerView({
    session,
    sourcePackage: this.sourcePackage,
    artworkReveals,
  });
}

function blockingRecovery(
  this: SoloAdventureSessionController,
): SoloRecoveryState | null {
  if (this.isAiBlocked()) {
    return buildSoloRecoveryState("ai-disabled", {
      target: this.manager.composerMode === "ooc" ? "ooc" : "play",
      hasPersonalKey: this.hasPersonalKey,
    });
  }
  if (this.settingsLoadFailed) {
    return buildSoloRecoveryState("settings-unavailable", {
      target: this.manager.session?.pendingRoll?.suppliedOutcome
        ? "roll"
        : "play",
      hasPersonalKey: false,
    });
  }
  return null;
}
