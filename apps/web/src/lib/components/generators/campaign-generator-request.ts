import { WorldServiceImplementation } from "@codex/vault-engine";
import { entityDb } from "#lib/utils/entity-db.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { categories } from "#lib/stores/categories.svelte.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { calendarStore } from "#lib/stores/calendar.svelte.js";
import { entityTemplateService } from "#lib/services/EntityTemplateService.svelte.js";
import { searchService } from "@codex/search-orchestrator";
import { interactionSessions } from "@codex/ai-engine";
import { generatorSessionManager } from "#lib/services/generators/generator-session-manager.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { p2pRuntimeState } from "#lib/stores/ui/p2p-runtime-state.svelte.js";
import { isSharedPlayOn } from "#lib/stores/ui/shared-play-state.js";
import {
  buildVaultContext,
  latestTemporalYear,
} from "#lib/services/generators/generator-vault-context.js";
import { resolveCultureNaming } from "#lib/services/generators/generator-culture-naming.js";
import {
  getDefaultInstruction,
  resolveEntityType,
} from "generator-engine/campaign-registry";
import type {
  GeneratorRunRequest,
  GeneratorVaultContext,
} from "generator-engine/campaign-generator-types";
import { isPlayerSafeEntity, type Entity } from "schema";

export type CampaignGenerateInput = Pick<
  GeneratorRunRequest,
  "generatorId" | "options" | "useAI" | "instructions" | "primaryLanguageId"
>;

/** Include both inbound and outbound links when grounding a source entity. */
export function collectSourceConnections(
  entities: Record<string, Entity>,
  sourceId?: string | null,
): Set<string> {
  const source = sourceId ? entities[sourceId] : undefined;
  const connected = new Set<string>();
  if (!source) return connected;
  for (const connection of source.connections ?? [])
    connected.add(connection.target);
  for (const [id, entity] of Object.entries(entities)) {
    if (
      id !== sourceId &&
      entity.connections?.some((connection) => connection.target === sourceId)
    )
      connected.add(id);
  }
  return connected;
}

function filterPlayerSafeEntities(
  entities: Record<string, Entity>,
  restricted: boolean,
  defaultVisibility: "visible" | "hidden",
): Record<string, Entity> {
  if (!restricted) return entities;
  const safe: Record<string, Entity> = {};
  for (const [id, entity] of Object.entries(entities)) {
    if (isPlayerSafeEntity(entity, defaultVisibility)) safe[id] = entity;
  }
  return safe;
}

function resolveWelcomePage(
  page: { id: string; chronicle?: string; content?: string } | null,
  entities: Record<string, Entity>,
  restricted: boolean,
  defaultVisibility: "visible" | "hidden",
): {
  safePage: { id: string; chronicle?: string; content?: string } | null;
  visibility: "visible" | "hidden";
} {
  if (!page) return { safePage: null, visibility: "visible" };
  const fullEntity = entities[page.id];
  const isSafe =
    !!fullEntity && isPlayerSafeEntity(fullEntity, defaultVisibility);
  if (restricted && !isSafe) return { safePage: null, visibility: "visible" };
  return {
    safePage: page,
    visibility: fullEntity && !isSafe ? "hidden" : "visible",
  };
}

const defaultDeps = {
  worldService: new WorldServiceImplementation({ db: entityDb }),
  vault,
  categories,
  themeStore,
  calendarStore,
  entityTemplateService,
  searchService,
  interactionSessions,
  generatorSessionManager,
  sessionModeStore,
  p2pRuntimeState,
};

/** Prepare the app's vault, template, calendar and interaction context for a run. */
export class CampaignGeneratorRequestBuilder {
  constructor(private readonly deps = defaultDeps) {}

  private assertSameVault(requestVaultId: string | null) {
    if (this.deps.vault.activeVaultId !== requestVaultId) {
      throw new DOMException(
        "Vault changed during generator preparation",
        "AbortError",
      );
    }
  }

  private async resolveTemplate(type: string): Promise<string> {
    const { vault, themeStore, entityTemplateService } = this.deps;
    try {
      const folder = await vault.getActiveFolderHandle();
      const handle = await vault.getActiveVaultHandle();
      return await entityTemplateService.resolveTemplate(
        type,
        themeStore.worldThemeId,
        folder ?? handle,
      );
    } catch {
      return entityTemplateService.resolveTemplate(
        type,
        themeStore.worldThemeId,
      );
    }
  }

  private async findRelevantEntities(query: string): Promise<string[]> {
    if (!query.trim()) return [];
    try {
      return (
        await this.deps.searchService.search(query.trim(), { limit: 8 })
      ).map((hit) => hit.id);
    } catch {
      // Search is optional; the context builder falls back to type sampling.
      return [];
    }
  }

  private currentDate(): string | undefined {
    const { calendarStore, vault } = this.deps;
    const cal = calendarStore.config;
    const year =
      typeof cal.presentYear === "number" && cal.presentYear !== 0
        ? cal.presentYear
        : latestTemporalYear(vault.entities);
    return year !== undefined
      ? `${year}${cal.epochLabel ? ` ${cal.epochLabel}` : ""}`
      : undefined;
  }

  private themeContext() {
    const { themeStore } = this.deps;
    return {
      themeId: themeStore.worldThemeId ?? "workspace",
      themeName: themeStore.activeTheme?.name,
      themeDescription: themeStore.activeTheme?.description,
    };
  }

  private visibilityPolicy() {
    const { vault } = this.deps;
    const deps = this.deps as {
      sessionModeStore?: { sharedMode?: boolean; isGuestMode?: boolean };
      p2pRuntimeState?: { isHosting?: boolean };
    };
    const sharedPlay = isSharedPlayOn({
      sharedMode: () => Boolean(deps.sessionModeStore?.sharedMode),
      hosting: () => Boolean(deps.p2pRuntimeState?.isHosting),
    });
    return {
      restricted: Boolean(
        vault.isGuest || deps.sessionModeStore?.isGuestMode || sharedPlay,
      ),
      defaultVisibility: vault.defaultVisibility ?? ("visible" as const),
    };
  }

  private async resolveCultureNaming(
    instructions: string | undefined,
    sourceEntity: Entity | undefined,
    sourceConnectedIds: Set<string>,
    targetEntityType: string,
    allEntities: Record<string, Entity>,
    defaultVisibility: "visible" | "hidden",
  ) {
    const { vault } = this.deps;
    // Look up the naming conventions the vault records for the entity's
    // culture (labels pick the culture; only its few naming notes are loaded).
    const cultureNaming = resolveCultureNaming({
      allEntities,
      sourceEntity,
      connectedIds: sourceConnectedIds,
      instructions,
      targetEntityType,
    });
    if (!cultureNaming) return undefined;
    await Promise.all(
      cultureNaming.docIds.map((id) =>
        vault.loadEntityContent(id).catch(() => undefined),
      ),
    );
    const hasHiddenDoc = cultureNaming.docIds.some((id) => {
      const entity = allEntities[id];
      return entity ? !isPlayerSafeEntity(entity, defaultVisibility) : false;
    });
    return {
      ...cultureNaming,
      visibility: hasHiddenDoc ? ("hidden" as const) : ("visible" as const),
    };
  }

  private prepareInteraction(
    req: CampaignGenerateInput,
    instructions: string,
    vaultContext: GeneratorVaultContext,
    getAIPolicy: () => { isEnabled: boolean; isAvailable: boolean },
  ) {
    const aiPolicy = getAIPolicy();
    return req.useAI &&
      aiPolicy.isEnabled &&
      aiPolicy.isAvailable &&
      this.deps.interactionSessions.enabled &&
      this.deps.generatorSessionManager.enabled
      ? this.deps.generatorSessionManager.prepare({
          instruction: instructions,
          vaultContext,
        })
      : null;
  }

  private async buildContext(
    req: CampaignGenerateInput,
    sourceEntityId: string | null,
    requestVaultId: string | null,
  ): Promise<GeneratorVaultContext> {
    const { vault, categories } = this.deps;
    const { restricted, defaultVisibility } = this.visibilityPolicy();
    const scopedEntities = filterPlayerSafeEntities(
      vault.entities,
      restricted,
      defaultVisibility,
    );
    const sourceEntity = sourceEntityId
      ? scopedEntities[sourceEntityId]
      : undefined;
    const sourceConnectedIds = collectSourceConnections(
      scopedEntities,
      sourceEntityId,
    );
    // Resolve the entity template following the normal selection rules
    // (local vault override → theme default → generic) so the AI shapes its
    // output to match the template the user would get from manual creation.
    const targetEntityType = resolveEntityType(
      req.generatorId,
      categories.list.map((c) => c.id),
    );
    // Ships are persisted as locations, but their generated lore needs a
    // vessel-specific outline rather than the generic location template.
    const targetTemplateType =
      req.generatorId === "ship" ? "ship" : targetEntityType;
    const templateOutline = await this.resolveTemplate(targetTemplateType);
    this.assertSameVault(requestVaultId);

    // Use the non-AI search engine to find vault entities relevant to the
    // user's request, so the world-grounding context is about what they asked
    // for (e.g. "plains of shas") rather than a blind type sample.
    const relevantIds = await this.findRelevantEntities(
      req.instructions?.trim() || sourceEntity?.title || "",
    );
    this.assertSameVault(requestVaultId);

    const currentDate = this.currentDate();

    const cultureNaming = await this.resolveCultureNaming(
      req.instructions,
      sourceEntity,
      sourceConnectedIds,
      targetEntityType,
      scopedEntities,
      defaultVisibility,
    );
    this.assertSameVault(requestVaultId);

    const contextOptions = {
      ...this.themeContext(),
      currentDate,
      sourceEntity,
      allEntities: scopedEntities,
      connectedIds: sourceConnectedIds,
      categoryLabels: categories.list.map((c) => ({
        id: c.id,
        label: c.label,
      })),
      targetEntityType,
      templateOutline: templateOutline || undefined,
      applyTemplate: !!templateOutline,
      relevantIds,
      primaryLanguageId: req.primaryLanguageId,
      cultureNaming,
      cultureNamingVisibility: cultureNaming?.visibility,
      restricted,
      defaultVisibility,
    };
    if (req.generatorId !== "rumour") {
      this.assertSameVault(requestVaultId);
      return buildVaultContext(contextOptions);
    }
    const hydrated = await this.hydrateRumourContext(
      contextOptions,
      sourceEntityId,
      requestVaultId,
    );
    this.assertSameVault(requestVaultId);
    return hydrated;
  }

  private async hydrateRumourContext(
    contextOptions: Parameters<typeof buildVaultContext>[0],
    sourceEntityId: string | null,
    requestVaultId: string | null,
  ): Promise<GeneratorVaultContext> {
    const { vault } = this.deps;
    const context = buildVaultContext(contextOptions);
    const assertCurrentWorld = () => this.assertSameVault(requestVaultId);
    assertCurrentWorld();
    // The index can contain only metadata. Hydrate exactly the bounded records
    // chosen for this request, then rebuild their excerpts from loaded lore.
    const ids = new Set([
      ...(context.sourceEntity ? [context.sourceEntity.id] : []),
      ...context.neighbors.map((record) => record.id),
      ...context.worldSample.map((record) => record.id),
    ]);
    await Promise.all([...ids].map((id) => vault.loadEntityContent(id)));
    assertCurrentWorld();
    const failedId = [...ids].find((id) => !vault.isContentVerified(id));
    if (failedId)
      throw new Error(
        `Could not load rumour context for ${failedId}. Please retry.`,
      );
    const hydratedEntities = filterPlayerSafeEntities(
      vault.entities,
      Boolean(contextOptions.restricted),
      contextOptions.defaultVisibility ?? "visible",
    );
    const hydrated = buildVaultContext({
      ...contextOptions,
      allEntities: hydratedEntities,
      sourceEntity: sourceEntityId
        ? hydratedEntities[sourceEntityId]
        : undefined,
    });
    const result = await this.withWelcomeFallback(
      hydrated,
      assertCurrentWorld,
      Boolean(contextOptions.restricted),
      contextOptions.defaultVisibility ?? "visible",
    );
    assertCurrentWorld();
    return result;
  }

  private async withWelcomeFallback(
    hydrated: GeneratorVaultContext,
    assertCurrentWorld: () => void,
    restricted = false,
    defaultVisibility: "visible" | "hidden" = "visible",
  ): Promise<GeneratorVaultContext> {
    const { vault } = this.deps;
    assertCurrentWorld();
    const hasWorldText = [
      hydrated.sourceEntity,
      ...hydrated.neighbors,
      ...hydrated.worldSample,
    ].some(
      (record) => record?.contentExcerpt?.trim() || record?.loreExcerpt?.trim(),
    );
    if (hasWorldText || !vault.activeVaultId) return hydrated;
    const vaultId = vault.activeVaultId;
    const [metadata, page] = await Promise.all([
      this.deps.worldService.getMetadata(vaultId),
      this.deps.worldService.getFrontPageEntity(vaultId),
    ]);
    assertCurrentWorld();
    const { safePage, visibility } = resolveWelcomePage(
      page,
      vault.entities,
      restricted,
      defaultVisibility,
    );
    const overview = [
      metadata.description,
      safePage?.chronicle || safePage?.content,
    ]
      .filter(Boolean)
      .join("\n\n")
      .trim()
      .slice(0, 4000);
    if (!overview) return hydrated;
    return {
      ...hydrated,
      worldSample: [
        {
          id: safePage?.id ?? vaultId,
          title: metadata.name,
          type: "world-overview",
          contentExcerpt: overview,
          visibility,
        },
      ],
      includedContext: [
        ...new Set([...hydrated.includedContext, "world" as const]),
      ],
    };
  }

  async build(
    req: CampaignGenerateInput,
    sourceEntityId: string | null,
    getAIPolicy: () => { isEnabled: boolean; isAvailable: boolean },
  ): Promise<GeneratorRunRequest> {
    const requestVaultId = this.deps.vault.activeVaultId;
    const vaultContext = await this.buildContext(
      req,
      sourceEntityId,
      requestVaultId,
    );
    this.assertSameVault(requestVaultId);
    // When the user gives no instructions, fall back to the category's
    // default brief so the model always has direction.
    const instructions =
      req.instructions?.trim() || getDefaultInstruction(req.generatorId);
    const interactionTurn = this.prepareInteraction(
      req,
      instructions,
      vaultContext,
      getAIPolicy,
    );
    this.assertSameVault(requestVaultId);
    return {
      ...req,
      instructions,
      themeId: this.deps.themeStore.worldThemeId ?? "workspace",
      vaultContext,
      interaction: interactionTurn
        ? {
            input: interactionTurn.input,
            previousInteractionId: interactionTurn.previousInteractionId,
            store: true,
          }
        : undefined,
    };
  }
}

export const campaignGeneratorRequestBuilder =
  new CampaignGeneratorRequestBuilder();
