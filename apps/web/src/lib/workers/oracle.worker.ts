/// <reference lib="webworker" />
// fallow-ignore-file code-duplication -- Legacy provider/worker forwarding boilerplate is intentionally retained while the conversation migration is validated; extract shared paths separately.
import * as Comlink from "comlink";
import {
  aiClientManager,
  AdventureOocService,
  AdventureSummaryService,
  AdventureTurnGenerationService,
  type AdventureTurnGenerationRequest,
} from "@codex/ai-engine";
import type {
  AdventureOocRequest,
  StorySummaryRequest,
} from "@codex/adventure-engine";
import { DefaultTextGenerationService } from "@codex/ai-engine";
import { RelayedSessionToken, type CachedToken } from "@codex/ai-engine";
import { draftingEngine } from "../../../../../packages/oracle-engine/src/drafting-engine";
import type {
  OracleWorkerEvent,
  DiscoveryProposal,
} from "../../../../../packages/oracle-engine/src/types";
import type {
  LoreContextEntry,
  TextGenerationMetadata,
  TextGenerationToolTurnRequest,
} from "schema";

/**
 * OracleWorker handles heavy-lifting AI and logic tasks off the main thread.
 * This includes streaming chat responses, entity discovery, and revision.
 */
class OracleWorker {
  private textGeneration: DefaultTextGenerationService;
  private eventBus: BroadcastChannel;
  private sessionToken: RelayedSessionToken;
  private adventureGeneration: AdventureTurnGenerationService;
  private adventureSummary: AdventureSummaryService;
  private adventureOoc: AdventureOocService;
  private adventureTurnControllers = new Map<string, AbortController>();
  private toolTurnControllers = new Map<string, AbortController>();

  constructor() {
    this.textGeneration = new DefaultTextGenerationService(aiClientManager);
    this.adventureGeneration = new AdventureTurnGenerationService(
      aiClientManager,
    );
    this.adventureSummary = new AdventureSummaryService(aiClientManager);
    this.adventureOoc = new AdventureOocService(aiClientManager);
    this.eventBus = new BroadcastChannel("codex-oracle-events");

    // This worker has its own isolated aiClientManager instance (Workers
    // don't share module state with the main thread) and no DOM, so it can't
    // solve a Turnstile challenge itself. The main thread's real session
    // manager relays its token here via setSessionToken() — see
    // session-bootstrap.ts and OracleBridge.setSessionToken().
    this.sessionToken = new RelayedSessionToken();
    aiClientManager.setSessionManager(this.sessionToken);
  }

  /** Called via Comlink whenever the main thread mints/refreshes/clears its session token. */
  setSessionToken(token: CachedToken | null): void {
    this.sessionToken.setToken(token);
  }

  /**
   * Called via Comlink once, right after the worker is created, with a
   * Comlink-proxied callback into the main thread's real session manager.
   * Closes the race where this worker is created (or its relayed token
   * expires) before the next push-based `setSessionToken` call: when there's
   * nothing valid cached, `RelayedSessionToken.getToken()` calls this
   * provider to pull a fresh snapshot on demand instead of giving up.
   */
  setSessionTokenProvider(
    provider: (forceRefresh: boolean) => Promise<CachedToken | null>,
  ): void {
    this.sessionToken.setPuller(provider);
  }

  private emit(event: OracleWorkerEvent) {
    this.eventBus.postMessage(event);
  }

  /** Forgets the Interactions API state for a cleared chat (see ChatManager). */
  resetConversation(conversationId: string): void {
    this.textGeneration.resetConversation(conversationId);
  }

  async expandQuery(
    apiKey: string,
    query: string,
    history: any[],
  ): Promise<string> {
    return this.textGeneration.expandQuery(apiKey, query, history);
  }

  async distillContext(
    apiKey: string,
    context: string,
    modelName: string,
  ): Promise<string> {
    return this.textGeneration.distillContext(apiKey, context, modelName);
  }

  async generateMergeProposal(
    apiKey: string,
    modelName: string,
    target: any,
    sources: any[],
    options?: { isGuest?: boolean },
  ): Promise<any> {
    return this.textGeneration.generateMergeProposal(
      apiKey,
      modelName,
      target,
      sources,
      options,
    );
  }

  async reviseEntityUpdate(
    apiKey: string,
    modelName: string,
    entity: any,
    incoming: { chronicle: string; lore: string },
    relatedEntities: any[] = [],
    categories: any[] = [],
    options?: {
      isGuest?: boolean;
      source?: string;
      instructions?: string;
      priority?: "instructions-first" | "incoming-first" | "preserve-existing";
      themeId?: string;
      /** Pre-resolved lore template (see TextGenerationService.reviseEntityUpdate). */
      loreTemplate?: string;
      interactionsEnabled?: boolean;
    },
  ): Promise<any> {
    return this.textGeneration.reviseEntityUpdate(
      apiKey,
      modelName,
      entity,
      incoming,
      relatedEntities,
      categories,
      options,
    );
  }

  async generatePlotAnalysis(
    apiKey: string,
    modelName: string,
    subject: any,
    connectedEntities: any[],
    userQuery: string,
    options?: { isGuest?: boolean },
  ): Promise<string> {
    return this.textGeneration.generatePlotAnalysis(
      apiKey,
      modelName,
      subject,
      connectedEntities,
      userQuery,
      options,
    );
  }

  async generateResponse(
    apiKey: string,
    query: string,
    history: any[],
    context: string,
    modelName: string,
    onUpdate: (partial: string) => void,
    demoMode = false,
    categories?: string[],
    options: {
      vaultId?: string;
      requestId?: string;
      existingEntities?: any[];
      systemInstructionOverride?: string;
      // Interactions API delta flow — forwarded to TextGenerationService.
      loreEntries?: LoreContextEntry[];
      conversationId?: string;
      interactionsEnabled?: boolean;
    } = {},
  ): Promise<void | TextGenerationMetadata> {
    const { vaultId, requestId, existingEntities = [] } = options;
    const discoveredTitles = new Set<string>();
    let proposalsEmitted = 0;
    const MAX_PROPOSALS = 5; // Hard cap to prevent UI spam and reduce AI usage costs

    this.emit({ type: "ORACLE_THINKING_START", vaultId, requestId });

    try {
      const generationMetadata = await this.textGeneration.generateResponse(
        apiKey,
        query,
        history,
        context,
        modelName,
        async (partial) => {
          await onUpdate(partial);

          // Proactive Incremental Discovery
          // We only run this if we haven't hit the cap and text is long enough
          if (proposalsEmitted < MAX_PROPOSALS && partial.length > 50) {
            const combinedText = `${query}\n\n${partial}`;
            const proposals = await draftingEngine.propose(combinedText, {
              existingEntities,
              history,
              categories,
            });

            const newProposals = proposals.filter((p) => {
              // Deduplicate against already emitted in this session
              if (discoveredTitles.has(p.title)) return false;

              // Deduplicate against already existing vault entities
              // (DraftingEngine does a check, but we verify here for safety)
              if (p.entityId) return false;

              return true;
            });
            for (const p of newProposals) {
              if (proposalsEmitted >= MAX_PROPOSALS) break;

              discoveredTitles.add(p.title);
              proposalsEmitted++;

              this.emit({
                type: "ORACLE_ENTITY_DISCOVERED",
                vaultId,
                requestId,
                payload: p,
              });
            }
          }
        },
        demoMode,
        categories,
        options,
      );
      return generationMetadata;
    } catch (err: any) {
      this.emit({
        type: "ORACLE_ERROR",
        vaultId,
        requestId,
        payload: err.message,
      });
      throw err;
    } finally {
      this.emit({ type: "ORACLE_THINKING_END", vaultId, requestId });
    }
  }

  async generateToolTurn(
    request: Omit<TextGenerationToolTurnRequest, "signal">,
    requestId: string,
  ) {
    const controller = new AbortController();
    this.toolTurnControllers.set(requestId, controller);
    try {
      if (!this.textGeneration.generateToolTurn) {
        throw new Error("Oracle vault tools are unavailable");
      }
      return await this.textGeneration.generateToolTurn({
        ...request,
        signal: controller.signal,
      });
    } finally {
      if (this.toolTurnControllers.get(requestId) === controller) {
        this.toolTurnControllers.delete(requestId);
      }
    }
  }

  cancelToolTurn(requestId: string): void {
    this.toolTurnControllers.get(requestId)?.abort();
  }

  async generateRelatedEntity(
    apiKey: string,
    modelName: string,
    sourceEntity: {
      title: string;
      type: string;
      content?: string;
      lore?: string;
    },
    targetType: string,
    relationship: string,
    customInstructions = "",
    connectedEntities: any[] = [],
    categories: any[] = [],
    templateOutline = "",
    options?: {
      isGuest?: boolean;
      aiDisabled?: boolean;
      worldThemeName?: string;
    },
  ): Promise<any> {
    return this.textGeneration.generateRelatedEntity(
      apiKey,
      modelName,
      sourceEntity,
      targetType,
      relationship,
      customInstructions,
      connectedEntities,
      categories,
      templateOutline,
      options,
    );
  }

  async generateStructuredEntity(
    apiKey: string,
    query: string,
    context: string,
    modelName: string,
    onUpdate: (partial: string) => void,
    categories?: string[],
    vaultId?: string,
    requestId?: string,
  ): Promise<void> {
    this.emit({ type: "ORACLE_THINKING_START", vaultId, requestId });
    try {
      return await this.textGeneration.generateStructuredEntity(
        apiKey,
        query,
        context,
        modelName,
        onUpdate,
        categories,
      );
    } finally {
      this.emit({ type: "ORACLE_THINKING_END", vaultId, requestId });
    }
  }

  async generateAdventureTurn(
    request: Omit<
      AdventureTurnGenerationRequest,
      "onNarration" | "executeVaultTool" | "onToolStatus" | "signal"
    >,
    requestId: string,
    options?: { apiKey?: string; modelName?: string },
    onNarration?: AdventureTurnGenerationRequest["onNarration"],
    executeVaultTool?: AdventureTurnGenerationRequest["executeVaultTool"],
    onToolStatus?: (searching: boolean) => void,
  ): Promise<any> {
    // Reassemble callbacks only inside the worker. The wire request
    // contains structured-cloneable data and no functions.
    const controller = new AbortController();
    this.adventureTurnControllers.set(requestId, controller);
    try {
      return await this.adventureGeneration.generate(
        {
          ...request,
          ...(onNarration ? { onNarration } : {}),
          ...(executeVaultTool
            ? { executeVaultTool: (call) => executeVaultTool(call) }
            : {}),
          ...(onToolStatus ? { onToolStatus } : {}),
          signal: controller.signal,
        },
        { ...options, signal: controller.signal },
      );
    } finally {
      if (this.adventureTurnControllers.get(requestId) === controller) {
        this.adventureTurnControllers.delete(requestId);
      }
    }
  }

  /** One-shot story-notes call; cancelled through the same request-id map as a turn. */
  async summarizeAdventure(
    request: StorySummaryRequest,
    requestId: string,
    options?: { apiKey?: string; modelName?: string },
  ): Promise<any> {
    const controller = new AbortController();
    this.adventureTurnControllers.set(requestId, controller);
    try {
      return await this.adventureSummary.summarize(request, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      if (this.adventureTurnControllers.get(requestId) === controller) {
        this.adventureTurnControllers.delete(requestId);
      }
    }
  }

  /** One-shot read-only OOC clarification call; never touches interaction context. */
  async askAdventureOoc(
    request: AdventureOocRequest,
    requestId: string,
    options?: { apiKey?: string; modelName?: string },
  ): Promise<any> {
    const controller = new AbortController();
    this.adventureTurnControllers.set(requestId, controller);
    try {
      return await this.adventureOoc.ask(request, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      if (this.adventureTurnControllers.get(requestId) === controller) {
        this.adventureTurnControllers.delete(requestId);
      }
    }
  }

  cancelAdventureTurn(requestId: string): void {
    this.adventureTurnControllers.get(requestId)?.abort();
  }

  clearAdventureInteraction(sessionId: string): void {
    this.adventureGeneration.clearInteraction(sessionId);
  }

  confirmAdventureInteraction(sessionId: string, revision?: number): void {
    this.adventureGeneration.confirmInteraction(sessionId, revision);
  }

  async propose(
    text: string,
    context: { existingEntities: any[]; history: any[]; categories?: any[] },
  ): Promise<DiscoveryProposal[]> {
    return draftingEngine.propose(text, context);
  }
}

Comlink.expose(new OracleWorker());
