import { describe, expect, it, vi } from "vitest";
import { ASPECT_RATIO_DIMENSIONS, composeImagePrompt } from "schema";
import {
  DEFAULT_CF_IMAGE_MODEL,
  DEFAULT_CUSTOM_IMAGE_MODEL,
} from "./image-defaults";
import { generateVisualizationFromPrompt } from "./visualization-image";
import type { OracleExecutionContext } from "./types";

function makeContext(overrides: Partial<OracleExecutionContext> = {}) {
  return {
    modelName: "text-model",
    effectiveApiKey: "general-key",
    vault: {},
    uiStore: {},
    chatHistory: { messages: [] },
    imageGeneration: {
      generateImage: vi.fn().mockResolvedValue(new Blob(["image"])),
    },
    ...overrides,
  } satisfies OracleExecutionContext;
}

describe("visualization image dispatch", () => {
  it.each([
    [{}, "general-key", "gemini-2.5-flash-image"],
    [{ imageProvider: "gemini" }, "general-key", "gemini-2.5-flash-image"],
    [{ imageProvider: "custom" }, "general-key", DEFAULT_CUSTOM_IMAGE_MODEL],
    [
      {
        imageProvider: "custom",
        customImageApiKey: "custom-key",
        customImageModel: "custom-model",
      },
      "custom-key",
      "custom-model",
    ],
    [{ imageProvider: "cloudflare" }, "", DEFAULT_CF_IMAGE_MODEL],
    [
      {
        imageProvider: "cloudflare",
        cloudflareModel: "cf-model",
        customImageApiKey: "ignored",
      },
      "",
      "cf-model",
    ],
  ] as const)(
    "selects credentials and model for %j",
    async (overrides, key, model) => {
      const context = makeContext(overrides);
      const result = await generateVisualizationFromPrompt(
        "A red tower",
        context,
      );
      expect(result).toBe(
        await context.imageGeneration.generateImage.mock.results[0].value,
      );
      expect(context.imageGeneration.generateImage).toHaveBeenCalledWith(
        key,
        "A red tower",
        model,
        expect.objectContaining({
          provider: context.imageProvider,
          dimensions: undefined,
        }),
      );
    },
  );

  it("sends composed negatives and framing to Cloudflare", async () => {
    const context = makeContext({ imageProvider: "cloudflare" });
    const prepared = composeImagePrompt({
      subject: "A knight",
      category: "character",
    });
    await generateVisualizationFromPrompt(prepared, context);
    const [, prompt, , options] =
      context.imageGeneration.generateImage.mock.calls[0];
    expect(prompt).toBe(prepared.prompt);
    expect(options.negativePrompt).toContain("stiff A-pose");
    expect(prepared.metadata.aspectRatio).toBe("2:3");
    expect(options.dimensions).toEqual(ASPECT_RATIO_DIMENSIONS["2:3"]);
  });

  it("keeps reviewed framing, negatives and a custom endpoint", async () => {
    const context = makeContext({
      imageProvider: "custom",
      customImageBaseUrl: "https://images.test",
    });
    await generateVisualizationFromPrompt(
      {
        prompt: "Edited tower",
        negativeTerms: ["watermark"],
        aspectRatio: "16:9",
      },
      context,
    );
    const [, prompt, , options] =
      context.imageGeneration.generateImage.mock.calls[0];
    expect(prompt).toContain("Edited tower");
    expect(options.negativePrompt).toContain("watermark");
    expect(options.baseUrl).toBe("https://images.test");
    expect(options.dimensions).toEqual(ASPECT_RATIO_DIMENSIONS["16:9"]);
  });

  it("inlines negatives for Gemini", async () => {
    const context = makeContext({ imageProvider: "gemini" });
    await generateVisualizationFromPrompt(
      { prompt: "A tower", negativeTerms: ["watermark"] },
      context,
    );
    const [, prompt, , options] =
      context.imageGeneration.generateImage.mock.calls[0];
    expect(prompt).toContain("watermark");
    expect(options.negativePrompt).toBeUndefined();
  });

  it.each([undefined, "gemini", "custom"] as const)(
    "returns the formatted manual prompt when %s has no key",
    async (imageProvider) => {
      const context = makeContext({ imageProvider, effectiveApiKey: null });
      await expect(
        generateVisualizationFromPrompt(
          { prompt: "A tower", negativeTerms: ["watermark"] },
          context,
        ),
      ).rejects.toThrow("MISSING_KEY_PROMPT|A tower");
      expect(context.imageGeneration.generateImage).not.toHaveBeenCalled();
    },
  );

  it("does not require a key for Cloudflare", async () => {
    const context = makeContext({
      imageProvider: "cloudflare",
      effectiveApiKey: null,
    });
    await generateVisualizationFromPrompt({ prompt: "A tower" }, context);
    expect(context.imageGeneration.generateImage).toHaveBeenCalled();
  });

  it("propagates provider failures without replacing the error", async () => {
    const context = makeContext();
    const failure = new Error("Image request cancelled");
    context.imageGeneration.generateImage.mockRejectedValueOnce(failure);
    await expect(
      generateVisualizationFromPrompt("A tower", context),
    ).rejects.toBe(failure);
  });
});
