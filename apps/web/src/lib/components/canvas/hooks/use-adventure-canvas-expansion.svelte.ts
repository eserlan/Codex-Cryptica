import type { Canvas } from "@codex/canvas-engine";
import { expandAdventureHorizonTarget } from "generator-engine/adventure/adventure-horizon-expand";
import type {
  AdventureGraphValidationWarning,
  AdventureNode,
} from "generator-engine/adventure/adventure-graph-types";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureScenarioDocument,
} from "generator-engine/adventure/adventure-scenario-types";
import { onlineStatus } from "#lib/stores/online.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import { computeAdventureScopeKey } from "./adventure-canvas-context";
import {
  type GraphBaseline,
  captureGraphBaseline,
  findExpandableHorizonNode,
  rebaseExpandedFlowGraph,
  reconcileFlowGraphToScenarioResult,
  resolveCanvasScenarioDoc,
} from "./adventure-canvas-expansion-helpers";
import {
  type AdventureCanvasExpansionDeps,
  type ExpansionRollbackSnapshot,
  isSameVaultScope,
  persistCanvasAndSourceEntity,
} from "./adventure-canvas-persistence";

export type { AdventureCanvasExpansionDeps };

async function defaultExpandHorizon(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  options: { useAI?: boolean; partyChoices?: string; signal?: AbortSignal },
): Promise<AdventureExpandResult> {
  if (!options.useAI) {
    return expandAdventureHorizonTarget(doc, target, {
      useAI: false,
      partyChoices: options.partyChoices,
      signal: options.signal,
    });
  }
  const { generatorEngine } =
    await import("#lib/services/seo/generator-engine.js");
  return generatorEngine.expandAdventureHorizon(doc, target, options);
}

function isRemoteAiEnabled(): boolean {
  const navigatorOnline = typeof navigator === "undefined" || navigator.onLine;
  return (
    onlineStatus.current && navigatorOnline && !discoveryPolicyStore.aiDisabled
  );
}

export function useAdventureCanvasExpansion({
  vault,
  canvasRegistry,
  logic,
  getCanvas,
  expandHorizon = defaultExpandHorizon,
  clock = systemClock,
  onExpanded,
}: AdventureCanvasExpansionDeps & {
  onExpanded?: (canvasId: string) => Promise<void> | void;
}) {
  let isExpandingNodeId = $state<string | null>(null);
  let expansionError = $state<string | null>(null);
  let errorScopeKey = $state<string | null>(null);
  let warnings = $state<AdventureGraphValidationWarning[]>([]);
  let warningsScopeKey = $state<string | null>(null);
  let activeController: AbortController | null = null;
  let requestToken = 0;

  const currentScopeKey = () => computeAdventureScopeKey(vault, getCanvas);

  function setScopedError(
    message: string | null,
    scopeKey = currentScopeKey(),
  ) {
    expansionError = message;
    errorScopeKey = message === null ? null : scopeKey;
  }

  function setScopedWarnings(
    nextWarnings: AdventureGraphValidationWarning[],
    scopeKey = currentScopeKey(),
  ) {
    warnings = nextWarnings;
    warningsScopeKey = scopeKey;
  }

  function abort() {
    activeController?.abort();
    activeController = null;
    requestToken += 1;
    isExpandingNodeId = null;
    setScopedError(null);
    setScopedWarnings([]);
  }

  function clearExpansionError() {
    setScopedError(null);
  }

  function applyPersistenceFailure(
    capturedCanvasId: string | undefined,
    capturedVaultId: string | null | undefined,
    capturedScopeKey: string,
    persisted: {
      error?: string;
      restoredWarnings?: AdventureGraphValidationWarning[];
    },
  ): void {
    const isSameBoard =
      getCanvas()?.id === capturedCanvasId &&
      isSameVaultScope(vault, capturedVaultId) &&
      currentScopeKey() === capturedScopeKey;
    if (!isSameBoard) return;
    if (persisted.restoredWarnings) {
      setScopedWarnings(persisted.restoredWarnings, capturedScopeKey);
    }
    if (persisted.error) setScopedError(persisted.error, capturedScopeKey);
  }

  async function applyAndPersistExpansion(
    canvas: Canvas | undefined,
    capturedCanvasId: string | undefined,
    capturedVaultId: string | null | undefined,
    capturedScopeKey: string,
    result: AdventureExpandResult,
    baseline: GraphBaseline,
    isCurrentRequest: () => boolean,
  ): Promise<boolean> {
    if (!isCurrentRequest()) return false;
    const preApplyNodes = logic.nodes;
    const preApplyEdges = logic.edges;
    const preApplyWarnings =
      warningsScopeKey === capturedScopeKey ? warnings : [];
    const preApplyVaultCanvas = capturedCanvasId
      ? vault.canvases[capturedCanvasId]
      : undefined;
    const preApplyRegistryCanvas = capturedCanvasId
      ? canvasRegistry.canvases[capturedCanvasId]
      : undefined;

    const rebased = rebaseExpandedFlowGraph(logic, result, baseline);
    if (!rebased.ok) {
      setScopedError(
        "The target Horizon node was removed before expansion finished.",
        capturedScopeKey,
      );
      return false;
    }
    setScopedWarnings(rebased.warnings, capturedScopeKey);

    const snapshot: ExpansionRollbackSnapshot = {
      nodes: preApplyNodes,
      edges: preApplyEdges,
      warnings: preApplyWarnings,
      vaultCanvas: preApplyVaultCanvas,
      registryCanvas: preApplyRegistryCanvas,
      addedNodeIds: rebased.addedNodeIds,
      addedEdgeIds: rebased.addedEdgeIds,
      changedNodeIds: rebased.changedNodeIds,
      appliedNodesById: rebased.appliedNodesById,
    };
    const mergedResult = reconcileFlowGraphToScenarioResult(
      result,
      logic.nodes,
      logic.edges,
    );
    const liveCanvas = getCanvas() ?? canvas;
    const liveRevision = liveCanvas?.metadata?.graphRevision;
    const nextRevision =
      Math.max(
        baseline.revision,
        typeof liveRevision === "number" ? liveRevision : 0,
      ) + 1;

    const persisted = await persistCanvasAndSourceEntity(
      { vault, canvasRegistry, logic, getCanvas },
      liveCanvas,
      capturedVaultId,
      mergedResult,
      clock.now(),
      nextRevision,
      snapshot,
      isCurrentRequest,
    );
    if (persisted.ok) {
      if (capturedCanvasId && isCurrentRequest()) {
        try {
          await onExpanded?.(capturedCanvasId);
        } catch (error) {
          console.warn(
            "[AdventureExpansion] Post-expansion connection wiring failed:",
            error,
          );
        }
      }
      return true;
    }
    applyPersistenceFailure(
      capturedCanvasId,
      capturedVaultId,
      capturedScopeKey,
      persisted,
    );
    return false;
  }

  function prepareHorizonTarget(
    canvas: Canvas | undefined,
    node: AdventureNode,
    scopeKey: string,
  ): {
    scenarioDoc: AdventureScenarioDocument;
    targetScenarioNode: NonNullable<
      ReturnType<typeof findExpandableHorizonNode>
    >;
  } | null {
    try {
      const scenarioDoc = resolveCanvasScenarioDoc(
        canvas,
        logic.nodes,
        logic.edges,
      );
      const targetScenarioNode = findExpandableHorizonNode(scenarioDoc, node);
      if (targetScenarioNode) return { scenarioDoc, targetScenarioNode };
      setScopedError(
        `"${node.data.title}" is already detailed or could not be matched to an expandable Horizon sketch.`,
        scopeKey,
      );
      return null;
    } catch (error) {
      setScopedError(
        error instanceof Error
          ? error.message
          : "Horizon expansion failed to prepare scenario data.",
        scopeKey,
      );
      return null;
    }
  }

  function canStartExpansion(node: AdventureNode, useAI: boolean): boolean {
    if (vault.isGuest) {
      setScopedError("Guest sessions cannot expand Horizon nodes.");
      return false;
    }
    if (isExpandingNodeId) return false;
    if (useAI && !isRemoteAiEnabled()) {
      setScopedError(
        "AI expansion is unavailable while offline or when AI is disabled. Use Expand Locally instead.",
      );
      return false;
    }
    return Boolean(node.id);
  }

  async function expandNode(
    node: AdventureNode,
    partyChoices = "",
    useAI = true,
  ): Promise<boolean> {
    if (!canStartExpansion(node, useAI)) return false;

    const canvas = getCanvas();
    const capturedCanvasId = canvas?.id;
    const capturedVaultId = vault.activeVaultId;
    const capturedScopeKey = currentScopeKey();
    const prepared = prepareHorizonTarget(canvas, node, capturedScopeKey);
    if (!prepared) return false;

    isExpandingNodeId = node.id;
    setScopedError(null, capturedScopeKey);
    const baseline = captureGraphBaseline(canvas, logic, node.id);
    const token = ++requestToken;
    const controller = new AbortController();
    activeController = controller;
    const isCurrentRequest = () =>
      token === requestToken &&
      !controller.signal.aborted &&
      getCanvas()?.id === capturedCanvasId &&
      isSameVaultScope(vault, capturedVaultId) &&
      currentScopeKey() === capturedScopeKey;

    try {
      const result = await expandHorizon(
        prepared.scenarioDoc,
        { kind: "node", nodeId: prepared.targetScenarioNode.id },
        { useAI, partyChoices, signal: controller.signal },
      );
      if (!isCurrentRequest()) return false;
      return await applyAndPersistExpansion(
        canvas,
        capturedCanvasId,
        capturedVaultId,
        capturedScopeKey,
        result,
        baseline,
        isCurrentRequest,
      );
    } catch (error) {
      if (
        !(error instanceof DOMException && error.name === "AbortError") &&
        token === requestToken &&
        getCanvas()?.id === capturedCanvasId &&
        isSameVaultScope(vault, capturedVaultId) &&
        currentScopeKey() === capturedScopeKey
      ) {
        setScopedError(
          error instanceof Error
            ? error.message
            : "Horizon expansion failed. The node was not changed.",
          capturedScopeKey,
        );
      }
      return false;
    } finally {
      if (token === requestToken) {
        isExpandingNodeId = null;
        activeController = null;
      }
    }
  }

  return {
    expandNode,
    abort,
    clearExpansionError,
    get isExpandingNodeId() {
      return isExpandingNodeId;
    },
    get isExpanding() {
      return isExpandingNodeId !== null;
    },
    get expansionError() {
      return errorScopeKey === currentScopeKey() ? expansionError : null;
    },
    get warnings() {
      return warningsScopeKey === currentScopeKey() ? warnings : [];
    },
  };
}
