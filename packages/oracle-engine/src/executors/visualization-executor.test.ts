import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { VisualizationExecutor } from "./visualization-executor";

const originalURL = globalThis.URL;

const drawEntityGenerator = () => ({
  prepareEntityVisualizationPrompt: vi.fn().mockResolvedValue({
    prompt: "composed prompt",
    negativeTerms: ["watermark"],
    metadata: { artDirectionVersion: 2, categoryId: "character" },
  }),
  generateVisualizationFromPrompt: vi.fn().mockResolvedValue(new Blob([])),
});

describe("VisualizationExecutor", () => {
  beforeEach(() => {
    (globalThis as any).URL = {
      createObjectURL: vi.fn(() => "blob-url"),
      revokeObjectURL: originalURL?.revokeObjectURL,
    } as any;
  });

  afterEach(() => {
    (globalThis as any).URL = originalURL;
  });

  it("should draw an entity in demo mode", async () => {
    const generator = drawEntityGenerator();
    const executor = new VisualizationExecutor(generator as any);
    const addMessage = vi.fn();
    const emit = vi.fn();

    const context = {
      vault: {
        entities: { e1: { id: "e1", title: "Target" } },
      },
      chatHistory: { addMessage },
      eventBus: { emit },
      isDemoMode: true,
    } as any;

    const intent = { type: "draw", entityId: "e1" } as any;

    await executor.execute(intent, context);

    expect(generator.generateVisualizationFromPrompt).toHaveBeenCalled();
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "image", imageUrl: "blob-url" }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ORACLE:COMMAND_COMPLETED" }),
    );
  });

  it("should draw an entity and save to vault in non-demo mode", async () => {
    const generator = drawEntityGenerator();
    const executor = new VisualizationExecutor(generator as any);
    const saveImageToVault = vi
      .fn()
      .mockResolvedValue({ image: "path", thumbnail: "thumb" });
    const updateEntity = vi.fn();
    const emit = vi.fn();

    const context = {
      vault: {
        entities: { e1: { id: "e1", title: "Target" } },
        saveImageToVault,
        updateEntity,
      },
      chatHistory: { addMessage: vi.fn() },
      eventBus: { emit },
      isDemoMode: false,
    } as any;

    const intent = { type: "draw", entityId: "e1" } as any;

    await executor.execute(intent, context);

    expect(saveImageToVault).toHaveBeenCalled();
    // Art Direction v2 inputs are stored with the image for reproducibility.
    expect(updateEntity).toHaveBeenCalledWith(
      "e1",
      expect.objectContaining({
        image: "path",
        thumbnail: "thumb",
        imageArtDirection: expect.objectContaining({
          artDirectionVersion: 2,
          prompt: "composed prompt",
          negativePrompt: "watermark",
        }),
      }),
    );
  });

  it("should draw a message", async () => {
    const generator = {
      generateMessageVisualization: vi.fn().mockResolvedValue(new Blob([])),
    };
    const executor = new VisualizationExecutor(generator as any);
    const setMessages = vi.fn();

    const context = {
      chatHistory: {
        messages: [{ id: "m1", content: "hello" }],
        setMessages,
      },
    } as any;

    await executor.drawMessage("m1", context);

    expect(generator.generateMessageVisualization).toHaveBeenCalled();
    expect(setMessages).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ type: "image" })]),
    );
  });

  it("should prepare an entity prompt without generating an image", async () => {
    const generator = {
      prepareEntityVisualizationPrompt: vi
        .fn()
        .mockResolvedValue({ prompt: "final prompt" }),
      generateVisualizationFromPrompt: vi.fn(),
    };
    const executor = new VisualizationExecutor(generator as any);
    const context = {
      vault: {
        entities: { e1: { id: "e1", title: "Target" } },
      },
    } as any;

    const result = await executor.prepareEntityPrompt("e1", context);

    expect(result).toEqual({ prompt: "final prompt" });
    expect(generator.prepareEntityVisualizationPrompt).toHaveBeenCalledWith(
      "e1",
      context,
      {},
    );
    expect(generator.generateVisualizationFromPrompt).not.toHaveBeenCalled();
  });

  it("should skip entity prompt preparation when the entity is missing", async () => {
    const generator = {
      prepareEntityVisualizationPrompt: vi.fn(),
    };
    const executor = new VisualizationExecutor(generator as any);
    const context = {
      vault: {
        entities: {},
      },
    } as any;

    const result = await executor.prepareEntityPrompt("missing", context);

    expect(result).toBeNull();
    expect(generator.prepareEntityVisualizationPrompt).not.toHaveBeenCalled();
  });

  it("should generate an entity image from an approved prompt", async () => {
    const blob = new Blob([]);
    const generator = {
      generateVisualizationFromPrompt: vi.fn().mockResolvedValue(blob),
    };
    const executor = new VisualizationExecutor(generator as any);
    const saveImageToVault = vi
      .fn()
      .mockResolvedValue({ image: "path", thumbnail: "thumb" });
    const updateEntity = vi.fn();

    const context = {
      vault: {
        entities: { e1: { id: "e1", title: "Target" } },
        saveImageToVault,
        updateEntity,
      },
      chatHistory: { addMessage: vi.fn() },
      isDemoMode: false,
    } as any;

    await executor.generateEntityFromPrompt("e1", "edited prompt", context);

    expect(generator.generateVisualizationFromPrompt).toHaveBeenCalledWith(
      "edited prompt",
      context,
    );
    expect(saveImageToVault).toHaveBeenCalledWith(blob, "e1");
    expect(updateEntity).toHaveBeenCalledWith("e1", {
      image: "path",
      thumbnail: "thumb",
    });
  });

  it("persists imageArtDirection provenance when submitting a reviewed prompt", async () => {
    const blob = new Blob([]);
    const generator = {
      generateVisualizationFromPrompt: vi.fn().mockResolvedValue(blob),
    };
    const executor = new VisualizationExecutor(generator as any, {
      now: () => 1700000000000,
    });
    const saveImageToVault = vi
      .fn()
      .mockResolvedValue({ image: "path", thumbnail: "thumb" });
    const updateEntity = vi.fn();

    const context = {
      imageProvider: "gemini",
      vault: {
        entities: {
          e1: {
            id: "e1",
            title: "Matilda",
            artDirection: "User authored style",
          },
        },
        saveImageToVault,
        updateEntity,
      },
      chatHistory: { addMessage: vi.fn() },
      isDemoMode: false,
    } as any;

    await executor.generateEntityFromPrompt(
      "e1",
      {
        prompt: "Coach driver in patched waterproof coat",
        negativeTerms: ["watermark", "blurry"],
        aspectRatio: "2:3",
        enrichmentMode: "llm-authored",
        themeResolutionSource: "context-inferred",
        visualAnchors: ["dark curls", "patched waterproof coat"],
      },
      context,
    );

    expect(updateEntity).toHaveBeenCalledWith("e1", {
      image: "path",
      thumbnail: "thumb",
      imageArtDirection: {
        artDirectionVersion: 2,
        prompt: "Coach driver in patched waterproof coat",
        negativePrompt: "watermark, blurry",
        aspectRatio: "2:3",
        enrichmentMode: "llm-authored",
        themeResolutionSource: "context-inferred",
        visualAnchors: ["dark curls", "patched waterproof coat"],
        provider: "gemini",
        generatedAt: 1700000000000,
      },
    });
  });

  it("records MISSING_KEY_PROMPT| to imageArtDirection without overwriting entity.artDirection", async () => {
    const generator = {
      generateVisualizationFromPrompt: vi
        .fn()
        .mockRejectedValue(
          new Error("MISSING_KEY_PROMPT|Formatted prompt text"),
        ),
    };
    const executor = new VisualizationExecutor(generator as any, {
      now: () => 1700000000123,
    });
    const addMessage = vi.fn();
    const updateEntity = vi.fn();

    const context = {
      imageProvider: "gemini",
      vault: {
        entities: {
          e1: {
            id: "e1",
            title: "Matilda",
            artDirection: "User authored charcoal style",
          },
        },
        updateEntity,
      },
      chatHistory: { addMessage },
      isDemoMode: false,
    } as any;

    await executor.generateEntityFromPrompt(
      "e1",
      {
        prompt: "Formatted prompt text",
        negativeTerms: ["watermark"],
        aspectRatio: "2:3",
        enrichmentMode: "deterministic-fallback",
        fallbackReason: "ai-disabled",
        themeResolutionSource: "neutral-editorial",
      },
      context,
    );

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "assistant",
        content: expect.stringContaining("Formatted prompt text"),
      }),
    );
    expect(addMessage.mock.calls[0]![0].content).not.toContain(
      "[object Object]",
    );
    expect(updateEntity).toHaveBeenCalledWith("e1", {
      imageArtDirection: {
        artDirectionVersion: 2,
        prompt: "Formatted prompt text",
        negativePrompt: "watermark",
        aspectRatio: "2:3",
        enrichmentMode: "deterministic-fallback",
        fallbackReason: "ai-disabled",
        themeResolutionSource: "neutral-editorial",
        provider: "gemini",
        generatedAt: 1700000000123,
      },
    });
    expect(updateEntity.mock.calls[0]![1]).not.toHaveProperty("artDirection");
  });
});
