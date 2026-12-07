import { resolveAdventurePlayContext } from "./oracle-adventure-context";
import type {
  ChatMessage,
  OracleAdventureContextDiagnostic,
  OracleExecutionContext,
  OracleGenerationUsageDiagnostic,
  OracleRetrievedCandidateDiagnostic,
  OracleTurnDiagnostic,
} from "./types";
import { generateVisualizationFromPrompt } from "./visualization-image";
import { getVisibleEntity, retrieveForQuery } from "./oracle-query-context";
import { oracleConversationId } from "./conversation-id";
import { entityContentHash, type LoreEntry } from "./lore-delta";

import {
  prepareEntityVisualizationPrompt,
  prepareUnlinkedVisualizationPrompt,
  type PreparedVisualizationPrompt,
  type VisualizationPromptInput,
  type VisualizationPromptOptions,
} from "./visualization-prompts";
export type {
  PreparedVisualizationPrompt,
  ReviewedVisualizationPrompt,
  VisualizationPromptInput,
  VisualizationPromptOptions,
} from "./visualization-prompts";

export class OracleGenerator {
  /**
   * Identifies the primary entity and gathered source IDs for a query
   * without triggering a full text generation cycle.
   */
  async identifyPrimaryEntity(
    query: string,
    context: OracleExecutionContext,
  ): Promise<{
    primaryEntityId?: string;
    sourceIds: string[];
    searchQuery: string;
    /** Set when the query was read as a follow-up about this record. */
    focusTitle?: string;
  }> {
    const { primaryEntityId, sourceIds, searchQuery, focusTitle } =
      await this.retrieveForQuery(query, context);
    return { primaryEntityId, sourceIds, searchQuery, focusTitle };
  }

  private async retrieveForQuery(
    query: string,
    context: OracleExecutionContext,
    pinnedEntityIds: string[] = [],
  ) {
    return retrieveForQuery(query, context, pinnedEntityIds);
  }

  private async resolveAdventurePlayContext(context: OracleExecutionContext) {
    return resolveAdventurePlayContext(context);
  }

  private buildChatModelQuery(
    query: string,
    noRelevantMatch: boolean | undefined,
    adventurePlayContext: string | undefined,
    focusTitle: string | undefined,
  ): string {
    if (noRelevantMatch) {
      return adventurePlayContext
        ? `${query}\n\n[VAULT RETRIEVAL STATUS] No matching Vault evidence was found for this question, though provisional [Adventure Play — provisional] context is provided. Answer from [Adventure Play — provisional] where relevant, clearly noting that it comes from provisional adventure play rather than canonical Vault records.`
        : `${query}\n\n[VAULT RETRIEVAL STATUS] No matching Vault evidence was found for this question. Do not treat unrelated records, a list of available titles, or earlier conversation lore as evidence for this subject. If the user requests creative ideas, offer them clearly as proposals rather than established canon.`;
    }
    return focusTitle
      ? `${query}\n\n[CONVERSATION FOCUS] Pronouns here most likely refer to "${focusTitle}", the subject of the previous answer, unless the user says otherwise.`
      : query;
  }

  private parseGenerationMeta(
    genResult: unknown,
    defaultTransport: "interaction" | "stateless",
  ): {
    transport: "interaction" | "stateless";
    usage: OracleGenerationUsageDiagnostic | null;
  } {
    let transport = defaultTransport;
    let usage: OracleGenerationUsageDiagnostic | null = null;
    if (!genResult || typeof genResult !== "object") {
      return { transport, usage };
    }
    const obj = genResult as Record<string, unknown>;
    if (obj.transport === "interaction" || obj.transport === "stateless") {
      transport = obj.transport;
    }
    if (obj.usage && typeof obj.usage === "object") {
      const u = obj.usage as Record<string, unknown>;
      usage = {
        promptTokens:
          typeof u.promptTokens === "number" ? u.promptTokens : null,
        candidatesTokens:
          typeof u.candidatesTokens === "number" ? u.candidatesTokens : null,
        totalTokens: typeof u.totalTokens === "number" ? u.totalTokens : null,
      };
    }
    return { transport, usage };
  }

  private emitTurnDiagnostic(
    context: OracleExecutionContext,
    payload: {
      rawQuery: string;
      effectiveSearchQuery: string;
      focusTitle?: string;
      queryExpanded: boolean;
      primaryEntityId?: string;
      noRelevantMatch?: boolean;
      sourceIds?: string[];
      retrievalCandidates?: OracleRetrievedCandidateDiagnostic[];
      adventureContext: OracleAdventureContextDiagnostic;
      transport: "interaction" | "stateless";
      conversationId: string;
      inputChars: number;
      startedAt: number;
      usage: OracleGenerationUsageDiagnostic | null;
      error?: string;
    },
  ): void {
    if (
      context.vault?.isGuest ||
      context.isGuestMode ||
      !context.onTurnDiagnostic
    ) {
      return;
    }
    const candidates: OracleRetrievedCandidateDiagnostic[] =
      payload.retrievalCandidates ??
      (payload.sourceIds ?? []).map((id: string) => ({
        id,
        status: "delivered" as const,
      }));
    const diagnostic: OracleTurnDiagnostic = {
      timestamp: new Date().toISOString(),
      vaultId: context.vaultId,
      rawQuery: payload.rawQuery,
      effectiveSearchQuery: payload.effectiveSearchQuery,
      focusTitle: payload.focusTitle,
      queryExpanded: payload.queryExpanded,
      primaryEntityId: payload.primaryEntityId,
      noRelevantMatch: Boolean(payload.noRelevantMatch),
      candidates,
      adventureContext: payload.adventureContext,
      generation: {
        model: context.modelName,
        transport: payload.transport,
        conversationId: payload.conversationId,
        inputChars: payload.inputChars,
        latencyMs: Math.max(0, Date.now() - payload.startedAt),
        usage: payload.usage,
        ...(payload.error ? { error: payload.error } : {}),
      },
    };
    try {
      context.onTurnDiagnostic(diagnostic);
    } catch {
      // Diagnostic capture must never break chat generation.
    }
  }

  /**
   * Orchestrates the construction of context and the generation of an AI chat response.
   */
  async generateChatResponse(
    query: string,
    context: OracleExecutionContext,
    onPartial: (partial: string) => void,
    options: {
      requestId?: string;
      vaultId?: string;
      existingEntities?: any[];
      /** Entities the user picked with `@` in the composer (#4052). */
      pinnedEntityIds?: string[];
    } = {},
  ): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
    const apiKey = context.effectiveApiKey || "";
    const startedAt = Date.now();

    // 1. Resolve the query, pick the primary entity and gather its lore
    const [retrieved, resolvedAdventure] = await Promise.all([
      this.retrieveForQuery(query, context, options.pinnedEntityIds),
      this.resolveAdventurePlayContext(context),
    ]);
    const adventurePlayContext = resolvedAdventure.text;
    const {
      primaryEntityId,
      sourceIds,
      focusTitle,
      searchQuery,
      queryExpanded,
      content: retrievedContent,
      entries: retrievedEntries,
      noRelevantMatch,
      diagnostics: retrievalDiagnostics,
    } = retrieved;

    const aiContext = adventurePlayContext
      ? retrievedContent?.trim()
        ? `${retrievedContent}\n\n${adventurePlayContext}`
        : adventurePlayContext
      : retrievedContent;

    const loreEntries: LoreEntry[] | undefined = adventurePlayContext
      ? [
          ...(retrievedEntries ?? []),
          {
            id: "__adventure_play__",
            snippet: adventurePlayContext,
            hash: entityContentHash(adventurePlayContext),
          },
        ]
      : retrievedEntries;

    // 2. Trigger Generation
    const categoryList = this.getCategoryIds(context);

    // The model only sees the raw query, so name the record the follow-up is
    // about rather than leaving it to guess from similar names in the lore.
    const modelQuery = this.buildChatModelQuery(
      query,
      noRelevantMatch,
      adventurePlayContext,
      focusTitle,
    );

    const conversationId = oracleConversationId(
      context.vaultId,
      resolvedAdventure.contextKey,
    );
    const inputChars = (aiContext?.length ?? 0) + modelQuery.length;
    const defaultTransport: "interaction" | "stateless" =
      context.interactionsEnabled && !apiKey ? "interaction" : "stateless";
    let genMeta = {
      transport: defaultTransport,
      usage: null as OracleGenerationUsageDiagnostic | null,
    };
    let generationError: string | undefined;

    try {
      const genResult = await context.textGeneration.generateResponse(
        apiKey,
        modelQuery,
        context.chatHistory.messages.slice(0, -2),
        aiContext,
        context.modelName,
        onPartial,
        context.isDemoMode,
        categoryList,
        {
          ...options,
          existingEntities:
            options.existingEntities ||
            Object.values(context.vault.entities || {}),
          // Interactions API delta flow (proxy path; no-op when disabled/keyed).
          // Flag passed explicitly: text generation runs in a worker that can't
          // read a main-thread module-global.
          loreEntries,
          // Keep normal Oracle context namespaced away from Adventure sessions
          // and rekey whenever the selected Adventure context identity changes.
          conversationId,
          interactionsEnabled: context.interactionsEnabled,
        },
      );
      genMeta = this.parseGenerationMeta(genResult, defaultTransport);
    } catch (err) {
      generationError = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      this.emitTurnDiagnostic(context, {
        rawQuery: query,
        effectiveSearchQuery: searchQuery ?? query,
        focusTitle,
        queryExpanded: Boolean(queryExpanded),
        primaryEntityId,
        noRelevantMatch,
        sourceIds,
        retrievalCandidates: retrievalDiagnostics?.candidates,
        adventureContext: resolvedAdventure.diagnostic,
        transport: genMeta.transport,
        conversationId,
        inputChars,
        startedAt,
        usage: genMeta.usage,
        error: generationError,
      });
    }

    return { primaryEntityId, sourceIds };
  }

  /**
   * Orchestrates the construction of context and the generation of a structured entity creation response.
   */
  async generateCreationResponse(
    query: string,
    context: OracleExecutionContext,
    onPartial: (partial: string) => void,
  ): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
    const apiKey = context.effectiveApiKey || "";

    const [retrieved, resolvedAdventure] = await Promise.all([
      this.retrieveForQuery(query, context),
      this.resolveAdventurePlayContext(context),
    ]);
    const adventurePlayContext = resolvedAdventure.text;
    const { primaryEntityId, sourceIds, content: retrievedContent } = retrieved;

    const aiContext = adventurePlayContext
      ? retrievedContent?.trim()
        ? `${retrievedContent}\n\n${adventurePlayContext}`
        : adventurePlayContext
      : retrievedContent;

    const categoryList = this.getCategoryIds(context);

    if (context.textGeneration.generateStructuredEntity) {
      await context.textGeneration.generateStructuredEntity(
        apiKey,
        query,
        aiContext,
        context.modelName,
        onPartial,
        categoryList,
      );
    } else {
      // Fallback to normal response if method not implemented
      await context.textGeneration.generateResponse(
        apiKey,
        query,
        context.chatHistory.messages.slice(0, -2),
        aiContext,
        context.modelName,
        onPartial,
        context.isDemoMode,
        categoryList,
      );
    }

    return { primaryEntityId, sourceIds };
  }

  /**
   * Orchestrates the creation of a visual visualization for an entity.
   */
  async generateEntityVisualization(
    entityId: string,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    const prepared = await this.prepareEntityVisualizationPrompt(
      entityId,
      context,
    );
    return this.generateVisualizationFromPrompt(prepared, context);
  }

  async prepareEntityVisualizationPrompt(
    entityId: string,
    context: OracleExecutionContext,
    options: VisualizationPromptOptions = {},
  ): Promise<PreparedVisualizationPrompt> {
    return prepareEntityVisualizationPrompt(entityId, context, options);
  }

  /**
   * Orchestrates the creation of a visual visualization for a chat message.
   */
  async generateMessageVisualization(
    message: ChatMessage,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    const prepared = await this.prepareMessageVisualizationPrompt(
      message,
      context,
    );
    return this.generateVisualizationFromPrompt(prepared, context);
  }

  async prepareMessageVisualizationPrompt(
    message: ChatMessage,
    context: OracleExecutionContext,
    options: VisualizationPromptOptions = {},
  ): Promise<PreparedVisualizationPrompt> {
    if (message.entityId && context.vault.entities[message.entityId]) {
      return this.prepareEntityVisualizationPrompt(
        message.entityId,
        context,
        options,
      );
    }

    return prepareUnlinkedVisualizationPrompt(message, context, options);
  }

  /**
   * Accepts either a composed prompt with its negatives, or a bare string for
   * the manual-override path where the user has hand-edited the prompt.
   */
  async generateVisualizationFromPrompt(
    input: VisualizationPromptInput,
    context: OracleExecutionContext,
  ): Promise<Blob> {
    return generateVisualizationFromPrompt(input, context);
  }

  private getCategoryIds(context: OracleExecutionContext): string[] {
    return Array.from(
      new Set(
        (context.categories || [])
          .map((c: any) => String(c?.id || "").trim())
          .filter(Boolean),
      ),
    );
  }

  private getVisibleEntity(context: OracleExecutionContext, entityId?: string) {
    return getVisibleEntity(context, entityId);
  }
}
