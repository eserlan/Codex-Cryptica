/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import {
  AdventureSaveCoordinator,
  undoFields,
} from "./adventure-save-coordinator";
import { useAdventureNodeSelection } from "./use-adventure-node-selection.svelte";
import { useAdventurePlayState } from "./use-adventure-play-state.svelte";
import type { CanvasLogic } from "./canvas-logic-type";

describe("AdventureSaveCoordinator (#6180)", () => {
  it("undoes only the newest failed save, back to the confirmed data", () => {
    const saves = new AdventureSaveCoordinator(() => "v:c1");
    const first = saves.begin("n", { s: 0 }, { s: 1 });
    const second = saves.begin("n", { s: 1 }, { s: 2 });
    expect(saves.settle(first, false)).toBeNull();
    expect(saves.settle(second, false)).toEqual({ s: 0 });
  });

  it("moves the baseline forward when an older save succeeds", () => {
    const saves = new AdventureSaveCoordinator(() => "v:c1");
    const first = saves.begin("n", { s: 0 }, { s: 1 });
    const second = saves.begin("n", { s: 1 }, { s: 2 });
    expect(saves.settle(first, true)).toBeNull();
    expect(saves.settle(second, false)).toEqual({ s: 1 });
  });

  it("ignores results after invalidate or a scope change", () => {
    let scope = "v:c1";
    const saves = new AdventureSaveCoordinator(() => scope);
    const stale = saves.begin("n", { s: 0 }, { s: 1 });
    saves.invalidate();
    expect(saves.settle(stale, false)).toBeNull();

    const moved = saves.begin("n", { s: 0 }, { s: 1 });
    scope = "v:c2";
    expect(saves.settle(moved, false)).toBeNull();
  });

  it("undoFields keeps fields that changed since and drops added ones", () => {
    const baseline = { title: "Mill" };
    const applied = { title: "Mill", playState: "resolved", note: "x" };
    const live = { title: "Mill", playState: "resolved", note: "newer" };
    expect(undoFields(live, baseline, applied)).toEqual({
      title: "Mill",
      note: "newer",
    });
    expect(undoFields(baseline, baseline, applied)).toBeNull();
  });
});

/** Drawer and play state on one canvas, sharing one coordinator. */
function makeWorkspace(saveResults: Array<Promise<boolean>>) {
  const nodes: Node[] = [
    {
      id: "loc",
      type: "location",
      position: { x: 0, y: 0 },
      data: { title: "Mill", type: "location" },
    },
  ];
  const canvas: Canvas = {
    id: "c1",
    name: "Adventure",
    slug: "c1",
    nodes: nodes.map((n) => ({ ...n })) as Canvas["nodes"],
    edges: [],
    metadata: { kind: "adventure" },
  };
  const results = [...saveResults];
  const save = () => results.shift()!;
  const vault = {
    isGuest: false,
    activeVaultId: "v",
    canvases: { c1: canvas } as Record<string, Canvas>,
    saveCanvas: vi.fn(save),
  };
  const canvasRegistry = { canvases: vault.canvases };
  const logic = {
    nodes,
    edges: [],
    draftAdventureNode: null,
    flushSave: vi.fn(),
    saveNow: vi.fn(save),
    handleSaveAdventureNode: vi.fn(),
    handleCancelDraftAdventureNode: vi.fn(),
  };
  const saves = new AdventureSaveCoordinator(() => "v:gm:c1");
  const playState = useAdventurePlayState({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => canvas,
    saves,
    notify: vi.fn(),
  });
  const drawer = useAdventureNodeSelection(logic as unknown as CanvasLogic, {
    onNodeSaved: () => playState.syncScenarioFromNodes(),
    onRestored: () => playState.restoreCanvasFromNodes(),
    saves,
  });
  const data = () => logic.nodes[0]!.data as Record<string, unknown>;
  return { saves, playState, drawer, data, vault };
}

const drawerEdit: AdventureNode = {
  id: "loc",
  type: "location",
  position: { x: 0, y: 0 },
  data: { title: "Mill", type: "location", outcomeNote: "Burnt" } as never,
};

function deferred() {
  let settle!: (ok: boolean) => void;
  const promise = new Promise<boolean>((resolve) => (settle = resolve));
  return { promise, settle };
}

describe("drawer and play state share one undo owner (#6180)", () => {
  it("undoes the drawer edit too when the newer play-state save fails", async () => {
    const drawerSave = deferred();
    const ws = makeWorkspace([drawerSave.promise, Promise.resolve(false)]);
    const pendingDrawer = ws.drawer.save(drawerEdit);
    const play = ws.playState.setNodePlayState("loc", "resolved");
    drawerSave.settle(false);
    await Promise.all([pendingDrawer, play]);

    // Neither save reached disk, so neither edit stays in memory.
    expect(ws.data().outcomeNote).toBeUndefined();
    expect(ws.data().playState).toBeUndefined();
    const stored = ws.vault.canvases.c1!.nodes[0] as { data?: object };
    expect(stored.data).not.toHaveProperty("outcomeNote");
  });

  it("keeps the drawer edit when the newer play-state save carried it to disk", async () => {
    const drawerSave = deferred();
    const ws = makeWorkspace([drawerSave.promise, Promise.resolve(true)]);
    const pendingDrawer = ws.drawer.save(drawerEdit);
    const play = ws.playState.setNodePlayState("loc", "resolved");
    drawerSave.settle(false);
    await Promise.all([pendingDrawer, play]);

    expect(ws.data().outcomeNote).toBe("Burnt");
    expect(ws.data().playState).toBe("resolved");
  });

  it("does nothing when a save fails after the workspace was torn down", async () => {
    const drawerSave = deferred();
    const ws = makeWorkspace([drawerSave.promise]);
    const pendingDrawer = ws.drawer.save(drawerEdit);
    const storedBefore = ws.vault.canvases.c1;
    ws.saves.invalidate();
    drawerSave.settle(false);

    await expect(pendingDrawer).resolves.toBe(false);
    expect(ws.data().outcomeNote).toBe("Burnt");
    expect(ws.vault.canvases.c1).toBe(storedBefore);
  });
});
