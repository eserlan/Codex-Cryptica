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
      isHydrated: () => true,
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
      isHydrated: () => true,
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
      "vault-owner",
      "adventure-canvas",
      expect.any(String),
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
      isHydrated: () => true,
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
      isHydrated: () => true,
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
      isHydrated: () => true,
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

  it("treats hydrated empty live arrays as authoritative and ignores stale persisted edges or nodes", async () => {
    const { nodes } = makeAdventureCanvas();
    const persistedCanvas = {
      id: "canvas-1",
      slug: "breakwater-sabotage",
      name: "Breakwater Sabotage",
      nodes: [
        ...nodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: n.position,
          data: n.data,
        })),
        {
          id: "clue-stale",
          type: "adventureNode",
          position: { x: 400, y: 0 },
          data: {
            type: "clue",
            title: "Stale Persisted Clue",
            description: "Removed in UI during save debounce.",
          },
        },
      ],
      edges: [
        {
          id: "e-stale",
          source: "clue-stale",
          target: "loc-1",
          type: "leads_to",
        },
      ],
      metadata: { kind: "adventure" },
    } as unknown as Canvas;

    let hydrated = true;
    const exportFile = vi.fn((compiled) => ({
      filename: `${compiled.package.id}.adventure.v1.json`,
    }));

    // 1. Live nodes omit clue-stale, live edges are [] while persistedCanvas still holds both:
    const controller = useAdventureCanvasPackage({
      getCanvas: () => persistedCanvas,
      getSourceEntity: () => undefined,
      getNodes: () => nodes,
      getEdges: () => [],
      isHydrated: () => hydrated,
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigate: vi.fn(),
      exportFile,
    });

    await controller.exportJson();
    expect(exportFile).toHaveBeenCalledTimes(1);
    const pkg = exportFile.mock.calls[0]![0].package;
    expect(
      pkg.clues.some(
        (clue: { text: string }) => clue.text === "Stale Persisted Clue",
      ),
    ).toBe(false);

    // 2. Live nodes keep clue-stale, but live edges were cleared to [] (stale edge deleted):
    const liveNodesWithClue = [...nodes, persistedCanvas.nodes[2] as any];
    const edgeDeletedController = useAdventureCanvasPackage({
      getCanvas: () => persistedCanvas,
      getSourceEntity: () => undefined,
      getNodes: () => liveNodesWithClue,
      getEdges: () => [],
      isHydrated: () => hydrated,
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigate: vi.fn(),
      exportFile,
    });

    await edgeDeletedController.exportJson();
    expect(exportFile).toHaveBeenCalledTimes(2);
    const edgeDeletedPkg = exportFile.mock.calls[1]![0].package;
    const liveClue = edgeDeletedPkg.clues.find(
      (clue: { text: string }) => clue.text === "Stale Persisted Clue",
    );
    expect(liveClue).toBeDefined();
    expect(liveClue?.leadTargetId).toBeUndefined();

    // 3. Pre-hydration fallback still reads persisted nodes/edges until initialized.
    hydrated = false;
    const preHydratedEmptyController = useAdventureCanvasPackage({
      getCanvas: () => persistedCanvas,
      getSourceEntity: () => undefined,
      getNodes: () => [],
      getEdges: () => [],
      isHydrated: () => hydrated,
      vault: {
        activeVaultId: "vault-owner",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigate: vi.fn(),
      exportFile,
    });

    await preHydratedEmptyController.exportJson();
    expect(exportFile).toHaveBeenCalledTimes(3);
    const fallbackPkg = exportFile.mock.calls[2]![0].package;
    const fallbackClue = fallbackPkg.clues.find(
      (clue: { text: string }) => clue.text === "Stale Persisted Clue",
    );
    expect(fallbackClue).toBeDefined();
    expect(fallbackClue?.leadTargetId).toBe("loc-outer-jetty");
  });
});
