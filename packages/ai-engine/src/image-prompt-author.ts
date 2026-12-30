/**
 * Single-call structured JSON Vault image prompt author with bounded 1-retry
 * repair and grounded deterministic fallback.
 */

import {
  composeImagePrompt,
  composeNegativeTerms,
  getStature,
  validateAuthoredVaultPrompt,
  type AuthorImagePromptResponse,
  type ImageEntityContext,
  type ImagePromptAuthorRequest,
  type ImagePromptAuthorResult,
  type ImagePromptAuthorUsage,
  type ImagePromptFallbackReason,
  type StatureId,
  type StatureSource,
  type ThemeResolutionSource,
} from "schema";
import { isAIEnabled } from "./capability-guard";
import type { DefaultAIClientManager } from "./client-manager";
import { extractGroundedFallbackSubject } from "./image-context-builder";
import {
  buildVaultImagePromptMessages,
  buildVaultImagePromptRepairMessages,
} from "./prompts/vault-image-prompt";
import { extractJsonFromModelResponse } from "./text-generation-context";

const DEFAULT_MAX_PROMPT_LENGTH = 4000;

export function buildGroundedFallbackSubject(
  entityContext?: ImageEntityContext,
  subjectSeed?: string,
): string {
  if (entityContext?.groundedFallbackSubject?.trim()) {
    return entityContext.groundedFallbackSubject.trim();
  }
  if (entityContext?.primarySubjectText?.trim()) {
    return extractGroundedFallbackSubject({
      entityType: entityContext.entityType,
      labels: entityContext.labels,
      publicMarkdown: entityContext.primarySubjectText,
      forbiddenNames: entityContext.forbiddenNames,
    });
  }
  const seed = (subjectSeed || "").trim();
  if (seed) return seed;
  if (entityContext?.entityType) {
    return `a ${entityContext.entityType.toLowerCase()}`;
  }
  return "the subject";
}

function classifyErrorReason(
  error: unknown,
  abortSignal?: AbortSignal,
): ImagePromptFallbackReason {
  if (abortSignal?.aborted) return "aborted";
  if (error instanceof Error) {
    if (error.name === "AbortError") return "aborted";
    if (
      error.name === "TimeoutError" ||
      /\b(?:timed?\s*out|timeout|etimedout)\b/i.test(error.message)
    ) {
      return "timeout";
    }
  }
  return "upstream-error";
}

function pickNumericField(
  raw: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    if (typeof raw[key] === "number") return raw[key];
  }
  return null;
}

function readUsageMetadata(response: unknown): ImagePromptAuthorUsage | null {
  const rec = response as
    | {
        response?: { usageMetadata?: Record<string, unknown> };
        usageMetadata?: Record<string, unknown>;
      }
    | undefined;
  const raw = rec?.response?.usageMetadata ?? rec?.usageMetadata;
  if (!raw || typeof raw !== "object") return null;

  const promptTokens = pickNumericField(raw, [
    "promptTokenCount",
    "promptTokens",
  ]);
  const candidatesTokens = pickNumericField(raw, [
    "candidatesTokenCount",
    "candidatesTokens",
  ]);
  const totalTokens = pickNumericField(raw, ["totalTokenCount", "totalTokens"]);

  if (
    promptTokens === null &&
    candidatesTokens === null &&
    totalTokens === null
  ) {
    return null;
  }
  return { promptTokens, candidatesTokens, totalTokens };
}

function mergeUsage(
  a: ImagePromptAuthorUsage | null,
  b: ImagePromptAuthorUsage | null,
): ImagePromptAuthorUsage | null {
  if (!a) return b;
  if (!b) return a;
  const sum = (x?: number | null, y?: number | null): number | null => {
    if (typeof x === "number" && typeof y === "number") return x + y;
    return typeof x === "number" ? x : typeof y === "number" ? y : null;
  };
  return {
    promptTokens: sum(a.promptTokens, b.promptTokens),
    candidatesTokens: sum(a.candidatesTokens, b.candidatesTokens),
    totalTokens: sum(a.totalTokens, b.totalTokens),
  };
}

function resolveFallbackThemeSource(
  source: ThemeResolutionSource,
): ThemeResolutionSource {
  return source === "context-inferred" ? "neutral-editorial" : source;
}

function buildDeterministicFallback(params: {
  request: ImagePromptAuthorRequest;
  fallbackReason: ImagePromptFallbackReason;
  repaired: boolean;
  attempts: number;
  validationIssues: string[];
  latencyMs: number;
  usage: ImagePromptAuthorUsage | null;
}): ImagePromptAuthorResult {
  const { request } = params;
  const { brief, entityContext } = request;
  const subject = buildGroundedFallbackSubject(
    entityContext,
    request.subjectSeed,
  );
  const useNeutral =
    brief.themeResolutionSource === "neutral-editorial" ||
    brief.themeResolutionSource === "context-inferred";

  const composed = composeImagePrompt({
    subject,
    category: brief.categoryId,
    theme: brief.themeId,
    stature: brief.statureId,
    statureLabels: entityContext?.labels,
    cameraVariant: brief.cameraVariant,
    opticsOverrides: brief.opticsOverrides,
    styleReferenceMode: brief.styleReferenceMode,
    styleOverride: brief.styleOverride || undefined,
    styleOverrideSource: brief.styleOverrideSource,
    subjectOptions: {
      names: entityContext?.forbiddenNames,
      descriptor: entityContext?.entityType
        ? `a ${entityContext.entityType.toLowerCase()}`
        : undefined,
    },
    includeCamera: brief.includeCamera,
    includeNegatives: brief.includeNegatives,
    maxPromptLength: request.maxPromptLength ?? DEFAULT_MAX_PROMPT_LENGTH,
    useNeutralThemeFallback: useNeutral,
  });

  return {
    enrichmentMode: "deterministic-fallback",
    fallbackReason: params.fallbackReason,
    prompt: composed.prompt,
    negativeTerms: composed.negativeTerms,
    visualAnchors: [],
    statureId: composed.metadata.statureId ?? brief.statureId,
    statureSource: composed.metadata.statureSource ?? brief.statureSource,
    themeResolutionSource: resolveFallbackThemeSource(
      brief.themeResolutionSource,
    ),
    repaired: params.repaired,
    attempts: params.attempts,
    validationIssues: params.validationIssues,
    latencyMs: params.latencyMs,
    usage: params.usage,
  };
}

function resolveFinalStature(
  request: ImagePromptAuthorRequest,
  normalized: AuthorImagePromptResponse,
): {
  statureId?: StatureId;
  statureSource?: StatureSource;
  negativeTerms: string[];
} {
  const { brief } = request;
  if (brief.statureId) {
    return {
      statureId: brief.statureId,
      statureSource: brief.statureSource,
      negativeTerms: brief.negativeTerms,
    };
  }
  const authoredStature = normalized.stature;
  if (!authoredStature || authoredStature === "mundane") {
    return {
      statureId: authoredStature,
      statureSource: authoredStature ? "inferred" : undefined,
      negativeTerms: brief.negativeTerms,
    };
  }
  const stature = getStature(authoredStature);
  const negativeTerms = !brief.includeNegatives
    ? []
    : composeNegativeTerms(brief.categoryId, {
        figureInFrame: brief.figureInFrame,
        extraTerms: stature?.negativePrompt,
      });
  return {
    statureId: authoredStature,
    statureSource: "inferred",
    negativeTerms,
  };
}

async function invokeModelAttempt(
  model: any,
  userPrompt: string,
  abortSignal?: AbortSignal,
): Promise<{
  rawText: string;
  parsed: unknown;
  usage: ImagePromptAuthorUsage | null;
}> {
  const payload = {
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.4,
    },
  };
  const response = abortSignal
    ? await model.generateContent(payload, { signal: abortSignal })
    : await model.generateContent(payload);

  const rawText = (response?.response?.text?.() || "").trim();
  const usage = readUsageMetadata(response);
  let parsed: unknown;
  try {
    parsed = extractJsonFromModelResponse(rawText);
  } catch {
    parsed = undefined;
  }
  return { rawText, parsed, usage };
}

function validateAttempt(
  request: ImagePromptAuthorRequest,
  parsed: unknown,
  isLastAttempt = false,
) {
  return validateAuthoredVaultPrompt({
    response: parsed,
    publicText: [
      request.entityContext?.primarySubjectText,
      request.entityContext?.linkedContextText,
    ].join("\n"),
    dropUncoveredAnchors: isLastAttempt,
    forbiddenNames: request.entityContext?.forbiddenNames,
    forbiddenTerms: request.entityContext?.omittedSecretTokens,
    shotSize: request.brief.camera?.shotSize,
    requireAnchors: Boolean(request.entityContext),
    maxPromptLength: request.maxPromptLength ?? DEFAULT_MAX_PROMPT_LENGTH,
  });
}

/** Issues quote names and model text, which must not reach the console. */
function redactIssue(issue: string): string {
  return issue.replace(/".*"|\(.*\)/gs, "[hidden]");
}

function hasUsableAuthorContext(request: ImagePromptAuthorRequest): boolean {
  if (request.entityContext) {
    return request.entityContext.hasUsableContext;
  }
  return Boolean(
    request.subjectSeed?.trim() || request.retrievedContext?.trim(),
  );
}

/**
 * Authors a cohesive Vault image prompt in one structured JSON LLM call,
 * running at most one bounded repair retry on validation failure and falling
 * back deterministically with honest provenance otherwise.
 */
export async function authorVaultImagePrompt(
  request: ImagePromptAuthorRequest,
  aiClientManager: Pick<DefaultAIClientManager, "getModel">,
): Promise<ImagePromptAuthorResult> {
  const startedAt = Date.now();
  const elapsed = () => Math.max(0, Date.now() - startedAt);

  if (request.abortSignal?.aborted) {
    return buildDeterministicFallback({
      request,
      fallbackReason: "aborted",
      repaired: false,
      attempts: 0,
      validationIssues: [],
      latencyMs: elapsed(),
      usage: null,
    });
  }

  if (!isAIEnabled()) {
    return buildDeterministicFallback({
      request,
      fallbackReason: "ai-disabled",
      repaired: false,
      attempts: 0,
      validationIssues: [],
      latencyMs: elapsed(),
      usage: null,
    });
  }

  if (!hasUsableAuthorContext(request)) {
    return buildDeterministicFallback({
      request,
      fallbackReason: "no-context",
      repaired: false,
      attempts: 0,
      validationIssues: [],
      latencyMs: elapsed(),
      usage: null,
    });
  }

  let totalUsage: ImagePromptAuthorUsage | null = null;
  let attempts = 0;

  try {
    const initial = buildVaultImagePromptMessages(request);
    const model = await aiClientManager.getModel(
      request.apiKey,
      request.modelName,
      initial.systemInstruction,
    );

    attempts = 1;
    const first = await invokeModelAttempt(
      model,
      initial.userPrompt,
      request.abortSignal,
    );
    totalUsage = mergeUsage(totalUsage, first.usage);

    const firstValidation = validateAttempt(request, first.parsed);
    if (firstValidation.valid && firstValidation.normalized) {
      const stature = resolveFinalStature(request, firstValidation.normalized);
      return {
        enrichmentMode: "llm-authored",
        prompt: firstValidation.normalized.prompt,
        negativeTerms: stature.negativeTerms,
        visualAnchors: firstValidation.normalized.anchors,
        statureId: stature.statureId,
        statureSource: stature.statureSource,
        resolvedStyle: firstValidation.normalized.resolvedStyle,
        themeResolutionSource: request.brief.themeResolutionSource,
        repaired: false,
        attempts,
        validationIssues: [],
        latencyMs: elapsed(),
        usage: totalUsage,
      };
    }

    if (request.abortSignal?.aborted) {
      return buildDeterministicFallback({
        request,
        fallbackReason: "aborted",
        repaired: false,
        attempts,
        validationIssues: firstValidation.issues,
        latencyMs: elapsed(),
        usage: totalUsage,
      });
    }

    const hasSecrecyIssue = firstValidation.issues.some((issue) =>
      /secret|gm-only/i.test(issue),
    );
    const repair = buildVaultImagePromptRepairMessages(
      request,
      hasSecrecyIssue
        ? "[previous response omitted because it contained excluded secret or GM-only lore]"
        : first.rawText,
      firstValidation.issues,
    );
    attempts = 2;
    const second = await invokeModelAttempt(
      model,
      repair.userPrompt,
      request.abortSignal,
    );
    totalUsage = mergeUsage(totalUsage, second.usage);

    const secondValidation = validateAttempt(request, second.parsed, true);
    if (secondValidation.valid && secondValidation.normalized) {
      const stature = resolveFinalStature(request, secondValidation.normalized);
      return {
        enrichmentMode: "llm-authored",
        prompt: secondValidation.normalized.prompt,
        negativeTerms: stature.negativeTerms,
        visualAnchors: secondValidation.normalized.anchors,
        statureId: stature.statureId,
        statureSource: stature.statureSource,
        resolvedStyle: secondValidation.normalized.resolvedStyle,
        themeResolutionSource: request.brief.themeResolutionSource,
        repaired: true,
        attempts,
        validationIssues: [],
        latencyMs: elapsed(),
        usage: totalUsage,
      };
    }

    console.warn(
      "[image-prompt] AI prompt rejected twice:",
      secondValidation.issues.map(redactIssue).join("; "),
    );
    return buildDeterministicFallback({
      request,
      fallbackReason: "validation-failed",
      repaired: true,
      attempts,
      validationIssues: secondValidation.issues,
      latencyMs: elapsed(),
      usage: totalUsage,
    });
  } catch (error) {
    return buildDeterministicFallback({
      request,
      fallbackReason: classifyErrorReason(error, request.abortSignal),
      repaired: attempts > 1,
      attempts,
      validationIssues: [],
      latencyMs: elapsed(),
      usage: totalUsage,
    });
  }
}
