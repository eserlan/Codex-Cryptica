import { describe, expect, it, vi } from "vitest";
import type {
  Entity,
  TextGenerationToolTurnRequest,
  VaultMinimal,
} from "schema";
import {
  DefaultAIClientManager,
  DefaultTextGenerationService,
} from "@codex/ai-engine";
import { VAULT_TOOL_DECLARATIONS } from "@codex/ai-engine/vault-tools";
import {
  PROPOSER_MAX_TOOL_ROUNDS,
  analyzeEntityConnectionsWithTools,
  createProposerVaultToolDeps,
  filterPersistableProposals,
} from "./proposer-analysis";
import { ProposerBridge } from "../cloud-bridge/proposer-bridge";
import { createProposerWorkerHandler } from "../workers/proposer.worker";

function makeEntity(
  overrides: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "character",
    content: "",
    lore: "",
    aliases: [],
    connections: [],
    visibility: "visible",
    labels: [],
    status: "active",
    ...overrides,
  } as Entity;
}

function makeVault(
  entities: Entity[],
  opts: {
    isGuest?: boolean;
    defaultVisibility?: "visible" | "hidden";
    inboundConnections?: Record<string, any[]>;
    selectedEntityId?: string | null;
  } = {},
): VaultMinimal {
  const map: Record<string, Entity> = {};
  for (const e of entities) {
    map[e.id] = e;
  }
  return {
    activeVaultId: "vault-1",
    selectedEntityId: opts.selectedEntityId ?? null,
    entities: map,
    allEntities: entities,
    inboundConnections: opts.inboundConnections ?? {},
    defaultVisibility: opts.defaultVisibility ?? "visible",
    isGuest: opts.isGuest ?? false,
  };
}

describe("proposer-analysis", () => {
  it("discovers 2-hop implied connections and passes exact VAULT_TOOL_DECLARATIONS shape", async () => {
    const kaelen = makeEntity({
      id: "lord-kaelen",
      title: "Lord Kaelen",
      content: "Commander of the Silver Watch on the northern frontier.",
      connections: [
        {
          target: "silver-watch",
          type: "part_of",
          strength: 1,
          label: "Commands",
        },
      ],
    });
    const silverWatch = makeEntity({
      id: "silver-watch",
      title: "Silver Watch",
      type: "faction",
      content: "Border garrison sworn to defend the Iron Citadel.",
      connections: [
        {
          target: "iron-citadel",
          type: "located_in",
          strength: 1,
          label: "Defends",
        },
      ],
    });
    const ironCitadel = makeEntity({
      id: "iron-citadel",
      title: "Iron Citadel",
      type: "location",
      content: "Fortress guarding the northern pass.",
    });
    const vault = makeVault([kaelen, silverWatch, ironCitadel]);

    const generateToolTurn = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          { name: "get_connections", args: { id: "lord-kaelen" } },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [{ name: "get_entity", args: { id: "silver-watch" } }],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          connections: [
            {
              targetId: "iron-citadel",
              type: "located_in",
              label: "Guards Fortress",
              reason:
                "Kaelen commands the Silver Watch which defends the Iron Citadel.",
              context: "Commander of the Silver Watch",
              confidence: 0.88,
            },
            // Redundant already-connected neighbour must still be rejected
            {
              targetId: "silver-watch",
              type: "part_of",
              label: "Commands",
              reason: "Already connected",
              context: "Silver Watch",
              confidence: 0.99,
            },
          ],
        }),
      });

    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "key",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "lord-kaelen",
      entity: kaelen,
      vault,
      history: [],
      generateToolTurn,
      now: () => 1000,
    });

    expect(PROPOSER_MAX_TOOL_ROUNDS).toBe(2);
    expect(generateToolTurn).toHaveBeenCalledTimes(3);
    expect(generateToolTurn.mock.calls[0][0].tools).toEqual([
      { functionDeclarations: VAULT_TOOL_DECLARATIONS },
    ]);
    expect(generateToolTurn.mock.calls[1][0].tools).toEqual([
      { functionDeclarations: VAULT_TOOL_DECLARATIONS },
    ]);
    // Hop cap reached (2 rounds): final synthesis turn omits tools
    expect(generateToolTurn.mock.calls[2][0].tools).toBeUndefined();

    expect(proposals).toEqual([
      {
        id: "vault-1:lord-kaelen:iron-citadel",
        vaultId: "vault-1",
        sourceId: "lord-kaelen",
        targetId: "iron-citadel",
        type: "located_in",
        label: "Guards Fortress",
        reason:
          "Kaelen commands the Silver Watch which defends the Iron Citadel.",
        context: "Commander of the Silver Watch",
        confidence: 0.88,
        status: "pending",
        timestamp: 1000,
      },
    ]);
  });

  it("enforces hop cap of 2 rounds even when model keeps requesting tools", async () => {
    const source = makeEntity({
      id: "s",
      title: "Source",
      content: "Investigates ancient ruins.",
    });
    const target = makeEntity({
      id: "t",
      title: "Ruins",
      content: "Ancient stone ruins.",
    });
    const vault = makeVault([source, target]);

    const generateToolTurn = vi.fn(
      async (req: TextGenerationToolTurnRequest) => {
        if (!req.tools) {
          return {
            text: JSON.stringify({
              connections: [
                {
                  targetId: "t",
                  type: "related_to",
                  label: "Explores",
                  reason: "Mentions ruins",
                  context: "ancient ruins",
                  confidence: 0.85,
                },
              ],
            }),
          };
        }
        return {
          functionCalls: [{ name: "search_vault", args: { query: "ruins" } }],
        };
      },
    );

    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "s",
      entity: source,
      vault,
      history: [],
      generateToolTurn,
    });

    expect(generateToolTurn).toHaveBeenCalledTimes(3);
    expect(generateToolTurn.mock.calls[0][0].tools).toBeDefined();
    expect(generateToolTurn.mock.calls[1][0].tools).toBeDefined();
    expect(generateToolTurn.mock.calls[2][0].tools).toBeUndefined();
    expect(proposals).toHaveLength(1);
    expect(proposals[0].targetId).toBe("t");
  });

  it("enforces isRetrievalEntityVisible in guest mode across prompts, targets, and tool calls", async () => {
    const publicSrc = makeEntity({
      id: "pub-src",
      title: "Public Scholar",
      content: "Studies ancient maps.",
      lore: "GM SECRET: Secretly works with the Obsidian Mask.",
      visibility: "visible",
      connections: [
        { target: "secret-conn", type: "ally", strength: 1, hidden: true },
        { target: "pub-neighbour", type: "ally", strength: 1 },
      ],
    });
    const pubNeighbour = makeEntity({
      id: "pub-neighbour",
      title: "Guild Archive",
      content: "Public library.",
      visibility: "visible",
    });
    const hiddenTarget = makeEntity({
      id: "secret-conn",
      title: "Shadow Cabal",
      content: "Secret cabal.",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const visibleCandidate = makeEntity({
      id: "pub-cand",
      title: "Cartographer Guild",
      content: "Draws regional maps.",
      visibility: "visible",
    });
    const vault = makeVault(
      [publicSrc, pubNeighbour, hiddenTarget, visibleCandidate],
      { isGuest: true },
    );
    const searchService = {
      search: vi.fn().mockResolvedValue([{ id: "secret-conn" }]),
    };

    const capturedToolResponses: any[] = [];
    const generateToolTurn = vi
      .fn()
      .mockImplementationOnce(async (req: TextGenerationToolTurnRequest) => {
        // Prompt must not include GM lore or hidden targets/neighbours
        const promptText = req.messages[0].content;
        expect(promptText).not.toContain("GM SECRET");
        expect(promptText).not.toContain("Shadow Cabal");
        expect(promptText).not.toContain("secret-conn");
        expect(promptText).toContain("Guild Archive");
        expect(promptText).toContain("Cartographer Guild");
        return {
          functionCalls: [
            { name: "get_entity", args: { id: "secret-conn" } },
            { name: "get_entity", args: { id: "pub-src" } },
            { name: "search_vault", args: { query: "Shadow" } },
          ],
        };
      })
      .mockImplementationOnce(async (req: TextGenerationToolTurnRequest) => {
        capturedToolResponses.push(req.messages.at(-1)?.parts);
        return {
          text: JSON.stringify({
            connections: [
              // Model tries to propose hidden target: must be dropped
              {
                targetId: "secret-conn",
                type: "enemy",
                reason: "Hidden",
                context: "maps",
                confidence: 0.95,
              },
              {
                targetId: "pub-cand",
                type: "related_to",
                label: "Uses Maps",
                reason: "Scholar studies maps drawn by the guild.",
                context: "ancient maps",
                confidence: 0.85,
              },
            ],
          }),
        };
      });

    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "pub-src",
      entity: publicSrc,
      vault,
      history: [],
      searchService,
      generateToolTurn,
    });

    expect(searchService.search).not.toHaveBeenCalled();
    expect(capturedToolResponses[0]).toEqual([
      {
        functionResponse: {
          name: "get_entity",
          response: { error: "Not found" },
        },
      },
      {
        functionResponse: {
          name: "get_entity",
          response: {
            id: "pub-src",
            title: "Public Scholar",
            type: "character",
            aliases: [],
            content: "Studies ancient maps.",
          },
        },
      },
      {
        functionResponse: {
          name: "search_vault",
          response: { results: [] },
        },
      },
    ]);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].targetId).toBe("pub-cand");
  });

  it("degrades gracefully on invalid tool calls, thrown search errors, and exhausted char budget", async () => {
    const source = makeEntity({
      id: "s",
      title: "Source",
      content: "Mentions Harbor.",
    });
    const harbor = makeEntity({
      id: "harbor",
      title: "Old Harbor",
      content: "Bustling port.",
    });
    const vault = makeVault([source, harbor]);
    const searchService = {
      search: vi.fn().mockRejectedValue(new Error("Search worker crashed")),
    };

    const generateToolTurn = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          { name: "mutate_vault", args: { id: "harbor" } },
          { name: "search_vault", args: { query: "Harbor" } },
        ],
      })
      .mockImplementationOnce(async (req: TextGenerationToolTurnRequest) => {
        const parts = req.messages.at(-1)?.parts as any[];
        expect(parts[0].functionResponse.response).toEqual({
          error: "Unknown tool: mutate_vault",
        });
        expect(parts[1].functionResponse.response).toEqual({
          error: "Search worker crashed",
        });
        return {
          text: JSON.stringify({
            connections: [
              {
                targetId: "harbor",
                type: "located_in",
                label: "Docked At",
                reason: "Mentions Harbor",
                context: "Harbor",
                confidence: 0.82,
              },
            ],
          }),
        };
      });

    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "s",
      entity: source,
      vault,
      history: [],
      searchService,
      generateToolTurn,
    });

    expect(proposals).toHaveLength(1);
    expect(proposals[0].targetId).toBe("harbor");

    // Exhausted char budget degrades gracefully to []
    const budgetExceeded = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "s",
      entity: source,
      vault,
      history: [],
      maxToolResponseChars: 10,
      generateToolTurn: vi.fn().mockResolvedValue({
        functionCalls: [{ name: "get_entity", args: { id: "harbor" } }],
      }),
    });
    expect(budgetExceeded).toEqual([]);
  });

  it("aborts cleanly when AbortSignal fires before or during analysis", async () => {
    const source = makeEntity({
      id: "s",
      title: "Source",
      content: "Some lore.",
    });
    const target = makeEntity({ id: "t", title: "Target" });
    const vault = makeVault([source, target]);

    const preAborted = new AbortController();
    preAborted.abort();
    const neverCalled = vi.fn();

    await expect(
      analyzeEntityConnectionsWithTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        vaultId: "vault-1",
        entityId: "s",
        entity: source,
        vault,
        history: [],
        signal: preAborted.signal,
        generateToolTurn: neverCalled,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(neverCalled).not.toHaveBeenCalled();

    const midFlight = new AbortController();
    const pendingTurn = vi.fn(() => new Promise<never>(() => {}));
    const run = analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "s",
      entity: source,
      vault,
      history: [],
      signal: midFlight.signal,
      generateToolTurn: pendingTurn,
    });

    await Promise.resolve();
    expect(pendingTurn).toHaveBeenCalledOnce();
    midFlight.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
  });

  it("handles 450 vault entities cleanly within bounded work", async () => {
    const entities: Entity[] = [
      makeEntity({
        id: "src",
        title: "Hero",
        content: "Seeks the Obsidian Crown.",
        connections: [{ target: "e-1", type: "ally", strength: 1 }],
      }),
    ];
    for (let i = 1; i <= 450; i++) {
      entities.push(
        makeEntity({
          id: `e-${i}`,
          title: i === 450 ? "Obsidian Crown" : `Entity ${i}`,
          content: `Lore for ${i}`,
        }),
      );
    }
    const vault = makeVault(entities, {
      inboundConnections: { src: [{ sourceId: "e-2", connection: {} }] },
    });

    const started = performance.now();
    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "src",
      entity: entities[0],
      vault,
      history: [],
      generateToolTurn: async () => ({
        text: JSON.stringify({
          connections: [
            {
              targetId: "e-450",
              type: "related_to",
              label: "Seeks",
              reason: "Explicit mention",
              context: "Obsidian Crown",
              confidence: 0.9,
            },
            {
              targetId: "e-1",
              type: "ally",
              reason: "Outbound duplicate",
              context: "e-1",
              confidence: 0.99,
            },
            {
              targetId: "e-2",
              type: "ally",
              reason: "Inbound duplicate",
              context: "e-2",
              confidence: 0.99,
            },
          ],
        }),
      }),
    });
    const elapsedMs = performance.now() - started;

    expect(elapsedMs).toBeLessThan(200);
    expect(proposals.map((p) => p.targetId)).toEqual(["e-450"]);
  });

  it("cross-layer contract: wires exact tools payload through ProposerBridge, worker handler, TextGenerationService, and proxy fetch", async () => {
    const kaelen = makeEntity({
      id: "kaelen",
      title: "Lord Kaelen",
      content: "Commander of the Silver Watch.",
      connections: [
        { target: "watch", type: "part_of", strength: 1, label: "Commands" },
      ],
    });
    const watch = makeEntity({
      id: "watch",
      title: "Silver Watch",
      content: "Sworn to defend the Iron Citadel.",
      connections: [
        {
          target: "citadel",
          type: "located_in",
          strength: 1,
          label: "Defends",
        },
      ],
    });
    const citadel = makeEntity({
      id: "citadel",
      title: "Iron Citadel",
      content: "Northern fortress.",
    });
    const vault = makeVault([kaelen, watch, citadel]);

    const sentPayloads: any[] = [];
    const fakeFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(init?.body as string);
        sentPayloads.push(body);

        if (sentPayloads.length === 1) {
          return new Response(
            JSON.stringify({
              content: "",
              modelKey: "gemini-flash-lite",
              functionCalls: [
                { name: "get_connections", args: { id: "kaelen" } },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (sentPayloads.length === 2) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: {
                          name: "get_entity",
                          args: { id: "watch" },
                        },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        connections: [
                          {
                            targetId: "citadel",
                            type: "located_in",
                            label: "Garrisons",
                            reason: "2-hop link via Silver Watch",
                            context: "Commander of the Silver Watch",
                            confidence: 0.9,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );

    const clientManager = new DefaultAIClientManager(
      fakeFetch as unknown as typeof fetch,
    );
    const textGeneration = new DefaultTextGenerationService(clientManager);

    const fakeWorker: any = {
      onmessage: null,
      terminate: vi.fn(),
      postMessage: vi.fn(),
    };
    const handler = createProposerWorkerHandler({
      postMessage: (message) => fakeWorker.onmessage?.({ data: message }),
      textGeneration,
    });
    fakeWorker.postMessage.mockImplementation((msg: unknown) => {
      void handler({ data: msg } as MessageEvent);
    });
    const bridge = new ProposerBridge({ worker: fakeWorker });

    const proposals = await analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "kaelen",
      entity: kaelen,
      vault,
      history: [],
      generateToolTurn: (req) => bridge.generateToolTurn(req),
    });

    expect(sentPayloads).toHaveLength(3);
    // Round 1 (operation pipeline) & Round 2 (legacy passthrough) must both send exact shape
    expect(sentPayloads[0].tools).toEqual([
      { functionDeclarations: VAULT_TOOL_DECLARATIONS },
    ]);
    expect(sentPayloads[1].tools).toEqual([
      { functionDeclarations: VAULT_TOOL_DECLARATIONS },
    ]);
    // Round 3 (hop cap reached) must omit tools
    expect(sentPayloads[2].tools).toBeUndefined();
    expect(proposals).toHaveLength(1);
    expect(proposals[0].targetId).toBe("citadel");
  });

  it("cross-layer contract: propagates AbortSignal through ProposerBridge and worker handler all the way to fetch", async () => {
    const kaelen = makeEntity({
      id: "kaelen",
      title: "Lord Kaelen",
      content: "Commander of the Silver Watch.",
    });
    const citadel = makeEntity({
      id: "citadel",
      title: "Iron Citadel",
      content: "Northern fortress.",
    });
    const vault = makeVault([kaelen, citadel]);

    let capturedFetchSignal: AbortSignal | undefined;
    const hangingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          capturedFetchSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Fetch aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );

    const clientManager = new DefaultAIClientManager(
      hangingFetch as unknown as typeof fetch,
    );
    const textGeneration = new DefaultTextGenerationService(clientManager);
    const fakeWorker: any = {
      onmessage: null,
      terminate: vi.fn(),
      postMessage: vi.fn(),
    };
    const handler = createProposerWorkerHandler({
      postMessage: (message) => fakeWorker.onmessage?.({ data: message }),
      textGeneration,
    });
    fakeWorker.postMessage.mockImplementation((msg: unknown) => {
      void handler({ data: msg } as MessageEvent);
    });
    const bridge = new ProposerBridge({ worker: fakeWorker });

    const controller = new AbortController();
    const run = analyzeEntityConnectionsWithTools({
      apiKey: "",
      modelName: "gemini-3.5-flash-lite",
      vaultId: "vault-1",
      entityId: "kaelen",
      entity: kaelen,
      vault,
      history: [],
      signal: controller.signal,
      generateToolTurn: (req) => bridge.generateToolTurn(req),
    });

    await vi.waitFor(() => expect(hangingFetch).toHaveBeenCalledOnce());
    expect(capturedFetchSignal?.aborted).toBe(false);

    controller.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(capturedFetchSignal?.aborted).toBe(true);
  });

  it("pins vault tool lookups to originating vault snapshot across mid-flight vault switches", async () => {
    const origEntity = makeEntity({
      id: "e1",
      title: "Origin Hero",
      content: "Origin lore",
    });
    const origEntities: Record<string, Entity> = { e1: origEntity };
    const loadSpy = vi.fn(async () => {
      // Simulate vault switching while loadEntityContent awaits
      vaultSource.activeVaultId = "vault-2";
      vaultSource.entities = {
        e1: makeEntity({
          id: "e1",
          title: "New Vault Secret",
          content: "MUST NOT LEAK",
          lore: "NEW VAULT LORE",
        }),
      };
    });
    const vaultSource: {
      activeVaultId?: string | null;
      entities?: Record<string, Entity>;
      loadEntityContent?: (id: string) => Promise<void>;
    } = {
      activeVaultId: "vault-1",
      entities: origEntities,
      loadEntityContent: loadSpy,
    };
    const vaultSnapshot = makeVault([origEntity]);
    const liveSearch = {
      search: vi.fn().mockResolvedValue([{ id: "e1", score: 1 }]),
    };

    const deps = createProposerVaultToolDeps({
      vaultSource,
      vaultId: "vault-1",
      vaultSnapshot,
      entitiesRef: origEntities,
      searchService: liveSearch,
    });

    // While snapshot still matches, lookups delegate normally
    expect(deps.getEntity("e1")?.title).toBe("Origin Hero");
    expect(await deps.searchService.search("Origin")).toEqual([
      { id: "e1", score: 1 },
    ]);
    // Switch occurs mid-await inside loadSpy -> must discard loaded content
    expect(await deps.loadEntityContent?.("e1")).toBeUndefined();
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // After switch, getEntity returns originating snapshot, loadEntityContent & search skip live calls
    expect(deps.getEntity("e1")?.title).toBe("Origin Hero");
    expect(deps.getEntity("e1")?.content).not.toBe("MUST NOT LEAK");
    expect(await deps.loadEntityContent?.("e1")).toBeUndefined();
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(await deps.searchService.search("Secret")).toEqual([]);
    expect(liveSearch.search).toHaveBeenCalledTimes(1);
  });

  it("filterPersistableProposals removes self links, live exclusions, and guest-hidden targets", () => {
    const liveEntity = makeEntity({
      id: "src",
      title: "Source",
      connections: [{ target: "already", type: "ally", strength: 1 }],
    });
    const hiddenTarget = makeEntity({
      id: "hidden-id",
      title: "Hidden",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const keepTarget = makeEntity({
      id: "keep-id",
      title: "Keep",
      visibility: "visible",
    });
    const vaultSnapshot = makeVault([liveEntity, hiddenTarget, keepTarget], {
      isGuest: true,
    });
    const base = {
      vaultId: "v1",
      sourceId: "src",
      type: "related_to",
      label: "Link",
      context: "ctx",
      reason: "rsn",
      confidence: 0.9,
      status: "pending" as const,
      timestamp: 1,
    };

    const filtered = filterPersistableProposals({
      liveEntity,
      inboundConnections: {},
      entityId: "src",
      history: [],
      proposals: [
        { ...base, id: "v1:src:src", targetId: "src" },
        { ...base, id: "v1:src:already", targetId: "already" },
        { ...base, id: "v1:src:hidden-id", targetId: "hidden-id" },
        { ...base, id: "v1:src:keep-id", targetId: "keep-id" },
      ],
      liveEntities: vaultSnapshot.entities,
      vaultSnapshot,
    });

    expect(filtered.map((p) => p.targetId)).toEqual(["keep-id"]);
  });
});
