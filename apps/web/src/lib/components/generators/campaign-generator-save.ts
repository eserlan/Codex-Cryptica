import { buildBusinessSavePlan } from "generator-engine/business-save";
import { buildMagicSystemSavePlan } from "generator-engine/public-magic-system";
import { composeDraftVaultFields } from "generator-engine/campaign-generator-service-core";
import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
import type { CampaignGeneratorService } from "generator-engine/campaign-generator-service";
import { vault } from "#lib/stores/vault.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { revisionService } from "#lib/services/RevisionService.svelte.js";
import {
  saveBusinessToVault,
  type BusinessSaveChoices,
} from "#lib/services/generators/business-vault-save.js";
import {
  saveMagicSystemToVault,
  type MagicSystemSaveChoices,
} from "#lib/services/generators/magic-system-vault-save.js";
import {
  buildOneShotPersistChoices,
  resolveOneShotSource,
  type OneShotSaveChoices,
} from "#lib/services/generators/one-shot-vault-save.js";
import {
  materialiseOneShotToVault,
  toMaterialiserVaultGateway,
} from "#lib/services/generators/one-shot-materialise-save.js";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
import { savePointCrawlToVault } from "#lib/services/generators/point-crawl-vault-save.js";
import { openSavedEntityInEditor } from "#lib/services/generators/generator-save-handoff.js";
import { publishGeneratedSaved } from "#lib/services/generator-journal-capture.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import { blobToFile } from "#lib/utils/svg-export.js";
import { entityMapLinkingService } from "#lib/services/entity-map-linking.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import {
  isPortraitGenerator,
  vaultPortraitSnapshotService,
  type AutoAttachPortraitInput,
} from "#lib/services/portraits/vault-portrait-snapshot.js";

export interface CampaignSaveOptions {
  selectedNodeIds?: string[];
  openInGraph?: boolean;
  businessChoices?: BusinessSaveChoices;
  magicSystemChoices?: MagicSystemSaveChoices;
  oneShotChoices?: OneShotSaveChoices;
}

export interface CampaignSaveContext {
  workflow: {
    sourceEntityId: string | null;
    launchMode: "workspace" | "contextual";
    prefillDate?: { year: number; month: number; day: number } | null;
  };
  businessExistingTitles: ReadonlyMap<string, string>;
  businessSource?: {
    entityId: string;
    entityType: "location" | "character" | "faction";
  };
  magicSystemSource?: {
    entityId: string;
    entityType: string;
  };
  requestVaultId?: string | null;
  oneShotPackageId?: string | null;
  /** Entries left behind by an earlier failed save of the same draft. */
  leftoverEntityIds?: readonly string[];
  useGraphMaterialiser?: boolean;
  deferNavigation?: boolean;
  options?: CampaignSaveOptions;
  themeId?: string;
  generatorOptions?: Record<string, unknown>;
  exportStarSystem?: () => Promise<Blob | null>;
  exportConstellation?: () => Promise<Blob | null>;
  exportPointCrawl?: () => Promise<Blob | null>;
}

const defaultDeps = {
  vault,
  layoutUIStore,
  revisionService,
  saveBusinessToVault,
  saveMagicSystemToVault,
  materialiseOneShotToVault,
  savePointCrawlToVault,
  openSavedEntityInEditor,
  publishGeneratedSaved,
  systemClock,
  blobToFile,
  entityMapLinkingService,
  themeStore,
  autoAttachGeneratedPortrait: (input: AutoAttachPortraitInput) =>
    vaultPortraitSnapshotService.autoAttachGeneratedPortrait(input),
};

export type CampaignGeneratorSaverDeps = Omit<
  typeof defaultDeps,
  "themeStore" | "autoAttachGeneratedPortrait" | "materialiseOneShotToVault"
> & {
  materialiseOneShotToVault?: typeof materialiseOneShotToVault;
  themeStore?: { worldThemeId?: string | null };
  autoAttachGeneratedPortrait?: (
    input: AutoAttachPortraitInput,
  ) => Promise<unknown>;
};

/** Persist a reviewed generator result and hand it to the appropriate editor. */
export class CampaignGeneratorSaver {
  constructor(
    private readonly deps: CampaignGeneratorSaverDeps = defaultDeps,
  ) {}

  private recordSaved(reviewed: GeneratedDraft) {
    try {
      this.deps.publishGeneratedSaved(
        { title: reviewed.title, category: reviewed.entityType },
        { clock: this.deps.systemClock },
      );
    } catch (err) {
      console.error("Could not record the save:", err);
    }
  }

  private openSaved(entityId: string, title: string, openInGraph = false) {
    const { vault, layoutUIStore, openSavedEntityInEditor } = this.deps;
    if (openInGraph) {
      layoutUIStore.mainViewMode = "visualization";
    } else {
      openSavedEntityInEditor(entityId, title, {
        isFocusMode:
          layoutUIStore.mainViewMode === "focus" || layoutUIStore.isMobile,
        selectEntity: (id) => {
          vault.selectedEntityId = id;
        },
      });
    }
  }

  private async linkDiagram(
    reviewed: GeneratedDraft,
    entityId: string,
    exportPng: (() => Promise<Blob | null>) | undefined,
    errorMessage: string,
  ) {
    if (!exportPng) return;
    try {
      const blob = await exportPng();
      if (!blob) return;
      const file = this.deps.blobToFile(blob, `${reviewed.title}.png`);
      await this.deps.entityMapLinkingService.linkImageToEntity(
        file,
        `${reviewed.title} Map`,
        entityId,
      );
    } catch (err) {
      // An optional image export must never block a successful entity save.
      console.error(errorMessage, err);
    }
  }

  private async linkStandardDiagram(
    reviewed: GeneratedDraft,
    entityId: string,
    context: CampaignSaveContext,
  ) {
    if (reviewed.bodies?.length && context.exportStarSystem) {
      await this.linkDiagram(
        reviewed,
        entityId,
        context.exportStarSystem,
        "Failed to link generated map image:",
      );
    } else if (reviewed.pattern?.stars?.length && context.exportConstellation) {
      await this.linkDiagram(
        reviewed,
        entityId,
        context.exportConstellation,
        "Failed to link generated constellation chart:",
      );
    }
  }

  private createVaultGateway() {
    const { vault } = this.deps;
    return {
      createEntity: (
        type: Parameters<typeof vault.createEntity>[0],
        title: string,
        data: Parameters<typeof vault.createEntity>[2],
      ) => vault.createEntity(type, title, data),
      addConnection: (src: string, tgt: string, rel: string, label?: string) =>
        vault.addConnection(src, tgt, rel, label),
      bulkDelete: (ids: string[]) => vault.bulkDelete(ids),
    };
  }

  private finishBatchSave(
    primaryId: string,
    reviewed: GeneratedDraft,
    context: CampaignSaveContext,
  ) {
    this.deps.vault.selectedEntityId = primaryId;
    this.openSaved(primaryId, reviewed.title, context.options?.openInGraph);
  }

  private async saveBusiness(
    reviewed: GeneratedDraft,
    context: CampaignSaveContext,
  ) {
    const { saveBusinessToVault } = this.deps;
    const plan = buildBusinessSavePlan(reviewed.business!, {
      existingTitles: context.businessExistingTitles,
      source: context.businessSource,
    });
    const result = await saveBusinessToVault(
      plan,
      this.createVaultGateway(),
      context.options?.businessChoices,
    );
    this.recordSaved(reviewed);
    this.finishBatchSave(result.businessId, reviewed, context);
  }

  private async saveMagicSystem(
    reviewed: GeneratedDraft,
    context: CampaignSaveContext,
  ) {
    const { saveMagicSystemToVault: persistMagicSystem } = this.deps;
    const source =
      context.magicSystemSource ??
      (context.workflow.sourceEntityId
        ? {
            entityId: context.workflow.sourceEntityId,
            entityType: context.businessSource?.entityType ?? "note",
          }
        : undefined);
    const docWithReviewEdits = {
      ...reviewed.magicSystem!,
      title: reviewed.title.trim() || reviewed.magicSystem!.title,
      labels: reviewed.labels?.length
        ? reviewed.labels
        : reviewed.magicSystem!.labels,
    };
    const plan = buildMagicSystemSavePlan(docWithReviewEdits, {
      existingTitles: context.businessExistingTitles,
      source,
    });
    const result = await persistMagicSystem(
      plan,
      this.createVaultGateway(),
      context.options?.magicSystemChoices,
    );
    this.recordSaved(reviewed);
    this.finishBatchSave(result.systemId, reviewed, context);
  }

  private async savePointCrawl(
    reviewed: GeneratedDraft,
    createRelationship: boolean,
    context: CampaignSaveContext,
  ) {
    const { savePointCrawlToVault } = this.deps;
    const result = await savePointCrawlToVault(
      reviewed.pointCrawl!,
      this.createVaultGateway(),
      {
        selectedNodeIds: context.options?.selectedNodeIds,
        overviewTitle: reviewed.title,
        overviewLabels: reviewed.labels,
        sourceEntityId: context.workflow.sourceEntityId ?? undefined,
        createSourceRelationship: createRelationship,
      },
    );
    this.recordSaved(reviewed);
    await this.linkDiagram(
      reviewed,
      result.overviewNoteId,
      context.exportPointCrawl,
      "Failed to link generated point-crawl diagram:",
    );
    this.finishBatchSave(result.overviewNoteId, reviewed, context);
  }

  private async addSuggestedConnections(
    reviewed: GeneratedDraft,
    entityId: string,
    sourceEntityId: string | null,
  ) {
    if (!reviewed.connections?.length) return;
    const byTitle = new Map(
      Object.entries(this.deps.vault.entities).map(([id, entity]) => [
        entity.title.trim().toLowerCase(),
        id,
      ]),
    );
    for (const connection of reviewed.connections) {
      const targetId = byTitle.get(connection.targetTitle.trim().toLowerCase());
      if (!targetId || targetId === entityId || targetId === sourceEntityId) {
        continue;
      }
      try {
        await this.deps.vault.addConnection(
          entityId,
          targetId,
          connection.relationship || "related",
        );
      } catch {
        // Suggested links are best-effort, including already existing connections.
      }
    }
  }

  private stageRevision(reviewed: GeneratedDraft, entityId: string) {
    const { revisionService, systemClock } = this.deps;
    // Push generated content as a pending draft so zen mode shows the
    // proposal diff — user accepts or discards from the editor.
    const vaultFields = composeDraftVaultFields(reviewed);
    revisionService.pendingDraft = {
      entityId,
      source: "revise",
      chronicle: vaultFields.content,
      lore: vaultFields.lore,
      timestamp: systemClock.now(),
      deleteOnDiscard: true,
      generatorSessionCommit: true,
    };
  }

  private async saveStandard(
    reviewed: GeneratedDraft,
    createRelationship: boolean,
    context: CampaignSaveContext,
    service: Pick<CampaignGeneratorService, "saveDraft">,
  ) {
    // Create the entity skeleton (title + type + labels, no content yet).
    const result = await service.saveDraft({
      draft: {
        ...reviewed,
        summary: "",
        content: undefined,
        lore: "",
        sourceEntityId: context.workflow.sourceEntityId ?? undefined,
        relationshipLabel:
          context.workflow.launchMode === "contextual" ? "related" : undefined,
      },
      createRelationship,
      ...(context.workflow.prefillDate
        ? { start_date: context.workflow.prefillDate }
        : {}),
    });
    this.recordSaved(reviewed);
    if (
      this.deps.autoAttachGeneratedPortrait &&
      isPortraitGenerator(reviewed.sourceGeneratorId, reviewed.entityType)
    ) {
      try {
        await this.deps.autoAttachGeneratedPortrait({
          entityId: result.entityId,
          title: reviewed.title,
          entityType: reviewed.entityType,
          labels: reviewed.labels,
          sourceGeneratorId: reviewed.sourceGeneratorId,
          themeId:
            context.themeId ??
            this.deps.themeStore?.worldThemeId ??
            "workspace",
          options: context.generatorOptions,
        });
      } catch {
        // Portrait auto-matching is best-effort and must never fail or stall saving.
      }
    }
    await this.linkStandardDiagram(reviewed, result.entityId, context);
    await this.addSuggestedConnections(
      reviewed,
      result.entityId,
      context.workflow.sourceEntityId,
    );
    this.stageRevision(reviewed, result.entityId);
    this.openSaved(result.entityId, reviewed.title);
  }

  private getActiveVaultId(): string | null {
    return (
      (this.deps.vault as { activeVaultId?: string | null }).activeVaultId ??
      null
    );
  }

  private resolveOneShotRequestVault(
    context: CampaignSaveContext,
  ): string | null | undefined {
    const getActive =
      context.options?.oneShotChoices?.getActiveVaultId ??
      (() => this.getActiveVaultId());
    const requestVaultId =
      context.options?.oneShotChoices?.requestVaultId ?? context.requestVaultId;
    if (requestVaultId && (getActive() ?? null) !== requestVaultId) {
      throw new Error(
        "World changed while saving this one-shot. Please review and retry.",
      );
    }
    return requestVaultId;
  }

  /**
   * Finish an earlier rollback before saving again. Saving over leftovers would
   * treat them as already saved and skip their missing connections.
   */
  private async removeLeftovers(
    leftoverEntityIds: readonly string[] = [],
    requestVaultId: string | null | undefined,
  ) {
    const { vault } = this.deps;
    const ids = leftoverEntityIds.filter((id) => vault.entities[id]);
    if (ids.length === 0) return;
    const res = await vault.bulkDelete(ids, requestVaultId ?? undefined);
    const remaining = [...res.failedIds, ...res.cancelledIds];
    if (remaining.length > 0) {
      throw new IncompleteMaterialisationRollbackError({
        message: "Could not remove entries left by an earlier failed save.",
        expectedVaultId: requestVaultId ?? null,
        remainingCreatedIds: remaining,
        unrevertedLabelEntityIds: [],
      });
    }
  }

  private completeOneShotSave(
    primaryId: string,
    title: string,
    reviewed: GeneratedDraft,
    context: CampaignSaveContext,
  ) {
    const savedDraft = { ...reviewed, title };
    this.recordSaved(savedDraft);
    if (!context.deferNavigation) {
      this.finishBatchSave(primaryId, savedDraft, context);
    }
  }

  private async saveOneShot(
    reviewed: GeneratedDraft,
    createRelationship: boolean,
    context: CampaignSaveContext,
  ): Promise<OneShotMaterialiseOutcome> {
    const requestVaultId = this.resolveOneShotRequestVault(context);
    await this.removeLeftovers(context.leftoverEntityIds, requestVaultId);
    const source = resolveOneShotSource(context);
    const choices = context.options?.oneShotChoices;
    const persistChoices = buildOneShotPersistChoices(
      choices,
      createRelationship,
      Boolean(source),
      requestVaultId,
      choices?.getActiveVaultId ?? (() => this.getActiveVaultId()),
    );
    const materialise =
      this.deps.materialiseOneShotToVault ?? materialiseOneShotToVault;
    const packageId = persistChoices.packageId ?? context.oneShotPackageId;
    const outcome = await materialise(reviewed.oneShot!, {
      vault: toMaterialiserVaultGateway(this.deps.vault),
      source,
      choices: packageId ? { ...persistChoices, packageId } : persistChoices,
    });
    this.completeOneShotSave(
      outcome.rootEntityId,
      outcome.rootTitle,
      reviewed,
      context,
    );
    return outcome;
  }

  async save(
    reviewed: GeneratedDraft,
    createRelationship: boolean,
    context: CampaignSaveContext,
    service: Pick<CampaignGeneratorService, "saveDraft">,
  ): Promise<OneShotMaterialiseOutcome | void> {
    if (reviewed.oneShot)
      return this.saveOneShot(reviewed, createRelationship, context);
    if (reviewed.business) return this.saveBusiness(reviewed, context);
    if (reviewed.magicSystem) return this.saveMagicSystem(reviewed, context);
    if (reviewed.pointCrawl)
      return this.savePointCrawl(reviewed, createRelationship, context);
    await this.saveStandard(reviewed, createRelationship, context, service);
  }
}

export const campaignGeneratorSaver = new CampaignGeneratorSaver();
