import {
  ASPECT_RATIO_DIMENSIONS,
  formatForProvider,
  type ImageProviderId,
} from "schema";
import {
  DEFAULT_CF_IMAGE_MODEL,
  DEFAULT_CUSTOM_IMAGE_MODEL,
} from "./image-defaults";
import type { OracleExecutionContext } from "./types";
import type { VisualizationPromptInput } from "./visualization-prompts";

function resolveImageApiKey(context: OracleExecutionContext): string {
  const apiKey = context.effectiveApiKey || "";
  if (context.imageProvider === "custom" && context.customImageApiKey) {
    return context.customImageApiKey;
  }
  return context.imageProvider === "cloudflare" ? "" : apiKey;
}

function resolveImageModel(context: OracleExecutionContext): string {
  if (context.imageProvider === "custom") {
    return context.customImageModel || DEFAULT_CUSTOM_IMAGE_MODEL;
  }
  if (context.imageProvider === "cloudflare") {
    return context.cloudflareModel || DEFAULT_CF_IMAGE_MODEL;
  }
  return "gemini-2.5-flash-image";
}

function readVisualizationPrompt(input: VisualizationPromptInput) {
  // A bare string carries no negatives or framing. Reviewed prompts retain
  // those parts of composition even after their positive text has been edited.
  const reviewed = typeof input === "string" ? { prompt: input } : input;
  return {
    prompt: reviewed.prompt,
    negativeTerms: reviewed.negativeTerms || [],
    aspectRatio:
      "metadata" in reviewed
        ? reviewed.metadata?.aspectRatio
        : reviewed.aspectRatio,
  };
}

/** Formats a composed or reviewed prompt and dispatches it to its image provider. */
export async function generateVisualizationFromPrompt(
  input: VisualizationPromptInput,
  context: OracleExecutionContext,
): Promise<Blob> {
  const { aspectRatio, ...composed } = readVisualizationPrompt(input);
  const targetKey = resolveImageApiKey(context);
  const targetModel = resolveImageModel(context);

  // Negatives use a dedicated field or inline text, as the provider requires.
  const payload = formatForProvider(
    composed,
    context.imageProvider as ImageProviderId | undefined,
  );
  if (context.imageProvider !== "cloudflare" && !targetKey) {
    throw new Error(`MISSING_KEY_PROMPT|${payload.prompt}`);
  }

  return await context.imageGeneration.generateImage(
    targetKey,
    payload.prompt,
    targetModel,
    {
      provider: context.imageProvider,
      baseUrl: context.customImageBaseUrl,
      negativePrompt: payload.negativePrompt,
      // Hand-edited strings have no metadata; the provider default applies.
      dimensions: aspectRatio
        ? ASPECT_RATIO_DIMENSIONS[aspectRatio]
        : undefined,
    },
  );
}
