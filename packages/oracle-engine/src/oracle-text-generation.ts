import { resolveAdventurePlayContext } from "./oracle-adventure-context";
import { resolveReplyPrimaryEntityId } from "./conversation-focus";
import { oracleConversationId } from "./conversation-id";
import { entityContentHash, type LoreEntry } from "./lore-delta";
import {
  emitTurnDiagnostic,
  parseGenerationMeta,
} from "./oracle-generation-diagnostics";
import { retrieveForQuery } from "./oracle-query-context";
import { type Clock, systemClock } from "./runtime";
import type { OracleExecutionContext } from "./types";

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
  const { retrieved, resolvedAdventure, aiContext } = resolved;
  const request = prepareChatRequest(query, context, resolved);
  const defaultTransport =
    context.interactionsEnabled && !apiKey ? "interaction" : "stateless";
  let genMeta: ReturnType<typeof parseGenerationMeta> = {
    transport: defaultTransport,
    usage: null,
  };
  let generationError: string | undefined;
  let replyText = "";
  let resolvedPrimaryEntityId = retrieved.primaryEntityId;

  const handlePartial = (partial: string) => {
    replyText = partial;
    onPartial(partial);
  };

  try {
    const genResult = await requestChatGeneration(
      apiKey,
      context,
      handlePartial,
      options,
      { ...request, aiContext },
    );
    genMeta = parseGenerationMeta(genResult, defaultTransport);
    if (!replyText.trim()) {
      if (typeof genResult === "string") {
        replyText = genResult;
      } else if (
        genResult &&
        typeof genResult === "object" &&
        "text" in genResult &&
        typeof (genResult as { text?: unknown }).text === "string"
      ) {
        replyText = (genResult as { text: string }).text;
      }
    }
    const candidateIds = Array.from(
      new Set([
        ...(retrieved.sourceIds ?? []),
        ...(retrieved.diagnostics?.candidates?.map(
          (c: { id: string }) => c.id,
        ) ?? []),
      ]),
    );
    resolvedPrimaryEntityId = resolveReplyPrimaryEntityId(
      replyText,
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
        sourceIds: retrieved.sourceIds,
        retrievalCandidates: retrieved.diagnostics?.candidates,
        adventureContext: resolvedAdventure.diagnostic,
        transport: genMeta.transport,
        conversationId: request.conversationId,
        inputChars: request.inputChars,
        startedAt,
        usage: genMeta.usage,
        error: generationError,
      },
      clock,
    );
  }
  return {
    primaryEntityId: resolvedPrimaryEntityId,
    sourceIds: retrieved.sourceIds,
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
