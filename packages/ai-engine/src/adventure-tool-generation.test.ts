import { describe, expect, it, vi } from "vitest";
import { AdventureTurnGenerationService } from "./adventure-turn-generation.service";
import type { AdventureAIClient } from "./adventure-generation.types";
import { executeVaultToolCall } from "./vault-tools";
import {
  session as baseSession,
  completeResponse,
} from "./adventure-generation.test-fixtures";
import type { Entity, VaultMinimal } from "schema";

function makeSession() {
  return structuredClone(baseSession);
}

function validTurnJson(narration: string) {
  const parsed = JSON.parse(completeResponse) as Record<string, unknown>;
  return JSON.stringify({ ...parsed, narration });
}

function makeVault(): VaultMinimal {
  const entities: Record<string, Entity> = {
    "npc-maren": {
      id: "npc-maren",
      title: "Maren the Lantern-Keeper",
      type: "NPC",
      content: "Tends the north breakwater beacon.",
      lore: "GM-SECRET-SIGIL: Maren hid the smuggler ledger beneath the oil cistern.",
      connections: [{ targetId: "fac-salt", label: "indebted to" }],
    } as Entity,
    "fac-salt": {
      id: "fac-salt",
      title: "Salt Syndicate",
      type: "Faction",
      content: "Controls the nocturnal barge traffic.",
      lore: "GM-SECRET-SYNDICATE: Bribes the harbourmaster every new moon.",
      connections: [],
    } as Entity,
  };
  return {
    activeVaultId: "vault-1",
    entities,
    allEntities: Object.values(entities),
    inboundConnections: {},
    isGuest: false,
  };
}

describe("AdventureTurnGenerationService vault tool calling", () => {
  it("executes multi-hop search_vault -> get_connections -> get_entity and records bounded diagnostics", async () => {
    const vault = makeVault();
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "search_vault",
                      args: { query: "Maren" },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "get_connections",
                      args: { id: "npc-maren" },
                    },
                  },
                  {
                    functionCall: {
                      name: "get_entity",
                      args: { id: "fac-salt" },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: validTurnJson(
                      "The dockhand lowers his voice when you mention Maren and glances toward the salt barges.",
                    ),
                  },
                ],
              },
            },
          ],
          text: () =>
            validTurnJson(
              "The dockhand lowers his voice when you mention Maren and glances toward the salt barges.",
            ),
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const statusEvents: boolean[] = [];
    const service = new AdventureTurnGenerationService(aiClient);
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Ask the dockhand about Maren.",
      anchors: [],
      relevant: [],
      executeVaultTool: (call, signal) =>
        executeVaultToolCall(call, { vault, signal }),
      onToolStatus: (searching) => statusEvents.push(searching),
    });

    expect(result.kind).toBe("complete");
    expect(result.narration).toContain("salt barges");
    // GM-only secret text retrieved via get_entity must not appear in narration or diagnostics
    expect(result.narration).not.toContain("GM-SECRET-SIGIL");
    expect(result.narration).not.toContain("GM-SECRET-SYNDICATE");
    expect(JSON.stringify(result.generationInfo?.toolCalls)).not.toContain(
      "GM-SECRET-SYNDICATE",
    );

    expect(result.generationInfo?.toolCalls).toHaveLength(3);
    expect(result.generationInfo?.toolCalls?.map((c) => c.name)).toEqual([
      "search_vault",
      "get_connections",
      "get_entity",
    ]);
    expect(statusEvents[0]).toBe(true);
    expect(statusEvents.at(-1)).toBe(false);
    // First call included tool declarations
    expect(generateContent.mock.calls[0][0].tools).toBeDefined();
  });

  it("synthesizes gracefully without tools when max tool rounds are reached", async () => {
    const vault = makeVault();
    const toolCallResponse = {
      response: {
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: {
                    name: "search_vault",
                    args: { query: "Maren" },
                  },
                },
              ],
            },
          },
        ],
        text: () => "",
      },
    };
    const finalText = validTurnJson("Fog rolls across the breakwater.");
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: finalText }] } }],
          text: () => finalText,
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Scan the breakwater.",
      anchors: [],
      relevant: [],
      executeVaultTool: (call, signal) =>
        executeVaultToolCall(call, { vault, signal }),
    });

    expect(result.kind).toBe("complete");
    expect(result.narration).toBe("Fog rolls across the breakwater.");
    expect(generateContent).toHaveBeenCalledTimes(4);
    // 4th call (post hop-cap) omits tools and enforces JSON generationConfig
    const fourthPayload = generateContent.mock.calls[3][0];
    expect(fourthPayload.tools).toBeUndefined();
    expect(fourthPayload.generationConfig?.responseMimeType).toBe(
      "application/json",
    );
  });

  it("handles invalid tool arguments gracefully and still produces a turn", async () => {
    const vault = makeVault();
    const finalText = validTurnJson("You find no record of that name.");
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "get_entity",
                      args: { id: "", unexpected: true },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: finalText }] } }],
          text: () => finalText,
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Check the ledger.",
      anchors: [],
      relevant: [],
      executeVaultTool: (call, signal) =>
        executeVaultToolCall(call, { vault, signal }),
    });

    expect(result.kind).toBe("complete");
    expect(result.generationInfo?.toolCalls?.[0]?.ok).toBe(false);
  });

  it("aborts cleanly on AbortSignal without producing a proposal and resets tool status", async () => {
    const controller = new AbortController();
    const statusEvents: boolean[] = [];

    const generateContent = vi.fn().mockResolvedValueOnce({
      response: {
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: {
                    name: "search_vault",
                    args: { query: "Maren" },
                  },
                },
              ],
            },
          },
        ],
        text: () => "",
      },
    });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    await expect(
      service.generate({
        session: makeSession(),
        phase: "action",
        playerAction: "Search the harbour.",
        anchors: [],
        relevant: [],
        signal: controller.signal,
        onToolStatus: (searching) => statusEvents.push(searching),
        executeVaultTool: async () => {
          controller.abort();
          return {
            ok: true,
            name: "search_vault",
            entityIds: [],
            response: {},
          };
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(statusEvents.at(-1)).toBe(false);
  });

  it("rejects player-facing narration that echoes tool-retrieved GM-only vault lore", async () => {
    const vault = makeVault();
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "get_entity",
                      args: { id: "npc-maren" },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () =>
            validTurnJson(
              "Maren whispers: GM-SECRET-SIGIL: Maren hid the smuggler ledger beneath the oil cistern.",
            ),
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    await expect(
      service.generate({
        session: makeSession(),
        phase: "action",
        playerAction: "Ask Maren about the ledger.",
        anchors: [],
        relevant: [],
        executeVaultTool: (call, signal) =>
          executeVaultToolCall(call, { vault, signal }),
      }),
    ).rejects.toThrow(/leaked GM-only vault lore/i);
  });

  it("bounds toolCalls diagnostic entityIds to 16 entries for schema round-trip safety", async () => {
    const manyEntityIds = Array.from({ length: 20 }, (_, i) => `entity-${i}`);
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "get_connections",
                      args: { id: "entity-0" },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () =>
            validTurnJson("You survey the bustling dockyard connections."),
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Survey the dockyard.",
      anchors: [],
      relevant: [],
      executeVaultTool: async () => ({
        ok: true,
        name: "get_connections",
        entityIds: manyEntityIds,
        response: { id: "entity-0", connections: [] },
      }),
    });

    expect(result.generationInfo?.toolCalls?.[0]?.entityIds).toHaveLength(16);
  });

  it("truncates overlong vault entity IDs, allows grounded visible facts, and blocks GM-only vault echoes", async () => {
    const longId = `entity-${"x".repeat(200)}`;
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "get_entity",
                      args: { id: longId },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () =>
            validTurnJson(
              "The dockmaster points to the visible lantern post along the granite quay.",
            ),
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Inspect the pier.",
      anchors: [],
      relevant: [],
      executeVaultTool: async () => ({
        ok: true,
        name: "get_entity",
        entityIds: [longId],
        gmOnlyTexts: ["GM-ONLY: Hidden cipher inside the ledger margin."],
        response: {
          id: longId,
          title: "Granite Quay",
          content: "Visible lantern post along the granite quay.",
        },
      }),
    });

    expect(result.generationInfo?.toolCalls?.[0]?.entityIds?.[0]).toHaveLength(
      160,
    );
    expect(result.kind).toBe("complete");

    const leakGenerate = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "search_vault",
                      args: { query: "cipher" },
                    },
                  },
                ],
              },
            },
          ],
          text: () => "",
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () =>
            validTurnJson(
              "The note reads: Hidden dockside cipher written inside the ledger margin.",
            ),
        },
      });

    const leakService = new AdventureTurnGenerationService({
      getModel: vi.fn().mockResolvedValue({ generateContent: leakGenerate }),
    });
    await expect(
      leakService.generate({
        session: makeSession(),
        phase: "action",
        playerAction: "Read the note.",
        anchors: [],
        relevant: [],
        executeVaultTool: async () => ({
          ok: true,
          name: "search_vault",
          entityIds: [longId],
          gmOnlyTexts: [
            "Hidden dockside cipher written inside the ledger margin.",
          ],
          response: {
            results: [
              {
                id: longId,
                title: "Hidden Ledger",
                type: "Note",
                excerpt:
                  "Hidden dockside cipher written inside the ledger margin.",
              },
            ],
          },
        }),
      }),
    ).rejects.toThrow(/leaked GM-only vault lore/i);
  });

  it.each([
    ["Vesper", "The courier whispers the code name Vesper at the gate."],
    ["X7", "The hatch bears the mark X7 beside the hinge."],
    ["Q", "Q"],
  ])(
    "blocks 1-to-7-character GM-only value %s when echoed in player-facing fields",
    async (secretToken, echoedNarration) => {
      const generateContent = vi
        .fn()
        .mockResolvedValueOnce({
          response: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "get_entity",
                        args: { id: "npc-maren" },
                      },
                    },
                  ],
                },
              },
            ],
            text: () => "",
          },
        })
        .mockResolvedValueOnce({
          response: {
            text: () => validTurnJson(echoedNarration),
          },
        });

      const service = new AdventureTurnGenerationService({
        getModel: vi.fn().mockResolvedValue({ generateContent }),
      });

      await expect(
        service.generate({
          session: makeSession(),
          phase: "action",
          playerAction: "Inspect the seal.",
          anchors: [],
          relevant: [],
          executeVaultTool: async () => ({
            ok: true,
            name: "get_entity",
            entityIds: ["npc-maren"],
            gmOnlyTexts: [secretToken],
            response: {
              id: "npc-maren",
              title: "Maren",
              content: "Harbour keeper.",
            },
          }),
        }),
      ).rejects.toThrow(/leaked GM-only vault lore/i);
    },
  );
});
