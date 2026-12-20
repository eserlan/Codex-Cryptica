import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import type { AdventureSession } from "@codex/adventure-engine";
import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { createDisplayService } from "#lib/services/adventure/artwork/create-display-service.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import type { NpcPortraitSelection } from "#lib/services/adventure/artwork/npc-portrait-selection.js";
import {
  computeTurnArtworkReveals,
  type TurnArtworkReveal,
  type TurnNpcReveal,
} from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import type { TurnLandscapeReveal } from "#lib/services/adventure/artwork/turn-environment-artwork.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import type {
  SoloPlayerArtworkItem,
  SoloPlayerTurnArtwork,
} from "./solo-player-view.js";

function toTurnNpcReveal(item: SoloPlayerArtworkItem): TurnNpcReveal {
  return {
    id: item.id,
    name: item.name,
    reason: "entered",
    selection: item.selection as NpcPortraitSelection,
  };
}

/** Converts a sanitized solo player artwork entry back into the shared renderer shape. */
export function toTurnArtworkReveal(
  item: SoloPlayerTurnArtwork,
): TurnArtworkReveal {
  const location: TurnLandscapeReveal | undefined = item.location
    ? {
        name: item.location.name,
        selection: item.location.selection as TurnLandscapeReveal["selection"],
      }
    : undefined;
  const monsters = item.monsters.map(toTurnNpcReveal);
  return {
    ...(location ? { location } : {}),
    npcs: item.npcs.map(toTurnNpcReveal),
    ...(monsters.length > 0 ? { monsters } : {}),
  };
}

/**
 * Isolated, non-blocking artwork state for solo adventures. Never reads global
 * `vault.entities` or `vault.activeVaultId`, and missing catalogues never delay play.
 */
export class SoloAdventureArtwork {
  private preferencesEnabled = $state(artworkPreferences.enabled);
  display = $state.raw<ArtworkDisplayService | null>(null);
  private catalogue = $state.raw<readonly ArtworkAsset[] | undefined>(
    undefined,
  );
  private unsubscribePreferences: (() => void) | null = null;
  private displayResources: ReturnType<typeof createDisplayService> | null =
    null;
  private destroyed = false;

  readonly enabled = $derived(
    featureFlags.isEnabled("adventureArtwork") && this.preferencesEnabled,
  );

  constructor() {
    this.unsubscribePreferences = artworkPreferences.subscribe((value) => {
      this.preferencesEnabled = value;
      this.syncResources();
    });
    this.syncResources();
  }

  sync(): void {
    this.syncResources();
  }

  private syncResources(): void {
    if (this.destroyed || !this.enabled) {
      this.teardownDisplay();
      if (!this.enabled) this.catalogue = undefined;
      return;
    }
    this.ensureDisplay();
    this.loadCatalogueNonBlocking();
  }

  private ensureDisplay(): void {
    if (this.displayResources) return;
    try {
      this.displayResources = createDisplayService(artworkPreferences);
      this.display = this.displayResources.display;
    } catch {
      this.displayResources = null;
      this.display = null;
    }
  }

  private teardownDisplay(): void {
    this.displayResources?.destroy();
    this.displayResources = null;
    this.display = null;
  }

  private loadCatalogueNonBlocking(): void {
    const peeked = defaultArtworkCatalogue.peek();
    if (peeked !== null) {
      this.catalogue = peeked;
      return;
    }
    if (this.catalogue !== undefined) return;
    void defaultArtworkCatalogue
      .get()
      .then((assets) => {
        if (!this.destroyed && this.enabled && assets) this.catalogue = assets;
      })
      .catch(() => {
        // Optional artwork catalogue; missing art never delays or blocks play.
      });
  }

  computeRawReveals(
    session: AdventureSession | null,
  ): ReadonlyMap<number, TurnArtworkReveal> {
    if (!this.enabled || !session) return new Map();
    return computeTurnArtworkReveals({
      session,
      activeVaultId: session.vaultId,
      entities: {},
      enabled: this.enabled,
      theme: themeStore.worldThemeId,
      catalogue: this.catalogue ?? [],
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribePreferences?.();
    this.unsubscribePreferences = null;
    this.teardownDisplay();
  }
}
