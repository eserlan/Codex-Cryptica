import { describe, expect, it, mock } from "bun:test";
import { OracleGenerator } from "./oracle-generator";
import type { OracleExecutionContext, OracleTurnDiagnostic } from "./types";

function makeContext(
  overrides: Partial<OracleExecutionContext> = {},
): OracleExecutionContext {
  return {
    vaultId: "vault-1",
    modelName: "gemini-2.5-flash",
    interactionsEnabled: true,
    effectiveApiKey: null,
    isDemoMode: false,
    isGuestMode: false,
    vault: {
      isGuest: false,
      entities: {
        "npc-1": {
          id: "npc-1",
          title: "Lyra Vance",
          type: "character",
          content: "A scholar of the Sunken Archive.",
        },
      },
      allEntities: [
        {
          id: "npc-1",
          title: "Lyra Vance",
          type: "character",
          content: "A scholar of the Sunken Archive.",
        },
      ],
    },
    uiStore: {},
    chatHistory: {
      messages: [
        { id: "m1", role: "user", content: "Who is Lyra Vance?" },
        {
          id: "m2",
          role: "assistant",
          content: "Lyra Vance is a scholar.",
          entityId: "npc-1",
        },
      ],
    },
    contextRetrieval: {
      retrieveContext: mock(async () => ({
        content: "--- File: Lyra Vance ---\nA scholar of the Sunken Archive.",
        primaryEntityId: "npc-1",
        sourceIds: ["npc-1"],
        entries: [],
        noRelevantMatch: false,
        diagnostics: {
          candidates: [
            {
              id: "npc-1",
              matchType: "title",
              score: 0.98,
              status: "delivered" as const,
            },
            {
              id: "npc-2",
              matchType: "content",
              score: 0.42,
              status: "omitted" as const,
              reason: "budget",
            },
          ],
        },
      })),
    },
    textGeneration: {
      expandQuery: mock(async (_key: string, q: string) => `${q} expanded`),
      generateResponse: mock(async () => ({
        transport: "interaction" as const,
        usage: {
          promptTokens: 120,
          candidatesTokens: 45,
          totalTokens: 165,
        },
      })),
    },
    ...overrides,
  };
}

describe("OracleGenerator diagnostics", () => {
  it("captures query, candidates, Adventure Play context, and generation metadata on success", async () => {
    const captured: OracleTurnDiagnostic[] = [];
    const generator = new OracleGenerator();
    const ctx = makeContext({
      getAdventurePlayContext: async () => ({
        text: "[Adventure Play — provisional]\nScene: The Dockyard",
        contextKey: "adv:session-1",
        mode: "custom",
        sessionIds: ["session-1"],
      }),
      onTurnDiagnostic: (d) => captured.push(d),
    });

    await generator.generateChatResponse("What does she carry?", ctx, () => {});

    expect(captured).toHaveLength(1);
    const diag = captured[0];
    expect(diag.vaultId).toBe("vault-1");
    expect(diag.rawQuery).toBe("What does she carry?");
    expect(diag.focusTitle).toBe("Lyra Vance");
    expect(diag.effectiveSearchQuery).toContain("Lyra Vance");
    expect(diag.queryExpanded).toBe(false);
    expect(diag.primaryEntityId).toBe("npc-1");
    expect(diag.candidates).toEqual([
      { id: "npc-1", matchType: "title", score: 0.98, status: "delivered" },
      {
        id: "npc-2",
        matchType: "content",
        score: 0.42,
        status: "omitted",
        reason: "budget",
      },
    ]);
    expect(diag.adventureContext).toEqual({
      included: true,
      mode: "custom",
      sessionIds: ["session-1"],
      charCount: "[Adventure Play — provisional]\nScene: The Dockyard".length,
    });
    expect(diag.generation.model).toBe("gemini-2.5-flash");
    expect(diag.generation.transport).toBe("interaction");
    expect(diag.generation.conversationId).toContain("vault-1");
    expect(diag.generation.inputChars).toBeGreaterThan(0);
    expect(diag.generation.latencyMs).toBeGreaterThanOrEqual(0);
    expect(diag.generation.usage).toEqual({
      promptTokens: 120,
      candidatesTokens: 45,
      totalTokens: 165,
    });
    expect(diag.generation.error).toBeUndefined();
  });

  it("records Off Adventure context as disabled instead of empty", async () => {
    const captured: OracleTurnDiagnostic[] = [];
    const generator = new OracleGenerator();
    const ctx = makeContext({
      getAdventurePlayContext: async () => ({
        mode: "off",
        blockedReason: "disabled",
      }),
      onTurnDiagnostic: (d) => captured.push(d),
    });

    await generator.generateChatResponse("Question?", ctx, () => {});

    expect(captured[0]?.adventureContext).toEqual({
      included: false,
      mode: "off",
      sessionIds: [],
      charCount: 0,
      blockedReason: "disabled",
    });
  });

  it("records Adventure Play blockedReason in Demo mode", async () => {
    const captured: OracleTurnDiagnostic[] = [];
    const generator = new OracleGenerator();
    const ctx = makeContext({
      isDemoMode: true,
      onTurnDiagnostic: (d) => captured.push(d),
    });

    await generator.generateChatResponse("Tell me about Lyra", ctx, () => {});

    expect(captured).toHaveLength(1);
    expect(captured[0].adventureContext).toEqual({
      included: false,
      sessionIds: [],
      charCount: 0,
      blockedReason: "demo-mode",
    });
  });

  it("records failed turn diagnostics without masking the original error", async () => {
    const captured: OracleTurnDiagnostic[] = [];
    const generator = new OracleGenerator();
    const ctx = makeContext({
      textGeneration: {
        expandQuery: mock(async (_key: string, q: string) => q),
        generateResponse: mock(async () => {
          throw new Error("Upstream 503");
        }),
      },
      onTurnDiagnostic: (d) => captured.push(d),
    });

    await expect(
      generator.generateChatResponse("Tell me about Lyra", ctx, () => {}),
    ).rejects.toThrow("Upstream 503");

    expect(captured).toHaveLength(1);
    expect(captured[0].generation.error).toBe("Upstream 503");
    expect(captured[0].generation.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("never emits diagnostics in Guest mode", async () => {
    const captured: OracleTurnDiagnostic[] = [];
    const generator = new OracleGenerator();
    const ctx = makeContext({
      isGuestMode: true,
      onTurnDiagnostic: (d) => captured.push(d),
    });

    await generator.generateChatResponse("Tell me about Lyra", ctx, () => {});
    expect(captured).toHaveLength(0);
  });

  it("does not fail chat generation if onTurnDiagnostic throws", async () => {
    const generator = new OracleGenerator();
    const ctx = makeContext({
      onTurnDiagnostic: () => {
        throw new Error("Callback exploded");
      },
    });

    const result = await generator.generateChatResponse(
      "Tell me about Lyra",
      ctx,
      () => {},
    );
    expect(result.primaryEntityId).toBe("npc-1");
  });
});
