import { resolveAdventurePlayContext } from "./oracle-adventure-context";
import { resolveReplyPrimaryEntityId } from "./conversation-focus";
import { oracleConversationId } from "./conversation-id";
import { entityContentHash, type LoreEntry } from "./lore-delta";
import {
  emitTurnDiagnostic,
  parseGenerationMeta,
} from "./oracle-generation-diagnostics";
import { retrieveForQuery } from "./oracle-query-context";
import { runOracleToolLoop } from "./oracle-tool-loop";
import { type Clock, systemClock } from "./runtime";
import type { OracleExecutionContext, OracleToolCallDiagnostic } from "./types";

export interface ChatGenerationOptions {
  requestId?: string;
  vaultId?: string;
  existingEntities?: any[];
  /** Entities the user picked with `@` in the composer (#4052). */
  pinnedEntityIds?: string[];
}

function combineContextText(
  retrievedContent?: string,
  adventurePlayContext?: string,
) {
  if (!adventurePlayContext) return retrievedContent;
  return retrievedContent?.trim()
    ? `${retrievedContent}\n\n${adventurePlayContext}`
    : adventurePlayContext;
}

async function resolveGenerationContext(
  query: string,
  context: OracleExecutionContext,
  pinnedEntityIds?: string[],
) {
  const [retrieved, resolvedAdventure] = await Promise.all([
    retrieveForQuery(query, context, pinnedEntityIds),
    resolveAdventurePlayContext(context),
  ]);
  return {
    retrieved,
    resolvedAdventure,
    aiContext: combineContextText(retrieved.content, resolvedAdventure.text),
  };
}

type GenerationContext = Awaited<ReturnType<typeof resolveGenerationContext>>;

function appendAdventureLore(
  entries: LoreEntry[] | undefined,
  adventurePlayContext: string | undefined,
): LoreEntry[] | undefined {
  if (!adventurePlayContext) return entries;
  return [
    ...(entries ?? []),
    {
      id: "__adventure_play__",
      snippet: adventurePlayContext,
      hash: entityContentHash(adventurePlayContext),
    },
  ];
}

function prepareChatRequest(
  query: string,
  context: OracleExecutionContext,
  resolved: GenerationContext,
) {
  const { retrieved, resolvedAdventure, aiContext } = resolved;
  const loreEntries = appendAdventureLore(
    retrieved.entries,
    resolvedAdventure.text,
  );
  const categoryList = getCategoryIds(context);
  // The model sees the raw query. Name the record a follow-up is about instead
  // of leaving the model to guess from similar names in the retrieved lore.
  const modelQuery = buildChatModelQuery(
    query,
    retrieved.noRelevantMatch,
    resolvedAdventure.text,
    retrieved.focusTitle,
  );
  const conversationId = oracleConversationId(
    context.vaultId,
    resolvedAdventure.contextKey,
  );
  return {
    loreEntries,
    categoryList,
    modelQuery,
    conversationId,
    inputChars: (aiContext?.length ?? 0) + modelQuery.length,
  };
}

function requestChatGeneration(
  apiKey: string,
  context: OracleExecutionContext,
  onPartial: (partial: string) => void,
  options: ChatGenerationOptions,
  request: ReturnType<typeof prepareChatRequest> & { aiContext?: string },
) {
  return context.textGeneration.generateResponse(
    apiKey,
    request.modelQuery,
    context.chatHistory.messages.slice(0, -2),
    request.aiContext,
    context.modelName,
    onPartial,
    context.isDemoMode,
    request.categoryList,
    {
      ...options,
      existingEntities:
        options.existingEntities || Object.values(context.vault.entities || {}),
      // The worker cannot read a main-thread flag; pass it and the delta lore
      // explicitly, namespaced away from Adventure sessions.
      loreEntries: request.loreEntries,
      conversationId: request.conversationId,
      interactionsEnabled: context.interactionsEnabled,
    },
  );
}

async function runToolChatTurn(
  apiKey: string,
  context: OracleExecutionContext,
  modelQuery: string,
  aiContext: string | undefined,
  clock: Clock,
) {
  const history = context.chatHistory.messages
    .slice(0, -2)
    .filter((m: any) => m.role === "user" || m.role === "assistant")
    .map((m: any) => ({ role: m.role, content: String(m.content ?? "") }));
  return runOracleToolLoop({
    initialMessages: [
      ...history,
      {
        role: "user",
        content: aiContext
          ? `[VAULT LORE CONTEXT]\n${aiContext}\n\n[USER QUERY]\n${modelQuery}`
          : modelQuery,
      },
    ],
    invokeModel: (messages, includeTools) =>
      context.textGeneration.generateToolTurn({
        apiKey,
        messages,
        aiContext,
        modelName: context.modelName,
        demoMode: context.uiStore?.isDemoMode,
        guestMode: context.vault.isGuest,
        categories: getCategoryIds(context),
        tools: includeTools
          ? [
              {
                functionDeclarations:
                  context.textGeneration.vaultToolDeclarations,
              },
            ]
          : undefined,
        signal: context.abortSignal,
      }),
    executeTool: (call, signal) =>
      context.textGeneration.executeVaultTool(call, {
        vault: context.vault,
        searchService: context.searchService,
        signal,
      }),
    signal: context.abortSignal,
    onToolStatus: context.onToolStatus,
    clock,
  });
}

function extractReplyText(genResult: unknown): string {
  if (typeof genResult === "string") return genResult;
  if (
    genResult &&
    typeof genResult === "object" &&
    "text" in genResult &&
    typeof (genResult as { text?: unknown }).text === "string"
  ) {
    return (genResult as { text: string }).text;
  }
  return "";
}

async function executeChatGeneration(
  apiKey: string,
  context: OracleExecutionContext,
  onPartial: (partial: string) => void,
  options: ChatGenerationOptions,
  request: ReturnType<typeof prepareChatRequest>,
  resolved: GenerationContext,
  defaultTransport: "interaction" | "stateless",
  clock: Clock,
): Promise<{
  replyText: string;
  genMeta: ReturnType<typeof parseGenerationMeta>;
  toolCalls?: OracleToolCallDiagnostic[];
  mergedSourceIds: string[];
}> {
  const { retrieved, aiContext } = resolved;
  if (
    typeof context.textGeneration.generateToolTurn === "function" &&
    typeof context.textGeneration.executeVaultTool === "function"
  ) {
    const loopResult = await runToolChatTurn(
      apiKey,
      context,
      request.modelQuery,
      aiContext,
      clock,
    );
    if (loopResult.text) onPartial(loopResult.text);
    return {
      replyText: loopResult.text,
      toolCalls: loopResult.toolCalls,
      mergedSourceIds: Array.from(
        new Set([
          ...(retrieved.sourceIds ?? []),
          ...loopResult.retrievedEntityIds,
        ]),
      ),
      genMeta: {
        transport: loopResult.transport ?? defaultTransport,
        usage: loopResult.usage ?? null,
      },
    };
  }

  let streamedText = "";
  const genResult = await requestChatGeneration(
    apiKey,
    context,
    (partial) => {
      streamedText = partial;
      onPartial(partial);
    },
    options,
    { ...request, aiContext },
  );
  return {
    replyText: streamedText.trim() ? streamedText : extractReplyText(genResult),
    genMeta: parseGenerationMeta(genResult, defaultTransport),
    mergedSourceIds: retrieved.sourceIds,
  };
}

/** Builds context and streams an AI chat response, recording success or failure. */
export async function generateChatResponse(
  query: string,
  context: OracleExecutionContext,
  onPartial: (partial: string) => void,
  options: ChatGenerationOptions = {},
  clock: Clock = systemClock,
): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
  const apiKey = context.effectiveApiKey || "";
  const startedAt = clock.now();
  const resolved = await resolveGenerationContext(
    query,
    context,
    options.pinnedEntityIds,
  );
  const { retrieved, resolvedAdventure } = resolved;
  const request = prepareChatRequest(query, context, resolved);
  const defaultTransport =
    context.interactionsEnabled && !apiKey ? "interaction" : "stateless";
  let genMeta: ReturnType<typeof parseGenerationMeta> = {
    transport: defaultTransport,
    usage: null,
  };
  let generationError: string | undefined;
  let resolvedPrimaryEntityId = retrieved.primaryEntityId;
  let toolCalls: OracleToolCallDiagnostic[] | undefined;
  let mergedSourceIds = retrieved.sourceIds;

  try {
    const outcome = await executeChatGeneration(
      apiKey,
      context,
      onPartial,
      options,
      request,
      resolved,
      defaultTransport,
      clock,
    );
    genMeta = outcome.genMeta;
    toolCalls = outcome.toolCalls;
    mergedSourceIds = outcome.mergedSourceIds;
    const candidateIds = Array.from(
      new Set([
        ...(mergedSourceIds ?? []),
        ...(retrieved.diagnostics?.candidates?.map(
          (c: { id: string }) => c.id,
        ) ?? []),
      ]),
    );
    resolvedPrimaryEntityId = resolveReplyPrimaryEntityId(
      outcome.replyText,
      candidateIds,
      context.vault.entities || context.vault.allEntities,
      retrieved.primaryEntityId,
    );
  } catch (err) {
    generationError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    emitTurnDiagnostic(
      context,
      {
        rawQuery: query,
        effectiveSearchQuery: retrieved.searchQuery ?? query,
        focusTitle: retrieved.focusTitle,
        queryExpanded: Boolean(retrieved.queryExpanded),
        primaryEntityId: resolvedPrimaryEntityId,
        noRelevantMatch: retrieved.noRelevantMatch,
        sourceIds: mergedSourceIds,
        retrievalCandidates: retrieved.diagnostics?.candidates,
        adventureContext: resolvedAdventure.diagnostic,
        transport: genMeta.transport,
        conversationId: request.conversationId,
        inputChars: request.inputChars,
        startedAt,
        usage: genMeta.usage,
        toolCalls,
        error: generationError,
      },
      clock,
    );
  }
  return {
    primaryEntityId: resolvedPrimaryEntityId,
    sourceIds: mergedSourceIds,
  };
}

/** Generates structured entity creation, falling back to ordinary text when unavailable. */
export async function generateCreationResponse(
  query: string,
  context: OracleExecutionContext,
  onPartial: (partial: string) => void,
): Promise<{ primaryEntityId?: string; sourceIds: string[] }> {
  const apiKey = context.effectiveApiKey || "";
  const { retrieved, aiContext } = await resolveGenerationContext(
    query,
    context,
  );
  const categoryList = getCategoryIds(context);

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
  return {
    primaryEntityId: retrieved.primaryEntityId,
    sourceIds: retrieved.sourceIds,
  };
}

function buildChatModelQuery(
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

function getCategoryIds(context: OracleExecutionContext): string[] {
  return Array.from(
    new Set(
      (context.categories || [])
        .map((c: any) => String(c?.id || "").trim())
        .filter(Boolean),
    ),
  );
}
