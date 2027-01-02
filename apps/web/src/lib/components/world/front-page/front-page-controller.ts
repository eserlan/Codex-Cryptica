/**
 * front-page-controller.ts
 *
 * Coordinates AI generation flows, cover-image URL resolution,
 * and guarded world loading for the FrontPage.
 *
 * Accepts dependencies through an explicit interface so that each
 * can be replaced with a mock in unit tests.
 */

import {
  createWorldCoverPrompt,
  createWorldBriefingPrompt,
} from "./front-page-prompts";
import { buildRetrievedWorldContext } from "./front-page-context";
import {
  saveUploadedImage,
  type ImageVault,
} from "#lib/components/entity-detail/vault-image-file.js";
import { checkEntityImageLimits } from "#lib/components/entity-detail/entity-image-limits.js";

/** Minimal interface matching the vault store subset used by context retrieval. */
interface FrontPageEntityLike {
  id: string;
  tags?: string[];
  labels?: string[];
  lastModified?: number;
  title?: string;
  content?: string;
  chronicle?: string;
}

interface VaultLike {
  allEntities: FrontPageEntityLike[];
  entities: Record<string, FrontPageEntityLike>;
  loadEntityContent?: (id: string) => Promise<void>;
}
import {
  isFrontpageEntity,
  buildFrontpageEntityContext,
  resolveBriefingSource,
} from "./front-page-entities";

// ---------------------------------------------------------------------------
// Dependency interface
// ---------------------------------------------------------------------------

export interface FrontPageControllerDeps {
  worldStore: {
    load: (vaultId: string, limit: number) => Promise<void>;
    saveDescription: (description: string) => Promise<void>;
    generateBriefing: (
      prompt: string,
      options?: { signal?: AbortSignal },
    ) => Promise<string>;
    generateCoverImage: (prompt: string) => Promise<string | void>;
    setCoverImage: (imagePath: string) => Promise<void>;
    metadata:
      | { name?: string; description?: string; coverImage?: string }
      | null
      | undefined;
    frontPageEntity:
      | { id?: string; chronicle?: string; content?: string }
      | null
      | undefined;
    error: string | null;
    isLoading: boolean;
    isSaving: boolean;
  };
  vault: VaultLike &
    ImageVault & {
      activeVaultId: string | null;
      vaultName: string | null;
      resolveImageUrl: (imagePath: string) => Promise<string | undefined>;
    };
  themeStore: {
    activeTheme: { id?: string; name: string; description: string };
  };
  /** Why an image may not be saved, or null. Defaults to the shared limits. */
  checkImage?: (file: File) => Promise<string | null>;
}

// ---------------------------------------------------------------------------
// Controller
//
// Uses a plain class with injected deps.  The class itself holds no reactive
// Svelte state — it is a pure coordination layer that the Svelte component
// calls from event handlers and $effects.
// ---------------------------------------------------------------------------

export class FrontPageController {
  private briefingAbortController: AbortController | null = null;
  private briefingVaultId: string | null = null;

  constructor(private deps: FrontPageControllerDeps) {}

  // -- World loading with stale-request guard --------------------------------

  async loadWorld(vaultId: string, recentLimit: number): Promise<void> {
    await this.deps.worldStore.load(vaultId, recentLimit);
  }

  // -- Briefing generation ---------------------------------------------------

  beginBriefingSignal(vaultId: string | null): AbortSignal {
    this.briefingAbortController?.abort();
    const controller = new AbortController();
    this.briefingAbortController = controller;
    this.briefingVaultId = vaultId;
    return controller.signal;
  }

  cancelBriefing(): void {
    this.briefingAbortController?.abort();
    this.briefingAbortController = null;
    this.briefingVaultId = null;
  }

  cancelBriefingIfStale(vaultId: string | null, aiDisabled: boolean): void {
    if (!this.briefingAbortController) return;
    if (aiDisabled || vaultId !== this.briefingVaultId) {
      this.cancelBriefing();
    }
  }

  clearBriefingSignal(signal: AbortSignal): void {
    if (this.briefingAbortController?.signal === signal) {
      this.briefingAbortController = null;
      this.briefingVaultId = null;
    }
  }

  async buildBriefingContext(): Promise<string> {
    try {
      const frontpageContext = await this.buildFrontpageEntityContextAsync();
      const contextResult =
        await this.buildRetrievedWorldContext(frontpageContext);
      if (contextResult.devWarning) {
        console.warn(
          "[FrontPage] Context retrieval warning:",
          contextResult.devWarning,
        );
      }
      return contextResult.content;
    } catch {
      // Context retrieval is non-critical; proceed without it
      return "";
    }
  }

  async generateBriefing(
    retrievedWorldContext: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ success: boolean; warning?: string }> {
    if (options?.signal?.aborted) {
      return { success: false };
    }

    const { worldStore, themeStore } = this.deps;

    const activeTheme = themeStore.activeTheme;
    const themeDescription = activeTheme.description.trim();
    const worldName =
      worldStore.metadata?.name?.trim() || this.deps.vault.vaultName || "";

    const prompt = createWorldBriefingPrompt(
      worldName,
      activeTheme.name,
      themeDescription,
      retrievedWorldContext || "No additional context was retrieved.",
    );

    const generated = options?.signal
      ? await worldStore.generateBriefing(prompt, { signal: options.signal })
      : await worldStore.generateBriefing(prompt);

    if (options?.signal?.aborted || worldStore.error) {
      return { success: false };
    }

    return { success: !!generated.trim() };
  }

  // -- Cover image generation ------------------------------------------------

  async generateCover(
    retrievedWorldContext: string,
  ): Promise<{ success: boolean; warning?: string }> {
    const { worldStore, themeStore, vault } = this.deps;

    const themeName = themeStore.activeTheme.name;
    const themeId = themeStore.activeTheme.id;
    const themeDescription = themeStore.activeTheme.description.trim();
    const briefingText =
      resolveBriefingSource(
        worldStore.metadata ?? {},
        worldStore.frontPageEntity,
      ) || "No world briefing provided yet.";
    const worldName =
      worldStore.metadata?.name?.trim() || vault.vaultName || "";

    const prompt = createWorldCoverPrompt(
      worldName,
      themeName,
      themeDescription,
      briefingText,
      retrievedWorldContext,
      themeId,
    );

    try {
      await worldStore.generateCoverImage(prompt);
      if (worldStore.error) {
        return { success: false };
      }
      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        "[front-page-controller] Cover generation failed:",
        message,
      );
      return {
        success: false,
        warning: `Failed to generate cover: ${message}`,
      };
    }
  }

  // -- Cover image upload ----------------------------------------------------

  /** Has no `error` when another vault was opened meanwhile. */
  async uploadCover(file: File): Promise<{ success: boolean; error?: string }> {
    const {
      vault,
      worldStore,
      checkImage = checkEntityImageLimits,
    } = this.deps;
    const failed = { success: false, error: "Failed to upload cover image." };
    const vaultId = vault.activeVaultId;
    if (!vaultId) return failed;
    const isStale = () => vault.activeVaultId !== vaultId;

    try {
      const tooLarge = await checkImage(file);
      if (isStale()) return { success: false };
      if (tooLarge) return { success: false, error: tooLarge };
      const saved = await saveUploadedImage(
        file,
        `world-${vaultId}`,
        isStale,
        vault,
      );
      if (!saved) return { success: false };
      await worldStore.setCoverImage(saved.image);
      return { success: true };
    } catch (err) {
      console.error("[front-page-controller] Cover upload failed:", err);
      return isStale() ? { success: false } : failed;
    }
  }

  // -- Resolve cover image URL -----------------------------------------------

  async resolveCoverImageUrl(coverImage: string | undefined): Promise<string> {
    if (!coverImage) return "";
    const url = await this.deps.vault.resolveImageUrl(coverImage);
    return url || "";
  }

  // -- Build frontpage entity context ----------------------------------------

  async buildFrontpageEntityContextAsync(): Promise<string> {
    const { vault } = this.deps;
    const frontpageEntities = vault.allEntities
      .filter(isFrontpageEntity)
      .sort(
        (a, b) =>
          ((b as any).lastModified || 0) - ((a as any).lastModified || 0),
      );
    if (frontpageEntities.length === 0) return "";

    if (vault.loadEntityContent) {
      await Promise.all(
        frontpageEntities.map((entity) => vault.loadEntityContent!(entity.id)),
      );
    }

    const loadedEntities = frontpageEntities.map((entity) => {
      const loaded = vault.entities[entity.id] || entity;
      return {
        title: loaded.title,
        chronicle: loaded.chronicle,
        content: loaded.content,
      };
    });

    return buildFrontpageEntityContext(loadedEntities);
  }

  // -- Build retrieved world context -----------------------------------------

  async buildRetrievedWorldContext(
    frontpageEntityContext: string,
    isImage = false,
  ) {
    const { vault, worldStore, themeStore } = this.deps;
    const worldName =
      worldStore.metadata?.name?.trim() || vault.vaultName || "";
    const themeName = themeStore.activeTheme.name;

    return buildRetrievedWorldContext(
      vault as any,
      worldName,
      themeName,
      worldStore.frontPageEntity?.id,
      frontpageEntityContext,
      isImage,
    );
  }
}
