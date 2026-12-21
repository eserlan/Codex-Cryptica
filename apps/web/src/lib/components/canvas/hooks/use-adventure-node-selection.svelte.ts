import type { AdventureNode as AdventureNodeGraph } from "generator-engine";
import type { CanvasLogic } from "./canvas-logic-type";
import { isSameValue } from "./adventure-canvas-persistence";

export function useAdventureNodeSelection(
  logic: CanvasLogic,
  options: {
    /** Runs after an existing node is edited, before the immediate save. */
    onNodeSaved?: () => void;
    /** Current Vault + canvas identity; a failed save undoes only in its own. */
    getScope?: () => string;
    /** Writes restored nodes back to the canvas record after an undo. */
    onRestored?: () => void;
  } = {},
) {
  let selectedId = $state<string | null>(null);
  /**
   * Unconfirmed drawer saves per scope and node: the newest save's number and
   * the last data known to be on disk. Only the newest failed save undoes,
   * and it goes back to that data, never to an older unsaved edit.
   */
  const pending = new Map<string, { edit: number; baseline: unknown }>();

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
      const scope = options.getScope?.() ?? "";
      const editKey = `${scope}\u0000${nodeId}`;
      const previous = logic.nodes.find((n) => n.id === nodeId)?.data;
      const open = pending.get(editKey);
      const edit = (open?.edit ?? 0) + 1;
      pending.set(editKey, { edit, baseline: open ? open.baseline : previous });
      const applied = { ...(previous as any), ...updatedNode.data };
      logic.nodes = logic.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: applied } : n,
      );
      if (options.onNodeSaved) {
        const onNodeSaved = options.onNodeSaved;
        onNodeSaved();
        selectedId = null;
        return logic.saveNow().then((saved) => {
          const undo = settle(editKey, edit, applied, saved);
          if (undo && (options.getScope?.() ?? "") === scope) {
            restore(
              nodeId,
              undo.data,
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

  /** Settles a save; returns the data to undo to, or null for no undo. */
  function settle(key: string, edit: number, applied: unknown, saved: boolean) {
    const current = pending.get(key);
    if (current?.edit !== edit) {
      // A newer save owns the node; confirmed data becomes its baseline.
      if (saved && current) current.baseline = applied;
      return null;
    }
    pending.delete(key);
    return saved ? null : { data: current.baseline };
  }

  /**
   * Undo a drawer edit whose save failed (#6061), unless the node was edited
   * again since, then write the restored node back to the canvas record.
   */
  function restore(
    nodeId: string,
    previous: unknown,
    applied: unknown,
    writeBack: () => void,
  ) {
    const live = logic.nodes.find((n) => n.id === nodeId);
    // Compare values, not identity: node data may come back as a state proxy.
    if (!live || previous === undefined || !isSameValue(live.data, applied)) {
      return;
    }
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: previous as Record<string, unknown> } : n,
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
