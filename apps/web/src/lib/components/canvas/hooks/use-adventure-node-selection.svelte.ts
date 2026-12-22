import type { AdventureNode as AdventureNodeGraph } from "generator-engine";
import type { CanvasLogic } from "./canvas-logic-type";
import {
  AdventureSaveCoordinator,
  undoFields,
  type NodeData,
} from "./adventure-save-coordinator";

export function useAdventureNodeSelection(
  logic: CanvasLogic,
  options: {
    /** Runs after an existing node is edited, before the immediate save. */
    onNodeSaved?: () => void;
    /** Shared with play state so one save owns each node's undo (#6180). */
    saves?: AdventureSaveCoordinator;
    /** Writes restored nodes back to the canvas record after an undo. */
    onRestored?: () => void;
  } = {},
) {
  let selectedId = $state<string | null>(null);
  const saves = options.saves ?? new AdventureSaveCoordinator(() => "");

  const selectedNode = $derived.by(() => {
    if (!selectedId) return null;
    const found = logic.nodes.find((candidate) => candidate.id === selectedId);
    if (!found) return null;
    return {
      id: found.id,
      type: found.type as any,
      position: found.position,
      data: (found.data as any) || {},
    } as AdventureNodeGraph;
  });

  const activeNode = $derived(
    (logic.draftAdventureNode as unknown as AdventureNodeGraph | null) ||
      selectedNode,
  );

  function select(nodeId: string) {
    selectedId = nodeId;
  }

  function close() {
    selectedId = null;
    logic.handleCancelDraftAdventureNode();
  }

  /** Resolves false when an existing node's edit failed to save and was undone. */
  function save(updatedNode: AdventureNodeGraph): Promise<boolean> | void {
    if (logic.draftAdventureNode) {
      const flowNode = {
        ...logic.draftAdventureNode,
        data: {
          ...logic.draftAdventureNode.data,
          ...updatedNode.data,
        },
      };
      logic.handleSaveAdventureNode(flowNode);
    } else {
      const nodeId = updatedNode.id;
      const previous = {
        ...(logic.nodes.find((n) => n.id === nodeId)?.data ?? {}),
      } as NodeData;
      const applied = { ...previous, ...updatedNode.data } as NodeData;
      const ticket = saves.begin(nodeId, previous, applied);
      logic.nodes = logic.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: applied } : n,
      );
      if (options.onNodeSaved) {
        const onNodeSaved = options.onNodeSaved;
        onNodeSaved();
        selectedId = null;
        return logic.saveNow().then((saved) => {
          const baseline = saves.settle(ticket, saved);
          if (baseline) {
            restore(
              nodeId,
              baseline,
              applied,
              options.onRestored ?? onNodeSaved,
            );
          }
          return saved;
        });
      }
      logic.flushSave();
    }
    selectedId = null;
  }

  /**
   * Undo a drawer edit whose save failed, field by field, keeping anything
   * newer, then write the restored node back to the canvas record.
   */
  function restore(
    nodeId: string,
    baseline: NodeData,
    applied: NodeData,
    writeBack: () => void,
  ) {
    const live = logic.nodes.find((n) => n.id === nodeId);
    if (!live) return;
    const undone = undoFields({ ...(live.data ?? {}) }, baseline, applied);
    if (!undone) return;
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: undone } : n,
    );
    writeBack();
  }

  return {
    select,
    close,
    save,
    get activeNode() {
      return activeNode;
    },
  };
}
