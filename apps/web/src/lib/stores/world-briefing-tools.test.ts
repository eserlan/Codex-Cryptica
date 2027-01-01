import { describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import { DefaultTextGenerationService } from "@codex/ai-engine";
import { DefaultAIClientManager } from "@codex/ai-engine/client-manager";
import { VAULT_TOOL_DECLARATIONS } from "@codex/ai-engine/vault-tools";
import {
  MAX_WORLD_BRIEFING_HUBS,
  MAX_WORLD_BRIEFING_TOOL_ROUNDS,
  WORLD_BRIEFING_TOOL_CHAR_BUDGET,
  createBriefingVaultToolDeps,
  runBriefingWithVaultTools,
  selectTopVaultHubs,
  type BriefingVaultSource,
} from "./world-briefing-tools";

function makeEntity(
  overrides: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "location",
    content: "",
    connections: [],
    visibility: "visible",
    labels: [],
    status: "active",
    ...overrides,
  } as Entity;
}

function makeVaultSource(
  entities: Entity[],
  overrides: Partial<BriefingVaultSource> = {},
): BriefingVaultSource {
  const entitiesMap: Record<string, Entity> = {};
  for (const entity of entities) {
    entitiesMap[entity.id] = entity;
  }
  return {
    activeVaultId: "vault-1",
    selectedEntityId: null,
    entities: entitiesMap,
    allEntities: entities,
    inboundConnections: {},
    defaultVisibility: "visible",
    isGuest: false,
    ...overrides,
  };
}

describe("world-briefing-tools", () => {
  it("exposes bounded round and budget constants", () => {
    expect(MAX_WORLD_BRIEFING_TOOL_ROUNDS).toBe(2);
    expect(WORLD_BRIEFING_TOOL_CHAR_BUDGET).toBe(12_000);
    expect(MAX_WORLD_BRIEFING_HUBS).toBe(8);
  });

  describe("selectTopVaultHubs", () => {
    it("ranks hubs by visible outbound and inbound connection degree and caps at MAX_WORLD_BRIEFING_HUBS", () => {
      const entities: Entity[] = [];
      for (let i = 1; i <= 10; i++) {
        entities.push(
          makeEntity({
            id: `ent-${i}`,
            title: `Entity ${i}`,
            connections:
              i === 1
                ? [{ target: "ent-2", type: "related", strength: 1 }]
                : i === 3
                  ? [
                      { target: "ent-2", type: "related", strength: 1 },
                      { target: "ent-4", type: "related", strength: 1 },
                    ]
                  : [],
          }),
        );
      }
      const vault = makeVaultSource(entities, {
        inboundConnections: {
          "ent-2": [
            { sourceId: "ent-1", connection: { target: "ent-2" } },
            { sourceId: "ent-3", connection: { target: "ent-2" } },
            { sourceId: "ent-5", connection: { target: "ent-2" } },
          ],
        },
      });

      const hubs = selectTopVaultHubs(vault as never);

      expect(hubs).toHaveLength(MAX_WORLD_BRIEFING_HUBS);
      expect(hubs[0]).toEqual({
        id: "ent-2",
        title: "Entity 2",
        type: "location",
        connectionCount: 3,
      });
      expect(hubs[1]).toEqual({
        id: "ent-3",
        title: "Entity 3",
        type: "location",
        connectionCount: 2,
      });
    });

    it.each([{ hidden: true }, { gmOnly: true }])(
      "enforces isRetrievalEntityVisible when selecting hubs in guest scope (%j)",
      (flag) => {
        const port = makeEntity({
          id: "loc-port",
          title: "Port Cinder",
          visibility: "visible",
          connections: [
            { target: "fac-secret", type: "related", strength: 1, ...flag },
            { target: "fac-guild", type: "related", strength: 1 },
          ],
        });
        const guild = makeEntity({
          id: "fac-guild",
          title: "Lantern Guild",
          type: "faction",
          visibility: "visible",
        });
        const secretCult = makeEntity({
          id: "fac-secret",
          title: "Shadow Cult",
          type: "faction",
          visibility: "hidden",
          labels: ["hidden"],
        });

        const hubs = selectTopVaultHubs(
          makeVaultSource([port, guild, secretCult], {
            isGuest: true,
            inboundConnections: {
              "loc-port": [
                {
                  sourceId: "fac-secret",
                  connection: { target: "loc-port", ...flag },
                },
              ],
            },
          }) as never,
        );

        expect(hubs.map((h) => h.id)).toEqual(["loc-port", "fac-guild"]);
        expect(hubs[0]?.connectionCount).toBe(1);
      },
    );

    it("ranks 500 entities cleanly and caps results at MAX_WORLD_BRIEFING_HUBS", () => {
      const entities: Entity[] = Array.from({ length: 500 }, (_, idx) =>
        makeEntity({
          id: `ent-${idx}`,
          title: `Node ${idx}`,
          connections:
            idx === 420
              ? [
                  { target: "ent-1", type: "related", strength: 1 },
                  { target: "ent-2", type: "related", strength: 1 },
                  { target: "ent-3", type: "related", strength: 1 },
                ]
              : [],
        }),
      );

      const started = performance.now();
      const hubs = selectTopVaultHubs(makeVaultSource(entities) as never);
      const elapsedMs = performance.now() - started;

      expect(hubs).toHaveLength(MAX_WORLD_BRIEFING_HUBS);
      expect(hubs[0]).toMatchObject({ id: "ent-420", connectionCount: 3 });
      expect(elapsedMs).toBeLessThan(200);
    });
  });

  describe("createBriefingVaultToolDeps", () => {
    it("returns null when vault is inactive, mismatched, or empty", () => {
      expect(createBriefingVaultToolDeps(null)).toBeNull();
      expect(
        createBriefingVaultToolDeps(makeVaultSource([]), undefined, "vault-1"),
      ).toBeNull();
      expect(
        createBriefingVaultToolDeps(
          makeVaultSource([makeEntity({ id: "a", title: "A" })], {
            activeVaultId: "vault-2",
          }),
          undefined,
          "vault-1",
        ),
      ).toBeNull();
    });

    it("returns undefined instead of stale preview when loadEntityContent signals a vault switch", async () => {
      const lazyEntity = makeEntity({
        id: "lazy-1",
        title: "Lazy Hub",
        content: "Unloaded preview",
      });
      (lazyEntity as Entity & { contentLoaded?: boolean }).contentLoaded =
        false;

      const deps = createBriefingVaultToolDeps(
        makeVaultSource([lazyEntity], {
          loadEntityContent: vi.fn().mockResolvedValue(null),
        }),
      )!;

      await expect(deps.loadEntityContent?.("lazy-1")).resolves.toBeUndefined();
    });

    it("rejects loadEntityContent with AbortError when aborted", async () => {
      const controller = new AbortController();
      controller.abort();
      const loadEntityContent = vi.fn();
      const deps = createBriefingVaultToolDeps(
        makeVaultSource([makeEntity({ id: "a", title: "A" })], {
          loadEntityContent,
        }),
      )!;

      await expect(
        deps.loadEntityContent?.("a", controller.signal),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(loadEntityContent).not.toHaveBeenCalled();
    });
  });

  describe("runBriefingWithVaultTools", () => {
    it("falls back by returning null when vault has no inspectable entities", async () => {
      const generateToolTurn = vi.fn();
      const result = await runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: "Write briefing",
        vaultId: "vault-1",
        vaultSource: makeVaultSource([]),
        generateToolTurn,
      });

      expect(result).toBeNull();
      expect(generateToolTurn).not.toHaveBeenCalled();
    });

    it("returns direct response cleanly when model needs no tools", async () => {
      const generateToolTurn = vi.fn().mockResolvedValueOnce({
        text: "Paragraph one.\n\nParagraph two.\n\nParagraph three.",
      });
      const result = await runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: "Write briefing",
        vaultId: "vault-1",
        vaultSource: makeVaultSource([
          makeEntity({ id: "loc-1", title: "Port Cinder" }),
        ]),
        generateToolTurn,
      });

      expect(result).toBe(
        "Paragraph one.\n\nParagraph two.\n\nParagraph three.",
      );
      expect(generateToolTurn).toHaveBeenCalledTimes(1);
    });

    it("executes cross-layer tool-assisted briefing through DefaultTextGenerationService and proxy fetch with exact tools payload", async () => {
      const port = makeEntity({
        id: "loc-port",
        title: "Port Cinder",
        type: "location",
        content: "Fog-choked docklands powered by tide-engines.",
        connections: [
          { target: "fac-lantern", type: "related", label: "taxed by" },
        ],
      });
      const guild = makeEntity({
        id: "fac-lantern",
        title: "Lantern Guild",
        type: "faction",
        content: "Controls the breakwater cranes and night ferries.",
      });
      const secretEntity = makeEntity({
        id: "fac-shadow",
        title: "Hidden Syndicate",
        type: "faction",
        content: "Secret tunnel smugglers.",
        visibility: "hidden",
        labels: ["hidden"],
      });

      const capturedFetchBodies: Array<Record<string, unknown>> = [];
      const capturedSignals: Array<AbortSignal | undefined> = [];
      let callCount = 0;

      const mockFetch: typeof fetch = vi.fn(async (_input, init) => {
        callCount += 1;
        capturedSignals.push(init?.signal ?? undefined);
        capturedFetchBodies.push(JSON.parse(String(init?.body)));

        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              content: "",
              modelKey: "gemini-flash-lite",
              functionCalls: [
                { name: "get_connections", args: { id: "loc-port" } },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (callCount === 2) {
          return new Response(
            JSON.stringify({
              content: "",
              modelKey: "gemini-flash-lite",
              functionCalls: [
                { name: "get_entity", args: { id: "fac-lantern" } },
                { name: "get_entity", args: { id: "fac-shadow" } },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response(
          JSON.stringify({
            content:
              "Port Cinder groans under its fog-choked tide-engines.\n\nThe Lantern Guild holds the breakwater cranes.\n\nSmugglers and dockworkers brace for the next tide.",
            modelKey: "gemini-flash-lite",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const clientManager = new DefaultAIClientManager(mockFetch, null);
      const textGen = new DefaultTextGenerationService(clientManager);
      const controller = new AbortController();

      const briefing = await runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: 'Write a high-level briefing for "Cinder".',
        vaultId: "vault-1",
        vaultSource: makeVaultSource([port, guild, secretEntity], {
          isGuest: true,
        }),
        generateToolTurn: (req) => textGen.generateToolTurn(req),
        signal: controller.signal,
      });

      expect(briefing).toContain("Lantern Guild holds the breakwater cranes");
      expect(callCount).toBe(3);

      // Exact production tools payload shape on tool-enabled turns (rounds 1 & 2)
      expect(capturedFetchBodies[0].tools).toEqual([
        { functionDeclarations: VAULT_TOOL_DECLARATIONS },
      ]);
      expect(capturedFetchBodies[1].tools).toEqual([
        { functionDeclarations: VAULT_TOOL_DECLARATIONS },
      ]);
      // Final synthesis after max 2 rounds MUST omit tools
      expect("tools" in capturedFetchBodies[2]).toBe(false);

      // Hub hints & tool results enforce isRetrievalEntityVisible
      const firstMessagesJson = JSON.stringify(capturedFetchBodies[0].messages);
      expect(firstMessagesJson).toContain("Port Cinder");
      expect(firstMessagesJson).not.toContain("Hidden Syndicate");

      const thirdMessagesJson = JSON.stringify(capturedFetchBodies[2].messages);
      expect(thirdMessagesJson).toContain(
        "Controls the breakwater cranes and night ferries.",
      );
      expect(thirdMessagesJson).toContain('"error":"Not found"');
      expect(thirdMessagesJson).not.toContain("Secret tunnel smugglers");

      // AbortSignal propagated all the way to fetch
      expect(capturedSignals.every((s) => s === controller.signal)).toBe(true);
    });

    it("caps tool calls at MAX_WORLD_BRIEFING_TOOL_ROUNDS = 2 and forces final synthesis without tools", async () => {
      const seenToolPayloads: Array<unknown[] | undefined> = [];
      const generateToolTurn = vi
        .fn()
        .mockImplementation(async (req: { tools?: unknown[] }) => {
          seenToolPayloads.push(req.tools);
          if (!req.tools) {
            return { text: "Synthesized briefing after 2-round cap." };
          }
          return {
            functionCalls: [{ name: "search_vault", args: { query: "Port" } }],
          };
        });

      const result = await runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: "Write briefing",
        vaultId: "vault-1",
        vaultSource: makeVaultSource([
          makeEntity({
            id: "loc-port",
            title: "Port Cinder",
            content: "Harbour city.",
          }),
        ]),
        generateToolTurn,
      });

      expect(result).toBe("Synthesized briefing after 2-round cap.");
      expect(generateToolTurn).toHaveBeenCalledTimes(3);
      expect(seenToolPayloads[0]).toEqual([
        { functionDeclarations: VAULT_TOOL_DECLARATIONS },
      ]);
      expect(seenToolPayloads[1]).toEqual([
        { functionDeclarations: VAULT_TOOL_DECLARATIONS },
      ]);
      expect(seenToolPayloads[2]).toBeUndefined();
    });

    it("enforces the character budget on oversized tool results", async () => {
      const hugeEntity = makeEntity({
        id: "huge-1",
        title: "Encyclopedia",
        content: "X".repeat(20_000),
      });
      const capturedMessages: unknown[] = [];
      const generateToolTurn = vi
        .fn()
        .mockResolvedValueOnce({
          functionCalls: [{ name: "get_entity", args: { id: "huge-1" } }],
        })
        .mockImplementationOnce(async (req: { messages: unknown[] }) => {
          capturedMessages.push(...req.messages);
          return { text: "Briefing after truncated tool result." };
        });

      const result = await runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: "Write briefing",
        vaultId: "vault-1",
        vaultSource: makeVaultSource([hugeEntity]),
        generateToolTurn,
      });

      expect(result).toBe("Briefing after truncated tool result.");
      const serialized = JSON.stringify(capturedMessages);
      expect(serialized).toContain(
        "Tool response truncated due to context budget",
      );
      expect(serialized.length).toBeLessThan(WORLD_BRIEFING_TOOL_CHAR_BUDGET);
    });

    it("aborts cleanly when AbortSignal fires before or during a pending request", async () => {
      const preAborted = new AbortController();
      preAborted.abort();
      const neverCalled = vi.fn();

      await expect(
        runBriefingWithVaultTools({
          apiKey: "",
          modelName: "gemini-3.5-flash-lite",
          promptBase: "Write briefing",
          vaultId: "vault-1",
          vaultSource: makeVaultSource([
            makeEntity({ id: "a", title: "Alpha" }),
          ]),
          generateToolTurn: neverCalled,
          signal: preAborted.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(neverCalled).not.toHaveBeenCalled();

      const midController = new AbortController();
      const pendingTurn = new Promise<never>(() => {});
      const pendingRun = runBriefingWithVaultTools({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        promptBase: "Write briefing",
        vaultId: "vault-1",
        vaultSource: makeVaultSource([makeEntity({ id: "a", title: "Alpha" })]),
        generateToolTurn: () => pendingTurn,
        signal: midController.signal,
      });

      await Promise.resolve();
      midController.abort();
      await expect(pendingRun).rejects.toMatchObject({ name: "AbortError" });
    });
  });
});
