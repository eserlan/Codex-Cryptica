/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WORKED_EXAMPLE_MAGIC_EVALUATION,
  createEmptyMagicEvaluation,
} from "generator-engine/magic-evaluator";
import { MagicEvaluatorAiService } from "./magic-evaluator-ai-service";

describe("MagicEvaluatorAiService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("forwards prompt, config, and AbortSignal to transport and parses valid critique", async () => {
    const controller = new AbortController();
    const runModel = vi.fn().mockResolvedValue(
      JSON.stringify({
        intentCheck:
          "Matches hybrid intent: parish links are predictable while abbey roots remain perilous.",
        blindSpots: [
          {
            dimensionId: "access",
            observation:
              "Guild monopoly relies on frost-cut blackthorn, yet rural poachers might harvest their own.",
            suggestedQuestion:
              "What happens when someone grafts unseasoned summer thorn? <img src='https://evil.test/p.png'>",
          },
        ],
        exploitRisks: [
          "Merchants could pair ledger clasps to warn smuggling boats ahead of customs sweeps.",
        ],
        questionsForAuthor: [
          "Who inspects the copper stamps in outlying fen villages?",
        ],
      }),
    );

    const service = new MagicEvaluatorAiService({ runModel });
    const result = await service.critique(
      WORKED_EXAMPLE_MAGIC_EVALUATION,
      controller.signal,
    );

    expect(runModel).toHaveBeenCalledOnce();
    expect(runModel.mock.calls[0][3]).toBe(false);
    expect(runModel.mock.calls[0][4]).toBe(controller.signal);
    expect(result.blindSpots[0].dimensionId).toBe("access");
    expect(result.blindSpots[0].suggestedQuestion).not.toContain("<img");
    expect(result.questionsForAuthor).toHaveLength(1);
  });

  it("rejects empty evaluations before calling transport", async () => {
    const runModel = vi.fn();
    const service = new MagicEvaluatorAiService({ runModel });

    await expect(
      service.critique(createEmptyMagicEvaluation()),
    ).rejects.toThrow(/Add a system name/);
    expect(runModel).not.toHaveBeenCalled();
  });

  it("rejects malformed model payloads without returning partial junk", async () => {
    const service = new MagicEvaluatorAiService({
      runModel: vi.fn().mockResolvedValue("not valid json"),
    });

    await expect(
      service.critique(WORKED_EXAMPLE_MAGIC_EVALUATION),
    ).rejects.toThrow(/unreadable response/);
  });

  it("maps rate-limit and unknown transport errors safely while propagating aborts", async () => {
    const rateLimited = new MagicEvaluatorAiService({
      runModel: vi.fn().mockRejectedValue(new Error("HTTP 429 rate_limit")),
    });
    await expect(
      rateLimited.critique(WORKED_EXAMPLE_MAGIC_EVALUATION),
    ).rejects.toThrow(/Generation limit reached/);

    const internalError = new MagicEvaluatorAiService({
      runModel: vi
        .fn()
        .mockRejectedValue(new TypeError("Failed to fetch /internal/secret")),
    });
    await expect(
      internalError.critique(WORKED_EXAMPLE_MAGIC_EVALUATION),
    ).rejects.toThrow(/optional AI check is unavailable/i);

    const controller = new AbortController();
    controller.abort();
    const aborted = new MagicEvaluatorAiService({
      runModel: vi
        .fn()
        .mockRejectedValue(new DOMException("Aborted", "AbortError")),
    });
    await expect(
      aborted.critique(WORKED_EXAMPLE_MAGIC_EVALUATION, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });

    vi.stubGlobal("navigator", { onLine: false });
    const offline = new MagicEvaluatorAiService({
      runModel: vi.fn().mockRejectedValue(new TypeError("Network error")),
    });
    await expect(
      offline.critique(WORKED_EXAMPLE_MAGIC_EVALUATION),
    ).rejects.toThrow(/You appear to be offline/);
  });
});
