import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adventureSummaryService,
  adventureTurnGenerationService,
} from "@codex/ai-engine";
import { oracleBridge } from "#lib/cloud-bridge/oracle-bridge.js";
import {
  abortReason,
  createAdventureVaultToolExecutor,
  createEligibleAdventureVaultToolExecutor,
  defaultGenerationService,
  defaultSummaryService,
  clearDefaultGenerationInteraction,
  confirmDefaultGenerationInteraction,
} from "../adventure-generation.svelte";
import { completeProposal } from "./adventure-fixtures";

const { bridgeState, ensureAiSessionMock } = vi.hoisted(() => ({
  bridgeState: { ready: false },
  ensureAiSessionMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("#lib/cloud-bridge/oracle-bridge.js", () => ({
  oracleBridge: {
    get isReady() {
      return bridgeState.ready;
    },
    generateAdventureTurn: vi.fn(),
    summarizeAdventure: vi.fn(),
    cancelAdventureTurn: vi.fn(async () => undefined),
    clearAdventureInteraction: vi.fn(),
    confirmAdventureInteraction: vi.fn(),
  },
}));
vi.mock("@codex/ai-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@codex/ai-engine")>();
  return {
    ...actual,
    adventureSummaryService: { summarize: vi.fn() },
    adventureTurnGenerationService: {
      generate: vi.fn(),
      clearInteraction: vi.fn(),
      confirmInteraction: vi.fn(),
    },
  };
});
vi.mock("#lib/services/ai/session-bootstrap.js", () => ({
  ensureAiSession: ensureAiSessionMock,
}));

afterEach(() => {
  vi.clearAllMocks();
  ensureAiSessionMock.mockResolvedValue(undefined);
  bridgeState.ready = false;
});

describe("adventure generation adapter", () => {
  it("loads the local AI service only when generation is requested", async () => {
    const localGenerate = vi.fn().mockResolvedValue(completeProposal);
    const load = vi.fn().mockResolvedValue({
      adventureTurnGenerationService: { generate: localGenerate },
    });
    const service = defaultGenerationService(load as any);

    expect(load).not.toHaveBeenCalled();
    await expect(service.generate({ phase: "opening" } as any)).resolves.toBe(
      completeProposal,
    );
    expect(load).toHaveBeenCalledOnce();
    expect(localGenerate).toHaveBeenCalledOnce();
  });

  it("surfaces a failed lazy AI chunk load to the requesting action", async () => {
    const load = vi.fn().mockRejectedValue(new Error("chunk-unavailable"));
    const service = defaultGenerationService(load as any);

    await expect(service.generate({ phase: "opening" } as any)).rejects.toThrow(
      "chunk-unavailable",
    );
    expect(load).toHaveBeenCalledOnce();
  });

  it("uses the local service while the worker is unavailable", async () => {
    vi.mocked(adventureTurnGenerationService.generate).mockResolvedValue(
      completeProposal,
    );
    const request = { phase: "opening" } as any;
    expect(await defaultGenerationService().generate(request)).toBe(
      completeProposal,
    );
    expect(adventureTurnGenerationService.generate).toHaveBeenCalledWith(
      request,
      undefined,
    );
    await clearDefaultGenerationInteraction("session");
    expect(
      adventureTurnGenerationService.clearInteraction,
    ).toHaveBeenCalledWith("session");
    await confirmDefaultGenerationInteraction("session", 1);
    expect(
      adventureTurnGenerationService.confirmInteraction,
    ).toHaveBeenCalledWith("session", 1);
  });

  it("keeps callbacks and signals outside the cloneable worker request and forwards cancellation", async () => {
    bridgeState.ready = true;
    let finish!: (value: typeof completeProposal) => void;
    vi.mocked(oracleBridge.generateAdventureTurn).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }) as any,
    );
    const controller = new AbortController();
    const onNarration = vi.fn();
    const pending = defaultGenerationService().generate(
      { phase: "action", signal: controller.signal, onNarration } as any,
      { signal: controller.signal },
    );
    await vi.waitFor(() =>
      expect(oracleBridge.generateAdventureTurn).toHaveBeenCalledOnce(),
    );
    const [request, requestId, options, narration] = vi.mocked(
      oracleBridge.generateAdventureTurn,
    ).mock.calls[0];
    expect(request).toEqual({ phase: "action" });
    expect(options).toEqual({});
    expect(narration).toBe(onNarration);
    controller.abort();
    expect(oracleBridge.cancelAdventureTurn).toHaveBeenCalledWith(requestId);
    finish(completeProposal);
    await pending;
    await clearDefaultGenerationInteraction("session");
    expect(oracleBridge.clearAdventureInteraction).toHaveBeenCalledWith(
      "session",
    );
    await confirmDefaultGenerationInteraction("session", 1);
    expect(oracleBridge.confirmAdventureInteraction).toHaveBeenCalledWith(
      "session",
      1,
    );
  });

  it("registers the AI session before the first ready-worker generation", async () => {
    bridgeState.ready = true;
    const order: string[] = [];
    ensureAiSessionMock.mockImplementation(async () => {
      order.push("session");
    });
    vi.mocked(oracleBridge.generateAdventureTurn).mockImplementation(
      async () => {
        order.push("worker");
        return completeProposal;
      },
    );

    await expect(
      defaultGenerationService().generate({ phase: "opening" } as any),
    ).resolves.toBe(completeProposal);

    expect(order).toEqual(["session", "worker"]);
    expect(ensureAiSessionMock).toHaveBeenCalledOnce();
  });

  it("rejects an already cancelled request before contacting the worker", () => {
    bridgeState.ready = true;
    const controller = new AbortController();
    controller.abort();
    expect(abortReason(controller.signal)).toBe(controller.signal.reason);
    expect(() =>
      defaultGenerationService().generate({ signal: controller.signal } as any),
    ).toThrow("Cancelled");
    expect(oracleBridge.generateAdventureTurn).not.toHaveBeenCalled();
  });

  it("removes the abort listener after a worker failure", async () => {
    bridgeState.ready = true;
    vi.mocked(oracleBridge.generateAdventureTurn).mockRejectedValue(
      new Error("provider-failed"),
    );
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    await expect(
      defaultGenerationService().generate({} as any, {
        signal: controller.signal,
      }),
    ).rejects.toThrow("provider-failed");
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    controller.abort();
    expect(oracleBridge.cancelAdventureTurn).not.toHaveBeenCalled();
  });
});

it.each([false, true])(
  "delivers freshly grounded sources with worker ready=%s",
  async (ready) => {
    const { AdventureGroundingService } =
      await import("#lib/services/adventure/adventure-grounding-service.js");
    const { initialSession } = await import("../adventure-session");
    const { startInput } = await import("./adventure-fixtures");
    bridgeState.ready = ready;
    vi.mocked(adventureTurnGenerationService.generate).mockResolvedValue(
      completeProposal,
    );
    vi.mocked(oracleBridge.generateAdventureTurn).mockResolvedValue(
      completeProposal,
    );
    const sources = [
      {
        recordId: "town",
        displayName: "Town",
        content: "Known town.",
        role: "turn-source" as const,
      },
    ];
    const service = new AdventureGroundingService({
      resolveAnchors: async () => [],
      resolveOpeningRelevant: async () => sources,
      resolveActionRelevant: async () => sources,
    });
    await service.wrap(defaultGenerationService()).generate({
      session: initialSession({
        ...startInput,
        now: "2026-11-03T12:00:00Z",
        idGenerator: () => "session",
      }),
      phase: "opening",
      anchors: [],
      relevant: [],
    });
    const call = ready
      ? vi.mocked(oracleBridge.generateAdventureTurn).mock.calls[0]
      : vi.mocked(adventureTurnGenerationService.generate).mock.calls[0];
    expect(call[0]).toMatchObject({ anchors: [], relevant: sources });
  },
);

describe("story summary adapter", () => {
  const request = { turns: [], throughSequence: 3 } as never;
  const result = { text: "Notes.", throughSequence: 3 };

  it("uses the local service while the worker is unavailable", async () => {
    vi.mocked(adventureSummaryService.summarize).mockResolvedValue(result);
    await expect(defaultSummaryService().summarize(request)).resolves.toEqual(
      result,
    );
    expect(oracleBridge.summarizeAdventure).not.toHaveBeenCalled();
  });

  it("sends a plain snapshot to the worker without the signal", async () => {
    bridgeState.ready = true;
    vi.mocked(oracleBridge.summarizeAdventure).mockResolvedValue(result);
    const controller = new AbortController();
    await expect(
      defaultSummaryService().summarize(request, { signal: controller.signal }),
    ).resolves.toEqual(result);
    const [sent, requestId, options] = vi.mocked(
      oracleBridge.summarizeAdventure,
    ).mock.calls[0]!;
    expect(sent).toEqual(request);
    expect(requestId).toMatch(/^summary-/);
    expect(options).not.toHaveProperty("signal");
    expect(adventureSummaryService.summarize).not.toHaveBeenCalled();
  });

  it("cancels the worker request when the caller aborts", async () => {
    bridgeState.ready = true;
    vi.mocked(oracleBridge.summarizeAdventure).mockImplementation(
      () => new Promise(() => {}),
    );
    const controller = new AbortController();
    void defaultSummaryService().summarize(request, {
      signal: controller.signal,
    });
    await vi.waitFor(() =>
      expect(oracleBridge.summarizeAdventure).toHaveBeenCalledOnce(),
    );
    controller.abort();
    expect(oracleBridge.cancelAdventureTurn).toHaveBeenCalledWith(
      vi.mocked(oracleBridge.summarizeAdventure).mock.calls[0]![1],
    );
  });
});

describe("createAdventureVaultToolExecutor", () => {
  it("rejects tool calls and mid-hydration reads when the active vault switches", async () => {
    const vaultAEntity = {
      id: "ent-a",
      title: "Vault A Harbor",
      type: "location",
      content: "Safe dock.",
      lore: "Vault A secret.",
      contentLoaded: false,
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const vaultBEntity = {
      id: "ent-a",
      title: "Vault B Citadel",
      type: "location",
      content: "Forbidden cross-vault content.",
      lore: "Vault B private lore.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;

    const vaultSource: any = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities: { "ent-a": vaultAEntity },
      allEntities: [vaultAEntity],
      inboundConnections: {},
      defaultVisibility: "visible",
      isGuest: false,
      loadEntityContent: vi.fn(async () => {
        // Simulate switching to Vault B while lazy hydration is awaiting.
        vaultSource.activeVaultId = "vault-b";
        vaultSource.entities = { "ent-a": vaultBEntity };
        vaultSource.allEntities = [vaultBEntity];
      }),
    };

    const executor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
    );

    await expect(
      executor({ name: "get_entity", args: { id: "ent-a" } }),
    ).rejects.toMatchObject({ name: "AbortError" });

    // Subsequent calls after the switch are also rejected immediately.
    await expect(
      executor({ name: "search_vault", args: { query: "Citadel" } }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("bounds connection examination to 200 edges", async () => {
    const targetIds = Array.from({ length: 220 }, (_, i) => `target-${i}`);
    const hub = {
      id: "hub",
      title: "Hub",
      type: "location",
      content: "Central node.",
      connections: targetIds.map((target) => ({
        target,
        type: "related",
        strength: 1,
      })),
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const entities: Record<string, any> = { hub };
    // Only the last 10 targets exist in vault; with a 200-edge cap they are never reached.
    for (let i = 210; i < 220; i++) {
      entities[`target-${i}`] = {
        id: `target-${i}`,
        title: `Target ${i}`,
        type: "note",
        content: "",
        connections: [],
        visibility: "visible",
        labels: [],
        status: "active",
      };
    }
    const vaultSource = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities,
      allEntities: Object.values(entities),
      inboundConnections: {},
      defaultVisibility: "visible" as const,
      isGuest: false,
    };

    const executor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
    );
    const res = await executor({
      name: "get_connections",
      args: { id: "hub" },
    });
    expect(res.ok).toBe(true);
    expect(res.response.connections).toEqual([]);
    expect(res.response.truncated).toBe(true);
  });

  it("returns not found instead of stale preview text when lazy hydration fails and leaves contentLoaded false", async () => {
    const previewEntity = {
      id: "ent-lazy",
      title: "Sunken Archive",
      type: "location",
      content: "Stale cache preview.",
      lore: "Stale preview lore.",
      contentLoaded: false,
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;

    const vaultSource = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities: { "ent-lazy": previewEntity },
      allEntities: [previewEntity],
      inboundConnections: {},
      defaultVisibility: "visible" as const,
      isGuest: false,
      loadEntityContent: vi.fn(async () => {
        // Simulates EntityContentLoader catching an OPFS read error and leaving contentLoaded: false.
      }),
      isContentLoaded: vi.fn(() => false),
    };

    const executor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
    );
    const res = await executor({
      name: "get_entity",
      args: { id: "ent-lazy" },
    });
    expect(vaultSource.loadEntityContent).toHaveBeenCalledWith("ent-lazy");
    expect(res).toMatchObject({
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    });
  });

  it("supports real multi-hop lookup for >256-char IDs and enforces player-visible projection", async () => {
    const longId = `loc-${"a".repeat(310)}`;
    const longPeerId = `npc-${"b".repeat(310)}`;
    const anchorLoc = {
      id: longId,
      title: "North Breakwater",
      type: "location",
      content: "Stone seawall.",
      lore: "GM-SECRET: Smuggler cave beneath pier.",
      connections: [
        {
          target: longPeerId,
          type: "related",
          strength: 1,
          label: "tended by",
        },
        {
          target: "hid-cellar",
          type: "related",
          strength: 1,
          hidden: true,
          label: "secret trapdoor",
        },
      ],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const peerNpc = {
      id: longPeerId,
      title: "Lantern Warden",
      type: "character",
      content: "Stub preview.",
      lore: "Stub lore.",
      contentLoaded: false,
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const hiddenCellar = {
      id: "hid-cellar",
      title: "Hidden Cellar",
      type: "SecretBase",
      content: "Vaulted tunnel.",
      lore: "Q",
      connections: [],
      visibility: "hidden",
      labels: ["hidden"],
      status: "active",
    } as any;
    const entities: Record<string, any> = {
      [longId]: anchorLoc,
      [longPeerId]: peerNpc,
      "hid-cellar": hiddenCellar,
    };
    const vaultSource = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities,
      allEntities: Object.values(entities),
      inboundConnections: {},
      defaultVisibility: "visible" as const,
      isGuest: false,
      loadEntityContent: vi.fn(async (id: string) => {
        if (id === longPeerId) {
          peerNpc.content = "Keeps the oil lamps lit.";
          peerNpc.lore = "GM-SECRET: Stole the harbour seal.";
          peerNpc.contentLoaded = true;
        }
      }),
      isContentLoaded: (id: string) => entities[id]?.contentLoaded !== false,
    };

    const executor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
    );

    const searchRes = await executor({
      name: "search_vault",
      args: { query: "Breakwater" },
    });
    const rootHandle = (searchRes.response.results as Array<{ id: string }>)[0]!
      .id;
    expect(rootHandle.length).toBeLessThanOrEqual(256);

    const connRes = await executor({
      name: "get_connections",
      args: { id: rootHandle },
    });
    expect(connRes.response.connections).toHaveLength(1);
    const peerHandle = (
      connRes.response.connections as Array<{ id: string }>
    )[0]!.id;
    expect(peerHandle.length).toBeLessThanOrEqual(256);

    const entityRes = await executor({
      name: "get_entity",
      args: { id: peerHandle },
    });
    expect(vaultSource.loadEntityContent).toHaveBeenCalledWith(longPeerId);
    expect(entityRes.ok).toBe(true);
    expect(entityRes.privateLore).toBeUndefined();
    expect(entityRes.gmOnlyTexts).toBeUndefined();
    expect(entityRes.response.content).toBe("Keeps the oil lamps lit.");
    expect(String(entityRes.response.content)).not.toContain("GM-SECRET");

    const pollutedSearch = {
      search: vi
        .fn()
        .mockResolvedValue([{ id: longId, score: 1, matchType: "content" }]),
    };
    const safeExecutor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      pollutedSearch,
    );
    const loreProbe = await safeExecutor({
      name: "search_vault",
      args: { query: "Smuggler cave" },
    });
    expect(pollutedSearch.search).not.toHaveBeenCalled();
    expect(loreProbe.response.results).toEqual([]);

    const hiddenRes = await executor({
      name: "get_entity",
      args: { id: "hid-cellar" },
    });
    expect(hiddenRes).toMatchObject({
      ok: false,
      response: { error: "Not found" },
    });
  });

  it("withholds drafts, reports, and boundary-spanning dangling links across executor calls", async () => {
    const draftEntity = {
      id: "draft-1",
      title: "Secret Ambush Plan",
      type: "note",
      content: "Ambush at dawn.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "draft",
    } as any;
    const reportEntity = {
      id: "report-1",
      title: "GM Campaign Report",
      type: "note",
      kind: "report",
      content: "GM summary notes.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const prefix = "W".repeat(7_988);
    const crossingDoc = {
      id: "doc-cross",
      title: "Harbour Charter",
      type: "note",
      content: `${prefix}[Secret Ambush Plan](draft-1) trailing clause`,
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const entities = {
      "draft-1": draftEntity,
      "report-1": reportEntity,
      "doc-cross": crossingDoc,
    };
    const vaultSource = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities,
      allEntities: Object.values(entities),
      inboundConnections: {},
      defaultVisibility: "visible" as const,
      isGuest: false,
    };

    const executor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
    );

    const draftSearch = await executor({
      name: "search_vault",
      args: { query: "Ambush" },
    });
    expect(draftSearch.response.results).toEqual([]);

    const reportGet = await executor({
      name: "get_entity",
      args: { id: "report-1" },
    });
    expect(reportGet).toMatchObject({
      ok: false,
      response: { error: "Not found" },
    });

    const docGet = await executor({
      name: "get_entity",
      args: { id: "doc-cross" },
    });
    expect(docGet.ok).toBe(true);
    expect(String(docGet.response.content).length).toBeLessThanOrEqual(8_000);
    expect(String(docGet.response.content)).toContain("[Redacted]");
    expect(String(docGet.response.content)).not.toContain("draft-1");
    expect(String(docGet.response.content)).not.toContain("Secret Ambush Plan");
  });

  it("enforces the session world period without exposing event prose and preserves long (>1024 char) boundary redaction", async () => {
    const { DEFAULT_CALENDAR } = await import("chronology-engine");
    const longDraftTitle = `Secret Coup ${"z".repeat(1_500)}`;
    const draftCoup = {
      id: "draft-coup",
      title: "Draft Coup",
      type: "note",
      content: "Secret.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "draft",
    } as any;
    const undatedDock = {
      id: "loc-dock",
      title: "Timber Pier",
      type: "location",
      content: `${"p".repeat(7_990)}[${longDraftTitle}](draft-coup)`,
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const pastEvent = {
      id: "evt-600",
      title: "Pier Charter",
      type: "event",
      date: { year: 600 },
      content:
        "Chartered in 600; in 650 King Malgor burns the western pier and [Future Siege](evt-650) begins.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const futureEvent = {
      id: "evt-650",
      title: "Future Siege",
      type: "event",
      date: { year: 650 },
      content: "In 650 the black fleet burns the harbour.",
      connections: [],
      visibility: "visible",
      labels: [],
      status: "active",
    } as any;
    const entities = {
      "draft-coup": draftCoup,
      "loc-dock": undatedDock,
      "evt-600": pastEvent,
      "evt-650": futureEvent,
    };
    const vaultSource = {
      activeVaultId: "vault-a",
      isInitialized: true,
      selectedEntityId: null,
      entities,
      allEntities: Object.values(entities),
      inboundConnections: {},
      defaultVisibility: "visible" as const,
      isGuest: false,
    };

    // Undated executor still sanitizes and redacts >1024-char dangling links at the output cut.
    const undatedExecutor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
    );
    const dockGet = await undatedExecutor({
      name: "get_entity",
      args: { id: "loc-dock" },
    });
    expect(dockGet.ok).toBe(true);
    const dockBody = String(dockGet.response.content);
    expect(dockBody.length).toBeLessThanOrEqual(8_000);
    expect(dockBody).not.toContain("Secret Coup");
    expect(dockBody).not.toContain("draft-coup");

    const datedSession = {
      id: "sess-1",
      vaultId: "vault-a",
      worldEntry: {
        at: { year: 618 },
        location: { kind: "provisional", name: "Port" },
      },
      worldTime: { elapsedMinutes: 0 },
    } as any;

    const datedExecutor = createAdventureVaultToolExecutor(
      "vault-a",
      vaultSource,
      null,
      undefined,
      datedSession,
      () => DEFAULT_CALENDAR,
    );

    const futureSearch = await datedExecutor({
      name: "search_vault",
      args: { query: "black fleet" },
    });
    expect(futureSearch.response.results).toEqual([]);

    const spoilerProseSearch = await datedExecutor({
      name: "search_vault",
      args: { query: "Malgor" },
    });
    expect(spoilerProseSearch.response.results).toEqual([]);

    const futureGet = await datedExecutor({
      name: "get_entity",
      args: { id: "evt-650" },
    });
    expect(futureGet).toMatchObject({
      ok: false,
      response: { error: "Not found" },
    });

    const pastGet = await datedExecutor({
      name: "get_entity",
      args: { id: "evt-600" },
    });
    expect(pastGet.ok).toBe(true);
    const body = String(pastGet.response.content);
    expect(body).toContain("[Period applicability: historical]");
    expect(body).toContain("Pier Charter (event");
    expect(body).not.toContain("Malgor");
    expect(body).not.toContain("Future Siege");
    expect(body).not.toContain("evt-650");
  });
});

describe("createEligibleAdventureVaultToolExecutor", () => {
  const visibleEntity = {
    id: "loc-harbour",
    title: "North Harbour",
    type: "location",
    content: "Granite breakwater.",
    connections: [],
    visibility: "visible",
    labels: [],
    status: "active",
  } as any;

  it("returns undefined for uninitialized, mismatched, empty, secret-only, or future-only vaults", () => {
    expect(
      createEligibleAdventureVaultToolExecutor("vault-a", {
        activeVaultId: "vault-a",
        isInitialized: false,
        entities: { "loc-harbour": visibleEntity },
        allEntities: [visibleEntity],
      }),
    ).toBeUndefined();

    expect(
      createEligibleAdventureVaultToolExecutor("vault-a", {
        activeVaultId: "vault-b",
        isInitialized: true,
        entities: { "loc-harbour": visibleEntity },
        allEntities: [visibleEntity],
      }),
    ).toBeUndefined();

    expect(
      createEligibleAdventureVaultToolExecutor("vault-a", {
        activeVaultId: "vault-a",
        isInitialized: true,
        entities: {},
        allEntities: [],
      }),
    ).toBeUndefined();

    const secretOnly = {
      "hid-1": {
        id: "hid-1",
        title: "Secret Vault",
        type: "location",
        content: "Hidden.",
        connections: [],
        visibility: "hidden",
        labels: ["hidden"],
        status: "active",
      } as any,
      "gm-1": {
        id: "gm-1",
        title: "GM Plot",
        type: "note",
        content: "Secret.",
        connections: [],
        visibility: "gm-only",
        labels: [],
        status: "active",
      } as any,
      "draft-1": {
        id: "draft-1",
        title: "Draft Note",
        type: "note",
        content: "Unfinished.",
        connections: [],
        visibility: "visible",
        labels: [],
        status: "draft",
      } as any,
    };
    expect(
      createEligibleAdventureVaultToolExecutor("vault-a", {
        activeVaultId: "vault-a",
        isInitialized: true,
        entities: secretOnly,
        allEntities: Object.values(secretOnly),
      }),
    ).toBeUndefined();

    const futureOnly = {
      "evt-650": {
        id: "evt-650",
        title: "Future Event",
        type: "event",
        date: { year: 650 },
        content: "Future siege.",
        connections: [],
        visibility: "visible",
        labels: [],
        status: "active",
      } as any,
    };
    expect(
      createEligibleAdventureVaultToolExecutor(
        "vault-a",
        {
          activeVaultId: "vault-a",
          isInitialized: true,
          entities: futureOnly,
          allEntities: Object.values(futureOnly),
        },
        undefined,
        {
          id: "sess-1",
          vaultId: "vault-a",
          worldEntry: {
            at: { year: 618 },
            location: { kind: "provisional", name: "Port" },
          },
          worldTime: { elapsedMinutes: 0 },
        } as any,
      ),
    ).toBeUndefined();
  });

  it("returns an executor for populated player-safe vaults and respects authorizedEntityIds", async () => {
    const hiddenEntity = {
      id: "hid-1",
      title: "Authorised Clue",
      type: "note",
      content: "Player discovered clue.",
      connections: [],
      visibility: "hidden",
      labels: [],
      status: "active",
    } as any;

    const populatedExecutor = createEligibleAdventureVaultToolExecutor(
      "vault-a",
      {
        activeVaultId: "vault-a",
        isInitialized: true,
        entities: { "loc-harbour": visibleEntity },
        allEntities: [visibleEntity],
      },
    );
    expect(populatedExecutor).toBeTypeOf("function");

    const authorizedExecutor = createEligibleAdventureVaultToolExecutor(
      "vault-a",
      {
        activeVaultId: "vault-a",
        isInitialized: true,
        entities: { "hid-1": hiddenEntity },
        allEntities: [hiddenEntity],
        defaultVisibility: "hidden",
      },
      new Set(["hid-1"]),
    );
    expect(authorizedExecutor).toBeTypeOf("function");
    const res = await authorizedExecutor!({
      name: "get_entity",
      args: { id: "hid-1" },
    });
    expect(res.ok).toBe(true);
    expect(res.response.title).toBe("Authorised Clue");
  });
});
