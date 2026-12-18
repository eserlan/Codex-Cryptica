/**
 * Player-safe R2 catalogue artwork and silhouette resolver for Adventure Canvas
 * node hydration (#6026). Never reads `lore`, `secret`, or `hiddenTruth`.
 */

import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import type {
  ArtworkAliases,
  ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  resolveAdventureNodeArtwork,
  type AdventureHydrationArtworkResult,
  type AdventureHydrationKind,
  type HydratedVaultEntityType,
} from "generator-engine/adventure";

export interface AdventureNodeArtworkCatalogue {
  get: () => Promise<readonly ArtworkAsset[] | null>;
  getAliases?: () => Promise<Readonly<Record<string, string>>>;
}

export interface LoadedAdventureArtworkCatalogue {
  assets: readonly ArtworkAsset[];
  aliases: ArtworkAliases;
  usedSeedFallback: boolean;
}

export interface ResolveHydratedNodeArtworkInput {
  hydrationKind: AdventureHydrationKind;
  entityType: HydratedVaultEntityType;
  entityKind?: string;
  title: string;
  labels: readonly string[];
  content: string;
  publicCues: readonly string[];
  genre: string;
  themeId?: string;
}

const SEED_CATALOGUE: LoadedAdventureArtworkCatalogue = Object.freeze({
  assets: seedArtwork,
  aliases: {},
  usedSeedFallback: true,
});

/**
 * Loads catalogue assets (falling back offline to bundled `seedArtwork`) and
 * matches strictly player-safe cues onto an `illustrationId` and `silhouette`.
 */
export class AdventureNodeArtworkResolver {
  constructor(
    private readonly catalogue: AdventureNodeArtworkCatalogue = defaultArtworkCatalogue,
  ) {}

  /**
   * `localOnly` (on-device hydration) uses the bundled seed set and never
   * contacts the catalogue endpoint.
   */
  async loadCatalogue(
    options: { localOnly?: boolean } = {},
  ): Promise<LoadedAdventureArtworkCatalogue> {
    if (options.localOnly) return SEED_CATALOGUE;
    try {
      const assets = await this.catalogue.get();
      if (assets && assets.length > 0) {
        const aliases = (await this.catalogue.getAliases?.()) ?? {};
        return { assets, aliases, usedSeedFallback: false };
      }
    } catch {
      // Offline or failed catalogue requests fall back to bundled seedArtwork.
    }
    return SEED_CATALOGUE;
  }

  async resolveArtwork(
    input: ResolveHydratedNodeArtworkInput,
  ): Promise<AdventureHydrationArtworkResult & { usedSeedFallback: boolean }> {
    const { assets, aliases, usedSeedFallback } = await this.loadCatalogue();
    const resolved = resolveAdventureNodeArtwork({
      ...input,
      assets,
      aliases,
    });
    return { ...resolved, usedSeedFallback };
  }
}

export const adventureNodeArtworkResolver = new AdventureNodeArtworkResolver();
