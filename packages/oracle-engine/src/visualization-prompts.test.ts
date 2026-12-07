import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, OracleExecutionContext } from "./types";
import {
  prepareEntityVisualizationPrompt,
  prepareUnlinkedVisualizationPrompt,
} from "./visualization-prompts";

describe("visualization prompt preparation", () => {
  let context: OracleExecutionContext;

  beforeEach(() => {
    context = {
      modelName: "text-model",
      effectiveApiKey: "key",
      vault: {
        entities: {
          knight: {
            id: "knight",
            title: "Almos",
            type: "character",
            labels: ["regal", "", "undead"],
          },
        },
      },
      chatHistory: { messages: [] },
      uiStore: { activeThemeId: "fantasy" },
      contextRetrieval: {
        retrieveContext: vi.fn().mockResolvedValue({ content: "vault canon" }),
      },
      imageGeneration: {
        distillVisualSubject: vi.fn().mockResolvedValue({
          subject: "A silver-armoured knight",
          stature: "divine",
        }),
      },
    };
  });

  it("retrieves canon before distilling a labelled entity and composing its prompt", async () => {
    const prepared = await prepareEntityVisualizationPrompt("knight", context);
    expect(context.contextRetrieval.retrieveContext).toHaveBeenCalledWith(
      "Almos",
      new Set(),
      context.vault,
      "knight",
      true,
    );
    expect(context.imageGeneration.distillVisualSubject).toHaveBeenCalledWith(
      "key",
      expect.stringContaining('a character named "Almos"'),
      "vault canon",
      "text-model",
      undefined,
    );
    const seed = context.imageGeneration.distillVisualSubject.mock.calls[0][1];
    expect(seed).toContain("- regal\n- undead");
    expect(prepared.prompt).toContain("silver-armoured knight");
    expect(prepared.metadata.categoryId).toBe("character");
    expect(prepared.metadata.statureId).toBe("divine");
    expect(prepared.negativeTerms).toContain("stiff A-pose");
  });

  it("composes inherited style and the saved stature with explicit overrides", async () => {
    context.vault.entities.knight.parent = "order";
    context.vault.entities.knight.imageArtDirection = { statureId: "mythic" };
    context.vault.entities.order = {
      id: "order",
      title: "Order",
      artDirection: "woven bronze",
    };
    const inherited = await prepareEntityVisualizationPrompt("knight", context);
    expect(inherited.prompt).toContain("woven bronze");
    expect(inherited.metadata.styleOverrideSource).toBe("inherited");
    expect(inherited.metadata.statureId).toBe("mythic");

    const overridden = await prepareEntityVisualizationPrompt(
      "knight",
      context,
      {
        ignoreSavedArtDirection: true,
        stature: "mundane",
      },
    );
    expect(overridden.prompt).not.toContain("woven bronze");
    expect(overridden.metadata.statureId).toBe("mundane");
  });

  it("supports an entity without a type or labels through the proxy", async () => {
    context.effectiveApiKey = null;
    context.vault.entities.knight = { title: "Unknown", categoryId: "item" };
    const prepared = await prepareEntityVisualizationPrompt("knight", context);
    expect(context.imageGeneration.distillVisualSubject.mock.calls[0][0]).toBe(
      "",
    );
    expect(context.imageGeneration.distillVisualSubject.mock.calls[0][1]).toBe(
      'Describe what named "Unknown" physically looks like, for an illustration.',
    );
    expect(prepared.metadata.categoryId).toBe("item");
  });

  it("propagates retrieval and distillation failures", async () => {
    context.contextRetrieval.retrieveContext.mockRejectedValueOnce(
      new Error("retrieval failed"),
    );
    await expect(
      prepareEntityVisualizationPrompt("knight", context),
    ).rejects.toThrow("retrieval failed");
    expect(context.imageGeneration.distillVisualSubject).not.toHaveBeenCalled();

    context.imageGeneration.distillVisualSubject.mockRejectedValueOnce(
      new Error("distillation failed"),
    );
    await expect(
      prepareEntityVisualizationPrompt("knight", context),
    ).rejects.toThrow("distillation failed");
  });

  it("reads the first nonempty draw command and its own art-direction block", async () => {
    const content =
      "\n /IMAGE location The docks\n\n## Art Direction\ncharcoal and fog";
    const prepared = await prepareUnlinkedVisualizationPrompt(
      { content } as ChatMessage,
      context,
      { stature: "mundane" },
    );
    expect(context.contextRetrieval.retrieveContext).toHaveBeenCalledWith(
      content.slice(0, 100),
      new Set(),
      context.vault,
      undefined,
      true,
    );
    expect(context.imageGeneration.distillVisualSubject.mock.calls[0][1]).toBe(
      "The docks",
    );
    expect(prepared.metadata.categoryId).toBe("location");
    expect(prepared.prompt).toContain("charcoal and fog");
  });

  it.each([
    ["/draw something strange", "something strange"],
    ["/draw", "/draw"],
    ["  A red tower  \nMore text", "A red tower"],
    [" ".repeat(200), " ".repeat(180)],
    ["x".repeat(200), "x".repeat(180)],
  ])("distils the subject of %s", async (content, subject) => {
    await prepareUnlinkedVisualizationPrompt(
      { content } as ChatMessage,
      context,
    );
    expect(context.imageGeneration.distillVisualSubject.mock.calls[0][1]).toBe(
      subject,
    );
  });
});
