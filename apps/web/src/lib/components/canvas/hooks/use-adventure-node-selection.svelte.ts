import type { AdventureNode as AdventureNodeGraph } from "generator-engine";
import type { CanvasLogic } from "./canvas-logic-type";

export function useAdventureNodeSelection(
  logic: CanvasLogic,
  options: {
    /** Runs after an existing node is edited, before the immediate save. */
    onNodeSaved?: () => void;
  } = {},
) {
  let selectedId = $state<string | null>(null);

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
      const previous = logic.nodes.find((n) => n.id === nodeId)?.data;
      const applied = { ...(previous as any), ...updatedNode.data };
      logic.nodes = logic.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: applied } : n,
      );
      if (options.onNodeSaved) {
        const onNodeSaved = options.onNodeSaved;
        onNodeSaved();
        selectedId = null;
        return logic.saveNow().then((saved) => {
          if (!saved) restore(nodeId, previous, applied, onNodeSaved);
          return saved;
        });
      }
      logic.flushSave();
    }
    selectedId = null;
  }

  /**
   * Undo a drawer edit whose save failed (#6061), unless the node was edited
   * again since, then re-sync the scenario metadata from the restored node.
   */
  function restore(
    nodeId: string,
    previous: unknown,
    applied: unknown,
    resync: () => void,
  ) {
    const live = logic.nodes.find((n) => n.id === nodeId);
    if (!live || live.data !== applied || previous === undefined) return;
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: previous as Record<string, unknown> } : n,
    );
    resync();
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
