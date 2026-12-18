/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import { useAdventureNodeSelection } from "./use-adventure-node-selection.svelte";
import type { CanvasLogic } from "./canvas-logic-type";

function makeLogic() {
  const calls: string[] = [];
  const logic = {
    nodes: [
      {
        id: "loc",
        type: "location",
        position: { x: 0, y: 0 },
        data: { title: "Mill", type: "location" },
      } as Node,
    ],
    draftAdventureNode: null,
    flushSave: vi.fn(() => calls.push("flush")),
    saveNow: vi.fn(() => calls.push("saveNow")),
    handleSaveAdventureNode: vi.fn(),
    handleCancelDraftAdventureNode: vi.fn(),
  };
  return { logic: logic as unknown as CanvasLogic, raw: logic, calls };
}

const edited: AdventureNode = {
  id: "loc",
  type: "location",
  position: { x: 0, y: 0 },
  data: {
    title: "Mill",
    type: "location",
    playState: "resolved",
    outcomeNote: "Saved the miller",
  },
};

describe("useAdventureNodeSelection", () => {
  it("syncs the scenario and saves immediately after editing an existing node", () => {
    const { logic, raw, calls } = makeLogic();
    const onNodeSaved = vi.fn(() => {
      calls.push("sync");
      // The sync sees the edited node.
      expect((raw.nodes[0].data as any).playState).toBe("resolved");
    });
    const selection = useAdventureNodeSelection(logic, { onNodeSaved });
    selection.save(edited);

    expect(calls).toEqual(["sync", "saveNow"]);
    expect((raw.nodes[0].data as any).outcomeNote).toBe("Saved the miller");
  });

  it("keeps the debounced flush when no sync hook is given and skips the sync for drafts", () => {
    const { logic, raw } = makeLogic();
    useAdventureNodeSelection(logic).save(edited);
    expect(raw.flushSave).toHaveBeenCalledTimes(1);
    expect(raw.saveNow).not.toHaveBeenCalled();

    const draft = makeLogic();
    (draft.raw as any).draftAdventureNode = { ...edited, data: {} };
    const onNodeSaved = vi.fn();
    useAdventureNodeSelection(draft.logic, { onNodeSaved }).save(edited);
    expect(draft.raw.handleSaveAdventureNode).toHaveBeenCalledTimes(1);
    expect(onNodeSaved).not.toHaveBeenCalled();
  });
});
