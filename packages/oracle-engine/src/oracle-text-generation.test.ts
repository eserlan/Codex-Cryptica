import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateChatResponse,
  generateCreationResponse,
} from "./oracle-text-generation";
import { entityContentHash } from "./lore-delta";
import { oracleConversationId } from "./conversation-id";
import type { OracleExecutionContext } from "./types";

describe("Oracle text generation", () => {
  let context: OracleExecutionContext;

  beforeEach(() => {
    context = {
      modelName: "model",
      vaultId: "vault-1",
      interactionsEnabled: true,
      vault: { entities: { one: { id: "one", title: "One" } } },
      uiStore: {},
      chatHistory: {
        messages: [
          { role: "user", content: "Current question" },
          { role: "assistant", content: "" },
        ],
      },
      contextRetrieval: {
        retrieveContext: vi.fn().mockResolvedValue({
          primaryEntityId: "one",
          sourceIds: ["one"],
          content: "Vault lore",
          entries: [{ id: "one", snippet: "Vault lore", hash: "hash-1" }],
        }),
      },
      textGeneration: {
        generateResponse: vi.fn().mockResolvedValue(undefined),
      },
      onTurnDiagnostic: vi.fn(),
    };
  });

  it("passes context, delta lore, categories, options and streaming callbacks to chat", async () => {
    context.categories = [
      { id: " character " },
      { id: "character" },
      { id: "" },
      null,
    ] as any;
    context.getAdventurePlayContext = async () => ({
      text: " Scene ",
      contextKey: "adv-1",
      mode: "custom",
      sessionIds: ["session-1"],
    });
    const onPartial = vi.fn();
    context.textGeneration.generateResponse.mockImplementation(
      async (...args: any[]) => {
        args[5]("Partial response");
        return { transport: "stateless", usage: { totalTokens: 7 } };
      },
    );
    const result = await generateChatResponse("Question", context, onPartial, {
      requestId: "request-1",
      pinnedEntityIds: ["one"],
      existingEntities: [],
    });
    expect(result).toEqual({ primaryEntityId: "one", sourceIds: ["one"] });
    expect(onPartial).toHaveBeenCalledWith("Partial response");
    expect(context.textGeneration.generateResponse).toHaveBeenCalledWith(
      "",
      "Question",
      [],
      "Vault lore\n\nScene",
      "model",
      expect.any(Function),
      undefined,
      ["character"],
      {
        requestId: "request-1",
        pinnedEntityIds: ["one"],
        existingEntities: [],
        loreEntries: [
          { id: "one", snippet: "Vault lore", hash: "hash-1" },
          {
            id: "__adventure_play__",
            snippet: "Scene",
            hash: entityContentHash("Scene"),
          },
        ],
        conversationId: oracleConversationId("vault-1", "adv-1"),
        interactionsEnabled: true,
      },
    );
    expect(context.onTurnDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        generation: expect.objectContaining({
          transport: "stateless",
          usage: { promptTokens: null, candidatesTokens: null, totalTokens: 7 },
        }),
      }),
    );
  });

  it("uses the tool turn and local executor when the production adapter exposes them", async () => {
    const declarations = [
      {
        name: "get_entity",
        description: "Retrieve an entity by ID.",
        parameters: {
          type: "OBJECT",
          properties: { id: { type: "STRING" } },
          required: ["id"],
        },
      },
    ];
    const generateToolTurn = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [{ name: "get_entity", args: { id: "one" } }],
      })
      .mockResolvedValueOnce({ text: "Grounded tool answer." });
    const executeVaultTool = vi.fn().mockResolvedValue({
      ok: true,
      name: "get_entity",
      entityIds: ["one"],
      response: { id: "one", content: "Vault lore" },
    });
    context.textGeneration = {
      ...context.textGeneration,
      generateToolTurn,
      executeVaultTool,
      vaultToolDeclarations: declarations,
    } as any;

    const onPartial = vi.fn();
    const result = await generateChatResponse("Question", context, onPartial);

    expect(generateToolTurn).toHaveBeenCalledTimes(2);
    expect(generateToolTurn.mock.calls[0][0].tools).toEqual([
      { functionDeclarations: declarations },
    ]);
    expect(generateToolTurn.mock.calls[1][0].tools).toEqual([
      { functionDeclarations: declarations },
    ]);
    expect(executeVaultTool).toHaveBeenCalledWith(
      { name: "get_entity", args: { id: "one" } },
      expect.objectContaining({ vault: context.vault }),
    );
    expect(onPartial).toHaveBeenCalledWith("Grounded tool answer.");
    expect(result.sourceIds).toContain("one");
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "Scene"],
    ["", "Scene"],
    [" \n ", "Scene"],
    [" Lore ", " Lore \n\nScene"],
  ])(
    "combines adventure context with retrieved text %j",
    async (content, expected) => {
      context.contextRetrieval.retrieveContext.mockResolvedValue({
        sourceIds: [],
        content,
      });
      context.getAdventurePlayContext = async () => "Scene";
      await generateChatResponse("Question", context, vi.fn());
      expect(context.textGeneration.generateResponse.mock.calls[0][3]).toBe(
        expected,
      );
      expect(
        context.textGeneration.generateResponse.mock.calls[0][8].loreEntries,
      ).toHaveLength(1);
    },
  );

  it("leaves absent lore absent and defaults the existing entities to the vault", async () => {
    context.contextRetrieval.retrieveContext.mockResolvedValue({
      sourceIds: [],
    });
    await generateChatResponse("Question", context, vi.fn());
    const args = context.textGeneration.generateResponse.mock.calls[0];
    expect(args[3]).toBeUndefined();
    expect(args[8].loreEntries).toBeUndefined();
    expect(args[8].existingEntities).toEqual(
      Object.values(context.vault.entities),
    );
  });

  it.each([false, true])(
    "marks absent Vault evidence with adventure context %j",
    async (withAdventure) => {
      context.contextRetrieval.retrieveContext.mockResolvedValue({
        sourceIds: [],
        noRelevantMatch: true,
      });
      if (withAdventure) context.getAdventurePlayContext = async () => "Scene";
      await generateChatResponse("Question", context, vi.fn());
      const query = context.textGeneration.generateResponse.mock.calls[0][1];
      expect(query).toContain("[VAULT RETRIEVAL STATUS]");
      expect(query).toContain(
        withAdventure ? "provisional adventure play" : "clearly as proposals",
      );
    },
  );

  it("names the conversation focus for the model without replacing the raw query", async () => {
    context.vault.entities.one.title = "Lyra Vance";
    context.chatHistory.messages = [
      { role: "user", content: "Who is Lyra Vance?" },
      { role: "assistant", content: "A scholar", entityId: "one" },
      { role: "user", content: "What does she carry?" },
      { role: "assistant", content: "" },
    ];
    await generateChatResponse("What does she carry?", context, vi.fn());
    const query = context.textGeneration.generateResponse.mock.calls[0][1];
    expect(query.startsWith("What does she carry?")).toBe(true);
    expect(query).toContain(
      '[CONVERSATION FOCUS] Pronouns here most likely refer to "Lyra Vance"',
    );
  });

  it("starts retrieval and Adventure Play resolution before waiting for either", async () => {
    const retrieval = Promise.withResolvers<{ sourceIds: string[] }>();
    const adventure = Promise.withResolvers<string>();
    context.contextRetrieval.retrieveContext.mockReturnValue(retrieval.promise);
    context.getAdventurePlayContext = vi
      .fn()
      .mockReturnValue(adventure.promise);
    const pending = generateChatResponse("Question", context, vi.fn());
    await Promise.resolve();
    expect(context.contextRetrieval.retrieveContext).toHaveBeenCalledTimes(1);
    expect(context.getAdventurePlayContext).toHaveBeenCalledTimes(1);
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
    retrieval.resolve({ sourceIds: [] });
    adventure.resolve("Scene");
    await pending;
  });

  it.each([
    [undefined, true, "interaction"],
    ["own-key", true, "stateless"],
    [undefined, false, "stateless"],
  ] as const)(
    "retains the default transport on failure with key %j and interactions %j",
    async (key, enabled, transport) => {
      context.effectiveApiKey = key;
      context.interactionsEnabled = enabled;
      context.textGeneration.generateResponse.mockRejectedValueOnce(
        "cancelled",
      );
      await expect(
        generateChatResponse("Question", context, vi.fn()),
      ).rejects.toBe("cancelled");
      expect(context.onTurnDiagnostic).toHaveBeenCalledWith(
        expect.objectContaining({
          generation: expect.objectContaining({
            transport,
            error: "cancelled",
            usage: null,
          }),
        }),
      );
    },
  );

  it("anchors primaryEntityId on the retrieved candidate named in the streamed reply (#5646)", async () => {
    context.vault.entities = {
      andras: { id: "andras", title: "Király András the Wise" },
      kiraly: { id: "kiraly", title: "Király" },
      tamas: { id: "tamas", title: "Király Tamas VII" },
    };
    context.contextRetrieval.retrieveContext = vi.fn().mockResolvedValue({
      content: "Vault lore",
      primaryEntityId: "andras",
      sourceIds: ["andras", "kiraly", "tamas"],
    });
    context.textGeneration.generateResponse = vi
      .fn()
      .mockImplementation(
        async (
          _key,
          _q,
          _hist,
          _ctx,
          _model,
          onPartial: (partial: string) => void,
        ) => {
          onPartial("The current king of Pagen is Király Tamas VII.");
        },
      );

    const onPartial = vi.fn();
    const result = await generateChatResponse(
      "Who is the current king of Pagen?",
      context,
      onPartial,
    );

    expect(result.primaryEntityId).toBe("tamas");
    expect(onPartial).toHaveBeenCalledWith(
      "The current king of Pagen is Király Tamas VII.",
    );
    expect(context.onTurnDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({ primaryEntityId: "tamas" }),
    );
  });

  it("falls back to retrieved primaryEntityId when the reply mentions no candidate (#5646)", async () => {
    context.vault.entities = {
      andras: { id: "andras", title: "Király András the Wise" },
      tamas: { id: "tamas", title: "Király Tamas VII" },
    };
    context.contextRetrieval.retrieveContext = vi.fn().mockResolvedValue({
      content: "Vault lore",
      primaryEntityId: "andras",
      sourceIds: ["andras", "tamas"],
    });
    context.textGeneration.generateResponse = vi
      .fn()
      .mockImplementation(
        async (
          _key,
          _q,
          _hist,
          _ctx,
          _model,
          onPartial: (partial: string) => void,
        ) => {
          onPartial("The records are silent on who holds the throne today.");
        },
      );

    const result = await generateChatResponse(
      "Who is the current king of Pagen?",
      context,
      vi.fn(),
    );

    expect(result.primaryEntityId).toBe("andras");
  });

  it("propagates context failures without invoking generation or its diagnostic callback", async () => {
    context.getAdventurePlayContext = vi
      .fn()
      .mockRejectedValue(new Error("adventure failed"));
    await expect(
      generateChatResponse("Question", context, vi.fn()),
    ).rejects.toThrow("adventure failed");
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
    expect(context.onTurnDiagnostic).not.toHaveBeenCalled();
  });

  it("uses structured creation with the same combined context and category ids", async () => {
    context.effectiveApiKey = "own-key";
    context.getAdventurePlayContext = async () => "Scene";
    context.textGeneration.generateStructuredEntity = vi.fn();
    context.categories = [{ id: " note " }, { id: "note" }] as any;
    const onPartial = vi.fn();
    expect(
      await generateCreationResponse("Create", context, onPartial),
    ).toEqual({ primaryEntityId: "one", sourceIds: ["one"] });
    expect(
      context.textGeneration.generateStructuredEntity,
    ).toHaveBeenCalledWith(
      "own-key",
      "Create",
      "Vault lore\n\nScene",
      "model",
      onPartial,
      ["note"],
    );
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
  });

  it("falls back to ordinary text generation for creation when structured output is absent", async () => {
    const onPartial = vi.fn();
    await generateCreationResponse("Create", context, onPartial);
    expect(context.textGeneration.generateResponse).toHaveBeenCalledWith(
      "",
      "Create",
      [],
      "Vault lore",
      "model",
      expect.any(Function),
      undefined,
      [],
    );
    expect(context.onTurnDiagnostic).not.toHaveBeenCalled();
  });

  it("propagates a structured creation failure", async () => {
    const failure = new Error("structured generation failed");
    context.textGeneration.generateStructuredEntity = vi
      .fn()
      .mockRejectedValue(failure);
    await expect(
      generateCreationResponse("Create", context, vi.fn()),
    ).rejects.toBe(failure);
    expect(context.textGeneration.generateResponse).not.toHaveBeenCalled();
  });
});
