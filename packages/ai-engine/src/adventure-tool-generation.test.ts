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
        executeVaultToolCall(call, {
          vault,
          signal,
          secrecyPolicy: "player-visible",
        }),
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
        executeVaultToolCall(call, {
          vault,
          signal,
          secrecyPolicy: "player-visible",
        }),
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
        executeVaultToolCall(call, {
          vault,
          signal,
          secrecyPolicy: "player-visible",
        }),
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

  it("withholds unprojected GM-only tool responses structurally before the model sees them", async () => {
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
            validTurnJson("Maren keeps watch over the harbour beacon."),
        },
      });

    const aiClient: AdventureAIClient = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };

    const service = new AdventureTurnGenerationService(aiClient);
    // Intentionally omit secrecyPolicy so executeVaultToolCall returns unprojected privateLore / gmOnlyTexts.
    const result = await service.generate({
      session: makeSession(),
      phase: "action",
      playerAction: "Ask Maren about the ledger.",
      anchors: [],
      relevant: [],
      executeVaultTool: (call, signal) =>
        executeVaultToolCall(call, { vault, signal }),
    });

    const secondCallSerialized = JSON.stringify(
      generateContent.mock.calls[1]![0],
    );
    expect(secondCallSerialized).not.toContain("GM-SECRET-SIGIL");
    expect(secondCallSerialized).toContain("Tool result withheld");
    expect(result.generationInfo?.toolCalls?.[0]?.ok).toBe(false);
    expect(result.generationInfo?.toolCalls?.[0]?.entityIds).toBeUndefined();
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

  it("truncates diagnostic entityIds to 160 chars, passes player-visible results without gmOnly fields, and withholds unprojected payloads", async () => {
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

    const withheldGenerate = vi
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
          text: () => validTurnJson("The quay is quiet tonight."),
        },
      });

    const withheldService = new AdventureTurnGenerationService({
      getModel: vi
        .fn()
        .mockResolvedValue({ generateContent: withheldGenerate }),
    });
    const withheldResult = await withheldService.generate({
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
              type: "SecretRecord",
              excerpt:
                "Hidden dockside cipher written inside the ledger margin.",
            },
          ],
        },
      }),
    });
    const sentToModel = JSON.stringify(withheldGenerate.mock.calls[1]![0]);
    expect(sentToModel).not.toContain("Hidden Ledger");
    expect(sentToModel).not.toContain("SecretRecord");
    expect(sentToModel).not.toContain("Hidden dockside cipher");
    expect(sentToModel).not.toContain(longId);
    expect(withheldResult.generationInfo?.toolCalls?.[0]?.ok).toBe(false);
  });

  it.each(["Vesper", "X7", "Q"])(
    "withholds short or raw GM-only value %s (and response.lore) before reaching the model",
    async (secretToken) => {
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
            text: () => validTurnJson("You wait by the lantern post."),
          },
        });

      const service = new AdventureTurnGenerationService({
        getModel: vi.fn().mockResolvedValue({ generateContent }),
      });

      const res = await service.generate({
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
            lore: secretToken,
          },
        }),
      });

      const sent = JSON.stringify(generateContent.mock.calls[1]![0]);
      expect(sent).not.toContain(`"lore"`);
      expect(sent).toContain("Tool result withheld");
      expect(res.generationInfo?.toolCalls?.[0]?.ok).toBe(false);
    },
  );

  it("sends round-0 generationConfig + tools + reasoningEffort, preserves reasoningEffort on synthesis/repair, and omits it for BYOK", async () => {
    const vault = makeVault();
    const finalText = validTurnJson("Maren checks the tide tables.");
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
          candidates: [{ content: { parts: [{ text: finalText }] } }],
          text: () => finalText,
        },
      });

    const service = new AdventureTurnGenerationService({
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    });

    const res = await service.generate(
      {
        session: makeSession(),
        phase: "action",
        playerAction: "Ask Maren about the tides.",
        anchors: [],
        relevant: [],
        executeVaultTool: (call, signal) =>
          executeVaultToolCall(call, {
            vault,
            signal,
            secrecyPolicy: "player-visible",
          }),
      },
      { reasoningEffort: "medium" },
    );

    expect(res.kind).toBe("complete");
    // Round 0 includes tools + generationConfig + top-level reasoningEffort
    const round0 = generateContent.mock.calls[0]![0];
    expect(round0.tools).toBeDefined();
    expect(round0.generationConfig?.responseMimeType).toBe("application/json");
    expect(round0.generationConfig?.responseSchema).toBeDefined();
    expect(round0.reasoningEffort).toBe("medium");

    // Round 1 (after 1 tool call) keeps tools + generationConfig + reasoningEffort
    const round1 = generateContent.mock.calls[1]![0];
    expect(round1.tools).toBeDefined();
    expect(round1.generationConfig?.responseMimeType).toBe("application/json");
    expect(round1.reasoningEffort).toBe("medium");

    // Post-hop-cap synthesis (round 3) omits tools, keeps generationConfig + reasoningEffort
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
    const maxRoundsGenerate = vi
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
    const maxRoundsService = new AdventureTurnGenerationService({
      getModel: vi
        .fn()
        .mockResolvedValue({ generateContent: maxRoundsGenerate }),
    });
    await maxRoundsService.generate(
      {
        session: makeSession(),
        phase: "action",
        playerAction: "Keep searching.",
        anchors: [],
        relevant: [],
        executeVaultTool: (call, signal) =>
          executeVaultToolCall(call, {
            vault,
            signal,
            secrecyPolicy: "player-visible",
          }),
      },
      { reasoningEffort: "medium" },
    );
    const synthesisPayload = maxRoundsGenerate.mock.calls[3]![0];
    expect(synthesisPayload.tools).toBeUndefined();
    expect(synthesisPayload.generationConfig?.responseMimeType).toBe(
      "application/json",
    );
    expect(synthesisPayload.reasoningEffort).toBe("medium");

    // Diagnostics on round 0 record generationConfig (responseSchemaChars > 0)
    expect(
      res.generationInfo?.contextDiagnostics?.attempts[0]?.responseSchemaChars,
    ).toBeGreaterThan(0);

    // 0-tool round 0 direct JSON commits in 1 round
    const singleRoundGenerate = vi.fn().mockResolvedValueOnce({
      response: {
        candidates: [{ content: { parts: [{ text: finalText }] } }],
        text: () => finalText,
      },
    });
    const singleRoundService = new AdventureTurnGenerationService({
      getModel: vi
        .fn()
        .mockResolvedValue({ generateContent: singleRoundGenerate }),
    });
    const directRes = await singleRoundService.generate(
      {
        session: makeSession(),
        phase: "action",
        playerAction: "Look out to sea.",
        anchors: [],
        relevant: [],
        executeVaultTool: vi.fn(),
      },
      { reasoningEffort: "low" },
    );
    expect(directRes.kind).toBe("complete");
    expect(singleRoundGenerate).toHaveBeenCalledTimes(1);
    expect(
      singleRoundGenerate.mock.calls[0]![0].generationConfig?.responseSchema,
    ).toBeDefined();
    expect(singleRoundGenerate.mock.calls[0]![0].reasoningEffort).toBe("low");

    // Invalid round-0 JSON repairs cleanly with tools omitted + generationConfig + reasoningEffort
    const repairGenerate = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: "not-json" }] } }],
          text: () => "not-json",
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: finalText }] } }],
          text: () => finalText,
        },
      });
    const repairService = new AdventureTurnGenerationService({
      getModel: vi.fn().mockResolvedValue({ generateContent: repairGenerate }),
    });
    const repaired = await repairService.generate(
      {
        session: makeSession(),
        phase: "action",
        playerAction: "Check the beacon.",
        anchors: [],
        relevant: [],
        executeVaultTool: vi.fn(),
      },
      { reasoningEffort: "medium" },
    );
    expect(repaired.kind).toBe("complete");
    expect(repairGenerate).toHaveBeenCalledTimes(2);
    const repairPayload = repairGenerate.mock.calls[1]![0];
    expect(repairPayload.tools).toBeUndefined();
    expect(repairPayload.generationConfig?.responseMimeType).toBe(
      "application/json",
    );
    expect(repairPayload.reasoningEffort).toBe("medium");

    // BYOK (options.apiKey set) omits reasoningEffort on round 0 and repair
    const byokGenerate = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: "bad" }] } }],
          text: () => "bad",
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [{ content: { parts: [{ text: finalText }] } }],
          text: () => finalText,
        },
      });
    const byokService = new AdventureTurnGenerationService({
      getModel: vi.fn().mockResolvedValue({ generateContent: byokGenerate }),
    });
    await byokService.generate(
      {
        session: makeSession(),
        phase: "action",
        playerAction: "Check with BYOK.",
        anchors: [],
        relevant: [],
        executeVaultTool: vi.fn(),
      },
      { apiKey: "user-byok-key", reasoningEffort: "medium" },
    );
    expect(byokGenerate.mock.calls[0]![0]).not.toHaveProperty(
      "reasoningEffort",
    );
    expect(byokGenerate.mock.calls[1]![0]).not.toHaveProperty(
      "reasoningEffort",
    );
  });
});
