import { describe, expect, it, vi } from "vitest";
import {
  emitTurnDiagnostic,
  parseGenerationMeta,
  type TurnDiagnosticPayload,
} from "./oracle-generation-diagnostics";
import type { OracleExecutionContext } from "./types";

describe("Oracle generation metadata", () => {
  it.each([undefined, null, false, 10, "response"])(
    "keeps the default transport and no usage for %j",
    (result) => {
      expect(parseGenerationMeta(result, "interaction")).toEqual({
        transport: "interaction",
        usage: null,
      });
    },
  );

  it("accepts only supported transport values and numeric token counts", () => {
    expect(
      parseGenerationMeta(
        {
          transport: "stateless",
          usage: { promptTokens: 0, candidatesTokens: "12", totalTokens: 42 },
        },
        "interaction",
      ),
    ).toEqual({
      transport: "stateless",
      usage: { promptTokens: 0, candidatesTokens: null, totalTokens: 42 },
    });
    expect(
      parseGenerationMeta({ transport: "interaction", usage: {} }, "stateless"),
    ).toEqual({
      transport: "interaction",
      usage: { promptTokens: null, candidatesTokens: null, totalTokens: null },
    });
    expect(
      parseGenerationMeta(
        { transport: "other", usage: "invalid" },
        "stateless",
      ),
    ).toEqual({ transport: "stateless", usage: null });
    expect(
      parseGenerationMeta({ usage: null }, "interaction").usage,
    ).toBeNull();
  });
});

describe("Oracle turn diagnostic emission", () => {
  function makeContext(overrides: Partial<OracleExecutionContext> = {}) {
    return {
      modelName: "model",
      vaultId: "vault-1",
      vault: {},
      uiStore: {},
      chatHistory: {},
      onTurnDiagnostic: vi.fn(),
      ...overrides,
    } satisfies OracleExecutionContext;
  }

  function payload(
    overrides: Partial<TurnDiagnosticPayload> = {},
  ): TurnDiagnosticPayload {
    return {
      rawQuery: "Question",
      effectiveSearchQuery: "Question expanded",
      queryExpanded: true,
      sourceIds: ["one", "two"],
      adventureContext: { included: false, sessionIds: [], charCount: 0 },
      transport: "interaction",
      conversationId: "conversation-1",
      inputChars: 100,
      startedAt: Date.now() + 60_000,
      usage: null,
      ...overrides,
    };
  }

  it("uses source ids as delivered candidates and clamps negative latency", () => {
    const context = makeContext();
    emitTurnDiagnostic(context, payload());
    expect(context.onTurnDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        vaultId: "vault-1",
        rawQuery: "Question",
        effectiveSearchQuery: "Question expanded",
        queryExpanded: true,
        noRelevantMatch: false,
        candidates: [
          { id: "one", status: "delivered" },
          { id: "two", status: "delivered" },
        ],
        generation: {
          model: "model",
          transport: "interaction",
          conversationId: "conversation-1",
          inputChars: 100,
          latencyMs: 0,
          usage: null,
        },
      }),
    );
  });

  it("prefers retrieval candidates, even an empty list, and includes an error", () => {
    const captured = vi.fn();
    const context = makeContext({ onTurnDiagnostic: captured });
    emitTurnDiagnostic(
      context,
      payload({
        retrievalCandidates: [],
        error: "cancelled",
        noRelevantMatch: true,
      }),
    );
    expect(captured.mock.calls[0][0]).toMatchObject({
      candidates: [],
      noRelevantMatch: true,
      generation: { error: "cancelled" },
    });
    emitTurnDiagnostic(context, payload({ sourceIds: undefined }));
    expect(captured.mock.calls[1][0].candidates).toEqual([]);
  });

  it.each([{ vault: { isGuest: true } }, { isGuestMode: true }])(
    "suppresses diagnostics for %j",
    (overrides) => {
      const captured = vi.fn();
      emitTurnDiagnostic(
        makeContext({ ...overrides, onTurnDiagnostic: captured }),
        payload(),
      );
      expect(captured).not.toHaveBeenCalled();
    },
  );

  it("tolerates a missing or throwing callback", () => {
    expect(() =>
      emitTurnDiagnostic(
        makeContext({ onTurnDiagnostic: undefined }),
        payload(),
      ),
    ).not.toThrow();
    expect(() =>
      emitTurnDiagnostic(
        makeContext({
          onTurnDiagnostic: () => {
            throw new Error("capture failed");
          },
        }),
        payload(),
      ),
    ).not.toThrow();
  });
});
