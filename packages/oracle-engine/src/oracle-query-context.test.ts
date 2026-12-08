import { beforeEach, describe, expect, it, vi } from "vitest";
import { getVisibleEntity, retrieveForQuery } from "./oracle-query-context";
import type { OracleExecutionContext } from "./types";

describe("Oracle query context", () => {
  let context: OracleExecutionContext;

  beforeEach(() => {
    context = {
      modelName: "model",
      vault: {
        entities: {
          lyra: { id: "lyra", title: "Lyra Vance", type: "character" },
        },
      },
      uiStore: {},
      chatHistory: { messages: [] },
      textGeneration: {
        expandQuery: vi.fn().mockResolvedValue("expanded query"),
      },
      contextRetrieval: {
        retrieveContext: vi.fn().mockResolvedValue({
          primaryEntityId: "lyra",
          sourceIds: ["lyra"],
          content: "lore",
        }),
      },
    };
  });

  it("keeps plain retrieval at five arguments and resends all lore", async () => {
    const result = await retrieveForQuery("Who is Lyra?", context);
    expect(context.contextRetrieval.retrieveContext).toHaveBeenCalledWith(
      "Who is Lyra?",
      new Set(),
      context.vault,
      undefined,
      false,
    );
    expect(result).toMatchObject({
      content: "lore",
      searchQuery: "Who is Lyra?",
      queryExpanded: false,
    });
    expect(context.textGeneration.expandQuery).not.toHaveBeenCalled();
  });

  it("combines follow-up focus with explicit entity pins", async () => {
    context.chatHistory.messages = [
      { role: "user", content: "Who is Lyra Vance?" },
      { role: "assistant", content: "A scholar.", entityId: "lyra" },
      { role: "user", content: "What does she carry?" },
      { role: "assistant", content: "" },
    ];
    const result = await retrieveForQuery("What does she carry?", context, [
      "archive",
    ]);
    expect(result.focusTitle).toBe("Lyra Vance");
    expect(context.contextRetrieval.retrieveContext.mock.calls[0][5]).toEqual({
      pinnedEntityIds: ["archive"],
      focusEntityIds: ["lyra"],
    });
    expect(context.textGeneration.expandQuery).not.toHaveBeenCalled();
  });

  it("expands an unfocused query with only completed conversation history", async () => {
    context.chatHistory.messages = [
      { role: "user", content: "Earlier" },
      { role: "assistant", content: "Answer" },
      { role: "user", content: "Question" },
      { role: "assistant", content: "" },
    ];
    const result = await retrieveForQuery("Unrelated question", context);
    expect(context.textGeneration.expandQuery).toHaveBeenCalledWith(
      "",
      "Unrelated question",
      context.chatHistory.messages.slice(0, -2),
    );
    expect(result.searchQuery).toBe("expanded query");
    expect(result.queryExpanded).toBe(true);
    context.textGeneration.expandQuery.mockResolvedValueOnce(
      "Unrelated question",
    );
    expect(
      (await retrieveForQuery("Unrelated question", context)).queryExpanded,
    ).toBe(false);
  });

  it("does not expand without a generation service", async () => {
    context.chatHistory.messages = [{}, {}, {}];
    context.textGeneration = undefined;
    expect((await retrieveForQuery("Question", context)).searchQuery).toBe(
      "Question",
    );
  });

  it("excludes hidden entities from Guest conversation focus and direct lookup", async () => {
    const hidden = { id: "secret", title: "Secret Name", labels: ["hidden"] };
    context.vault.isGuest = true;
    context.vault.defaultVisibility = "visible";
    context.vault.entities.secret = hidden;
    context.vault.allEntities = [hidden];
    context.chatHistory.messages = [
      { role: "user", content: "Who is Secret Name?" },
      { role: "assistant", content: "A mystery", entityId: "secret" },
    ];
    const result = await retrieveForQuery("What do they carry?", context);
    expect(result.focusTitle).toBeUndefined();
    expect(result.searchQuery).not.toContain("Secret Name");
    expect(getVisibleEntity(context, "secret")).toBeUndefined();
    expect(getVisibleEntity(context, "missing")).toBeUndefined();
    expect(getVisibleEntity(context)).toBeUndefined();
    context.vault.isGuest = false;
    expect(getVisibleEntity(context, "secret")).toBe(hidden);
    context.vault.isGuest = true;
    context.vault.entities.lyra.labels = ["revealed"];
    expect(getVisibleEntity(context, "lyra")).toBe(context.vault.entities.lyra);
  });

  it("propagates expansion and retrieval failures", async () => {
    context.chatHistory.messages = [{}, {}, {}];
    context.textGeneration.expandQuery.mockRejectedValueOnce(
      new Error("expansion failed"),
    );
    await expect(retrieveForQuery("Question", context)).rejects.toThrow(
      "expansion failed",
    );
    expect(context.contextRetrieval.retrieveContext).not.toHaveBeenCalled();
    context.chatHistory.messages = [];
    context.contextRetrieval.retrieveContext.mockRejectedValueOnce(
      new Error("index failed"),
    );
    await expect(retrieveForQuery("Question", context)).rejects.toThrow(
      "index failed",
    );
  });
});
