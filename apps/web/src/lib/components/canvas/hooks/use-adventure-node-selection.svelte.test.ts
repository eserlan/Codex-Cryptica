/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import { useAdventureNodeSelection } from "./use-adventure-node-selection.svelte";
import { AdventureSaveCoordinator } from "./adventure-save-coordinator";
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

  it("writes the undone node back through onRestored", async () => {
    const logic = makeStateLogic([Promise.resolve(false)]);
    const onNodeSaved = vi.fn();
    const onRestored = vi.fn(() => {
      // The canvas record is rebuilt from the already-restored nodes.
      expect(dataOf(logic).playState).toBeUndefined();
    });
    await useAdventureNodeSelection(logic, { onNodeSaved, onRestored }).save(
      edit("resolved"),
    );

    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(onNodeSaved).toHaveBeenCalledTimes(1);
  });

  it("does not undo into another canvas opened before the save failed", async () => {
    let fail!: (ok: boolean) => void;
    const logic = makeStateLogic([
      new Promise<boolean>((resolve) => (fail = resolve)),
    ]);
    let scope = "vault-a:gm:canvas-1";
    const onRestored = vi.fn();
    const result = useAdventureNodeSelection(logic, {
      onNodeSaved: vi.fn(),
      saves: new AdventureSaveCoordinator(() => scope),
      onRestored,
    }).save(edit("resolved"));

    // canvas-2 opens with a node that reuses the id and the same value.
    scope = "vault-a:gm:canvas-2";
    fail(false);

    await expect(result).resolves.toBe(false);
    expect(dataOf(logic).playState).toBe("resolved");
    expect(onRestored).not.toHaveBeenCalled();
  });

  it("undoes to the saved data when two pending drawer saves both fail", async () => {
    let failFirst!: (ok: boolean) => void;
    const logic = makeStateLogic([
      new Promise<boolean>((resolve) => (failFirst = resolve)),
      Promise.resolve(false),
    ]);
    const selection = useAdventureNodeSelection(logic, {
      onNodeSaved: vi.fn(),
    });
    const first = selection.save(edit("resolved"));
    const second = selection.save(edit("failed"));
    failFirst(false);
    await Promise.all([first, second]);

    // Neither edit reached disk, so neither stays on screen.
    expect(dataOf(logic).playState).toBeUndefined();
  });

  it("undoes to an older edit that a save confirmed", async () => {
    // Canvas saves are queued, so they settle oldest first.
    let first!: (ok: boolean) => void;
    let second!: (ok: boolean) => void;
    const logic = makeStateLogic([
      new Promise<boolean>((resolve) => (first = resolve)),
      new Promise<boolean>((resolve) => (second = resolve)),
    ]);
    const selection = useAdventureNodeSelection(logic, {
      onNodeSaved: vi.fn(),
    });
    const a = selection.save(edit("resolved"));
    const b = selection.save(edit("failed"));
    first(true);
    await a;
    second(false);
    await b;
    expect(dataOf(logic).playState).toBe("resolved");
  });
});
