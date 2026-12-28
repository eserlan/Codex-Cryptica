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

  it("prefers buildEntityImageContext + authorImagePrompt when available and preserves provenance", async () => {
    const buildEntityImageContext = vi.fn().mockResolvedValue({
      entityId: "knight",
      title: "Almos",
      entityType: "character",
      categoryId: "character",
      labels: ["legendary"],
      aliases: [],
      primarySubjectText: "Tall knight in tarnished silver mail.",
      linkedContextText: "",
      sourceIds: ["knight"],
      forbiddenNames: ["Almos"],
      omittedSecretTokens: [],
      groundedFallbackSubject: "tall knight in tarnished silver mail",
      hasUsableContext: true,
    });
    const authorImagePrompt = vi.fn().mockResolvedValue({
      enrichmentMode: "llm-authored",
      prompt: "Tall knight in tarnished silver mail, full-length shot.",
      negativeTerms: ["extra fingers"],
      visualAnchors: ["tarnished silver mail"],
      statureId: "mythic",
      statureSource: "labels",
      themeResolutionSource: "explicit-theme",
      repaired: false,
      attempts: 1,
      validationIssues: [],
      latencyMs: 120,
    });

    context.contextRetrieval.buildEntityImageContext = buildEntityImageContext;
    context.imageGeneration.authorImagePrompt = authorImagePrompt;

    const prepared = await prepareEntityVisualizationPrompt("knight", context);

    expect(buildEntityImageContext).toHaveBeenCalledWith(
      "knight",
      context.vault,
      { includeGmLore: false },
    );
    expect(authorImagePrompt).toHaveBeenCalledTimes(1);
    expect(context.imageGeneration.distillVisualSubject).not.toHaveBeenCalled();
    expect(prepared.metadata.enrichmentMode).toBe("llm-authored");
    expect(prepared.metadata.themeResolutionSource).toBe("explicit-theme");
    expect(prepared.metadata.visualAnchors).toEqual(["tarnished silver mail"]);
  });

  it("guards resolveArtDirection in guest and non-GM-lore modes", async () => {
    context.vault.isGuest = true;
    context.vault.defaultVisibility = "visible";
    context.vault.entities.knight = {
      id: "knight",
      title: "Almos",
      type: "character",
      labels: [],
      artDirection: "secret guest-blocked art direction",
      lore: "## Art Direction\nsecret lore art direction",
      content: "## Secrets\n### Art Direction\nsecret section art direction",
    };

    const guestPrepared = await prepareEntityVisualizationPrompt(
      "knight",
      context,
    );
    expect(guestPrepared.prompt).not.toContain("secret guest-blocked");
    expect(guestPrepared.prompt).not.toContain("secret lore art direction");
    expect(guestPrepared.prompt).not.toContain("secret section art direction");

    context.vault.isGuest = false;
    const gmBlocked = await prepareEntityVisualizationPrompt("knight", context);
    expect(gmBlocked.prompt).toContain("secret guest-blocked art direction");
    expect(gmBlocked.prompt).not.toContain("secret lore art direction");

    context.vault.entities.knight.artDirection = undefined;
    context.vault.entities.knight.content = "";
    const gmOptIn = await prepareEntityVisualizationPrompt("knight", context, {
      includeGmLore: true,
    });
    expect(gmOptIn.prompt).toContain("secret lore art direction");
  });

  it("routes unlinked /draw prompts through authorImagePrompt when available", async () => {
    const authorImagePrompt = vi.fn().mockResolvedValue({
      enrichmentMode: "deterministic-fallback",
      fallbackReason: "ai-disabled",
      prompt: "Stone watchtower in rain, wide shot.",
      negativeTerms: ["watermark"],
      visualAnchors: [],
      themeResolutionSource: "neutral-editorial",
      repaired: false,
      attempts: 0,
      validationIssues: [],
      latencyMs: 2,
    });
    context.imageGeneration.authorImagePrompt = authorImagePrompt;
    context.uiStore.activeThemeId = "workspace";

    const prepared = await prepareUnlinkedVisualizationPrompt(
      { content: "/draw location Stone watchtower in rain" } as ChatMessage,
      context,
    );

    expect(authorImagePrompt).toHaveBeenCalledTimes(1);
    expect(context.imageGeneration.distillVisualSubject).not.toHaveBeenCalled();
    expect(prepared.metadata.enrichmentMode).toBe("deterministic-fallback");
    expect(prepared.metadata.fallbackReason).toBe("ai-disabled");
    expect(prepared.metadata.themeResolutionSource).toBe("neutral-editorial");
  });
});
