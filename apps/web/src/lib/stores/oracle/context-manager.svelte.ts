import type {
  OracleExecutionContext,
  OracleTurnDiagnostic,
} from "@codex/oracle-engine";
import { oracleBridge } from "../../cloud-bridge/oracle-bridge";
import * as Comlink from "comlink";
import { appEventBus } from "@codex/events";
import { interactionSessions } from "@codex/ai-engine/interaction-session";
import { getConnectionProposer } from "./hooks";
import { withLoreTemplate } from "./lore-template";
import type { OracleUiSnapshot, IOracleStore } from "./types";
import { createRandomSourceOracleAdapter } from "#lib/features/random/oracle-adapter.svelte.js";
import { OracleAdventureContextSelection } from "./adventure-context-selection.svelte";
import {
  OracleDiagnosticBuffer,
  oracleDiagnosticJson,
} from "#lib/services/oracle/oracle-diagnostic-snapshot.js";
import {
  VAULT_TOOL_DECLARATIONS,
  executeVaultToolCall,
} from "@codex/ai-engine/vault-tools";

/** One adapter for the session; it reads the open vault on every call. */
const randomSourceOracle = createRandomSourceOracleAdapter();

export class OracleContextManager {
  diagnosticTurnCount = $state(0);
  private diagnosticSessionGeneration = 0;

  constructor(
    private store: IOracleStore,
    readonly adventureContext: OracleAdventureContextSelection = new OracleAdventureContextSelection(),
    readonly diagnostics: OracleDiagnosticBuffer = new OracleDiagnosticBuffer(),
  ) {}

  isGuestSession(): boolean {
    const s = this.store;
    return Boolean(s.vault.isGuest || s.sessionModeStore.isGuestMode);
  }

  recordTurnDiagnostic(
    diagnostic: OracleTurnDiagnostic,
    expectedVaultId = this.store.vault.activeVaultId,
    expectedGeneration = this.diagnosticSessionGeneration,
  ): void {
    if (this.isGuestSession()) return;
    if (
      expectedGeneration !== this.diagnosticSessionGeneration ||
      expectedVaultId !== this.store.vault.activeVaultId ||
      diagnostic.vaultId !== expectedVaultId
    ) {
      return;
    }
    this.diagnostics.record(diagnostic);
    this.diagnosticTurnCount = this.diagnostics.count;
  }

  clearDiagnostics(): void {
    this.diagnosticSessionGeneration += 1;
    this.diagnostics.clear();
    this.diagnosticTurnCount = 0;
  }

  // fallow-ignore-next-line unused-class-member
  getDiagnosticSnapshotJson(): string | null {
    if (this.isGuestSession()) return null;
    return oracleDiagnosticJson(this.diagnostics.getTurns(), {
      isGuest: false,
      evictedTurns: this.diagnostics.evictedTurns,
    });
  }

  isAdventureContextBlocked(): boolean {
    const s = this.store;
    return Boolean(
      s.vault.isGuest ||
      s.sessionModeStore.isGuestMode ||
      s.sessionModeStore.isDemoMode,
    );
  }

  private createUiStoreSnapshot(): OracleUiSnapshot {
    const s = this.store;
    return {
      aiDisabled: s.discoveryPolicyStore.aiDisabled,
      isDemoMode: s.sessionModeStore.isDemoMode,
      entityDiscoveryMode: s.discoveryPolicyStore.entityDiscoveryMode,
      connectionDiscoveryMode: s.discoveryPolicyStore.connectionDiscoveryMode,
      autoArchive: s.discoveryPolicyStore.autoArchive,
      activeThemeId: s.themeStore.activeTheme?.id,
    };
  }

  getExecutionContext(): OracleExecutionContext {
    const s = this.store;
    const isWorker = oracleBridge.isReady;
    const requestVaultId = s.vault.activeVaultId;
    const requestEntitiesRef = s.vault.entities;

    /**
     * Helper to wrap a method with Comlink.proxy only if it exists.
     * Prevents "Cannot convert undefined or null to object" errors in tests.
     */
    const wrap = (method: any) => {
      if (!method) return undefined;
      return isWorker ? Comlink.proxy(method) : method;
    };

    return {
      vaultId: s.vault.activeVaultId,
      interactionsEnabled: interactionSessions.enabled,
      vault: {
        activeVaultId: s.vault.activeVaultId,
        selectedEntityId: s.vault.selectedEntityId,
        entities: $state.snapshot(s.vault.entities),
        inboundConnections: $state.snapshot(s.vault.inboundConnections),
        defaultVisibility: s.vault.defaultVisibility,
        isGuest: s.vault.isGuest,
        createEntity: wrap(s.vault.createEntity?.bind(s.vault)),
        updateEntity: wrap(s.vault.updateEntity?.bind(s.vault)),
        addConnection: wrap(s.vault.addConnection?.bind(s.vault)),
        removeConnection: wrap(s.vault.removeConnection?.bind(s.vault)),
        saveImageToVault: wrap(s.vault.saveImageToVault?.bind(s.vault)),
        loadEntityContent: wrap(
          s.vault.loadEntityContent
            ? async (id: string) => {
                if (
                  s.vault.activeVaultId !== requestVaultId ||
                  s.vault.entities !== requestEntitiesRef
                ) {
                  return undefined;
                }
                await s.vault.loadEntityContent!(id);
                if (
                  s.vault.activeVaultId !== requestVaultId ||
                  s.vault.entities !== requestEntitiesRef
                ) {
                  return undefined;
                }
                const loaded = s.vault.entities?.[id];
                if (!loaded) return undefined;
                return {
                  content: loaded.content,
                  lore: loaded.lore,
                };
              }
            : undefined,
        ),
      },
      uiStore: this.createUiStoreSnapshot(),
      chatHistory: {
        messages: $state.snapshot(s.chatHistoryService.messages),
        getMessages: wrap(() => {
          s.chatHistoryService.flushStreamUpdates?.();
          return [...s.chatHistoryService.messages];
        }),
        addMessage: wrap(
          s.chatHistoryService.addMessage?.bind(s.chatHistoryService),
        ),
        updateMessage: wrap(
          s.chatHistoryService.updateMessage?.bind(s.chatHistoryService),
        ),
        setMessages: wrap(
          s.chatHistoryService.setMessages?.bind(s.chatHistoryService),
        ),
        clearMessages: wrap(
          s.chatHistoryService.clearMessages?.bind(s.chatHistoryService),
        ),
        removeMessage: wrap(
          s.chatHistoryService.removeMessage?.bind(s.chatHistoryService),
        ),
        addProposal: wrap(
          s.chatHistoryService.addProposal?.bind(s.chatHistoryService),
        ),
        flushStreamUpdates: wrap(
          s.chatHistoryService.flushStreamUpdates?.bind(s.chatHistoryService),
        ),
        cancelStreamUpdates: wrap(
          s.chatHistoryService.cancelStreamUpdates?.bind(s.chatHistoryService),
        ),
        setStreamingMessageId: wrap(
          s.chatHistoryService.setStreamingMessageId?.bind(
            s.chatHistoryService,
          ),
        ),
      },
      contextRetrieval: {
        retrieveContext: wrap(
          s.contextRetrieval.retrieveContext?.bind(s.contextRetrieval),
        ),
        getConsolidatedContext: wrap(
          s.contextRetrieval.getConsolidatedContext?.bind(s.contextRetrieval),
        ),
      },
      imageGeneration: {
        distillVisualSubject: wrap(
          s.imageGeneration.distillVisualSubject?.bind(s.imageGeneration),
        ),
        generateImage: wrap(
          s.imageGeneration.generateImage?.bind(s.imageGeneration),
        ),
      },
      textGeneration: {
        vaultToolDeclarations: VAULT_TOOL_DECLARATIONS,
        generateToolTurn: (request: any) => {
          if (!s.textGeneration.generateToolTurn) {
            throw new Error("Oracle vault tools are unavailable");
          }
          return s.textGeneration.generateToolTurn({
            ...request,
            messages: $state.snapshot(request.messages),
            tools: request.tools ? $state.snapshot(request.tools) : undefined,
          });
        },
        executeVaultTool: async (call: any, dependencies: any) =>
          executeVaultToolCall(call, {
            vault: {
              activeVaultId: s.vault.activeVaultId,
              selectedEntityId: s.vault.selectedEntityId,
              entities: $state.snapshot(s.vault.entities),
              allEntities: $state.snapshot(s.vault.allEntities),
              inboundConnections: $state.snapshot(s.vault.inboundConnections),
              defaultVisibility: s.vault.defaultVisibility,
              isGuest: s.vault.isGuest,
            },
            searchService: s.searchService,
            signal: dependencies?.signal,
            getEntity: (id) => s.vault.entities?.[id],
            loadEntityContent: async (id, signal) => {
              if (signal?.aborted) {
                const error = new Error("Vault tool execution aborted");
                error.name = "AbortError";
                throw error;
              }
              const vaultId = s.vault.activeVaultId;
              const entitiesRef = s.vault.entities;
              await s.vault.loadEntityContent?.(id);
              if (signal?.aborted) return undefined;
              if (
                s.vault.activeVaultId !== vaultId ||
                s.vault.entities !== entitiesRef
              ) {
                return undefined;
              }
              const entity = s.vault.entities?.[id];
              return entity
                ? { content: entity.content, lore: entity.lore }
                : undefined;
            },
          }),
        expandQuery: (apiKey: string, query: string, history: any[]) =>
          s.textGeneration.expandQuery(
            apiKey,
            query,
            $state.snapshot([...history]),
          ),
        generateResponse: (
          apiKey: string,
          query: string,
          history: any[],
          context: string,
          modelName: string,
          onUpdate: (partial: string) => void,
          demoMode?: boolean,
          categories?: string[],
          options?: {
            requestId?: string;
            vaultId?: string;
            existingEntities?: any[];
            loreEntries?: import("@codex/oracle-engine").LoreEntry[];
            conversationId?: string;
            interactionsEnabled?: boolean;
            guestMode?: boolean;
          },
        ) => {
          const callback = isWorker
            ? Comlink.proxy(onUpdate)
            : (onUpdate as any);

          return s.textGeneration.generateResponse(
            apiKey,
            query,
            $state.snapshot([...history]),
            context,
            modelName,
            callback,
            demoMode,
            categories ? $state.snapshot(categories) : undefined,
            {
              ...options,
              guestMode: s.sessionModeStore.isGuestMode,
              requestId: options?.requestId || undefined,
              vaultId: options?.vaultId || s.vault.activeVaultId || undefined,
              existingEntities: options?.existingEntities
                ? $state.snapshot(options.existingEntities)
                : $state.snapshot(Object.values(s.vault.entities || {})),
            },
          );
        },
        generateStructuredEntity: s.textGeneration.generateStructuredEntity
          ? (
              apiKey: string,
              query: string,
              context: string,
              modelName: string,
              onUpdate: (partial: string) => void,
              categories?: string[],
            ) => {
              const callback = isWorker
                ? Comlink.proxy(onUpdate)
                : (onUpdate as any);
              return s.textGeneration.generateStructuredEntity?.(
                apiKey,
                query,
                context,
                modelName,
                callback,
                categories ? $state.snapshot(categories) : undefined,
              );
            }
          : undefined,
        reviseEntityUpdate: s.textGeneration.reviseEntityUpdate
          ? wrap(
              (
                apiKey: string,
                modelName: string,
                entity: any,
                incoming: { chronicle: string; lore: string },
                relatedEntities?: any[],
                categories?: any[],
                options?: any,
              ) =>
                s.textGeneration.reviseEntityUpdate!(
                  apiKey,
                  modelName,
                  entity,
                  incoming,
                  relatedEntities,
                  categories,
                  withLoreTemplate(entity?.type, options),
                ),
            )
          : undefined,
        generatePlotAnalysis: (
          apiKey: string,
          modelName: string,
          subject: any,
          connectedEntities: any[],
          userQuery: string,
        ) =>
          s.textGeneration.generatePlotAnalysis(
            apiKey,
            modelName,
            $state.snapshot(subject),
            $state.snapshot(connectedEntities),
            userQuery,
          ),
      },
      searchService: {
        search: s.searchService.search
          ? wrap((query: string, options?: any) =>
              s.searchService.search(query, {
                includeDrafts: true,
                ...options,
              }),
            )
          : undefined,
      },
      diceParser: {
        parse: wrap(s.diceParser.parse?.bind(s.diceParser)),
      },
      diceEngine: {
        execute: wrap(s.diceEngine.execute?.bind(s.diceEngine)),
      },
      diceHistory: {
        addResult: wrap(s.diceHistory.addResult?.bind(s.diceHistory)),
      },
      // `/table` and `/deck`. Every member is wrapped because the executor may
      // be running in the Oracle worker (#2247, FR-039).
      randomSources: {
        findByName: wrap(randomSourceOracle.findByName),
        suggestNames: wrap(randomSourceOracle.suggestNames),
        roll: wrap(randomSourceOracle.roll),
        draw: wrap(randomSourceOracle.draw),
      },
      graph: {
        requestFit: wrap(s.graph.requestFit?.bind(s.graph)),
      },
      undoRedo: {
        pushUndoAction: wrap(s.undoRedo.pushUndoAction?.bind(s.undoRedo)),
      },
      tier: s.tier,
      effectiveApiKey: s.effectiveApiKey,
      modelName: s.modelName,
      imageProvider: s.settings?.imageProvider,
      customImageBaseUrl: s.settings?.customImageBaseUrl,
      customImageApiKey: s.settings?.customImageApiKey,
      customImageModel: s.settings?.customImageModel,
      isDemoMode: s.sessionModeStore.isDemoMode,
      isGuestMode: Boolean(s.sessionModeStore.isGuestMode),
      getAdventurePlayContext: wrap(async () => {
        if (this.adventureContext.selection.mode === "off") {
          return { mode: "off", blockedReason: "disabled" };
        }
        const isStillValid = () =>
          Boolean(requestVaultId) &&
          s.vault.activeVaultId === requestVaultId &&
          !this.isAdventureContextBlocked();
        if (!isStillValid()) return undefined;
        const resolved = await this.adventureContext.resolveContextWithKey(
          requestVaultId,
          false,
          { isStillValid },
        );
        return isStillValid() ? resolved : undefined;
      }),
      // Guests can't accept proposals, and guest vault entities are $state
      // proxies that fail structured cloning across the worker boundary.
      automationPolicy: s.sessionModeStore.isGuestMode
        ? { entityDiscovery: "off", connectionDiscovery: "off" }
        : $state.snapshot(s.discoveryPolicyStore.oracleAutomationPolicy),
      proposeConnectionsForEntity: wrap(
        async (
          entityId: string,
          options?: { apply?: boolean; analysisText?: string },
        ) => {
          const proposerStore = getConnectionProposer();
          if (options?.apply) {
            return proposerStore.analyzeAndApplyEntityById(
              entityId,
              options.analysisText,
            );
          }
          return proposerStore.analyzeEntityById(
            entityId,
            false,
            options?.analysisText,
          );
        },
      ),
      logActivity: wrap((event: any) =>
        s.sessionActivity.addEvent?.({
          type: event.type,
          title: event.title,
          entityType: event.entityType,
          entityId: event.entityId,
        }),
      ),
      onTurnDiagnostic: (() => {
        if (this.isGuestSession()) return undefined;
        const diagnosticVaultId = requestVaultId;
        const diagnosticGeneration = this.diagnosticSessionGeneration;
        return wrap((diagnostic: OracleTurnDiagnostic) => {
          this.recordTurnDiagnostic(
            diagnostic,
            diagnosticVaultId,
            diagnosticGeneration,
          );
        });
      })(),
      onToolStatus: wrap((searching: boolean) => {
        const chat = (s as { chat?: { isSearchingVault: boolean } }).chat;
        if (chat) chat.isSearchingVault = searching;
      }),
      abortSignal: (s as { chat?: { activeTurnSignal?: AbortSignal } }).chat
        ?.activeTurnSignal,
      draftingEngine: s.draftingEngine,
      eventBus: appEventBus,
      nodeMergeService: {
        proposeMerge: wrap(async (request: any) => {
          const { nodeMergeService: nms } =
            await import("../../services/node-merge.service.svelte");
          return nms.proposeMerge(request);
        }),
        executeMerge: wrap(async (finalContent: any, sourceIds: any) => {
          const { nodeMergeService: nms } =
            await import("../../services/node-merge.service.svelte");
          return nms.executeMerge(finalContent, sourceIds);
        }),
      },
      categories: $state.snapshot(s.categories.list),
    } as OracleExecutionContext;
  }
}
