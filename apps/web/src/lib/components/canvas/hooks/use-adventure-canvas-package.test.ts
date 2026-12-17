/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import { useAdventureCanvasPackage } from "./use-adventure-canvas-package.svelte";

function makeAdventureCanvas(): { canvas: Canvas; nodes: any[]; edges: any[] } {
  const nodes = [
    {
      id: "sit-1",
      type: "adventureNode",
      position: { x: 0, y: 0 },
      data: {
        type: "situation",
        title: "Breakwater Sabotage",
        summary: "Storm tide overwhelms the outer jetty.",
        description: "Find out who jammed the sea-gate.",
        hiddenTruth: "The guildmaster forged the tide logs.",
      },
    },
    {
      id: "loc-1",
      type: "adventureNode",
      position: { x: 240, y: 0 },
      data: {
        type: "location",
        title: "Outer Jetty",
        isEntry: true,
        description: "Slippery stone piers lashed by spray.",
      },
    },
  ];
  const edges = [
    { id: "e1", source: "sit-1", target: "loc-1", type: "leads_to" },
  ];
  const canvas = {
    id: "canvas-1",
    slug: "breakwater-sabotage",
    name: "Breakwater Sabotage",
    nodes: [],
    edges: [],
    metadata: { kind: "adventure" },
  } as unknown as Canvas;
  return { canvas, nodes, edges };
}

describe("useAdventureCanvasPackage", () => {
  it("exports valid Adventure JSON v1 even in Guest mode", async () => {
    const { canvas, nodes, edges } = makeAdventureCanvas();
    const exportFile = vi.fn((compiled) => ({
      filename: `${compiled.package.id}.adventure.v1.json`,
    }));
    const notify = vi.fn();

    const controller = useAdventureCanvasPackage({
      getCanvas: () => canvas,
      getSourceEntity: () => undefined,
      getNodes: () => nodes,
      getEdges: () => edges,
      vault: {
        activeVaultId: "vault-guest",
        isGuest: true,
        getSpecificVaultHandle: vi.fn(),
      },
      notify,
      navigate: vi.fn(),
      exportFile,
    });

    await controller.exportJson();

    expect(exportFile).toHaveBeenCalledTimes(1);
    expect(exportFile.mock.calls[0]![0].package.title).toBe(
      "Breakwater Sabotage",
    );
    expect(controller.error).toBeNull();
  });

  it("saves approved Adventure JSON v1 to Vault and navigates on Save & Play Full Module", async () => {
    const { canvas, nodes, edges } = makeAdventureCanvas();
    const hash = "c".repeat(64);
    const saveApprovedJson = vi.fn(async (_id, pkg) => ({
      status: "created" as const,
      path: `.codex/adventures/packages/${hash}.json`,
      hash,
      package: pkg,
    }));
    const configureRepository = vi.fn();
    const stageReadyStart = vi.fn(() => ({ ok: true as const }));
    const navigate = vi.fn(async () => {});

    const controller = useAdventureCanvasPackage({
      getCanvas: () => canvas,
      getSourceEntity: () => undefined,
      getNodes: () => nodes,
      getEdges: () => edges,
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigate,
      configureRepository,
      saveApprovedJson,
      stageReadyStart,
    });

    await controller.saveAndPlayFullModule();

    expect(configureRepository).toHaveBeenCalledTimes(1);
    expect(saveApprovedJson).toHaveBeenCalledTimes(1);
    expect(stageReadyStart).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Breakwater Sabotage" }),
      hash,
      "adventure-canvas",
    );
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.error).toBeNull();
  });

  it("blocks Save & Play in Guest mode and surfaces failure without navigating", async () => {
    const { canvas, nodes, edges } = makeAdventureCanvas();
    const navigate = vi.fn();
    const notify = vi.fn();

    const guestController = useAdventureCanvasPackage({
      getCanvas: () => canvas,
      getSourceEntity: () => undefined,
      getNodes: () => nodes,
      getEdges: () => edges,
      vault: {
        activeVaultId: "vault-guest",
        isGuest: true,
        getSpecificVaultHandle: vi.fn(),
      },
      notify,
      navigate,
    });

    await guestController.saveAndPlayFullModule();
    expect(guestController.error).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();

    const emptyController = useAdventureCanvasPackage({
      getCanvas: () => undefined,
      getSourceEntity: () => undefined,
      getNodes: () => [],
      getEdges: () => [],
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      notify,
      navigate,
    });
    await emptyController.exportJson();
    expect(emptyController.error).toBeTruthy();
  });

  it("aborts Save & Play without staging or navigating when canvas changes mid-save", async () => {
    const { canvas, nodes, edges } = makeAdventureCanvas();
    let currentCanvasId = canvas.id;
    const hash = "d".repeat(64);
    const stageReadyStart = vi.fn(() => ({ ok: true as const }));
    const navigate = vi.fn(async () => {});

    const controller = useAdventureCanvasPackage({
      getCanvas: () => ({ ...canvas, id: currentCanvasId }),
      getSourceEntity: () => undefined,
      getNodes: () => nodes,
      getEdges: () => edges,
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigate,
      configureRepository: vi.fn(),
      saveApprovedJson: vi.fn(async (_id, pkg) => {
        currentCanvasId = "other-canvas";
        return {
          status: "created" as const,
          path: `.codex/adventures/packages/${hash}.json`,
          hash,
          package: pkg,
        };
      }),
      stageReadyStart,
    });

    await controller.saveAndPlayFullModule();

    expect(stageReadyStart).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(controller.busy).toBeNull();
  });
});
