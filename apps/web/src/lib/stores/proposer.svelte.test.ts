import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Proposal } from "@codex/proposer";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";

const {
  mockVault,
  mockOracle,
  mockDebugStore,
  mockAnalyzeEntity,
  mockGenerateToolTurn,
  mockVaultEventBus,
  mockNotify,
} = vi.hoisted(() => ({
  mockVault: {
    activeVaultId: "test-vault" as string | null,
    entities: {} as Record<string, any>,
    inboundConnections: {} as Record<string, any>,
    allEntities: [] as any[],
    defaultVisibility: "visible" as "visible" | "hidden",
    isGuest: false,
    addConnection: vi.fn().mockResolvedValue(true),
    removeConnection: vi.fn().mockResolvedValue(true),
    selectedEntityId: null as string | null,
  },
  mockOracle: {
    effectiveApiKey: "test-key",
  },
  mockDebugStore: {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  mockAnalyzeEntity: vi.fn(),
  mockGenerateToolTurn: vi.fn(),
  mockVaultEventBus: {
    subscribe: vi.fn(),
    emit: vi.fn(),
  },
  mockNotify: vi.fn(),
}));

vi.mock("./vault.svelte", () => ({ vault: mockVault }));
vi.mock("./oracle/hooks", () => ({
  getOracleApiKey: () => mockOracle.effectiveApiKey,
  setConnectionProposer: vi.fn(),
}));
vi.mock("./debug.svelte", () => ({ debugStore: mockDebugStore }));
vi.mock("./vault/events.svelte", () => ({ vaultEventBus: mockVaultEventBus }));
vi.mock("./ui/notification.svelte", () => ({
  notificationStore: { notify: mockNotify },
}));
const mockProposerBridge: {
  analyzeEntity: typeof mockAnalyzeEntity;
  generateToolTurn?: typeof mockGenerateToolTurn;
} = {
  analyzeEntity: mockAnalyzeEntity,
};
vi.mock("../cloud-bridge/proposer-bridge", () => ({
  proposerBridge: mockProposerBridge,
}));
vi.mock("../utils/idb", () => ({
  getDB: vi.fn().mockResolvedValue({}),
  DB_NAME: "test-db",
  DB_VERSION: 1,
}));

const mockService = {
  getProposals: vi.fn().mockResolvedValue([]),
  getHistory: vi.fn().mockResolvedValue([]),
  getAllAcceptedProposals: vi.fn().mockResolvedValue([]),
  getAllPendingProposals: vi.fn().mockResolvedValue([]),
  getAllVerifiedProposals: vi.fn().mockResolvedValue([]),
  saveProposals: vi.fn().mockResolvedValue(undefined),
  applyProposal: vi.fn().mockResolvedValue(undefined),
  dismissProposal: vi.fn().mockResolvedValue(undefined),
  verifyProposal: vi.fn().mockResolvedValue(undefined),
  reEvaluateProposal: vi.fn().mockResolvedValue(undefined),
  clearVault: vi.fn().mockResolvedValue(undefined),
  generateConnectionProposal: vi.fn().mockResolvedValue({
    id: "p1",
    type: "ally_of",
    label: "Ally",
  }),
  parseConnectionIntent: vi.fn().mockResolvedValue({
    sourceName: "A",
    targetName: "B",
    type: "ally_of",
    label: "Ally",
  }),
};

vi.mock("@codex/proposer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@codex/proposer")>();
  return {
    ...actual,
    ProposerService: class {
      constructor() {
        return mockService;
      }
    },
  };
});

const mockProposal = {
  id: "v:s:t",
  vaultId: "test-vault",
  sourceId: "s",
  targetId: "t",
  type: "related_to",
  label: "Former Mentor",
  context: "c",
  reason: "r",
  confidence: 0.9,
  status: "pending" as const,
  timestamp: 1,
};

describe("proposerStore", () => {
  beforeEach(async () => {
    vi.clearAllMocks();

    mockVault.entities = {
      s: { id: "s", title: "S", connections: [] },
      t: { id: "t", title: "T", connections: [] },
    };
    mockVault.allEntities = Object.values(mockVault.entities);
    mockVault.inboundConnections = {};
    mockVault.defaultVisibility = "visible";
    mockVault.isGuest = false;
    mockVault.activeVaultId = "test-vault";
    mockVault.selectedEntityId = "s";
    discoveryPolicyStore.aiDisabled = false;
    mockAnalyzeEntity.mockResolvedValue([]);
    mockGenerateToolTurn.mockReset();
    mockService.getProposals.mockResolvedValue([]);
    mockService.getHistory.mockResolvedValue([]);
    delete mockProposerBridge.generateToolTurn;

    const { proposerStore } = await import("./proposer.svelte");
    proposerStore.reset();
  });

  it("handles basic lifecycle", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    expect(mockVaultEventBus.subscribe).toHaveBeenCalled();

    mockService.getProposals.mockResolvedValue([mockProposal]);
    await proposerStore.loadProposals("s");
    expect(proposerStore.proposals["s"]).toHaveLength(1);

    await proposerStore.loadGlobalProposals();
    expect(mockService.getAllPendingProposals).toHaveBeenCalled();
  });

  it("handles analysis branches", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    mockAnalyzeEntity.mockResolvedValue([mockProposal]);
    await proposerStore.analyzeEntityById("s");
    expect(proposerStore.proposals["s"]).toHaveLength(1);

    // Skip if disabled
    discoveryPolicyStore.aiDisabled = true;
    await proposerStore.analyzeCurrentEntity();
    expect(mockAnalyzeEntity).toHaveBeenCalledTimes(1);

    // Skip if no vault
    discoveryPolicyStore.aiDisabled = false;
    mockVault.activeVaultId = null;
    await proposerStore.analyzeEntityById("s");
    expect(mockAnalyzeEntity).toHaveBeenCalledTimes(1);
  });

  it("handles apply and dismiss branches", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    const p = { ...mockProposal, sourceId: "s", targetId: "t" };
    proposerStore.proposals["s"] = [p];

    await proposerStore.apply(p);
    expect(mockVault.addConnection).toHaveBeenCalledWith(
      "s",
      "t",
      "related_to",
      "Former Mentor",
    );
    expect(proposerStore.proposals["s"]).toHaveLength(0);

    // Dismiss with history
    proposerStore.proposals["s"] = [p];
    await proposerStore.dismiss(p);
    expect(mockService.dismissProposal).toHaveBeenCalled();
    expect(proposerStore.history["s"]).toHaveLength(1);
  });

  it("handles verify and undo branches", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    const loadSpy = vi
      .spyOn(proposerStore, "loadGlobalProposals")
      .mockResolvedValue(undefined);

    const p = { ...mockProposal, sourceId: "s", targetId: "t" };
    proposerStore.allAcceptedProposals = [p];
    proposerStore.proposals["s"] = [p];

    await proposerStore.verify(p);
    expect(mockService.verifyProposal).toHaveBeenCalled();
    expect(proposerStore.allVerifiedProposals).toHaveLength(1);
    expect(loadSpy).toHaveBeenCalled();

    loadSpy.mockClear();

    await proposerStore.undo(p);
    expect(mockVault.removeConnection).toHaveBeenCalled();
    expect(loadSpy).toHaveBeenCalled();
  });

  it("handles reEvaluate", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    const p = { ...mockProposal, sourceId: "s", targetId: "t" };
    proposerStore.history["s"] = [p];

    await proposerStore.reEvaluate(p);
    expect(mockService.reEvaluateProposal).toHaveBeenCalled();
    expect(proposerStore.history["s"]).toHaveLength(0);
    expect(proposerStore.proposals["s"]).toHaveLength(1);
  });

  it("handles vault cleanup", async () => {
    const { proposerStore } = await import("./proposer.svelte");
    proposerStore.allPendingProposals = [mockProposal];
    mockVault.activeVaultId = "test-vault";
    await proposerStore.clearVault("test-vault");
    expect(mockService.clearVault).toHaveBeenCalledWith("test-vault");
    expect(proposerStore.allPendingProposals).toHaveLength(0);
  });

  it("keeps the global analysis state active until concurrent entity analyses finish", async () => {
    let resolveSource: (value: []) => void = () => {};
    let resolveTarget: (value: []) => void = () => {};

    mockAnalyzeEntity.mockImplementation(
      (
        _apiKey: string,
        _modelName: string,
        _vaultId: string,
        entityId: string,
      ): Promise<[]> =>
        new Promise((resolve) => {
          if (entityId === "source") {
            resolveSource = resolve;
          } else if (entityId === "target") {
            resolveTarget = resolve;
          }
        }),
    );

    const { proposerStore } = await import("./proposer.svelte");

    mockVault.entities["source"] = {
      id: "source",
      title: "Source",
      connections: [],
    };
    mockVault.entities["target"] = {
      id: "target",
      title: "Target",
      connections: [],
    };
    mockVault.allEntities.push(
      mockVault.entities["source"],
      mockVault.entities["target"],
    );

    const sourceRun = proposerStore.analyzeEntityById("source");
    await vi.waitFor(() => {
      expect(proposerStore.isEntityAnalyzing("source")).toBe(true);
      expect(mockAnalyzeEntity).toHaveBeenCalledWith(
        "test-key",
        expect.any(String),
        "test-vault",
        "source",
        expect.any(String),
        expect.any(Array),
      );
    });

    const targetRun = proposerStore.analyzeEntityById("target");
    await vi.waitFor(() => {
      expect(proposerStore.isEntityAnalyzing("target")).toBe(true);
      expect(mockAnalyzeEntity).toHaveBeenCalledWith(
        "test-key",
        expect.any(String),
        "test-vault",
        "target",
        expect.any(String),
        expect.any(Array),
      );
    });

    resolveSource([]);
    await sourceRun;

    expect(proposerStore.isEntityAnalyzing("source")).toBe(false);
    expect(proposerStore.isEntityAnalyzing("target")).toBe(true);
    expect(proposerStore.isAnalyzing).toBe(true);

    resolveTarget([]);
    await targetRun;

    expect(proposerStore.isEntityAnalyzing("target")).toBe(false);
    expect(proposerStore.isAnalyzing).toBe(false);
  });

  it("respects manual connection removals by blacklisting the target from future scans", async () => {
    vi.resetModules();
    const { proposerStore } = await import("./proposer.svelte");

    mockVault.entities["source"] = {
      id: "source",
      title: "Source",
      connections: [],
    };
    mockVault.entities["target"] = {
      id: "target",
      title: "Target",
      connections: [],
    };
    mockVault.allEntities = [
      mockVault.entities["source"],
      mockVault.entities["target"],
    ];

    // Simulate manual removal
    const removalEvent = {
      type: "CONNECTION_REMOVED",
      vaultId: "test-vault",
      sourceId: "source",
      targetId: "target",
      connectionType: "related",
    };

    const proposal: Proposal = {
      id: "test-vault:source:target",
      vaultId: "test-vault",
      sourceId: "source",
      targetId: "target",
      type: "related",
      context: "",
      reason: "Manually removed by user",
      confidence: 1.0,
      status: "rejected",
      timestamp: Date.now(),
    };

    mockService.getHistory.mockResolvedValue([proposal]);

    // The store should have subscribed to the bus
    const busListener = mockVaultEventBus.subscribe.mock.calls.find(
      (call) => typeof call[0] === "function",
    )?.[0];

    if (!busListener) throw new Error("Bus listener not found");
    await busListener(removalEvent);

    // Verify it's in history in both directions
    expect(proposerStore.history["source"]).toHaveLength(1);
    expect(proposerStore.history["target"]).toHaveLength(1);

    // Ensure proposals are marked as "loaded" so loadProposals doesn't wipe history
    proposerStore.proposals["source"] = [];
    proposerStore.proposals["target"] = [];

    // Run analysis
    await proposerStore.analyzeEntityById("source");

    // Verify target was EXCLUDED from the AI call
    expect(mockAnalyzeEntity).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(String),
      "source",
      expect.any(String),
      [], // Empty targets because 'target' was blacklisted
    );

    await proposerStore.analyzeEntityById("target");

    expect(mockAnalyzeEntity).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(String),
      "target",
      expect.any(String),
      [], // Empty targets because 'source' was blacklisted too
    );
  });

  it("updates in-memory history before awaiting manual-removal persistence", async () => {
    vi.resetModules();
    let releaseSave: () => void = () => {};
    const saveBarrier = new Promise<void>((resolve) => {
      releaseSave = () => resolve();
    });
    mockService.saveProposals.mockImplementationOnce(() => saveBarrier);

    const { proposerStore } = await import("./proposer.svelte");

    const busListener = mockVaultEventBus.subscribe.mock.calls.find(
      (call) => typeof call[0] === "function",
    )?.[0];

    if (!busListener) throw new Error("Bus listener not found");

    const pendingRemoval = busListener({
      type: "CONNECTION_REMOVED",
      vaultId: "test-vault",
      sourceId: "source",
      targetId: "target",
      connectionType: "related",
    });

    expect(proposerStore.history["source"]).toHaveLength(1);
    expect(proposerStore.history["target"]).toHaveLength(1);

    releaseSave();
    await pendingRemoval;
  });

  it("sorts proposals by confidence before auto-applying the top three", async () => {
    const { proposerStore } = await import("./proposer.svelte");

    const proposals: Proposal[] = [
      { ...mockProposal, id: "p-low", targetId: "low", confidence: 0.2 },
      { ...mockProposal, id: "p-high", targetId: "high", confidence: 0.95 },
      { ...mockProposal, id: "p-mid", targetId: "mid", confidence: 0.6 },
      { ...mockProposal, id: "p-top", targetId: "top", confidence: 0.99 },
    ];

    proposerStore.proposals["s"] = proposals;
    const applySpy = vi
      .spyOn(proposerStore, "apply")
      .mockResolvedValue(true as any);
    const analyzeSpy = vi
      .spyOn(proposerStore, "analyzeEntityById")
      .mockResolvedValue(undefined);

    await proposerStore.analyzeAndApplyEntityById("s");

    expect(analyzeSpy).toHaveBeenCalledWith("s", false, undefined);
    expect(applySpy.mock.calls.map(([proposal]) => proposal.id)).toEqual([
      "p-top",
      "p-high",
      "p-mid",
    ]);
  });

  it("loads global proposals on VAULT_SWITCHED event", async () => {
    vi.resetModules();
    const { proposerStore } = await import("./proposer.svelte");
    const loadSpy = vi
      .spyOn(proposerStore, "loadGlobalProposals")
      .mockResolvedValue(undefined);

    const busListener = mockVaultEventBus.subscribe.mock.calls.find(
      (call) => typeof call[0] === "function",
    )?.[0];

    if (!busListener) throw new Error("Bus listener not found");
    await busListener({ type: "VAULT_SWITCHED" });

    expect(loadSpy).toHaveBeenCalled();
  });

  it("synchronizes global proposals on mutation methods", async () => {
    vi.resetModules();
    const { proposerStore } = await import("./proposer.svelte");
    const loadSpy = vi
      .spyOn(proposerStore, "loadGlobalProposals")
      .mockResolvedValue(undefined);

    const p = { ...mockProposal, sourceId: "s", targetId: "t" };

    // Test verify
    await proposerStore.verify(p);
    expect(loadSpy).toHaveBeenLastCalledWith();

    // Test undo
    await proposerStore.undo(p);
    expect(loadSpy).toHaveBeenLastCalledWith();

    // Test apply
    await proposerStore.apply(p);
    expect(loadSpy).toHaveBeenLastCalledWith();

    // Test dismiss
    await proposerStore.dismiss(p);
    expect(loadSpy).toHaveBeenLastCalledWith();

    // Test reEvaluate
    await proposerStore.reEvaluate(p);
    expect(loadSpy).toHaveBeenLastCalledWith();

    // Test analyzeEntityById
    await proposerStore.analyzeEntityById("s");
    expect(loadSpy).toHaveBeenLastCalledWith();
  });

  it("manages draft entity promoting to rumor", async () => {
    vi.resetModules();
    const { proposerStore } = await import("./proposer.svelte");
    expect(proposerStore.draftEntity).toBeNull();

    proposerStore.promoteToRumor("This is a rumor content");
    expect(proposerStore.draftEntity).toEqual({
      title: "New Rumor",
      content: "This is a rumor content",
      type: "rumor",
    });

    proposerStore.clearDraftEntity();
    expect(proposerStore.draftEntity).toBeNull();
  });

  it("delegates generateConnectionProposal and parseConnectionIntent to service", async () => {
    vi.resetModules();
    const { proposerStore } = await import("./proposer.svelte");

    const proposal = await proposerStore.generateConnectionProposal(
      "key",
      "model",
      "src",
      "tgt",
      "Title A",
      "Title B",
    );
    expect(mockService.generateConnectionProposal).toHaveBeenCalledWith(
      "key",
      "model",
      "src",
      "tgt",
      "Title A",
      "Title B",
    );
    expect(proposal.type).toBe("ally_of");

    const intent = await proposerStore.parseConnectionIntent(
      "key",
      "model",
      "connect A to B",
    );
    expect(mockService.parseConnectionIntent).toHaveBeenCalledWith(
      "key",
      "model",
      "connect A to B",
    );
    expect(intent?.sourceName).toBe("A");
  });

  describe("vault tool calling integration (#5657)", () => {
    it("discovers 2-hop connections through ProposerStore when generateToolTurn is available", async () => {
      const { VAULT_TOOL_DECLARATIONS } =
        await import("@codex/ai-engine/vault-tools");
      const { proposerStore } = await import("./proposer.svelte");
      mockProposerBridge.generateToolTurn = mockGenerateToolTurn;

      mockVault.entities = {
        s: {
          id: "s",
          title: "Lord Kaelen",
          content: "Commands the Silver Watch.",
          connections: [{ target: "n1", type: "part_of", strength: 1 }],
        },
        n1: {
          id: "n1",
          title: "Silver Watch",
          content: "Defends Iron Citadel.",
          connections: [{ target: "c2", type: "located_in", strength: 1 }],
        },
        c2: {
          id: "c2",
          title: "Iron Citadel",
          content: "Northern fortress.",
          connections: [],
        },
      };
      mockVault.allEntities = Object.values(mockVault.entities);

      mockGenerateToolTurn
        .mockResolvedValueOnce({
          functionCalls: [{ name: "get_connections", args: { id: "n1" } }],
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({
            connections: [
              {
                targetId: "c2",
                type: "located_in",
                label: "Stationed At",
                reason: "Commands Silver Watch stationed at Iron Citadel",
                context: "Silver Watch",
                confidence: 0.9,
              },
              {
                targetId: "n1",
                type: "part_of",
                reason: "Duplicate",
                context: "Silver Watch",
                confidence: 0.99,
              },
            ],
          }),
        });

      await proposerStore.analyzeEntityById("s");

      expect(mockGenerateToolTurn).toHaveBeenCalledTimes(2);
      expect(mockGenerateToolTurn.mock.calls[0][0].tools).toEqual([
        { functionDeclarations: VAULT_TOOL_DECLARATIONS },
      ]);
      expect(mockAnalyzeEntity).not.toHaveBeenCalled();
      expect(proposerStore.proposals["s"]).toHaveLength(1);
      expect(proposerStore.proposals["s"][0].targetId).toBe("c2");
    });

    it("drops proposals for connections added mid-flight before saving", async () => {
      const { proposerStore } = await import("./proposer.svelte");
      mockProposerBridge.generateToolTurn = mockGenerateToolTurn;
      mockVault.entities.s.content = "Mentions T.";

      mockGenerateToolTurn.mockImplementationOnce(async () => {
        // User manually connects s -> t while analysis is awaiting model
        mockVault.entities.s.connections.push({
          target: "t",
          type: "related_to",
          strength: 1,
        });
        return {
          text: JSON.stringify({
            connections: [
              {
                targetId: "t",
                type: "related_to",
                reason: "Now duplicate",
                context: "S",
                confidence: 0.9,
              },
            ],
          }),
        };
      });

      await proposerStore.analyzeEntityById("s");

      expect(mockGenerateToolTurn).toHaveBeenCalledOnce();
      expect(mockService.saveProposals).not.toHaveBeenCalled();
      expect(proposerStore.proposals["s"]).toEqual([]);
    });

    it("degrades gracefully on AbortSignal cancellation without error state or notifications", async () => {
      const { proposerStore } = await import("./proposer.svelte");
      mockProposerBridge.generateToolTurn = mockGenerateToolTurn;
      mockVault.entities.s.content = "Some lore";

      const abortSpy = vi.fn();
      mockGenerateToolTurn.mockImplementationOnce(
        (req: any) =>
          new Promise((_resolve, reject) => {
            req.signal?.addEventListener("abort", () => {
              abortSpy();
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      );

      const controller = new AbortController();
      const pending = proposerStore.analyzeEntityById(
        "s",
        false,
        undefined,
        true,
        controller.signal,
      );

      await vi.waitFor(() =>
        expect(mockGenerateToolTurn).toHaveBeenCalledOnce(),
      );
      controller.abort();
      await pending;

      expect(abortSpy).toHaveBeenCalledOnce();
      expect(proposerStore.isEntityAnalyzing("s")).toBe(false);
      expect(proposerStore.isAnalyzing).toBe(false);
      expect(proposerStore.analysisError).toBeNull();
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockService.saveProposals).not.toHaveBeenCalled();
    });

    it("cancels in-flight analysis on cancelAnalysis and VAULT_SWITCHED, and surfaces real manual errors", async () => {
      vi.resetModules();
      const { proposerStore } = await import("./proposer.svelte");
      const busListener = mockVaultEventBus.subscribe.mock.calls.find(
        (call) => typeof call[0] === "function",
      )?.[0];
      if (!busListener) throw new Error("Bus listener not found");

      mockProposerBridge.generateToolTurn = mockGenerateToolTurn;
      mockVault.entities.s.content = "Some lore";

      const abortSpy = vi.fn();
      mockGenerateToolTurn.mockImplementation(
        (req: any) =>
          new Promise((_resolve, reject) => {
            req.signal?.addEventListener("abort", () => {
              abortSpy();
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      );

      const pendingDirect = proposerStore.analyzeEntityById("s");
      await vi.waitFor(() =>
        expect(mockGenerateToolTurn).toHaveBeenCalledTimes(1),
      );
      proposerStore.cancelAnalysis("s");
      await pendingDirect;

      expect(abortSpy).toHaveBeenCalledTimes(1);
      expect(proposerStore.analysisError).toBeNull();
      expect(mockNotify).not.toHaveBeenCalled();

      // VAULT_SWITCHED event must abort in-flight analysis and avoid saving into new vault
      const pendingSwitch = proposerStore.analyzeEntityById("s");
      await vi.waitFor(() =>
        expect(mockGenerateToolTurn).toHaveBeenCalledTimes(2),
      );
      mockVault.activeVaultId = "new-vault";
      busListener({ type: "VAULT_SWITCHED", vaultId: "new-vault" });
      await pendingSwitch;

      expect(abortSpy).toHaveBeenCalledTimes(2);
      expect(proposerStore.analysisError).toBeNull();
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockService.saveProposals).not.toHaveBeenCalled();

      mockVault.activeVaultId = "test-vault";
      // Genuine failure on manual analysis still records error and notifies
      mockGenerateToolTurn.mockReset();
      mockGenerateToolTurn.mockRejectedValueOnce(new Error("Proxy timeout"));
      await proposerStore.analyzeEntityById("s", false, undefined, true);
      expect(proposerStore.analysisError).toBe("Proxy timeout");
      expect(mockNotify).toHaveBeenCalledWith("Proxy timeout", "error");
    });
  });
});
