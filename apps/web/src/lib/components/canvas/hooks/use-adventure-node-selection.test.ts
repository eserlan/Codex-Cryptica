/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import { useAdventureNodeSelection } from "./use-adventure-node-selection.svelte";
import type { CanvasLogic } from "./canvas-logic-type";

function makeLogic(saved = true) {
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
    saveNow: vi.fn(async () => {
      calls.push("saveNow");
      return saved;
    }),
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
  it("syncs the scenario and saves immediately after editing an existing node", async () => {
    const { logic, raw, calls } = makeLogic();
    const onNodeSaved = vi.fn(() => {
      calls.push("sync");
      // The sync sees the edited node.
      expect((raw.nodes[0].data as any).playState).toBe("resolved");
    });
    const selection = useAdventureNodeSelection(logic, { onNodeSaved });
    await expect(selection.save(edited)).resolves.toBe(true);

    expect(calls).toEqual(["sync", "saveNow"]);
    expect((raw.nodes[0].data as any).outcomeNote).toBe("Saved the miller");
  });

  it("undoes the edit and re-syncs the scenario when the save fails (#6061)", async () => {
    const { logic, raw } = makeLogic(false);
    const original = raw.nodes[0].data;
    const synced: unknown[] = [];
    const onNodeSaved = vi.fn(() =>
      synced.push((raw.nodes[0].data as any).playState),
    );
    const result = useAdventureNodeSelection(logic, { onNodeSaved }).save(
      edited,
    );

    await expect(result).resolves.toBe(false);
    expect(raw.nodes[0].data).toBe(original);
    // Synced once with the edit, then again from the restored node.
    expect(synced).toEqual(["resolved", undefined]);
  });

  it("keeps a newer edit when an older drawer save fails", async () => {
    const { logic, raw } = makeLogic(false);
    const onNodeSaved = vi.fn();
    const result = useAdventureNodeSelection(logic, { onNodeSaved }).save(
      edited,
    );
    raw.nodes = raw.nodes.map((n) => ({
      ...n,
      data: { ...n.data, title: "Mill (burnt)" },
    }));

    await expect(result).resolves.toBe(false);
    expect((raw.nodes[0].data as any).title).toBe("Mill (burnt)");
    expect(onNodeSaved).toHaveBeenCalledTimes(1);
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
