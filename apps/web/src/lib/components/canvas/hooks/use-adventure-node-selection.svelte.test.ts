/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import { useAdventureNodeSelection } from "./use-adventure-node-selection.svelte";
import type { CanvasLogic } from "./canvas-logic-type";

/** Logic whose nodes live in real `$state`, so node data comes back proxied. */
function makeStateLogic(saves: Array<Promise<boolean>>) {
  const state = $state({
    nodes: [
      {
        id: "loc",
        type: "location",
        position: { x: 0, y: 0 },
        data: { title: "Mill", type: "location" },
      } as Node,
    ],
  });
  const logic = {
    get nodes() {
      return state.nodes;
    },
    set nodes(next: Node[]) {
      state.nodes = next;
    },
    draftAdventureNode: null,
    flushSave: vi.fn(),
    saveNow: vi.fn(() => saves.shift()!),
    handleSaveAdventureNode: vi.fn(),
    handleCancelDraftAdventureNode: vi.fn(),
  };
  return logic as unknown as CanvasLogic;
}

const edit = (playState: string): AdventureNode => ({
  id: "loc",
  type: "location",
  position: { x: 0, y: 0 },
  data: { title: "Mill", type: "location", playState } as never,
});

const dataOf = (logic: CanvasLogic) =>
  logic.nodes[0]!.data as Record<string, unknown>;

describe("useAdventureNodeSelection with $state nodes (#6061)", () => {
  it("undoes a failed drawer save through the state proxy and re-syncs", async () => {
    const logic = makeStateLogic([Promise.resolve(false)]);
    const onNodeSaved = vi.fn();
    const result = useAdventureNodeSelection(logic, { onNodeSaved }).save(
      edit("resolved"),
    );

    await expect(result).resolves.toBe(false);
    expect(dataOf(logic).playState).toBeUndefined();
    expect(onNodeSaved).toHaveBeenCalledTimes(2);
  });

  it("leaves a newer drawer edit alone when the older save fails", async () => {
    let failFirst!: (ok: boolean) => void;
    const logic = makeStateLogic([
      new Promise<boolean>((resolve) => (failFirst = resolve)),
      Promise.resolve(true),
    ]);
    const selection = useAdventureNodeSelection(logic, {
      onNodeSaved: vi.fn(),
    });
    const first = selection.save(edit("resolved"));
    await selection.save(edit("failed"));
    failFirst(false);

    await expect(first).resolves.toBe(false);
    expect(dataOf(logic).playState).toBe("failed");
  });
});
