// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveArtDirectionBrief,
  type ImageEntityContext,
  type ImagePromptAuthorRequest,
} from "schema";
import * as capabilityGuard from "./capability-guard";
import type { DefaultAIClientManager } from "./client-manager";
import { authorVaultImagePrompt } from "./image-prompt-author";

const MATILDA_CONTEXT: ImageEntityContext = {
  entityId: "ent-matilda",
  title: "Matilda Pencarrow",
  entityType: "character",
  categoryId: "character",
  labels: [],
  aliases: [],
  primarySubjectText:
    "Title: Matilda Pencarrow\nType: character\n\nCoach driver in her thirties with dark curls tucked under a battered broad-brimmed hat, wearing a patched waterproof coat, casting an assessing glance toward the horses and harness.",
  linkedContextText: "",
  sourceIds: ["ent-matilda"],
  forbiddenNames: ["Matilda Pencarrow"],
  omittedSecretTokens: ["Midnight Syndicate", "poisoned stiletto"],
  groundedFallbackSubject:
    "woman coach driver in her thirties with dark curls under a battered broad-brimmed hat, wearing a patched waterproof coat, assessing horses and harness",
  hasUsableContext: true,
};

const VALID_JSON = JSON.stringify({
  prompt:
    "Woman coach driver in her thirties with dark curls beneath a battered broad-brimmed hat, wearing a patched waterproof coat, hands resting on worn leather reins while casting an assessing glance toward harnessed draft horses in a misty coaching yard, full-length shot with headroom, 85mm lens, overcast natural light.",
  anchors: [
    "dark curls",
    "battered broad-brimmed hat",
    "patched waterproof coat",
    "assessing glance toward harnessed draft horses",
  ],
  stature: "mundane",
  resolvedStyle:
    "grounded historical coaching realism in muted slate and leather tones",
});

function makeRequest(
  overrides: Partial<ImagePromptAuthorRequest> = {},
): ImagePromptAuthorRequest {
  return {
    apiKey: "test-key",
    modelName: "gemini-3-flash-preview",
    brief: resolveArtDirectionBrief({
      category: "character",
      theme: "workspace",
      hasContextSignals: true,
    }),
    entityContext: MATILDA_CONTEXT,
    ...overrides,
  };
}

describe("authorVaultImagePrompt", () => {
  let generateContent: ReturnType<typeof vi.fn>;
  let aiClientManager: Pick<DefaultAIClientManager, "getModel">;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(capabilityGuard, "isAIEnabled").mockReturnValue(true);
    generateContent = vi.fn();
    aiClientManager = {
      getModel: vi.fn().mockResolvedValue({
        generateContent,
      }) as unknown as DefaultAIClientManager["getModel"],
    };
  });

  it("authors a cohesive prompt in a single JSON call with usage and latency", async () => {
    generateContent.mockResolvedValueOnce({
      response: {
        text: () => VALID_JSON,
        usageMetadata: {
          promptTokenCount: 320,
          candidatesTokenCount: 95,
          totalTokenCount: 415,
        },
      },
    });

    const result = await authorVaultImagePrompt(makeRequest(), aiClientManager);

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(result.enrichmentMode).toBe("llm-authored");
    expect(result.repaired).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.themeResolutionSource).toBe("context-inferred");
    expect(result.visualAnchors).toContain("battered broad-brimmed hat");
    expect(result.usage).toEqual({
      promptTokens: 320,
      candidatesTokens: 95,
      totalTokens: 415,
    });
  });

  it("performs 1 bounded repair retry on omission filler or secrecy leak without leaking secret tokens to the repair prompt", async () => {
    const leakyFirst = JSON.stringify({
      prompt:
        "Woman coach driver in her thirties with dark curls, battered broad-brimmed hat, patched waterproof coat, hiding a poisoned stiletto for the Midnight Syndicate, with no further physical features specified.",
      anchors: [
        "dark curls",
        "battered broad-brimmed hat",
        "patched waterproof coat",
      ],
      stature: "mundane",
    });

    generateContent
      .mockResolvedValueOnce({ response: { text: () => leakyFirst } })
      .mockResolvedValueOnce({ response: { text: () => VALID_JSON } });

    const result = await authorVaultImagePrompt(makeRequest(), aiClientManager);

    expect(generateContent).toHaveBeenCalledTimes(2);
    const repairCallPrompt =
      generateContent.mock.calls[1][0].contents[0].parts[0].text;
    expect(repairCallPrompt).toContain("omission meta-filler");
    expect(repairCallPrompt).not.toContain("poisoned stiletto");
    expect(repairCallPrompt).not.toContain("Midnight Syndicate");

    expect(result.enrichmentMode).toBe("llm-authored");
    expect(result.repaired).toBe(true);
    expect(result.attempts).toBe(2);
  });

  it("logs why a prompt was rejected without names or model text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const leaky = JSON.stringify({
      ...JSON.parse(VALID_JSON),
      stature: "Midnight oath",
      prompt: JSON.parse(VALID_JSON).prompt.replace(
        "Woman",
        "Matilda, a woman",
      ),
    });
    generateContent.mockResolvedValue({ response: { text: () => leaky } });

    await authorVaultImagePrompt(makeRequest(), aiClientManager);

    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("Prompt leaks proper name [hidden]");
    expect(logged).not.toContain("Matilda");
    expect(logged).not.toContain("Midnight oath");
    warn.mockRestore();
  });

  it("sends the encounter strategy for encounters only", async () => {
    generateContent.mockResolvedValue({ response: { text: () => VALID_JSON } });
    const sentPrompt = () =>
      generateContent.mock.lastCall?.[0].contents[0].parts[0].text;

    await authorVaultImagePrompt(
      makeRequest({
        brief: resolveArtDirectionBrief({ category: "encounter" }),
      }),
      aiClientManager,
    );
    expect(sentPrompt()).toContain("ENCOUNTER STRATEGY");
    expect(sentPrompt()).toContain("aspectRatio: 3:2");

    await authorVaultImagePrompt(makeRequest(), aiClientManager);
    expect(sentPrompt()).not.toContain("ENCOUNTER STRATEGY");
  });

  it("falls back deterministically with grounded public facts after 2 failed attempts", async () => {
    const badJson = "{not valid json";
    generateContent
      .mockResolvedValueOnce({ response: { text: () => badJson } })
      .mockResolvedValueOnce({ response: { text: () => badJson } });

    const result = await authorVaultImagePrompt(makeRequest(), aiClientManager);

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(result.enrichmentMode).toBe("deterministic-fallback");
    expect(result.fallbackReason).toBe("validation-failed");
    expect(result.attempts).toBe(2);
    expect(result.prompt).toContain("dark curls");
    expect(result.prompt).toContain("patched waterproof coat");
    expect(result.prompt).not.toContain("no further physical features");
    expect(result.prompt).not.toContain("Matilda");
    expect(result.themeResolutionSource).toBe("neutral-editorial");
  });

  it("falls back immediately with ai-disabled when AI is turned off", async () => {
    vi.spyOn(capabilityGuard, "isAIEnabled").mockReturnValue(false);

    const result = await authorVaultImagePrompt(makeRequest(), aiClientManager);

    expect(aiClientManager.getModel).not.toHaveBeenCalled();
    expect(result.enrichmentMode).toBe("deterministic-fallback");
    expect(result.fallbackReason).toBe("ai-disabled");
    expect(result.attempts).toBe(0);
    expect(result.prompt).toContain("battered broad-brimmed hat");
  });

  it("falls back with no-context when entity has no usable public text", async () => {
    const result = await authorVaultImagePrompt(
      makeRequest({
        entityContext: {
          ...MATILDA_CONTEXT,
          primarySubjectText: "Title: Whisper\nType: character",
          groundedFallbackSubject: "a character",
          hasUsableContext: false,
        },
      }),
      aiClientManager,
    );

    expect(aiClientManager.getModel).not.toHaveBeenCalled();
    expect(result.enrichmentMode).toBe("deterministic-fallback");
    expect(result.fallbackReason).toBe("no-context");
  });

  it("classifies timeout, upstream error, and abort signals accurately", async () => {
    const timeoutErr = new Error("Request timed out");
    timeoutErr.name = "TimeoutError";
    generateContent.mockRejectedValueOnce(timeoutErr);

    const timedOut = await authorVaultImagePrompt(
      makeRequest(),
      aiClientManager,
    );
    expect(timedOut.enrichmentMode).toBe("deterministic-fallback");
    expect(timedOut.fallbackReason).toBe("timeout");

    generateContent.mockRejectedValueOnce(new Error("503 Service Unavailable"));
    const upstream = await authorVaultImagePrompt(
      makeRequest(),
      aiClientManager,
    );
    expect(upstream.fallbackReason).toBe("upstream-error");

    const controller = new AbortController();
    controller.abort();
    const aborted = await authorVaultImagePrompt(
      makeRequest({ abortSignal: controller.signal }),
      aiClientManager,
    );
    expect(aborted.fallbackReason).toBe("aborted");
    expect(aborted.attempts).toBe(0);
  });
});
