import { describe, expect, it } from "vitest";
import { contextDiagnosticsSchema } from "@codex/adventure-engine";
import { ContextMeasurement } from "./adventure-context-diagnostics";

describe("ContextMeasurement", () => {
  it("measures the actual delta, keeps the reconstruction separate and records failures", async () => {
    const source = (recordId: string) => ({
      recordId,
      content: "PRIVATE CONTENT",
    });
    const logical = JSON.stringify({
      state: { secret: "PRIVATE STATE" },
      anchors: [source("a")],
      relevant: [source("b")],
      transcript: ["past"],
      input: { action: "PRIVATE ACTION" },
    });
    const input = JSON.stringify({
      stateDelta: {},
      anchors: [],
      relevant: [source("b")],
      retainedSourceIds: ["a"],
      input: { action: "PRIVATE ACTION" },
    });
    const ticks = [100, 125, 200, 246];
    const measurement = new ContextMeasurement(
      logical,
      "rules",
      ["a", "b", "c"],
      undefined,
      false,
      () => ticks.shift() ?? 0,
    );
    const params = {
      input,
      systemInstruction: "rules and schema",
      generationConfig: { responseSchema: { type: "object" } },
    };
    await expect(
      measurement.send("interaction-stream", params, async () => {
        throw new Error("PRIVATE ERROR");
      }),
    ).rejects.toThrow();
    await measurement.send("interaction-buffered", params, async () => ({
      usage: { inputTokens: 123, outputTokens: 9, cachedInputTokens: 0 },
    }));
    const result = measurement.snapshot();
    expect(contextDiagnosticsSchema.parse(result)).toEqual(result);
    expect(result.logicalInputChars).toBe(logical.length);
    expect(result.attemptCount).toBe(2);
    expect(result.attempts.map(({ latencyMs }) => latencyMs)).toEqual([25, 46]);
    expect(result.attempts[0]).toMatchObject({
      mode: "delta",
      inputChars: input.length,
      systemInstructionChars: params.systemInstruction.length,
      status: "failed",
      retained: ["a"],
      delivered: ["b"],
      omitted: ["c"],
    });
    expect(result.attempts[1]).toMatchObject({
      status: "returned",
      usage: { inputTokens: 123, outputTokens: 9, cachedInputTokens: 0 },
    });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  });
});

import { AdventureTurnGenerationService } from "./adventure-turn-generation.service";
import {
  session,
  completeResponse,
} from "./adventure-generation.test-fixtures";
import type { AdventureAIClient } from "./adventure-generation.types";

it("matches actual full and one-section-delta inputs, usage and retention at dispatch", async () => {
  const captures: Parameters<
    NonNullable<AdventureAIClient["sendInteraction"]>
  >[0][] = [];
  const service = new AdventureTurnGenerationService({
    getModel: async () => {
      throw new Error("unexpected stateless fallback");
    },
    sendInteraction: async (params) => {
      captures.push(params);
      return {
        id: "interaction-" + captures.length,
        text: completeResponse,
        usage: { inputTokens: 80, outputTokens: 5 },
      };
    },
  });
  const source = {
    recordId: "capital",
    displayName: "Haven",
    content: "Haven is the capital.",
    role: "anchor" as const,
  };
  const request = {
    session,
    phase: "action" as const,
    playerAction: "Where is the capital?",
    directorEnabled: false,
    anchors: [source],
    relevant: [],
  };
  const first = await service.generate(request);
  service.confirmInteraction(session.id, 1);
  const second = await service.generate({
    ...request,
    session: {
      ...session,
      revision: 1,
      visibleState: {
        ...session.visibleState,
        knownFacts: [
          { id: "fact", source: "provisional", text: "A guide answered." },
        ],
      },
    },
    playerAction: "Thank you.",
  });
  for (const [i, result] of [first, second].entries()) {
    const diagnostics = result.generationInfo!.contextDiagnostics!;
    const attempt = diagnostics.attempts[0]!;
    expect(attempt.inputChars).toBe(captures[i]!.input.length);
    expect(attempt.systemInstructionChars).toBe(
      captures[i]!.systemInstruction!.length,
    );
    expect(attempt.responseSchemaChars).toBe(
      JSON.stringify(captures[i]!.generationConfig!.responseSchema).length,
    );
    expect(attempt.usage).toEqual({ inputTokens: 80, outputTokens: 5 });
    expect(diagnostics.logicalInputChars).toBe(
      result.generationInfo!.requestChars,
    );
    expect(contextDiagnosticsSchema.parse(diagnostics)).toEqual(diagnostics);
    expect(captures[i]!.input).not.toContain("contextDiagnostics");
  }
  expect(Object.keys(JSON.parse(captures[1]!.input).stateDelta)).toEqual([
    "playerVisibleState",
  ]);
  expect(first.generationInfo!.contextDiagnostics!.attempts[0]).toMatchObject({
    mode: "full",
    delivered: ["capital"],
  });
  expect(second.generationInfo!.contextDiagnostics!.attempts[0]).toMatchObject({
    mode: "delta",
    retained: ["capital"],
    delivered: [],
  });
  expect(
    second.generationInfo!.contextDiagnostics!.attempts[0]!.inputChars,
  ).toBeLessThan(second.generationInfo!.requestChars!);
});

it("reports omitted and truncated source lengths on the actual bounded prompt", async () => {
  const sources = Array.from({ length: 4 }, (_, index) => ({
    recordId: "source-" + index,
    displayName: "Source",
    content: "X".repeat(4000),
    role: "turn-source" as const,
  }));
  const service = new AdventureTurnGenerationService({
    getModel: async () => ({
      generateContent: async () => ({
        response: { text: () => completeResponse },
      }),
    }),
  });
  const result = await service.generate({
    session,
    phase: "action",
    playerAction: "Find the capital",
    anchors: [],
    relevant: sources,
    retrievalDiagnostics: {
      purpose: "action",
      search: "returned",
      candidateCount: 4,
      candidates: [],
      selected: sources.map((source) => source.recordId),
      selectedSources: sources.map((source) => ({
        recordId: source.recordId,
        contentChars: source.content.length,
        loreChars: 0,
      })),
    },
  });
  expect(result.generationInfo?.contextDiagnostics?.attempts[0]).toMatchObject({
    omitted: ["source-3"],
    omittedSourceChars: 4000,
    omissions: [{ recordId: "source-3", reason: "budget-or-selection" }],
    delivered: ["source-0", "source-1", "source-2"],
    logicalSourceChars: 12000,
  });
});
