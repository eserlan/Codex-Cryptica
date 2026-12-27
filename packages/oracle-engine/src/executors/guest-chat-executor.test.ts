import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GuestChatExecutor } from "./guest-chat-executor";

const originalNavigator = globalThis.navigator;

// ─── shared helpers ───────────────────────────────────────────────────────────

function makeContext(
  entityOverrides: Record<string, any> = {},
  extra: Record<string, any> = {},
) {
  return {
    chatHistory: {
      addMessage: vi.fn(),
      updateMessage: vi.fn(),
      getMessages: vi.fn().mockResolvedValue([]),
      setMessages: vi.fn(),
      messages: [],
    },
    eventBus: { emit: vi.fn() },
    vault: { entities: entityOverrides },
    effectiveApiKey: "mock-key",
    modelName: "mock-model",
    textGeneration: { generateResponse: vi.fn().mockResolvedValue(undefined) },
    ...extra,
  } as any;
}

function makeCharacter(overrides: Record<string, any> = {}) {
  return {
    id: "char-1",
    title: "Blacksmith Joe",
    type: "character",
    content: "Joe works at the forge.",
    lore: "## Personality & Voice\n- Deep voice.\n\n## Knowledge & Expertise\n- Iron work.",
    connections: [],
    guestChatConfig: { isEnabled: true, contextScope: "public" },
    ...overrides,
  };
}

function systemPromptFrom(ctx: any) {
  return ctx.textGeneration.generateResponse.mock.calls[0][8]
    .systemInstructionOverride as string;
}

// ─── offline / disabled ───────────────────────────────────────────────────────

describe("GuestChatExecutor", () => {
  beforeEach(() => {
    (globalThis as any).navigator = { onLine: true };
  });
  afterEach(() => {
    (globalThis as any).navigator = originalNavigator;
  });

  it("handles offline mode", async () => {
    (globalThis as any).navigator = { onLine: false };
    const executor = new GuestChatExecutor();
    const addMessage = vi.fn();
    const ctx = {
      chatHistory: { addMessage, messages: [] },
      eventBus: { emit: vi.fn() },
    } as any;
    await executor.execute(
      { type: "guest-chat", query: "hello", entityId: "char-1" },
      ctx,
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "system",
        content: expect.stringContaining("offline"),
      }),
    );
  });

  it("rejects disabled characters with an unavailable notice", async () => {
    const executor = new GuestChatExecutor();
    const addMessage = vi.fn();
    const generateResponse = vi.fn();
    const ctx = makeContext(
      {
        "char-1": {
          id: "char-1",
          type: "character",
          guestChatConfig: { isEnabled: false },
        },
      },
      { textGeneration: { generateResponse } },
    );
    ctx.chatHistory.addMessage = addMessage;

    await executor.execute(
      { type: "guest-chat", query: "hello", entityId: "char-1" },
      ctx,
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("no longer available"),
      }),
    );
    expect(generateResponse).not.toHaveBeenCalled();
  });

  it("rejects characters without personality or voice guidance with an actionable error", async () => {
    const executor = new GuestChatExecutor();
    const addMessage = vi.fn();
    const generateResponse = vi.fn();
    const ctx = makeContext(
      {
        "char-1": {
          id: "char-1",
          type: "character",
          lore: "## Other Section\nSome notes.",
          guestChatConfig: { isEnabled: true, extraInstructions: "" },
        },
      },
      { textGeneration: { generateResponse } },
    );
    ctx.chatHistory.addMessage = addMessage;

    await executor.execute(
      { type: "guest-chat", query: "hello", entityId: "char-1" },
      ctx,
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("Personality & Voice"),
      }),
    );
    expect(generateResponse).not.toHaveBeenCalled();
  });

  // ─── system prompt structure ──────────────────────────────────────────────────

  it("includes OUTPUT FORMAT block before role-play content", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      { type: "guest-chat", query: "Who are you?", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("OUTPUT FORMAT");
    expect(prompt).toContain("Begin with the first word");
    expect(prompt.indexOf("OUTPUT FORMAT")).toBeLessThan(
      prompt.indexOf("You are roleplaying"),
    );
  });

  it("emits dialogue-only constraint with prohibited patterns named", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      { type: "guest-chat", query: "Hello.", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("spoken dialogue only");
    expect(prompt).toContain("stage directions");
    expect(prompt).toContain("Paragraph breaks");
    expect(prompt).toContain("calibration rules");
  });

  it("includes personality, knowledge, and background sections", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      { type: "guest-chat", query: "Who are you?", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("Joe works at the forge.");
    expect(prompt).toContain("Deep voice.");
    expect(prompt).toContain("Iron work.");
  });

  // ─── relationship graph ───────────────────────────────────────────────────────

  it("includes RELATIONSHIP GRAPH section with [YOU] and [GUEST] markers", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      "char-1": makeCharacter({ connections: [] }),
      "guest-1": {
        id: "guest-1",
        title: "Adventurer",
        type: "character",
        connections: [],
      },
    });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Hello.",
        entityId: "char-1",
        data: { guestCharacterId: "guest-1" },
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("RELATIONSHIP GRAPH");
    expect(prompt).toContain("[YOU]");
    expect(prompt).toContain("[GUEST]");
  });

  it("shows direct connection type and label in the graph", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      kardos: makeCharacter({
        id: "kardos",
        title: "Master Kardos",
        content: "Wise wizard.",
        connections: [
          {
            target: "verfarkas",
            type: "friendly",
            label: "mentor of",
            strength: 1,
          },
        ],
      }),
      verfarkas: {
        id: "verfarkas",
        title: "Verfarkas",
        type: "character",
        connections: [],
      },
    });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Hello.",
        entityId: "kardos",
        data: { guestCharacterId: "verfarkas" },
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("RELATIONSHIP GRAPH");
    expect(prompt).toContain("friendly");
    expect(prompt).toContain("mentor of");
    expect(prompt).toContain("Verfarkas");
  });

  it("shows transitive path through faction intermediaries in the graph", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      laszlo: makeCharacter({
        id: "laszlo",
        title: "Patriarch László",
        content: "Tribe leader.",
        connections: [
          {
            target: "aranyver",
            type: "friendly",
            label: "leader of",
            strength: 1,
          },
        ],
      }),
      verfarkas: {
        id: "verfarkas",
        title: "Verfarkas",
        type: "character",
        connections: [{ target: "younglings", type: "member_of", strength: 1 }],
      },
      younglings: {
        id: "younglings",
        title: "Younglings",
        type: "faction",
        connections: [{ target: "aranyver", type: "part_of", strength: 1 }],
      },
      aranyver: {
        id: "aranyver",
        title: "Aranyver",
        type: "faction",
        connections: [],
      },
    });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Greetings.",
        entityId: "laszlo",
        data: { guestCharacterId: "verfarkas" },
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("RELATIONSHIP GRAPH");
    // All intermediary entities should appear in the graph
    expect(prompt).toContain("Younglings");
    expect(prompt).toContain("Aranyver");
    expect(prompt).toContain("member_of");
    expect(prompt).toContain("part_of");
    expect(prompt).toContain("leader of");
  });

  it("handles reverse edges (faction → character) in graph output", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      laszlo: makeCharacter({
        id: "laszlo",
        title: "Patriarch László",
        content: "Tribe leader.",
        connections: [],
      }),
      verfarkas: {
        id: "verfarkas",
        title: "Verfarkas",
        type: "character",
        connections: [{ target: "younglings", type: "member_of", strength: 1 }],
      },
      younglings: {
        id: "younglings",
        title: "Younglings",
        type: "faction",
        connections: [{ target: "aranyver", type: "part_of", strength: 1 }],
      },
      aranyver: {
        id: "aranyver",
        title: "Aranyver",
        type: "faction",
        // Faction points TO László (reverse edge from character's perspective)
        connections: [{ target: "laszlo", type: "leader_of", strength: 1 }],
      },
    });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Greetings.",
        entityId: "laszlo",
        data: { guestCharacterId: "verfarkas" },
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("RELATIONSHIP GRAPH");
    expect(prompt).toContain("Younglings");
    expect(prompt).toContain("Aranyver");
    // Reverse edge should appear as ← in László's entry
    expect(prompt).toContain("←");
  });

  it("instructs the AI to use the graph to determine relationship and tone", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      { type: "guest-chat", query: "Hello.", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("RELATIONSHIP GRAPH");
    // Rule 4 should tell the AI to interpret the graph
    expect(prompt).toContain("Connection types");
    expect(prompt).toContain("labels");
    expect(prompt).toContain("shared group");
  });

  // ─── world knowledge ─────────────────────────────────────────────────────────

  it("includes WORLD KNOWLEDGE section with public content of directly connected entities", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      kardos: makeCharacter({
        id: "kardos",
        title: "Master Kardos",
        content: "Wise wizard of the sanctum.",
        connections: [
          {
            target: "verfarkas",
            type: "friendly",
            label: "mentor of",
            strength: 1,
          },
          { target: "swift-wing", type: "member_of", strength: 1 },
        ],
      }),
      verfarkas: {
        id: "verfarkas",
        title: "Verfarkas",
        type: "character",
        content: "A young wolf-warrior of the Aranyver band.",
        connections: [],
      },
      "swift-wing": {
        id: "swift-wing",
        title: "Swift Wing Eagles",
        type: "faction",
        content: "An elite scouting faction within the tribe.",
        connections: [],
      },
    });
    await executor.execute(
      { type: "guest-chat", query: "Who do you know?", entityId: "kardos" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("WORLD KNOWLEDGE");
    expect(prompt).toContain("First-level knowledge");
    expect(prompt).toContain("Verfarkas");
    expect(prompt).toContain("young wolf-warrior");
    expect(prompt).toContain("Swift Wing Eagles");
    expect(prompt).toContain("elite scouting faction");
  });

  it("includes 2-hop entities in WORLD KNOWLEDGE at reduced length", async () => {
    const executor = new GuestChatExecutor();
    // Kardos → Swift Wing Eagles → Aranyver (2-hop)
    const ctx = makeContext({
      kardos: makeCharacter({
        id: "kardos",
        title: "Master Kardos",
        content: "Wise wizard.",
        connections: [{ target: "swift-wing", type: "member_of", strength: 1 }],
      }),
      "swift-wing": {
        id: "swift-wing",
        title: "Swift Wing Eagles",
        type: "faction",
        content: "Elite scouts.",
        connections: [{ target: "aranyver", type: "part_of", strength: 1 }],
      },
      aranyver: {
        id: "aranyver",
        title: "Aranyver",
        type: "faction",
        content:
          "The Aranyver are an ancient tribe of the deep forest, known for their mastery of spirit magic and their fierce defence of territorial boundaries.",
        connections: [],
      },
    });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Tell me about the tribe.",
        entityId: "kardos",
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("WORLD KNOWLEDGE");
    expect(prompt).toContain("Second-level knowledge");
    expect(prompt).toContain("Aranyver");
    expect(prompt).toContain("ancient tribe");
    // Second-level note should tell the AI to express uncertainty
    expect(prompt).toContain("secondhand");
  });

  it("shows WORLD KNOWLEDGE with placeholder when connected entity has no public content", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      "char-1": makeCharacter({
        connections: [{ target: "faction-1", type: "member_of", strength: 1 }],
      }),
      "faction-1": {
        id: "faction-1",
        title: "Mystery Faction",
        type: "faction",
        content: "",
        connections: [],
      },
    });
    await executor.execute(
      { type: "guest-chat", query: "Hello.", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("WORLD KNOWLEDGE");
    expect(prompt).toContain("Mystery Faction");
    expect(prompt).toContain("no public summary");
  });

  // ─── lore scope ───────────────────────────────────────────────────────────────

  it("public scope: does not include private lore notes", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      "char-1": makeCharacter({
        lore: "## Personality & Voice\n- Deep voice.\n## Secrets\nHe is secretly a spy.",
        guestChatConfig: { isEnabled: true, contextScope: "public" },
      }),
    });
    await executor.execute(
      { type: "guest-chat", query: "Who are you?", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).not.toContain("secretly a spy");
  });

  it("hybrid scope: includes HIDDEN PRIVATE LORE block", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({
      "char-1": makeCharacter({
        lore: "## Personality & Voice\n- Deep voice.\n## Secrets\nHe is the heir to the throne.",
        guestChatConfig: { isEnabled: true, contextScope: "hybrid" },
      }),
    });
    await executor.execute(
      { type: "guest-chat", query: "Who are you?", entityId: "char-1" },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("HIDDEN PRIVATE LORE");
    expect(prompt).toContain("heir to the throne");
  });

  it("injects SCENE DIRECTION / ORACLE OVERRIDE block when intent.cue is provided", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      {
        type: "guest-chat",
        query: "What treasure lies within?",
        cue: "Crown, Cushion",
        entityId: "char-1",
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("SCENE DIRECTION / ORACLE OVERRIDE");
    expect(prompt).toContain("Crown, Cushion");
    expect(prompt).toContain("MANDATORY INSTRUCTION FOR ORACLE CUE");
  });

  it("extracts inline (Cue: ...) syntax and injects it into system prompt", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      {
        type: "guest-chat",
        query: "(Cue: No, and... / Suspicious) Will you grant us passage?",
        entityId: "char-1",
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("SCENE DIRECTION / ORACLE OVERRIDE");
    expect(prompt).toContain("No, and... / Suspicious");
    // Verify query passed to LLM is cleaned of the cue prefix
    expect(ctx.textGeneration.generateResponse.mock.calls[0][1]).toBe(
      "Will you grant us passage?",
    );
  });

  it("extracts inline [Oracle: ...] syntax with brackets", async () => {
    const executor = new GuestChatExecutor();
    const ctx = makeContext({ "char-1": makeCharacter() });
    await executor.execute(
      {
        type: "guest-chat",
        query: "Will you grant us passage? [Oracle: Yes, but...]",
        entityId: "char-1",
      },
      ctx,
    );
    const prompt = systemPromptFrom(ctx);
    expect(prompt).toContain("SCENE DIRECTION / ORACLE OVERRIDE");
    expect(prompt).toContain("Yes, but...");
    expect(ctx.textGeneration.generateResponse.mock.calls[0][1]).toBe(
      "Will you grant us passage?",
    );
  });

  describe("stream coalescing lifecycle (#6501)", () => {
    it("cancels pending stream updates before removing assistantMsg on abort so a delayed frame cannot resurrect it", async () => {
      const executor = new GuestChatExecutor();
      const messages: any[] = [];
      const pending = new Map<string, any>();
      const callOrder: string[] = [];

      const abortController = new AbortController();
      const cancelStreamUpdates = vi.fn((id?: string) => {
        callOrder.push(`cancel:${id}`);
        if (id) pending.delete(id);
        else pending.clear();
      });
      const flushStreamUpdates = vi.fn(() => {
        callOrder.push("flush");
        for (const [id, patch] of pending.entries()) {
          const target = messages.find((m) => m.id === id);
          if (target) Object.assign(target, patch);
        }
        pending.clear();
      });
      const setStreamingMessageId = vi.fn((id: string | null) => {
        callOrder.push(`streaming:${id}`);
      });

      const ctx = makeContext(
        { "char-1": makeCharacter() },
        {
          abortSignal: abortController.signal,
          chatHistory: {
            messages,
            addMessage: vi.fn(async (msg: any) => {
              messages.push({ ...msg });
            }),
            updateMessage: vi.fn(
              async (id: string, updates: any, persist = true) => {
                if (!persist) {
                  pending.set(id, { ...(pending.get(id) ?? {}), ...updates });
                }
              },
            ),
            getMessages: vi.fn(async () => {
              flushStreamUpdates();
              return [...messages];
            }),
            setMessages: vi.fn(async (next: any[]) => {
              callOrder.push("setMessages");
              messages.length = 0;
              messages.push(...next);
            }),
            cancelStreamUpdates,
            flushStreamUpdates,
            setStreamingMessageId,
          },
          textGeneration: {
            vaultToolDeclarations: [],
            generateToolTurn: vi.fn(async () => {
              const assistant = messages.find((m) => m.role === "assistant");
              pending.set(assistant.id, { content: "Buffered ghost text" });
              abortController.abort();
              const err = new Error("Aborted");
              err.name = "AbortError";
              throw err;
            }),
            executeVaultTool: vi.fn(),
            generateResponse: vi.fn(),
          },
        },
      );

      await executor.execute(
        { type: "guest-chat", query: "Hello", entityId: "char-1" },
        ctx,
      );

      expect(cancelStreamUpdates).toHaveBeenCalledTimes(1);
      const cancelIdx = callOrder.findIndex((c) => c.startsWith("cancel:"));
      const setIdx = callOrder.indexOf("setMessages");
      expect(cancelIdx).toBeGreaterThanOrEqual(0);
      expect(cancelIdx).toBeLessThan(setIdx);
      expect(setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(messages.some((m) => m.role === "assistant")).toBe(false);

      // Even if a delayed frame flushes afterwards, nothing is resurrected
      flushStreamUpdates();
      expect(messages.some((m) => m.role === "assistant")).toBe(false);
    });

    it("flushes pending stream updates on completion and on error", async () => {
      const executor = new GuestChatExecutor();
      const messages: any[] = [];
      const pending = new Map<string, any>();

      const flushStreamUpdates = vi.fn(() => {
        for (const [id, patch] of pending.entries()) {
          const target = messages.find((m) => m.id === id);
          if (target) Object.assign(target, patch);
        }
        pending.clear();
      });
      const setStreamingMessageId = vi.fn();

      const ctx = makeContext(
        { "char-1": makeCharacter() },
        {
          chatHistory: {
            messages,
            addMessage: vi.fn(async (msg: any) => {
              messages.push({ ...msg });
            }),
            updateMessage: vi.fn(
              async (id: string, updates: any, persist = true) => {
                if (!persist) {
                  pending.set(id, { ...(pending.get(id) ?? {}), ...updates });
                }
              },
            ),
            getMessages: vi.fn(async () => {
              flushStreamUpdates();
              return [...messages];
            }),
            setMessages: vi.fn(async (next: any[]) => {
              pending.clear();
              messages.length = 0;
              messages.push(...next);
            }),
            flushStreamUpdates,
            setStreamingMessageId,
          },
          textGeneration: {
            generateResponse: vi.fn(
              async (
                _key: string,
                _q: string,
                _h: any,
                _ctx: string,
                _model: string,
                onPartial: (p: string) => void,
              ) => {
                onPartial("Greetings, traveler.");
              },
            ),
          },
        },
      );

      await executor.execute(
        { type: "guest-chat", query: "Hello", entityId: "char-1" },
        ctx,
      );

      expect(flushStreamUpdates).toHaveBeenCalled();
      expect(setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(messages.at(-1)).toEqual(
        expect.objectContaining({
          role: "assistant",
          content: "Greetings, traveler.",
          entityId: "char-1",
        }),
      );

      // Now simulate mid-stream error
      messages.length = 0;
      pending.clear();
      flushStreamUpdates.mockClear();
      setStreamingMessageId.mockClear();
      ctx.textGeneration.generateResponse.mockImplementationOnce(
        async (
          _key: string,
          _q: string,
          _h: any,
          _ctx: string,
          _model: string,
          onPartial: (p: string) => void,
        ) => {
          onPartial("Partial reply");
          throw new Error("Network drop");
        },
      );

      await executor.execute(
        { type: "guest-chat", query: "Again?", entityId: "char-1" },
        ctx,
      );

      expect(flushStreamUpdates).toHaveBeenCalled();
      expect(setStreamingMessageId).toHaveBeenCalledWith(null);
      expect(messages.find((m) => m.role === "assistant")?.content).toBe(
        "Partial reply",
      );
      expect(messages.find((m) => m.role === "system")?.content).toContain(
        "Network drop",
      );
    });
  });
});
