/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import type { Node } from "@xyflow/svelte";
import { useAdventureEscalationClock } from "./use-adventure-escalation-clock.svelte";

const BEATS = [
  { phase: "Rumours", trigger: "Day 1", consequence: "Watch doubles" },
  { phase: "Lockdown", trigger: "Day 2", consequence: "Gates close" },
  { phase: "Purge", trigger: "Day 3", consequence: "Archive burns" },
];

function makeNode(
  id: string,
  data: Record<string, unknown>,
  type = "adventureNode",
): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function setup(
  options: {
    metadata?: Record<string, unknown>;
    nodes?: Node[];
    saveCanvas?: (
      canvasId: string,
      options?: { explicitVaultId?: string },
    ) => Promise<boolean>;
    isGuest?: boolean;
  } = {},
) {
  const canvas: Canvas = {
    id: "adv-1",
    name: "Adventure",
    slug: "adv-1",
    nodes: [],
    edges: [],
    metadata: options.metadata ?? {
      kind: "adventure",
      adventureScenario: { escalationBeats: BEATS },
    },
  };
  const state = $state({
    activeVaultId: "vault-a" as string | null,
    isGuest: options.isGuest ?? false,
    canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
  });
  const logic = $state({ nodes: options.nodes ?? ([] as Node[]) });
  const saveCanvas = vi.fn(options.saveCanvas ?? (() => Promise.resolve(true)));
  const vault = {
    get isGuest() {
      return state.isGuest;
    },
    get activeVaultId() {
      return state.activeVaultId;
    },
    get canvases() {
      return state.canvases;
    },
    saveCanvas,
  };
  const notify = vi.fn();
  const clock = useAdventureEscalationClock({
    vault,
    canvasRegistry: { canvases: state.canvases },
    logic,
    getCanvas: () => state.canvases[canvas.id!],
    notify,
  });
  return { clock, state, logic, saveCanvas, notify, canvasId: canvas.id! };
}

describe("useAdventureEscalationClock", () => {
  it("resolves beats from the scenario and clamps the step within 0..beats", async () => {
    const { clock, state, saveCanvas, canvasId } = setup();
    expect(clock.escalationBeats).toHaveLength(3);
    expect(clock.escalationStep).toBe(0);
    expect(clock.activeBeat).toBeNull();

    expect(await clock.setEscalationStep(99)).toBe(true);
    expect(clock.escalationStep).toBe(3);
    expect(clock.activeBeat?.phase).toBe("Purge");
    const metadata = state.canvases[canvasId].metadata!;
    expect(metadata.escalationStep).toBe(3);
    expect(
      (metadata.adventureScenario as { escalationStep?: number })
        .escalationStep,
    ).toBe(3);
    expect(saveCanvas).toHaveBeenCalledWith(canvasId, {
      explicitVaultId: "vault-a",
    });

    expect(await clock.setEscalationStep(-4)).toBe(true);
    expect(clock.escalationStep).toBe(0);
    expect(state.canvases[canvasId].metadata!.escalationStep).toBe(0);
  });

  it("reads legacy situation-node beats and shows no clock without beats", () => {
    const legacy = setup({
      metadata: { kind: "adventure", escalationStep: 1 },
      nodes: [
        makeNode("s", {
          type: "situation",
          title: "Situation",
          escalationBeats: [
            "**Rumours**: the watch doubles",
            "Lockdown: gates",
          ],
        }),
      ],
    });
    expect(legacy.clock.escalationBeats).toHaveLength(2);
    expect(legacy.clock.activeBeat?.phase).toBe("Rumours");

    const empty = setup({ metadata: { kind: "adventure" } });
    expect(empty.clock.escalationBeats).toHaveLength(0);
    expect(empty.clock.escalationStep).toBe(0);
  });

  it("reverts the step and notifies when the save fails", async () => {
    const saveCanvas = () => Promise.reject(new Error("quota"));
    const { clock, state, notify, canvasId } = setup({
      metadata: {
        kind: "adventure",
        escalationStep: 1,
        adventureScenario: { escalationBeats: BEATS, escalationStep: 1 },
      },
      saveCanvas,
    });
    expect(await clock.setEscalationStep(2)).toBe(false);
    expect(clock.escalationStep).toBe(1);
    const metadata = state.canvases[canvasId].metadata!;
    expect(metadata.escalationStep).toBe(1);
    expect(
      (metadata.adventureScenario as { escalationStep?: number })
        .escalationStep,
    ).toBe(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Escalation Clock"),
      "error",
    );
  });

  it("refuses guest sessions without saving", async () => {
    const { clock, saveCanvas, state, canvasId } = setup({ isGuest: true });
    expect(await clock.setEscalationStep(1)).toBe(false);
    expect(saveCanvas).not.toHaveBeenCalled();
    expect(state.canvases[canvasId].metadata!.escalationStep).toBeUndefined();
  });

  it("leaves the new Vault untouched when the Vault switches mid-save", async () => {
    let rejectSave: (error: Error) => void = () => {};
    const saveCanvas = vi.fn(
      () =>
        new Promise<boolean>((_, reject) => {
          rejectSave = reject;
        }),
    );
    const { clock, state, notify, canvasId } = setup({ saveCanvas });
    const pending = clock.setEscalationStep(2);
    state.activeVaultId = "vault-b";
    const otherVaultCanvas: Canvas = {
      id: canvasId,
      name: "Other Vault",
      slug: canvasId,
      nodes: [],
      edges: [],
      metadata: { escalationStep: 2 },
    };
    state.canvases[canvasId] = otherVaultCanvas;
    rejectSave(new Error("vault closed"));

    expect(await pending).toBe(false);
    expect(state.canvases[canvasId].name).toBe("Other Vault");
    expect(state.canvases[canvasId].metadata!.escalationStep).toBe(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("synthesizes the brief from node play state and the next Horizon act", async () => {
    const { clock, logic } = setup({
      nodes: [
        makeNode("a", {
          type: "location",
          title: "Old Mill",
          act: 1,
          detailState: "detailed",
          playState: "burned",
          outcomeNote: "Torched by the cult",
        }),
        makeNode("b", {
          type: "npc",
          title: "Warden",
          act: 3,
          detailState: "horizon",
        }),
        makeNode("c", {
          type: "clue",
          title: "Ledger",
          act: 2,
          detailState: "horizon",
        }),
      ],
    });
    expect(clock.nextHorizonAct).toBe(2);
    expect(clock.synthesizedBrief).toContain(
      "Burned: Old Mill (location, Act 1) — Torched by the cult",
    );

    await clock.setEscalationStep(1);
    expect(clock.synthesizedBrief).toContain("Escalation Clock: 1/3");

    logic.nodes = logic.nodes.filter((n) => n.id !== "c");
    expect(clock.nextHorizonAct).toBe(3);
    logic.nodes = [];
    expect(clock.nextHorizonAct).toBeNull();
    expect(clock.synthesizedBrief).toBe(
      "Escalation Clock: 1/3 — Rumours: Day 1 -> Watch doubles",
    );
  });
});
