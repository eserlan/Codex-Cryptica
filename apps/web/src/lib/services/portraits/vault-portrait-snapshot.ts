import {
  selectIllustration,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
import {
  saveEntityImageFile,
  type EntityImageFileDeps,
  type EntityImageFileResult,
} from "#lib/components/entity-detail/entity-image-file.js";
import type { ArtworkCache } from "#lib/services/adventure/artwork/artwork-cache.js";
import {
  createBrowserArtworkLoader,
  readProtectedArtworkUrls,
} from "#lib/services/adventure/artwork/create-artwork-loader.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import type { ArtworkMode } from "#lib/services/library-artwork.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

const PORTRAIT_ENTITY_TYPES = new Set([
  "character",
  "npc",
  "villain",
  "creature",
  "monster",
]);

const PORTRAIT_GENERATOR_IDS = new Set([
  "npc",
  "villain",
  "creature",
  "alien-race",
]);

const PORTRAIT_OPTION_CUE_KEYS = [
  "race",
  "role",
  "background",
  "archetype",
  "category",
  "size",
  "habitat",
  "bodyPlan",
  "homeEnvironment",
  "genre",
] as const;

export function isPortraitEntity(
  entity: { type?: string | null } | null | undefined,
): boolean {
  const type = entity?.type?.trim().toLowerCase();
  return Boolean(type && PORTRAIT_ENTITY_TYPES.has(type));
}

export function isPortraitGenerator(
  sourceGeneratorId?: string | null,
  entityType?: string | null,
): boolean {
  if (!sourceGeneratorId || !PORTRAIT_GENERATOR_IDS.has(sourceGeneratorId)) {
    return false;
  }
  return !entityType || isPortraitEntity({ type: entityType });
}

/** Extract only structured, visible generator options for local portrait matching. */
export function extractPortraitOptionCues(
  options?: Record<string, unknown>,
): string[] {
  if (!options) return [];
  const cues: string[] = [];
  for (const key of PORTRAIT_OPTION_CUE_KEYS) {
    const value = options[key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed) cues.push(trimmed);
  }
  return cues;
}

export type PortraitFileResult =
  | { ok: true; file: File }
  | { ok: false; reason: "offline" | "fetch-failed" | "aborted" };

export type PortraitSnapshotResult =
  | { ok: true; image: string; assetId: string }
  | {
      ok: false;
      reason:
        | "offline"
        | "fetch-failed"
        | "aborted"
        | "save-failed"
        | "vault-changed";
    };

export type AutoAttachPortraitResult =
  | { attached: true; image: string; assetId: string }
  | {
      attached: false;
      reason:
        | "unsupported-generator"
        | "disabled-by-mode"
        | "existing-image"
        | "no-match"
        | "offline"
        | "timeout"
        | "fetch-failed"
        | "aborted"
        | "vault-changed"
        | "save-failed";
    };

export interface AutoAttachPortraitInput {
  entityId: string;
  title: string;
  entityType: string;
  labels?: readonly string[];
  sourceGeneratorId?: string | null;
  themeId?: string | null;
  options?: Record<string, unknown>;
  expectedVaultId?: string | null;
  existingImage?: string | null;
  artworkMode?: ArtworkMode;
}

export interface ApplyPortraitOptions {
  signal?: AbortSignal;
  expectedVaultId?: string | null;
}

export interface VaultPortraitSnapshotDeps {
  isOnline: () => boolean;
  getActiveVaultId: () => string | null;
  getArtworkMode: () => ArtworkMode;
  getEntityImage: (entityId: string) => string | undefined;
  getCatalogue: () => Promise<readonly ArtworkAsset[]>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  createArtworkCache?: (
    guardedFetch: (url: string, init: RequestInit) => Promise<Response>,
  ) => Pick<ArtworkCache, "load">;
  artworkCache?: Pick<ArtworkCache, "load">;
  saveEntityImageFile: (
    entityId: string,
    file: File,
    overrides?: Partial<EntityImageFileDeps>,
  ) => Promise<EntityImageFileResult>;
  resolveSilhouette?: typeof resolveEntitySilhouette;
  autoMatchTimeoutMs?: number;
}

function createDefaultArtworkCache(
  guardedFetch: (url: string, init: RequestInit) => Promise<Response>,
): ArtworkCache {
  return createBrowserArtworkLoader({
    open: (name) =>
      typeof caches !== "undefined"
        ? caches.open(name)
        : Promise.reject(new Error("CacheStorage unavailable")),
    locks: typeof navigator !== "undefined" ? navigator.locks : undefined,
    protectedUrls: async () => {
      if (typeof localStorage === "undefined") return new Set();
      return readProtectedArtworkUrls();
    },
    fetch: guardedFetch,
  });
}

const defaultDeps: VaultPortraitSnapshotDeps = {
  isOnline: () =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  getActiveVaultId: () => vault.activeVaultId,
  getArtworkMode: () =>
    vaultRegistry.activeVaultRecord?.artworkMode ?? "illustrations-first",
  getEntityImage: (entityId) =>
    vault.allEntities.find((entity) => entity.id === entityId)?.image,
  getCatalogue: async () => (await defaultArtworkCatalogue.get()) ?? [],
  fetch: (url, init) => fetch(url, init),
  saveEntityImageFile,
  resolveSilhouette: resolveEntitySilhouette,
  autoMatchTimeoutMs: 3000,
};

const SILENT_NOTIFY = () => {};

/**
 * Resolves, validates, and snapshots curated catalogue portraits into Vault OPFS
 * `images/` without emitting any external demand telemetry.
 */
export class VaultPortraitSnapshotService {
  private readonly deps: VaultPortraitSnapshotDeps;
  private cachedLoader: Pick<ArtworkCache, "load"> | null = null;

  constructor(overrides: Partial<VaultPortraitSnapshotDeps> = {}) {
    this.deps = { ...defaultDeps, ...overrides };
  }

  private getLoader(): Pick<ArtworkCache, "load"> {
    if (this.deps.artworkCache) return this.deps.artworkCache;
    if (!this.cachedLoader) {
      const guardedFetch = (url: string, init: RequestInit) => {
        if (!this.deps.isOnline()) {
          return Promise.reject(new Error("Offline"));
        }
        return this.deps.fetch(url, init);
      };
      this.cachedLoader = this.deps.createArtworkCache
        ? this.deps.createArtworkCache(guardedFetch)
        : createDefaultArtworkCache(guardedFetch);
    }
    return this.cachedLoader;
  }

  async fetchValidatedPortraitFile(
    asset: ArtworkAsset,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<PortraitFileResult> {
    if (signal.aborted) return { ok: false, reason: "aborted" };
    const blob = await this.getLoader()
      .load(asset.variants.display, signal)
      .catch(() => null);
    if (signal.aborted) return { ok: false, reason: "aborted" };
    if (!blob) {
      return {
        ok: false,
        reason: this.deps.isOnline() ? "fetch-failed" : "offline",
      };
    }
    const file = new File([blob], `${asset.id}.webp`, { type: "image/webp" });
    return { ok: true, file };
  }

  private resolveExpectedVaultId(
    explicit: string | null | undefined,
  ): string | null {
    return explicit !== undefined ? explicit : this.deps.getActiveVaultId();
  }

  async applyCataloguePortraitToEntity(
    entityId: string,
    asset: ArtworkAsset,
    options: ApplyPortraitOptions = {},
  ): Promise<PortraitSnapshotResult> {
    const signal = options.signal ?? new AbortController().signal;
    const expectedVaultId = this.resolveExpectedVaultId(
      options.expectedVaultId,
    );

    const fileResult = await this.fetchValidatedPortraitFile(asset, signal);
    if (!fileResult.ok) return fileResult;
    if (signal.aborted) return { ok: false, reason: "aborted" };
    if (this.hasVaultChanged(expectedVaultId)) {
      return { ok: false, reason: "vault-changed" };
    }

    const saved = await this.deps.saveEntityImageFile(
      entityId,
      fileResult.file,
      {
        canUpdate: () => !this.hasVaultChanged(expectedVaultId),
        notify: SILENT_NOTIFY,
      },
    );
    if (!saved.ok) {
      return {
        ok: false,
        reason: this.hasVaultChanged(expectedVaultId)
          ? "vault-changed"
          : "save-failed",
      };
    }
    return { ok: true, image: saved.image, assetId: asset.id };
  }

  private hasSpecificSilhouetteMatch(
    entityType: string,
    title: string,
    labels: readonly string[],
    cues: readonly string[],
    theme: string,
  ): boolean {
    const resolveSilhouette =
      this.deps.resolveSilhouette ?? resolveEntitySilhouette;
    const glyphType = entityType === "villain" ? "character" : entityType;
    const glyph = resolveSilhouette(
      { type: glyphType, title, labels: [...labels] },
      { worldTheme: theme },
    );
    if (glyph.id === "generic-humanoid-unknown") return false;
    const haystack = [title, ...labels, ...cues];
    return glyph.tags.some((tag) =>
      haystack.some((value) =>
        value?.toLowerCase().split(/\s+/).includes(tag.toLowerCase()),
      ),
    );
  }

  private hasVaultChanged(expectedVaultId: string | null | undefined): boolean {
    return (
      expectedVaultId !== undefined &&
      this.deps.getActiveVaultId() !== expectedVaultId
    );
  }

  private resolveAutoAttachTheme(input: AutoAttachPortraitInput): string {
    const optionGenre =
      typeof input.options?.genre === "string"
        ? input.options.genre.trim()
        : "";
    return optionGenre || input.themeId || "workspace";
  }

  private isBlockedByMode(
    mode: ArtworkMode,
    input: AutoAttachPortraitInput,
    prepared: { theme: string; cues: string[]; labels: readonly string[] },
  ): boolean {
    if (mode === "off" || mode === "silhouettes-only") return true;
    return (
      mode === "silhouettes-first" &&
      this.hasSpecificSilhouetteMatch(
        input.entityType,
        input.title,
        prepared.labels,
        prepared.cues,
        prepared.theme,
      )
    );
  }

  private checkAutoAttachPreconditions(input: AutoAttachPortraitInput):
    | {
        ok: true;
        theme: string;
        cues: string[];
        labels: readonly string[];
      }
    | {
        ok: false;
        reason: "unsupported-generator" | "disabled-by-mode" | "existing-image";
      } {
    if (!isPortraitGenerator(input.sourceGeneratorId, input.entityType)) {
      return { ok: false, reason: "unsupported-generator" };
    }
    if (input.existingImage ?? this.deps.getEntityImage(input.entityId)) {
      return { ok: false, reason: "existing-image" };
    }
    const mode = input.artworkMode ?? this.deps.getArtworkMode();
    const prepared = {
      theme: this.resolveAutoAttachTheme(input),
      labels: input.labels ?? [],
      cues: extractPortraitOptionCues(input.options),
    };
    if (this.isBlockedByMode(mode, input, prepared)) {
      return { ok: false, reason: "disabled-by-mode" };
    }
    return { ok: true, ...prepared };
  }

  private matchPortraitAsset(
    assets: readonly ArtworkAsset[],
    input: AutoAttachPortraitInput,
    prepared: { theme: string; cues: string[]; labels: readonly string[] },
  ): ArtworkAsset | null {
    const type =
      input.sourceGeneratorId === "alien-race"
        ? "alien-race"
        : input.entityType;
    return selectIllustration(
      assets,
      {
        type,
        title: input.title,
        labels: prepared.labels,
        cues: prepared.cues,
      },
      prepared.theme,
    );
  }

  private async runAutoAttachMatch(
    input: AutoAttachPortraitInput,
    prepared: { theme: string; cues: string[]; labels: readonly string[] },
    expectedVaultId: string | null,
    controller: AbortController,
    hasTimedOut: () => boolean,
  ): Promise<AutoAttachPortraitResult> {
    const assets = await this.deps.getCatalogue();
    if (controller.signal.aborted) {
      return {
        attached: false,
        reason: hasTimedOut() ? "timeout" : "aborted",
      };
    }
    if (this.hasVaultChanged(expectedVaultId)) {
      return { attached: false, reason: "vault-changed" };
    }
    const asset = this.matchPortraitAsset(assets, input, prepared);
    if (!asset) return { attached: false, reason: "no-match" };
    if (this.deps.getEntityImage(input.entityId)) {
      return { attached: false, reason: "existing-image" };
    }
    const result = await this.applyCataloguePortraitToEntity(
      input.entityId,
      asset,
      { signal: controller.signal, expectedVaultId },
    );
    return result.ok
      ? { attached: true, image: result.image, assetId: result.assetId }
      : { attached: false, reason: hasTimedOut() ? "timeout" : result.reason };
  }

  async autoAttachGeneratedPortrait(
    input: AutoAttachPortraitInput,
  ): Promise<AutoAttachPortraitResult> {
    const check = this.checkAutoAttachPreconditions(input);
    if (!check.ok) return { attached: false, reason: check.reason };

    const expectedVaultId = this.resolveExpectedVaultId(input.expectedVaultId);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.deps.autoMatchTimeoutMs ?? 3000);

    try {
      return await this.runAutoAttachMatch(
        input,
        check,
        expectedVaultId,
        controller,
        () => timedOut,
      );
    } catch {
      return { attached: false, reason: timedOut ? "timeout" : "fetch-failed" };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const vaultPortraitSnapshotService = new VaultPortraitSnapshotService();
