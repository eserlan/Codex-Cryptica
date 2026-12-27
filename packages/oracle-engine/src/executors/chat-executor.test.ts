import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChatExecutor } from "./chat-executor";

const originalNavigator = globalThis.navigator;
const originalURL = globalThis.URL;

describe("ChatExecutor", () => {
  beforeEach(() => {
    (globalThis as any).navigator = { onLine: true } as any;
    (globalThis as any).URL = {
      createObjectURL: vi.fn(() => "url"),
      revokeObjectURL: originalURL?.revokeObjectURL,
    } as any;
  });

  afterEach(() => {
    (globalThis as any).navigator = originalNavigator;
    (globalThis as any).URL = originalURL;
  });

  describe("@mentions (#4052)", () => {
    const mentionedIntent = {
      type: "chat",
      query: "Who is @Elara Voss?",
      mentions: [
        {
          entityId: "e-elara",
          displayName: "Elara Voss",
          entityType: "character",
          start: 7,
          end: 18,
        },
      ],
      pinnedEntityIds: ["e-elara"],
    } as any;

    const buildContext = () => {
      const addMessage = vi.fn();
      return {
        addMessage,
        context: {
          chatHistory: { messages: [], addMessage, setMessages: vi.fn() },
          eventBus: { emit: vi.fn() },
          uiStore: { entityDiscoveryMode: "off" },
        } as any,
      };
    };

    it("stores the mentions on the user message and pins them for retrieval", async () => {
      const generator = {
        generateChatResponse: vi
          .fn()
          .mockResolvedValue({ primaryEntityId: "e-elara", sourceIds: [] }),
      };
      const executor = new ChatExecutor(generator as any);
      const { addMessage, context } = buildContext();

      await executor.execute(mentionedIntent, context);

      expect(addMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: "user",
          mentions: mentionedIntent.mentions,
        }),
      );
      expect(generator.generateChatResponse).toHaveBeenCalledWith(
        "Who is @Elara Voss?",
        context,
        expect.any(Function),
        expect.objectContaining({ pinnedEntityIds: ["e-elara"] }),
      );
    });

    it("leaves plain messages without a mentions field", async () => {
      const generator = {
        generateChatResponse: vi
          .fn()
          .mockResolvedValue({ primaryEntityId: undefined, sourceIds: [] }),
      };
      const executor = new ChatExecutor(generator as any);
      const { addMessage, context } = buildContext();

      await executor.execute({ type: "chat", query: "hello" } as any, context);

      const userCall = addMessage.mock.calls.find(
        (c: any[]) => c[0].role === "user",
      );
      expect(userCall?.[0]).not.toHaveProperty("mentions");
    });
  });

  it("should handle simple chat queries", async () => {
    const generator = {
      generateChatResponse: vi
        .fn()
        .mockResolvedValue({ primaryEntityId: "e1", sourceIds: [] }),
    };
    const executor = new ChatExecutor(generator as any);
    const addMessage = vi.fn();
    const emit = vi.fn();

    const context = {
      chatHistory: {
        messages: [],
        addMessage,
        setMessages: vi.fn(),
      },
      eventBus: { emit },
      uiStore: { entityDiscoveryMode: "off" },
    } as any;

    const intent = { type: "chat", query: "hello" } as any;

    await executor.execute(intent, context);

    expect(generator.generateChatResponse).toHaveBeenCalled();
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: "user" }),
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: "assistant" }),
    );

    // Check specific calls in order
    expect(emit).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ type: "ORACLE:COMMAND_STARTED" }),
    );
    expect(emit).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ type: "ORACLE:COMMAND_COMPLETED" }),
    );
  });

  it("should prevent concurrent execution", async () => {
    let startGeneration: () => void;
    const generationStarted = new Promise<void>((resolve) => {
      startGeneration = resolve;
    });
    let completeGeneration: (value: {
      primaryEntityId: string;
      sourceIds: string[];
    }) => void;
    const generation = new Promise<{
      primaryEntityId: string;
      sourceIds: string[];
    }>((resolve) => {
      completeGeneration = resolve;
    });
    const generator = {
      generateChatResponse: vi.fn().mockImplementation(() => {
        startGeneration();
        return generation;
      }),
    };
    const executor = new ChatExecutor(generator as any);
    const addMessage = vi.fn();

    const context = {
      chatHistory: { addMessage, messages: [] },
      eventBus: { emit: vi.fn() },
    } as any;

    const p1 = executor.execute({ type: "chat", query: "q1" }, context);
    const p2 = executor.execute({ type: "chat", query: "q2" }, context);

    await Promise.all([p2, generationStarted]);
    completeGeneration({ primaryEntityId: "e1", sourceIds: [] });
    await p1;

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("already processing a request"),
      }),
    );
  });

  it("should handle offline mode", async () => {
    (globalThis as any).navigator = { onLine: false } as any;
    const executor = new ChatExecutor();
    const addMessage = vi.fn();

    const context = {
      chatHistory: { addMessage, messages: [] },
      eventBus: { emit: vi.fn() },
    } as any;

    await executor.execute({ type: "chat", query: "hi" }, context);

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("Oracle is currently offline"),
      }),
    );
  });

  describe("stream coalescing lifecycle (#6501)", () => {
    function createCoalescingChatHistory() {
      const messages: any[] = [];
      const pending = new Map<string, Record<string, unknown>>();
      const flushStreamUpdates = vi.fn((id?: string) => {
        if (id) {
          const patch = pending.get(id);
          if (!patch) return;
          pending.delete(id);
          const idx = messages.findIndex((m) => m.id === id);
          if (idx !== -1) Object.assign(messages[idx], patch);
          return;
        }
        for (const [entryId, patch] of pending.entries()) {
          const idx = messages.findIndex((m) => m.id === entryId);
          if (idx !== -1) Object.assign(messages[idx], patch);
        }
        pending.clear();
      });
      const setStreamingMessageId = vi.fn();
      let streamingId: string | null = null;
      setStreamingMessageId.mockImplementation((id: string | null) => {
        streamingId = id;
      });

      return {
        get streamingId() {
          return streamingId;
        },
        history: {
          messages,
          addMessage: vi.fn(async (msg: any) => {
            messages.push({ ...msg });
          }),
          updateMessage: vi.fn(
            async (
              id: string,
              updates: Record<string, unknown>,
              persist = true,
            ) => {
              if (!persist) {
                streamingId = id;
                pending.set(id, { ...(pending.get(id) ?? {}), ...updates });
                return;
              }
              flushStreamUpdates(id);
              const idx = messages.findIndex((m) => m.id === id);
              if (idx !== -1) Object.assign(messages[idx], updates);
            },
          ),
          getMessages: vi.fn(async () => {
            flushStreamUpdates();
            return [...messages];
          }),
          setMessages: vi.fn(async (next: any[]) => {
            pending.clear();
            streamingId = null;
            messages.length = 0;
            messages.push(...next);
          }),
          flushStreamUpdates,
          setStreamingMessageId,
        },
      };
    }

    it("flushes trailing buffered chunks before reading finalMsgs and drafting on normal completion", async () => {
      const state = createCoalescingChatHistory();
      const propose = vi.fn().mockResolvedValue([]);
      const generator = {
        generateChatResponse: vi.fn(
          async (
            _q: string,
            _ctx: any,
            onPartial: (partial: string) => void,
          ) => {
            onPartial("First chunk");
            onPartial("First chunk + trailing chunk");
            return { primaryEntityId: "e1", sourceIds: ["e1"] };
          },
        ),
      };
      const executor = new ChatExecutor(generator as any, { propose } as any);

      await executor.execute(
        { type: "chat", query: "Describe the gate" } as any,
        {
          chatHistory: state.history,
          eventBus: { emit: vi.fn() },
          vault: { entities: {} },
          uiStore: { entityDiscoveryMode: "suggest" },
        } as any,
      );

      expect(state.history.flushStreamUpdates).toHaveBeenCalled();
      expect(state.history.setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(state.streamingId).toBeNull();
      expect(propose).toHaveBeenCalledWith(
        expect.stringContaining("First chunk + trailing chunk"),
        expect.any(Object),
      );
      expect(state.history.messages.at(-1)?.content).toBe(
        "First chunk + trailing chunk",
      );
    });

    it("flushes trailing buffered chunks on creation request completion", async () => {
      const state = createCoalescingChatHistory();
      const generator = {
        generateCreationResponse: vi.fn(
          async (
            _q: string,
            _ctx: any,
            onPartial: (partial: string) => void,
          ) => {
            onPartial("Created NPC draft");
            return { primaryEntityId: "npc-1", sourceIds: ["npc-1"] };
          },
        ),
      };
      const executor = new ChatExecutor(generator as any);

      await executor.execute(
        { type: "chat", query: "Create an NPC tavern keeper" } as any,
        {
          chatHistory: state.history,
          eventBus: { emit: vi.fn() },
          vault: { entities: {} },
          uiStore: { entityDiscoveryMode: "off" },
        } as any,
      );

      expect(state.history.flushStreamUpdates).toHaveBeenCalled();
      expect(state.history.setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(state.history.messages.at(-1)).toEqual(
        expect.objectContaining({
          content: "Created NPC draft",
          entityId: "npc-1",
        }),
      );
    });

    it("flushes partial streamed text and clears streamingMessageId when generation throws or aborts", async () => {
      const state = createCoalescingChatHistory();
      const generator = {
        generateChatResponse: vi.fn(
          async (
            _q: string,
            _ctx: any,
            onPartial: (partial: string) => void,
          ) => {
            onPartial("Partial before failure");
            throw new Error("Stream aborted");
          },
        ),
      };
      const executor = new ChatExecutor(generator as any);
      const emit = vi.fn();

      await executor.execute(
        { type: "chat", query: "Tell me a tale" } as any,
        {
          chatHistory: state.history,
          eventBus: { emit },
          vault: { entities: {} },
          uiStore: { entityDiscoveryMode: "off" },
        } as any,
      );

      expect(state.history.flushStreamUpdates).toHaveBeenCalled();
      expect(state.history.setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(state.streamingId).toBeNull();
      const assistant = state.history.messages.find(
        (m) => m.role === "assistant",
      );
      const systemErr = state.history.messages.find((m) => m.role === "system");
      expect(assistant?.content).toBe("Partial before failure");
      expect(systemErr?.content).toBe("Stream aborted");
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: "ORACLE:COMMAND_FAILED" }),
      );
    });
  });
});
