import type {
  BuildEntityImageContextOptions,
  ContextRetrievalService,
  ImageEntityContext,
  VaultMinimal,
} from "schema";
import { getAISearchService, type AISearchService } from "./config";
import { RetrievalContextAssembly } from "./context-retrieval-assembly";
import { retrieveContextCandidates } from "./context-retrieval-candidates";
import {
  buildRetrievalResult,
  type RetrievalContextResult,
} from "./context-retrieval-output";
import { searchVault } from "./context-retrieval-search";
import { RetrievalStyleCache } from "./context-retrieval-style";
import { buildEntityImageContext } from "./image-context-builder";
import { getConsolidatedContext } from "./text-generation-context";

export class DefaultContextRetrievalService implements ContextRetrievalService {
  private readonly styleCache: RetrievalStyleCache;

  constructor(private readonly _searchService?: AISearchService) {
    this.styleCache = new RetrievalStyleCache(
      (query, vault, options) =>
        searchVault(query, vault, this.searchService, options),
      (entity, options) => this.getConsolidatedContext(entity, options),
    );
  }

  private get searchService() {
    return this._searchService || getAISearchService();
  }

  getConsolidatedContext(entity: any, options?: { isGuest?: boolean }): string {
    return getConsolidatedContext(entity, options);
  }

  async buildEntityImageContext(
    entityId: string,
    vault: VaultMinimal,
    options?: BuildEntityImageContextOptions,
  ): Promise<ImageEntityContext> {
    return buildEntityImageContext(entityId, vault, options, {
      retrieveStyle: (v) => this.styleCache.retrieve(v),
    });
  }

  async retrieveContext(
    query: string,
    excludeTitles: Set<string>,
    vault: VaultMinimal,
    lastEntityId?: string,
    _isImage: boolean = false,
    options: { pinnedEntityIds?: string[]; focusEntityIds?: string[] } = {},
  ): Promise<RetrievalContextResult> {
    const { context: styleContext, title: activeStyleTitle } =
      await this.styleCache.retrieve(vault);
    // Keep the style out of prose without mutating caller exclusions, which
    // independently govern whether the Available Records fallback is shown.
    const internalExclusions = new Set(excludeTitles);
    if (activeStyleTitle) internalExclusions.add(activeStyleTitle);

    const candidates = await retrieveContextCandidates({
      query,
      vault,
      searchService: this.searchService,
      lastEntityId,
      options,
    });
    const assembly = new RetrievalContextAssembly({
      vault,
      diagnostics: candidates.diagnostics,
      exclusions: internalExclusions,
      activeId: candidates.activeId,
      styleContext,
      hydratedPinnedOverflow: candidates.hydratedPinnedOverflow,
      consolidate: (entity, options) =>
        this.getConsolidatedContext(entity, options),
    });
    assembly.addSources(candidates);
    if (assembly.sourceIds.length > 0) {
      console.log(
        `[ContextRetrievalService] Consulted ${assembly.sourceIds.length} records:`,
        assembly.sourceIds,
      );
    }
    return buildRetrievalResult({
      assembly,
      candidates,
      vault,
      excludeTitles,
      internalExclusions,
      styleContext,
      activeStyleTitle,
    });
  }

  clearStyleCache() {
    this.styleCache.clear();
  }
}

export const contextRetrievalService = new DefaultContextRetrievalService();
