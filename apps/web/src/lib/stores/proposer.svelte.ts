import { vault } from "./vault.svelte";
import { getOracleApiKey, setConnectionProposer } from "./oracle/hooks";
import { proposerBridge } from "../cloud-bridge/proposer-bridge";
import { debugStore } from "./debug.svelte";
import { vaultEventBus } from "./vault/events.svelte";
import { TIER_MODES, type VaultMinimal } from "schema";
import type { Proposal } from "@codex/proposer";
import { ProposerService } from "@codex/proposer";
import type { AISearchService } from "@codex/ai-engine/config";
import { getConsolidatedContext } from "@codex/ai-engine/text-generation-context";
import { isRetrievalEntityVisible } from "@codex/ai-engine/vault-tools";
import { searchService as defaultSearchService } from "@codex/search-orchestrator";
import { getDB, DB_NAME, DB_VERSION } from "../utils/idb";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import {
  proposerDraft,
  type ProposerDraftEntity,
} from "#lib/stores/ui/proposer-draft.svelte.js";
import { notificationStore } from "./ui/notification.svelte";
import { systemClock, type Clock } from "#lib/utils/runtime-deps.js";
import {
  analyzeEntityConnectionsWithTools,
  collectExcludedTargetIds,
  collectVisibleAvailableTargets,
  createProposerVaultToolDeps,
  filterPersistableProposals,
} from "./proposer-analysis";

class ProposerStore {
  private service: ProposerService | null = null;
  private activeAnalysisCounts = new Map<string, number>();
  private activeAnalysisControllers = new Map<string, AbortController>();
  private activeAnalysisTotal = 0;

  constructor(
    private clock: Clock = systemClock,
    private searchService: AISearchService = defaultSearchService,
  ) {
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_DELETED") {
        this.cancelAnalysis();
        void this.clearVault(event.vaultId);
      } else if (event.type === "CONNECTION_REMOVED") {
        void this.handleManualRemoval(
          event.vaultId,
          event.sourceId,
          event.targetId,
          event.connectionType,
        );
      } else if (event.type === "VAULT_SWITCHED") {
        this.cancelAnalysis();
        void this.loadGlobalProposals().catch((err) =>
          debugStore.error(
            "[ProposerStore] Failed to load global proposals on vault switch",
            { error: err },
          ),
        );
      }
    });
  }

  cancelAnalysis(entityId?: string): void {
    if (entityId) {
      const controller = this.activeAnalysisControllers.get(entityId);
      if (controller) {
        this.activeAnalysisControllers.delete(entityId);
        controller.abort();
      }
      return;
    }
    for (const controller of this.activeAnalysisControllers.values()) {
      controller.abort();
    }
    this.activeAnalysisControllers.clear();
  }

  async handleManualRemoval(
    vaultId: string,
    sourceId: string,
    targetId: string,
    type: string,
  ) {
    const forwardProposal: Proposal = {
      id: `${vaultId}:${sourceId}:${targetId}`,
      vaultId,
      sourceId,
      targetId,
      type,
      context: "",
      reason: "Manually removed by user",
      confidence: 1.0,
      status: "rejected",
      timestamp: this.clock.now(),
    };
    const reverseProposal: Proposal = {
      ...forwardProposal,
      id: `${vaultId}:${targetId}:${sourceId}`,
      sourceId: targetId,
      targetId: sourceId,
    };

    this.prependHistoryProposal(sourceId, forwardProposal);
    this.prependHistoryProposal(targetId, reverseProposal);

    const service = this.getService();
    await service.saveProposals([forwardProposal, reverseProposal]);
  }

  isAnalyzing = $state(false);
  isLoadingProposals = $state(false);
  analysisError = $state<string | null>(null);

  get draftEntity(): ProposerDraftEntity | null {
    return proposerDraft.draftEntity;
  }

  set draftEntity(value: ProposerDraftEntity | null) {
    proposerDraft.setDraftEntity(value);
  }

  promoteToRumor(content: string) {
    proposerDraft.promoteToRumor(content);
  }

  clearDraftEntity() {
    proposerDraft.clearDraftEntity();
  }
  analysisErrors = $state<Record<string, string | null>>({});
  proposals = $state<Record<string, Proposal[]>>({}); // keyed by entityId
  history = $state<Record<string, Proposal[]>>({}); // keyed by entityId

  allPendingProposals = $state<Proposal[]>([]);
  allAcceptedProposals = $state<Proposal[]>([]);
  allVerifiedProposals = $state<Proposal[]>([]);

  getActiveProposalsForEntity(entityId: string | null | undefined) {
    if (!entityId) return [];

    // Deduplicate from history/store load so old DB states don't cause duplicate keys
    // We pick the best proposal per target (highest confidence, then latest timestamp)
    const raw = this.proposals[entityId] || [];
    const bestByTarget = new Map<string, Proposal>();

    for (const p of raw) {
      // Reject ghost entities that no longer exist in the vault
      if (!vault.entities[p.targetId]) continue;

      const existing = bestByTarget.get(p.targetId);
      if (
        !existing ||
        p.confidence > existing.confidence ||
        (p.confidence === existing.confidence &&
          p.timestamp > existing.timestamp)
      ) {
        bestByTarget.set(p.targetId, p);
      }
    }

    return Array.from(bestByTarget.values()).sort(
      (a, b) => b.confidence - a.confidence,
    );
  }

  activeProposals = $derived.by(() => {
    return this.getActiveProposalsForEntity(vault.selectedEntityId);
  });

  getActiveHistoryForEntity(entityId: string | null | undefined) {
    if (!entityId) return [];

    const raw = this.history[entityId] || [];
    const bestByTarget = new Map<string, Proposal>();

    for (const p of raw) {
      if (!vault.entities[p.targetId]) continue;

      const existing = bestByTarget.get(p.targetId);
      if (!existing || p.timestamp > existing.timestamp) {
        bestByTarget.set(p.targetId, p);
      }
    }

    return Array.from(bestByTarget.values()).sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }

  activeHistory = $derived.by(() => {
    return this.getActiveHistoryForEntity(vault.selectedEntityId);
  });

  private getService(): ProposerService {
    if (!this.service) {
      this.service = new ProposerService(
        DB_NAME,
        DB_VERSION,
        getDB(),
        this.clock.now,
      );
    }
    return this.service;
  }

  async generateConnectionProposal(
    apiKey: string,
    modelName: string,
    sourceContent: string,
    targetContent: string,
    sourceTitle: string,
    targetTitle: string,
  ) {
    return this.getService().generateConnectionProposal(
      apiKey,
      modelName,
      sourceContent,
      targetContent,
      sourceTitle,
      targetTitle,
    );
  }

  async parseConnectionIntent(
    apiKey: string,
    modelName: string,
    prompt: string,
  ) {
    return this.getService().parseConnectionIntent(apiKey, modelName, prompt);
  }

  isEntityAnalyzing(entityId: string) {
    return (this.activeAnalysisCounts.get(entityId) ?? 0) > 0;
  }

  private setAnalysisError(entityId: string, error: string | null) {
    this.analysisErrors = { ...this.analysisErrors, [entityId]: error };
    if (!vault.selectedEntityId || vault.selectedEntityId === entityId) {
      this.analysisError = error;
    }
  }

  private beginAnalysis(entityId: string) {
    this.activeAnalysisCounts.set(
      entityId,
      (this.activeAnalysisCounts.get(entityId) ?? 0) + 1,
    );
    this.activeAnalysisTotal += 1;
    this.isAnalyzing = true;
    this.setAnalysisError(entityId, null);
  }

  private finishAnalysis(entityId: string) {
    const nextCount = (this.activeAnalysisCounts.get(entityId) ?? 1) - 1;
    if (nextCount > 0) {
      this.activeAnalysisCounts.set(entityId, nextCount);
    } else {
      this.activeAnalysisCounts.delete(entityId);
    }

    this.activeAnalysisTotal = Math.max(0, this.activeAnalysisTotal - 1);
    this.isAnalyzing = this.activeAnalysisTotal > 0;
  }

  private prependHistoryProposal(entityId: string, proposal: Proposal) {
    const existing = this.history[entityId] || [];
    if (existing.some((p) => p.id === proposal.id)) return;
    this.history[entityId] = [proposal, ...existing];
  }

  async loadProposals(entityId: string, requireSelection = true) {
    if (this.isLoadingProposals) return;

    const vaultId = vault.activeVaultId;
    if (!vaultId) return;

    this.isLoadingProposals = true;
    try {
      const service = this.getService();
      const p = await service.getProposals(vaultId, entityId);
      const h = await service.getHistory(vaultId, entityId);

      // Guard against stale updates if navigation happened
      if (requireSelection && vault.selectedEntityId !== entityId) return;

      this.proposals[entityId] = p;
      this.history[entityId] = h;
    } finally {
      this.isLoadingProposals = false;
    }
  }

  async loadGlobalProposals() {
    const vaultId = vault.activeVaultId;
    if (!vaultId) {
      this.allPendingProposals = [];
      this.allAcceptedProposals = [];
      this.allVerifiedProposals = [];
      return;
    }

    const service = this.getService();
    [
      this.allPendingProposals,
      this.allAcceptedProposals,
      this.allVerifiedProposals,
    ] = await Promise.all([
      service.getAllPendingProposals(vaultId),
      service.getAllAcceptedProposals(vaultId),
      service.getAllVerifiedProposals(vaultId),
    ]);
  }

  async verify(proposal: Proposal) {
    const service = this.getService();
    await service.verifyProposal(proposal.id);
    this.allAcceptedProposals = this.allAcceptedProposals.filter(
      (p) => p.id !== proposal.id,
    );
    const verifiedProposal = {
      ...proposal,
      status: "verified" as const,
      timestamp: this.clock.now(),
    };
    this.allVerifiedProposals = [
      verifiedProposal,
      ...this.allVerifiedProposals,
    ];

    // Update per-entity cache if it exists
    if (this.proposals[proposal.sourceId]) {
      this.proposals[proposal.sourceId] = this.proposals[
        proposal.sourceId
      ].filter((p) => p.id !== proposal.id);
    }

    debugStore.log("[ProposerStore] Verified AI connection", {
      proposalId: proposal.id,
    });

    await this.loadGlobalProposals();
  }

  async undo(proposal: Proposal) {
    // Remove connection from vault
    const removed = await vault.removeConnection(
      proposal.sourceId,
      proposal.targetId,
      proposal.type,
    );

    if (!removed) {
      debugStore.warn(
        "[ProposerStore] Failed to remove vault connection for undo",
        { proposal },
      );
    }

    const service = this.getService();
    await service.dismissProposal(proposal.id);

    // Update state
    this.allAcceptedProposals = this.allAcceptedProposals.filter(
      (p) => p.id !== proposal.id,
    );
    this.allVerifiedProposals = this.allVerifiedProposals.filter(
      (p) => p.id !== proposal.id,
    );

    if (this.proposals[proposal.sourceId]) {
      this.proposals[proposal.sourceId] = this.proposals[
        proposal.sourceId
      ].filter((p) => p.id !== proposal.id);
    }

    // Add to history with updated status
    const dismissedProposal = {
      ...proposal,
      status: "rejected" as const,
      timestamp: this.clock.now(),
    };
    if (!this.history[proposal.sourceId]) this.history[proposal.sourceId] = [];
    this.history[proposal.sourceId] = [
      dismissedProposal,
      ...this.history[proposal.sourceId],
    ];

    debugStore.log("[ProposerStore] Undid AI connection", {
      proposalId: proposal.id,
    });

    await this.loadGlobalProposals();
  }

  async analyzeCurrentEntity() {
    if (discoveryPolicyStore.aiDisabled) return;
    const entityId = vault.selectedEntityId;
    if (!entityId || this.isEntityAnalyzing(entityId)) return;
    await this.analyzeEntityById(entityId, true);
  }

  private createVaultSnapshot(): VaultMinimal {
    return {
      activeVaultId: vault.activeVaultId ?? undefined,
      selectedEntityId: vault.selectedEntityId,
      entities: $state.snapshot(vault.entities),
      allEntities: $state.snapshot(vault.allEntities),
      inboundConnections: $state.snapshot(vault.inboundConnections),
      defaultVisibility: vault.defaultVisibility,
      isGuest: Boolean(vault.isGuest),
    };
  }

  private isStaleAnalysis(
    entityId: string,
    vaultId: string,
    requireSelection: boolean,
    signal: AbortSignal,
  ): boolean {
    return (
      signal.aborted ||
      vault.activeVaultId !== vaultId ||
      (requireSelection && vault.selectedEntityId !== entityId)
    );
  }

  private async runConnectionAnalysis(params: {
    apiKey: string;
    modelName: string;
    vaultId: string;
    entityId: string;
    entity: any;
    vaultSnapshot: VaultMinimal;
    requestEntitiesRef: typeof vault.entities;
    initialHistory: Proposal[];
    analysisText?: string;
    signal: AbortSignal;
  }): Promise<Proposal[]> {
    const generateToolTurn = (
      proposerBridge as {
        generateToolTurn?: typeof proposerBridge.generateToolTurn;
      }
    ).generateToolTurn;

    if (typeof generateToolTurn === "function") {
      const toolDeps = createProposerVaultToolDeps({
        vaultSource: vault,
        vaultId: params.vaultId,
        vaultSnapshot: params.vaultSnapshot,
        entitiesRef: params.requestEntitiesRef,
        searchService: this.searchService,
      });
      return analyzeEntityConnectionsWithTools({
        apiKey: params.apiKey,
        modelName: params.modelName,
        vaultId: params.vaultId,
        entityId: params.entityId,
        entity: $state.snapshot(params.entity),
        vault: params.vaultSnapshot,
        history: params.initialHistory,
        analysisText: params.analysisText,
        ...toolDeps,
        generateToolTurn: (req) => generateToolTurn.call(proposerBridge, req),
        signal: params.signal,
        now: () => this.clock.now(),
      });
    }

    const excludeIds = collectExcludedTargetIds(
      params.entity,
      params.vaultSnapshot.inboundConnections,
      params.entityId,
      params.initialHistory,
    );
    const targets = collectVisibleAvailableTargets(
      params.vaultSnapshot,
      excludeIds,
    );
    const sourceText = params.analysisText?.trim()
      ? params.analysisText.trim()
      : getConsolidatedContext(params.entity, {
          isGuest: Boolean(params.vaultSnapshot.isGuest),
        });
    return proposerBridge.analyzeEntity(
      params.apiKey,
      params.modelName,
      params.vaultId,
      params.entityId,
      sourceText,
      targets,
    );
  }

  private async persistAnalyzedProposals(
    entityId: string,
    vaultSnapshot: VaultMinimal,
    rawNewProposals: Proposal[],
  ): Promise<void> {
    const liveEntity = vault.entities[entityId];
    if (!liveEntity || !isRetrievalEntityVisible(liveEntity, vaultSnapshot)) {
      return;
    }

    // Re-check exclusions against live vault state in case links changed mid-flight.
    const newProposals = filterPersistableProposals({
      liveEntity,
      inboundConnections: vault.inboundConnections,
      entityId,
      history: this.history[entityId] || [],
      proposals: rawNewProposals,
      liveEntities: vault.entities,
      vaultSnapshot,
    });

    const service = this.getService();
    if (newProposals.length > 0) {
      await service.saveProposals(newProposals);
      if (vault.activeVaultId !== vaultSnapshot.activeVaultId) {
        return;
      }
    }

    const existing = this.proposals[entityId] || [];
    const existingIds = new Set(existing.map((p) => p.id));
    const historyIds = new Set((this.history[entityId] || []).map((p) => p.id));
    const toAdd = newProposals.filter(
      (p) => !existingIds.has(p.id) && !historyIds.has(p.id),
    );
    this.proposals[entityId] = [...existing, ...toAdd];

    debugStore.log("[ProposerStore] Connection analysis completed", {
      entityId,
      title: liveEntity.title,
      rawProposalCount: newProposals.length,
      addedProposalCount: toAdd.length,
    });
  }

  private handleAnalysisError(
    entityId: string,
    err: any,
    isManual: boolean,
    signal: AbortSignal,
  ): void {
    if (err?.name === "AbortError" || signal.aborted) {
      debugStore.log("[ProposerStore] Connection analysis cancelled", {
        entityId,
      });
      return;
    }
    debugStore.error("[ProposerStore] Connection analysis failed", {
      entityId,
      error: err,
    });
    this.setAnalysisError(entityId, err.message || "Analysis failed");
    if (isManual) {
      notificationStore.notify(err.message || "Analysis failed", "error");
    }
  }

  private registerAnalysisController(
    entityId: string,
    externalSignal?: AbortSignal,
  ): { controller: AbortController; dispose: () => void } {
    const controller = new AbortController();
    this.activeAnalysisControllers.set(entityId, controller);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    return {
      controller,
      dispose: () => {
        externalSignal?.removeEventListener("abort", onExternalAbort);
        if (this.activeAnalysisControllers.get(entityId) === controller) {
          this.activeAnalysisControllers.delete(entityId);
        }
      },
    };
  }

  private async prepareVisibleAnalysisContext(
    entityId: string,
    vaultId: string,
    requireSelection: boolean,
    signal: AbortSignal,
  ) {
    if (!this.proposals[entityId]) {
      await this.loadProposals(entityId, requireSelection);
      if (this.isStaleAnalysis(entityId, vaultId, requireSelection, signal)) {
        return null;
      }
    }
    const entity = vault.entities[entityId];
    const requestEntitiesRef = vault.entities;
    const vaultSnapshot = this.createVaultSnapshot();
    if (!entity || !isRetrievalEntityVisible(entity, vaultSnapshot)) {
      return null;
    }
    return { entity, requestEntitiesRef, vaultSnapshot };
  }

  async analyzeEntityById(
    entityId: string,
    requireSelection = false,
    analysisText?: string,
    isManual = false,
    signal?: AbortSignal,
  ) {
    if (discoveryPolicyStore.aiDisabled || signal?.aborted) return;
    if (this.isEntityAnalyzing(entityId)) {
      debugStore.warn(
        `[ProposerStore] Skipping duplicate connection analysis for ${entityId}: already running`,
      );
      return;
    }

    const vaultId = vault.activeVaultId;
    if (!vaultId) return;

    const { controller, dispose } = this.registerAnalysisController(
      entityId,
      signal,
    );
    let shouldSyncGlobal = false;
    this.beginAnalysis(entityId);

    try {
      const context = await this.prepareVisibleAnalysisContext(
        entityId,
        vaultId,
        requireSelection,
        controller.signal,
      );
      if (!context) return;

      const rawNewProposals = await this.runConnectionAnalysis({
        apiKey: getOracleApiKey() || "",
        modelName: TIER_MODES["lite"],
        vaultId,
        entityId,
        ...context,
        initialHistory: $state.snapshot(this.history[entityId] || []),
        analysisText,
        signal: controller.signal,
      });

      if (
        this.isStaleAnalysis(
          entityId,
          vaultId,
          requireSelection,
          controller.signal,
        )
      ) {
        return;
      }

      await this.persistAnalyzedProposals(
        entityId,
        context.vaultSnapshot,
        rawNewProposals,
      );
      shouldSyncGlobal = true;
    } catch (err: any) {
      this.handleAnalysisError(entityId, err, isManual, controller.signal);
    } finally {
      dispose();
      this.finishAnalysis(entityId);
    }

    if (shouldSyncGlobal && vault.activeVaultId === vaultId) {
      await this.loadGlobalProposals();
    }
  }

  async analyzeAndApplyEntityById(entityId: string, analysisText?: string) {
    await this.analyzeEntityById(entityId, false, analysisText);

    // Strict Limit: Only auto-apply the top 3 most relevant connections
    // to prevent graph clutter.
    const proposals = [...(this.proposals[entityId] || [])]
      .sort((a, b) => {
        if (b.confidence !== a.confidence) return b.confidence - a.confidence;
        return b.timestamp - a.timestamp;
      })
      .slice(0, 3);

    let appliedCount = 0;
    let failedCount = 0;

    if (proposals.length === 0) {
      debugStore.log("[ProposerStore] No connections found to auto-apply.", {
        entityId,
      });
      return 0;
    }

    debugStore.log("[ProposerStore] Applying top-3 connection proposals", {
      entityId,
      proposalCount: proposals.length,
    });

    for (const proposal of proposals) {
      const applied = await this.apply(proposal);
      if (applied) {
        appliedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    debugStore.log("[ProposerStore] Finished applying connection proposals", {
      entityId,
      appliedCount,
      failedCount,
    });

    return appliedCount;
  }

  async apply(proposal: Proposal) {
    // Create actual connection in vault first; only proceed if successful
    const connectionCreated = await vault.addConnection(
      proposal.sourceId,
      proposal.targetId,
      proposal.type,
      proposal.label,
    );
    if (!connectionCreated) {
      debugStore.warn("[ProposerStore] Failed to create vault connection", {
        proposal,
      });
      return false;
    }

    const service = this.getService();
    await service.applyProposal(proposal.id);

    // Update local state - verify context is still valid or just update store state regardless
    // Updating store state regardless is safer for consistency.
    if (this.proposals[proposal.sourceId]) {
      this.proposals[proposal.sourceId] = this.proposals[
        proposal.sourceId
      ].filter((p) => p.id !== proposal.id);
    }
    debugStore.log("[ProposerStore] Applied connection proposal", {
      proposalId: proposal.id,
      sourceId: proposal.sourceId,
      targetId: proposal.targetId,
      type: proposal.type,
    });

    await this.loadGlobalProposals();
    return true;
  }

  async dismiss(proposal: Proposal) {
    const service = this.getService();
    await service.dismissProposal(proposal.id);
    if (this.proposals[proposal.sourceId]) {
      this.proposals[proposal.sourceId] = this.proposals[
        proposal.sourceId
      ].filter((p) => p.id !== proposal.id);
    }
    // Add to history with updated status
    const dismissedProposal = {
      ...proposal,
      status: "rejected" as const,
      timestamp: this.clock.now(),
    };
    if (!this.history[proposal.sourceId]) this.history[proposal.sourceId] = [];
    this.history[proposal.sourceId] = [
      dismissedProposal,
      ...this.history[proposal.sourceId],
    ];
    if (this.history[proposal.sourceId].length > 20) {
      this.history[proposal.sourceId].pop();
    }

    await this.loadGlobalProposals();
  }

  async reEvaluate(proposal: Proposal) {
    const service = this.getService();
    await service.reEvaluateProposal(proposal.id);
    // Move from history to proposals
    if (this.history[proposal.sourceId]) {
      this.history[proposal.sourceId] = this.history[proposal.sourceId].filter(
        (p) => p.id !== proposal.id,
      );
    }
    if (!this.proposals[proposal.sourceId])
      this.proposals[proposal.sourceId] = [];
    this.proposals[proposal.sourceId] = [
      ...this.proposals[proposal.sourceId],
      proposal,
    ];

    await this.loadGlobalProposals();
  }

  async clearVault(vaultId: string) {
    const service = this.getService();
    await service.clearVault(vaultId);
    // Clear in-memory caches if this was the active vault
    if (vault.activeVaultId === vaultId) {
      this.proposals = {};
      this.history = {};
      this.allPendingProposals = [];
      this.allAcceptedProposals = [];
      this.allVerifiedProposals = [];
    }
  }

  /** @internal - For testing only */
  reset() {
    this.cancelAnalysis();
    this.activeAnalysisCounts.clear();
    this.activeAnalysisTotal = 0;
    this.proposals = {};
    this.history = {};
    this.allPendingProposals = [];
    this.allAcceptedProposals = [];
    this.allVerifiedProposals = [];
    this.isAnalyzing = false;
    this.isLoadingProposals = false;
    this.analysisError = null;
    this.analysisErrors = {};
    proposerDraft.clearDraftEntity();
  }
}

export const proposerStore = new ProposerStore();
setConnectionProposer(proposerStore);
