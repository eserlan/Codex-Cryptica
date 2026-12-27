import {
  ActivityServiceImplementation,
  WorldServiceImplementation,
  type WorldMetadata,
  type FrontPageEntity,
  type RecentActivity,
} from "@codex/vault-engine";
import { entityDb } from "#lib/utils/entity-db.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { oracleShell } from "#lib/stores/oracle/shell-facade.svelte.js";
import { lazyOracleAIServices } from "#lib/stores/oracle/lazy-ai-engine-services.js";
import { DEFAULT_CF_IMAGE_MODEL } from "#lib/config/image-defaults.js";
import type { BriefingVaultSource } from "./world-briefing-tools";

const WORLD_IMAGE_MODEL = "gemini-2.5-flash-image";

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function snapshotBriefingVault(
  expectedVaultId: string,
): BriefingVaultSource | null {
  if (vault.activeVaultId !== expectedVaultId) return null;
  const entitiesRef = vault.entities;
  return {
    activeVaultId: vault.activeVaultId,
    selectedEntityId: vault.selectedEntityId,
    entities: $state.snapshot(entitiesRef),
    allEntities: $state.snapshot(vault.allEntities),
    inboundConnections: $state.snapshot(vault.inboundConnections),
    defaultVisibility: vault.defaultVisibility,
    isGuest: vault.isGuest,
    loadEntityContent: vault.loadEntityContent
      ? async (id: string) => {
          if (
            vault.activeVaultId !== expectedVaultId ||
            vault.entities !== entitiesRef
          ) {
            return null;
          }
          await vault.loadEntityContent(id);
          if (
            vault.activeVaultId !== expectedVaultId ||
            vault.entities !== entitiesRef
          ) {
            return null;
          }
          const loaded = vault.entities?.[id];
          return loaded
            ? $state.snapshot({ content: loaded.content, lore: loaded.lore })
            : null;
        }
      : undefined,
  };
}

const worldService = new WorldServiceImplementation({
  db: entityDb,
  imageGenerator: {
    generateImage: async (
      apiKey: string,
      prompt: string,
      modelName: string,
    ) => {
      const oracle = await oracleShell.loadOracle();
      const isCustom = oracle.settings.imageProvider === "custom";
      const isCloudflare = oracle.settings.imageProvider === "cloudflare";

      let targetKey = apiKey;
      if (isCustom && oracle.settings.customImageApiKey) {
        targetKey = oracle.settings.customImageApiKey;
      } else if (isCloudflare) {
        targetKey = oracle.settings.cloudflareApiToken || apiKey;
      }

      let targetModel = modelName;
      if (isCustom) {
        targetModel =
          oracle.settings.customImageModel ||
          "black-forest-labs/FLUX.1-schnell";
      } else if (isCloudflare) {
        targetModel = oracle.settings.cloudflareModel || DEFAULT_CF_IMAGE_MODEL;
      }

      return lazyOracleAIServices.imageGenerationService.generateImage(
        targetKey,
        prompt,
        targetModel,
        {
          provider: oracle.settings.imageProvider as
            | "gemini"
            | "cloudflare"
            | "custom",
          baseUrl: oracle.settings.customImageBaseUrl,
          cloudflareAccountId: oracle.settings.cloudflareAccountId,
        },
      );
    },
  },
  assetManager: {
    saveImageToVault: async (blob, entityId, originalName) => {
      return vault.saveImageToVault(blob, entityId, originalName);
    },
  },
  getApiKey: () => oracleShell.getLoadedOracle()?.effectiveApiKey || "",
  getImageModel: () => WORLD_IMAGE_MODEL,
  getSummaryModel: () => oracleShell.getLoadedOracle()?.modelName ?? "",
  getSummaryGenerator: () => lazyOracleAIServices.textGenerationService,
  generateWorldBriefingWithTools: async (params) => {
    const [oracle, { runBriefingWithVaultTools }] = await Promise.all([
      oracleShell.loadOracle(),
      import("./world-briefing-tools.js"),
    ]);
    return runBriefingWithVaultTools({
      ...params,
      vaultSource: snapshotBriefingVault(params.vaultId),
      searchService: oracle.searchService,
    });
  },
});

const activityService = new ActivityServiceImplementation({
  db: entityDb,
});

export class WorldStore {
  activeVaultId = $state<string | null>(null);
  metadata = $state<WorldMetadata | null>(null);
  frontPageEntity = $state<FrontPageEntity | null>(null);
  recentActivity = $state<RecentActivity[]>([]);
  isLoading = $state(false);
  isSaving = $state(false);
  error = $state<string | null>(null);

  constructor(
    private worldServiceImpl: WorldServiceImplementation = worldService,
    private activityServiceImpl: ActivityServiceImplementation = activityService,
    private prepareOracle: () => Promise<unknown> = worldServiceImpl ===
    worldService
      ? () => oracleShell.loadOracle()
      : async () => {},
  ) {}

  private loadSequence = 0;
  private briefingSequence = 0;
  private briefingAbortController: AbortController | null = null;

  cancelBriefing() {
    this.briefingAbortController?.abort();
    this.briefingAbortController = null;
  }

  private clearContent() {
    this.metadata = null;
    this.frontPageEntity = null;
    this.recentActivity = [];
  }

  async load(vaultId: string | null, limit = 6) {
    const loadId = ++this.loadSequence;
    if (!vaultId) {
      this.cancelBriefing();
      this.activeVaultId = null;
      this.clearContent();
      this.isLoading = false;
      return;
    }

    const switchingVault = this.activeVaultId !== vaultId;
    this.activeVaultId = vaultId;
    this.isLoading = true;
    this.error = null;
    if (switchingVault) {
      this.cancelBriefing();
      this.clearContent();
    }

    try {
      const [metadata, frontPageEntity, recentActivity] = await Promise.all([
        this.worldServiceImpl.getMetadata(vaultId),
        this.worldServiceImpl.getFrontPageEntity(vaultId),
        this.activityServiceImpl.getRecentActivity(vaultId, limit),
      ]);

      if (loadId !== this.loadSequence || this.activeVaultId !== vaultId) {
        return;
      }

      this.metadata = metadata;
      this.frontPageEntity = frontPageEntity;
      this.recentActivity = recentActivity;
    } catch (err: any) {
      if (loadId !== this.loadSequence || this.activeVaultId !== vaultId) {
        return;
      }
      this.error = err?.message || "Failed to load world front page.";
    } finally {
      if (loadId === this.loadSequence && this.activeVaultId === vaultId) {
        this.isLoading = false;
      }
    }
  }

  async refresh(limit = 6) {
    await this.load(this.activeVaultId, limit);
  }

  async saveDescription(description: string) {
    if (!this.activeVaultId) return;
    this.isSaving = true;
    this.error = null;
    try {
      await this.worldServiceImpl.updateMetadata(this.activeVaultId, {
        description,
      });
      await this.refresh();
    } catch (err: any) {
      this.error = err?.message || "Failed to save world briefing.";
    } finally {
      this.isSaving = false;
    }
  }

  async setCoverImage(coverImage: string) {
    if (!this.activeVaultId) return;
    this.isSaving = true;
    this.error = null;
    try {
      await this.worldServiceImpl.updateMetadata(this.activeVaultId, {
        coverImage,
      });
      await this.refresh();
    } catch (err: any) {
      this.error = err?.message || "Failed to save world image.";
    } finally {
      this.isSaving = false;
    }
  }

  private isBriefingStale(
    vaultId: string,
    requestId: number,
    signal: AbortSignal,
  ): boolean {
    return (
      signal.aborted ||
      this.activeVaultId !== vaultId ||
      requestId !== this.briefingSequence
    );
  }

  private startBriefingRequest(externalSignal?: AbortSignal) {
    this.cancelBriefing();
    const controller = new AbortController();
    const requestId = ++this.briefingSequence;
    this.briefingAbortController = controller;
    const forwardAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", forwardAbort, { once: true });
    return {
      controller,
      requestId,
      cleanup: () => {
        externalSignal?.removeEventListener("abort", forwardAbort);
        if (this.briefingAbortController === controller) {
          this.briefingAbortController = null;
        }
        if (requestId === this.briefingSequence) {
          this.isSaving = false;
        }
      },
    };
  }

  async generateBriefing(
    promptBase: string,
    options?: { signal?: AbortSignal },
  ) {
    const vaultId = this.activeVaultId;
    if (!vaultId || options?.signal?.aborted) return "";

    const { controller, requestId, cleanup } = this.startBriefingRequest(
      options?.signal,
    );
    this.isSaving = true;
    this.error = null;

    try {
      await this.prepareOracle();
      if (this.isBriefingStale(vaultId, requestId, controller.signal)) {
        return "";
      }
      const generated = await this.worldServiceImpl.generateWorldBriefing(
        vaultId,
        promptBase,
        { signal: controller.signal },
      );
      if (this.isBriefingStale(vaultId, requestId, controller.signal)) {
        return "";
      }
      if (!generated) {
        throw new Error("AI returned an empty world briefing.");
      }
      await this.refresh();
      return this.isBriefingStale(vaultId, requestId, controller.signal)
        ? ""
        : generated;
    } catch (err: any) {
      if (
        isAbortError(err, controller.signal) ||
        this.isBriefingStale(vaultId, requestId, controller.signal)
      ) {
        return "";
      }
      this.error = err?.message || "Failed to generate world briefing.";
      return "";
    } finally {
      cleanup();
    }
  }

  async generateCoverImage(promptBase: string) {
    const vaultId = this.activeVaultId;
    if (!vaultId) return "";
    this.isSaving = true;
    this.error = null;
    try {
      await this.prepareOracle();
      if (this.activeVaultId !== vaultId) return "";
      const image = await this.worldServiceImpl.generateCoverImage(
        vaultId,
        promptBase,
      );
      await this.refresh();
      return image;
    } catch (err: any) {
      this.error = err?.message || "Failed to generate world image.";
      return "";
    } finally {
      this.isSaving = false;
    }
  }
}

const WORLD_KEY = "__codex_world_store_instance__";
export const worldStore: WorldStore =
  (globalThis as any)[WORLD_KEY] ??
  ((globalThis as any)[WORLD_KEY] = new WorldStore());
