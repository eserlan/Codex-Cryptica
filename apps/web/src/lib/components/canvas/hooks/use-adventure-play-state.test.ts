/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import type { Node } from "@xyflow/svelte";
import { useAdventurePlayState } from "./use-adventure-play-state.svelte";

function makeFixture(
  options: {
    isGuest?: boolean;
    save?: () => Promise<boolean | void>;
    withScenario?: boolean;
  } = {},
) {
  const nodes: Node[] = [
    {
      id: "node-loc-1",
      type: "location",
      position: { x: 0, y: 0 },
      data: { title: "Old Mill", type: "location", act: 1 },
    },
    {
      id: "node-npc-1",
      type: "npc",
      position: { x: 10, y: 10 },
      data: { title: "Mara", type: "npc", act: 1, playState: "active" },
    },
  ];
  const canvas: Canvas = {
    id: "canvas-1",
    name: "Adventure",
    slug: "canvas-1",
    nodes: nodes.map((n) => ({ ...n })) as Canvas["nodes"],
    edges: [],
    metadata: {
      kind: "adventure",
      ...(options.withScenario
        ? {
            adventureScenario: {
              graph: {
                nodes: [
                  { id: "loc-1", kind: "location", title: "Old Mill" },
                  { id: "npc-1", kind: "npc", title: "Mara" },
                ],
                edges: [],
              },
            },
          }
        : {}),
    },
  };
  const saveCanvas = vi.fn(options.save ?? (async () => true));
  const vault = {
    isGuest: options.isGuest ?? false,
    activeVaultId: "vault-a" as string | null,
    canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
    saveCanvas,
  };
  const canvasRegistry = {
    canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
  };
  const logic = { nodes, edges: [] };
  const notify = vi.fn();
  let current: Canvas = canvas;
  const hook = useAdventurePlayState({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => current,
    notify,
  });
  const setCanvas = (next: Canvas) => {
    current = next;
  };
  return {
    hook,
    vault,
    canvasRegistry,
    logic,
    notify,
    saveCanvas,
    canvas,
    setCanvas,
  };
}

const dataOf = (logic: { nodes: Node[] }, id: string) =>
  logic.nodes.find((n) => n.id === id)!.data as Record<string, unknown>;

describe("useAdventurePlayState", () => {
  it("cycles play state, persists via saveCanvas with the captured Vault id", async () => {
    const { hook, logic, vault, saveCanvas } = makeFixture();

    await expect(hook.cycleNodePlayState("node-loc-1")).resolves.toBe(true);
    expect(dataOf(logic, "node-loc-1").playState).toBe("active");

    await hook.cycleNodePlayState("node-npc-1");
    expect(dataOf(logic, "node-npc-1").playState).toBe("resolved");

    expect(saveCanvas).toHaveBeenCalledWith("canvas-1", {
      explicitVaultId: "vault-a",
    });
    const saved = vault.canvases["canvas-1"].nodes.find(
      (n) => n.id === "node-npc-1",
    ) as any;
    expect(saved.data.playState).toBe("resolved");
  });

  it("normalises invalid states and clamps outcome notes to one line of 180 chars", async () => {
    const { hook, logic } = makeFixture();
    await hook.setNodePlayState("node-loc-1", "exploded");
    expect(dataOf(logic, "node-loc-1").playState).toBe("undiscovered");

    await hook.setNodeOutcomeNote(
      "node-loc-1",
      `Burnt\ndown ${"x".repeat(300)}`,
    );
    const note = dataOf(logic, "node-loc-1").outcomeNote as string;
    expect(note.startsWith("Burnt down")).toBe(true);
    expect(note).not.toContain("\n");
    expect(note.length).toBeLessThanOrEqual(180);

    await hook.setNodeOutcomeNote("node-loc-1", "   ");
    expect(Object.hasOwn(dataOf(logic, "node-loc-1"), "outcomeNote")).toBe(
      false,
    );
  });

  it("syncs play state and notes into metadata.adventureScenario", async () => {
    const { hook, vault, canvasRegistry } = makeFixture({ withScenario: true });
    await hook.setNodePlayState("node-loc-1", "burned");
    await hook.setNodeOutcomeNote("node-loc-1", "Torched by the party");

    const doc = vault.canvases["canvas-1"].metadata!.adventureScenario as any;
    const loc = doc.graph.nodes.find((n: any) => n.id === "loc-1");
    expect(loc.playState).toBe("burned");
    expect(loc.outcomeNote).toBe("Torched by the party");
    expect(canvasRegistry.canvases["canvas-1"]).toBe(
      vault.canvases["canvas-1"],
    );
  });

  it("reverts the optimistic update and notifies when the save rejects", async () => {
    const { hook, logic, vault, notify } = makeFixture({
      withScenario: true,
      save: async () => {
        throw new Error("disk full");
      },
    });

    await expect(hook.setNodePlayState("node-npc-1", "burned")).resolves.toBe(
      false,
    );
    expect(dataOf(logic, "node-npc-1").playState).toBe("active");
    const doc = vault.canvases["canvas-1"].metadata!.adventureScenario as any;
    expect(doc.graph.nodes.find((n: any) => n.id === "npc-1").playState).toBe(
      "active",
    );
    expect(notify).toHaveBeenCalledWith(expect.any(String), "error");
  });

  it("reverts when saveCanvas resolves false and removes a newly added note", async () => {
    const { hook, logic, notify } = makeFixture({ save: async () => false });
    await hook.setNodeOutcomeNote("node-loc-1", "Found the ledger");
    expect(Object.hasOwn(dataOf(logic, "node-loc-1"), "outcomeNote")).toBe(
      false,
    );
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("refuses guest mutations without saving", async () => {
    const { hook, logic, saveCanvas } = makeFixture({ isGuest: true });
    await expect(hook.cycleNodePlayState("node-loc-1")).resolves.toBe(false);
    await expect(
      hook.setNodeOutcomeNote("node-loc-1", "spoiler"),
    ).resolves.toBe(false);
    expect(hook.syncScenarioFromNodes()).toBe(false);
    expect(dataOf(logic, "node-loc-1").playState).toBeUndefined();
    expect(saveCanvas).not.toHaveBeenCalled();
  });

  it("does not touch the new Vault when the Vault switches mid-save and the save fails", async () => {
    let rejectSave: (e: Error) => void = () => {};
    const fixture = makeFixture({
      save: () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    });
    const { hook, vault, logic, notify } = fixture;

    const pending = hook.setNodePlayState("node-loc-1", "resolved");
    // Switch Vault: the new Vault's state must not be reverted or rewritten.
    vault.activeVaultId = "vault-b";
    const otherCanvas = { id: "canvas-1", nodes: [], edges: [] } as Canvas;
    vault.canvases["canvas-1"] = otherCanvas;
    logic.nodes = [];
    rejectSave(new Error("boom"));

    await expect(pending).resolves.toBe(false);
    expect(vault.canvases["canvas-1"]).toBe(otherCanvas);
    expect(logic.nodes).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps a newer concurrent edit when an older save fails", async () => {
    let call = 0;
    const { hook, logic } = makeFixture({
      save: async () => (++call === 1 ? false : true),
    });
    const first = hook.setNodePlayState("node-loc-1", "active");
    const second = hook.setNodePlayState("node-loc-1", "resolved");
    await Promise.all([first, second]);
    expect(dataOf(logic, "node-loc-1").playState).toBe("resolved");
  });

  it("keeps a newer edit that set the same value when an older save fails (#6061)", async () => {
    // Saves settle in order; the older one fails after the newer one started.
    const results = [false, true, true];
    const { hook, logic, notify } = makeFixture({
      save: async () => results.shift()!,
    });
    const first = hook.setNodePlayState("node-loc-1", "active");
    const second = hook.setNodePlayState("node-loc-1", "resolved");
    const third = hook.setNodePlayState("node-loc-1", "active");
    await expect(first).resolves.toBe(false);
    await Promise.all([second, third]);
    expect(dataOf(logic, "node-loc-1").playState).toBe("active");
    expect(notify).not.toHaveBeenCalled();
  });

  it("rolls back to the last saved value when every pending save fails (#6061)", async () => {
    const { hook, logic, notify } = makeFixture({ save: async () => false });
    const first = hook.setNodePlayState("node-npc-1", "resolved");
    const second = hook.setNodePlayState("node-npc-1", "failed");
    await Promise.all([first, second]);
    // Not "resolved": that value never reached disk either.
    expect(dataOf(logic, "node-npc-1").playState).toBe("active");
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("restoreCanvasFromNodes writes live nodes into the shared record, not for guests", () => {
    const { hook, logic, vault, canvasRegistry } = makeFixture({
      withScenario: true,
    });
    logic.nodes = logic.nodes.map((n) =>
      n.id === "node-npc-1"
        ? { ...n, data: { ...n.data, playState: "failed" } }
        : n,
    );
    expect(hook.restoreCanvasFromNodes()).toBe(true);
    const stored = vault.canvases["canvas-1"]!.nodes.find(
      (n) => n.id === "node-npc-1",
    ) as { data?: Record<string, unknown> };
    expect(stored.data?.playState).toBe("failed");
    expect(canvasRegistry.canvases["canvas-1"]).toBe(
      vault.canvases["canvas-1"],
    );

    const guest = makeFixture({ isGuest: true });
    const before = guest.vault.canvases["canvas-1"];
    expect(guest.hook.restoreCanvasFromNodes()).toBe(false);
    expect(guest.vault.canvases["canvas-1"]).toBe(before);
  });

  it("keeps pending saves apart when another canvas reuses the node id", async () => {
    const settle: Array<(ok: boolean) => void> = [];
    const { hook, logic, vault, canvas, setCanvas, notify } = makeFixture({
      save: () => new Promise<boolean>((resolve) => settle.push(resolve)),
    });
    // Save A on canvas-1, still pending.
    const a = hook.setNodePlayState("node-loc-1", "resolved");

    // Switch to canvas-2, whose node shares the id but has its own state.
    const other: Canvas = { ...canvas, id: "canvas-2", slug: "canvas-2" };
    vault.canvases["canvas-2"] = other;
    setCanvas(other);
    logic.nodes = logic.nodes.map((n) =>
      n.id === "node-loc-1"
        ? { ...n, data: { ...n.data, playState: "failed" } }
        : n,
    );
    const b = hook.setNodePlayState("node-loc-1", "active");

    settle[0]!(true);
    settle[1]!(false);
    await Promise.all([a, b]);
    // B rolls back to canvas-2's own value, not to A's "resolved".
    expect(dataOf(logic, "node-loc-1").playState).toBe("failed");
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("rolls back only to a value an older save confirmed (#6061)", async () => {
    const results = [true, false];
    const { hook, logic } = makeFixture({ save: async () => results.shift()! });
    await Promise.all([
      hook.setNodePlayState("node-npc-1", "resolved"),
      hook.setNodePlayState("node-npc-1", "failed"),
    ]);
    expect(dataOf(logic, "node-npc-1").playState).toBe("resolved");
  });

  it("ignores unknown nodes and syncScenarioFromNodes updates metadata only when a scenario exists", async () => {
    const { hook, saveCanvas, logic, vault } = makeFixture({
      withScenario: true,
    });
    await expect(hook.setNodePlayState("missing", "active")).resolves.toBe(
      false,
    );
    expect(saveCanvas).not.toHaveBeenCalled();

    logic.nodes = logic.nodes.map((n) =>
      n.id === "node-loc-1"
        ? { ...n, data: { ...n.data, playState: "resolved" } }
        : n,
    );
    expect(hook.syncScenarioFromNodes()).toBe(true);
    const doc = vault.canvases["canvas-1"].metadata!.adventureScenario as any;
    expect(doc.graph.nodes.find((n: any) => n.id === "loc-1").playState).toBe(
      "resolved",
    );
    expect(makeFixture().hook.syncScenarioFromNodes()).toBe(false);
  });
});
