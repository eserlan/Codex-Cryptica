import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { GuestChatExecutor } from "./guest-chat-executor";
import { MAX_GUEST_CHAT_TOOL_ROUNDS } from "./guest-chat-tool-loop";
import { MAX_GUEST_CHAT_TOOL_CALLS_PER_ROUND } from "./guest-chat-tool-loop";
import type { OracleExecutionContext } from "../types";

const originalNavigator = globalThis.navigator;

beforeEach(() => {
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, "navigator", {
    value: originalNavigator,
    configurable: true,
    writable: true,
  });
});

function makeBaseContext(overrides: Partial<OracleExecutionContext> = {}) {
  const messages: any[] = [];
  const chatHistory = {
    get messages() {
      return messages;
    },
    addMessage: mock(async (msg: any) => {
      messages.push({ ...msg });
    }),
    updateMessage: mock(async (id: string, updates: any) => {
      const m = messages.find((x) => x.id === id);
      if (m && updates.content !== undefined) m.content = updates.content;
    }),
    getMessages: mock(async () => [...messages]),
    setMessages: mock(async (next: any[]) => {
      messages.length = 0;
      messages.push(...next);
    }),
  };

  const context: any = {
    vault: {
      activeVaultId: "v-1",
      isGuest: false, // Deliberately false to prove GuestChat enforces isGuest: true
      defaultVisibility: "public",
      entities: {
        "npc-1": {
          id: "npc-1",
          type: "character",
          title: "Innkeeper Mira",
          content: "Runs the Lantern Inn in Silverbrook.",
          guestChatConfig: {
            isEnabled: true,
            extraInstructions: "Warm, gossipy innkeeper.",
            contextScope: "public",
          },
          connections: [],
        },
        "loc-1": {
          id: "loc-1",
          type: "location",
          title: "Silverbrook",
          content: "A quiet river town.",
          lore: "GM SECRET: Cult hides beneath the mill.",
          visibility: "public",
          connections: [],
        },
      },
    },
    categories: [],
    aiDisabled: false,
    effectiveApiKey: "test-key",
    modelName: "gemini-3-flash-preview",
    isDemoMode: false,
    chatHistory,
    textGeneration: {
      generateResponse: mock(async (_k, _q, _h, _c, _m, onUpdate) => {
        onUpdate("Fallback spoken reply.");
      }),
      vaultToolDeclarations: [{ name: "search_vault" }],
    },
    ...overrides,
  };

  return { context: context as OracleExecutionContext, messages };
}

describe("GuestChatExecutor vault tool calling", () => {
  it("caps guest chat tool execution at MAX_GUEST_CHAT_TOOL_ROUNDS = 2", () => {
    expect(MAX_GUEST_CHAT_TOOL_ROUNDS).toBe(2);
  });

  it("limits model supplied tool calls processed in a round", async () => {
    const calls = Array.from({ length: 6 }, (_, index) => ({
      name: "search_vault",
      args: { query: `query-${index}` },
    }));
    const generateToolTurn = mock()
      .mockResolvedValueOnce({ functionCalls: calls })
      .mockResolvedValueOnce({ text: "Finished." });
    const executeVaultTool = mock(async (call: any) => ({
      ok: true,
      name: call.name,
      entityIds: [],
      response: {},
    }));
    const { context } = makeBaseContext({
      textGeneration: {
        generateResponse: mock(async () => {}),
        vaultToolDeclarations: [{ name: "search_vault" }],
        generateToolTurn,
        executeVaultTool,
      } as any,
    });

    await new GuestChatExecutor().execute(
      { type: "guest-chat", query: "Search.", entityId: "npc-1" },
      context,
    );

    expect(executeVaultTool).toHaveBeenCalledTimes(
      MAX_GUEST_CHAT_TOOL_CALLS_PER_ROUND,
    );
  });

  it("forces isGuest: true and guestMode: true and executes player-visible tool calls", async () => {
    const generateToolTurn = mock()
      .mockResolvedValueOnce({
        functionCalls: [
          { name: "search_vault", args: { query: "Silverbrook" } },
        ],
      })
      .mockResolvedValueOnce({
        text: "Silverbrook is a quiet river town, traveller.",
      });

    const executeVaultTool = mock(async (_call: any, deps: any) => {
      expect(deps.vault.isGuest).toBe(true);
      return {
        ok: true,
        name: "search_vault",
        entityIds: ["loc-1"],
        response: {
          results: [
            {
              id: "loc-1",
              title: "Silverbrook",
              type: "location",
              excerpt: "A quiet river town.",
            },
          ],
        },
      };
    });

    const { context, messages } = makeBaseContext({
      textGeneration: {
        generateResponse: mock(async () => {}),
        vaultToolDeclarations: [{ name: "search_vault" }],
        generateToolTurn,
        executeVaultTool,
      } as any,
    });

    const executor = new GuestChatExecutor();
    const partials: string[] = [];
    await executor.execute(
      {
        type: "guest-chat",
        query: "Tell me about Silverbrook.",
        entityId: "npc-1",
      },
      context,
      (p) => partials.push(p),
    );

    expect(generateToolTurn).toHaveBeenCalledTimes(2);
    expect(generateToolTurn.mock.calls[0][0].guestMode).toBe(true);
    expect(generateToolTurn.mock.calls[0][0].tools).toEqual([
      { functionDeclarations: [{ name: "search_vault" }] },
    ]);
    expect(executeVaultTool).toHaveBeenCalledTimes(1);
    expect(partials).toEqual(["Silverbrook is a quiet river town, traveller."]);
    expect(messages[messages.length - 1]?.content).toBe(
      "Silverbrook is a quiet river town, traveller.",
    );
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
  });

  it("enforces MAX_GUEST_CHAT_TOOL_ROUNDS = 2 and omits tools on the final synthesis turn", async () => {
    const generateToolTurn = mock()
      .mockResolvedValueOnce({
        functionCalls: [{ name: "search_vault", args: { query: "round1" } }],
      })
      .mockResolvedValueOnce({
        functionCalls: [{ name: "get_entity", args: { id: "loc-1" } }],
      })
      .mockResolvedValueOnce({
        text: "That is all I know.",
      });

    const executeVaultTool = mock(async (call: any) => ({
      ok: true,
      name: call.name,
      entityIds: ["loc-1"],
      response: { ok: true },
    }));

    const { context } = makeBaseContext({
      textGeneration: {
        generateResponse: mock(async () => {}),
        vaultToolDeclarations: [{ name: "search_vault" }],
        generateToolTurn,
        executeVaultTool,
      } as any,
    });

    const executor = new GuestChatExecutor();
    await executor.execute(
      { type: "guest-chat", query: "Keep looking.", entityId: "npc-1" },
      context,
    );

    expect(executeVaultTool).toHaveBeenCalledTimes(2);
    expect(generateToolTurn).toHaveBeenCalledTimes(3);
    expect(generateToolTurn.mock.calls[0][0].tools).toBeDefined();
    expect(generateToolTurn.mock.calls[1][0].tools).toBeDefined();
    expect(generateToolTurn.mock.calls[2][0].tools).toBeUndefined();
  });

  it("gracefully falls back to generateResponse when the tool loop throws a non-abort error", async () => {
    const generateToolTurn = mock(async () => {
      throw new Error("Tool calling unsupported by provider");
    });
    const executeVaultTool = mock(async () => ({
      ok: true,
      name: "search_vault",
      entityIds: [],
      response: {},
    }));
    const generateResponse = mock(async (_k, _q, _h, _c, _m, onUpdate) => {
      onUpdate("Fallback spoken reply.");
    });

    const { context, messages } = makeBaseContext({
      textGeneration: {
        generateResponse,
        vaultToolDeclarations: [{ name: "search_vault" }],
        generateToolTurn,
        executeVaultTool,
      } as any,
    });

    const executor = new GuestChatExecutor();
    await executor.execute(
      { type: "guest-chat", query: "Hello?", entityId: "npc-1" },
      context,
    );

    expect(generateResponse).toHaveBeenCalledTimes(1);
    expect(messages[messages.length - 1]?.content).toBe(
      "Fallback spoken reply.",
    );
  });

  it("cancels cleanly on AbortSignal without falling back to generateResponse", async () => {
    const controller = new AbortController();
    controller.abort();

    const generateToolTurn = mock(async () => ({ text: "Should not run" }));
    const executeVaultTool = mock(async () => ({
      ok: true,
      name: "search_vault",
      entityIds: [],
      response: {},
    }));
    const generateResponse = mock(async () => {});

    const { context, messages } = makeBaseContext({
      abortSignal: controller.signal,
      textGeneration: {
        generateResponse,
        vaultToolDeclarations: [{ name: "search_vault" }],
        generateToolTurn,
        executeVaultTool,
      } as any,
    });

    const executor = new GuestChatExecutor();
    await executor.execute(
      { type: "guest-chat", query: "Abort me", entityId: "npc-1" },
      context,
    );

    expect(generateToolTurn).not.toHaveBeenCalled();
    expect(generateResponse).not.toHaveBeenCalled();
    // Placeholder assistant message removed on abort
    expect(messages.filter((m) => m.role === "assistant")).toHaveLength(0);
  });
});
