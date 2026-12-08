import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildOperationPipelineBody,
  normalizeGenerateContentRequest,
} from "./generation-request";

afterEach(() => vi.restoreAllMocks());

describe("generation request normalisation", () => {
  it.each([
    "hello",
    ["hello"],
    { parts: ["hello"] },
    { contents: [{ parts: [{ text: "hello" }] }] },
  ])("normalises supported input %j without mutating it", (request) => {
    const before = JSON.stringify(request);
    expect(normalizeGenerateContentRequest(request, undefined)).toEqual({
      contents: [{ role: "user", parts: [{ text: "hello" }] }],
      generationConfig: {},
      finalSysInst: undefined,
      isPlainTextRequest: true,
    });
    expect(JSON.stringify(request)).toBe(before);
  });

  it("sanitises scalar text and respects system instruction precedence", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const request = {
      contents: [{ parts: [{ text: 42 }] }],
      system_instruction: { parts: [{ text: "request instruction" }] },
      generation_config: { response_modalities: ["TEXT"] },
    };
    expect(normalizeGenerateContentRequest(request, undefined)).toMatchObject({
      contents: [{ parts: [{ text: "42" }] }],
      finalSysInst: "request instruction",
      isPlainTextRequest: true,
    });
    expect(
      normalizeGenerateContentRequest(request, "model instruction")
        .finalSysInst,
    ).toBe("model instruction");
    expect(
      normalizeGenerateContentRequest(
        { ...request, systemInstruction: "string instruction" },
        undefined,
      ).finalSysInst,
    ).toBe("string instruction");
  });

  it.each([
    { contents: [{ parts: [{ inlineData: { data: "image" } }] }] },
    {
      contents: [{ parts: [{ text: "draw" }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    },
  ])("keeps non-text requests off the operation pipeline", (request) => {
    expect(
      normalizeGenerateContentRequest(request, undefined).isPlainTextRequest,
    ).toBe(false);
  });

  it("keeps tool-call and tool-response turns on the operation pipeline", () => {
    const request = {
      contents: [
        { role: "user", parts: [{ text: "Write briefing" }] },
        {
          role: "model",
          parts: [
            { functionCall: { name: "search_vault", args: { query: "Port" } } },
          ],
        },
        {
          role: "user",
          parts: [
            {
              functionResponse: {
                name: "search_vault",
                response: { results: [] },
              },
            },
          ],
        },
      ],
      tools: [{ functionDeclarations: [{ name: "search_vault" }] }],
    };

    const normalized = normalizeGenerateContentRequest(request, "sys");
    expect(normalized.isPlainTextRequest).toBe(true);
    expect(buildOperationPipelineBody(normalized)).toMatchObject({
      operation: "freeform-generation",
      tools: request.tools,
    });
  });

  it("preserves empty parts and stringifies simple non-string inputs", () => {
    expect(
      normalizeGenerateContentRequest({ contents: [{}] }, undefined).contents,
    ).toEqual([{ role: "user", parts: [] }]);
    expect(
      normalizeGenerateContentRequest(null, undefined).contents[0].parts,
    ).toEqual([{ text: "null" }]);
  });
});

describe("operation pipeline body", () => {
  it("maps roles and snake-case settings, preserving zero values and schemas", () => {
    expect(
      buildOperationPipelineBody({
        finalSysInst: "system",
        contents: [
          {
            role: "model",
            parts: [{ text: "a" }, { inlineData: {} }, { text: "b" }],
          },
          { role: "other" },
        ],
        generationConfig: {
          response_mime_type: "application/json",
          response_schema: { type: "array" },
          temperature: 0,
          top_p: 0,
          max_output_tokens: 0,
        },
      }),
    ).toEqual({
      operation: "structured-generation",
      messages: [
        { role: "system", content: "system" },
        { role: "assistant", content: "ab" },
        { role: "user", content: "" },
      ],
      schema: { type: "array" },
      temperature: 0,
      topP: 0,
      maxOutputTokens: 0,
    });
  });

  it("omits absent optional settings and uses freeform generation", () => {
    expect(
      buildOperationPipelineBody({ contents: [], generationConfig: undefined }),
    ).toEqual({ operation: "freeform-generation", messages: [] });
  });

  it("prefers camel-case settings when both spellings are supplied", () => {
    expect(
      buildOperationPipelineBody({
        contents: [],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {},
          response_schema: { ignored: true },
          topP: 1,
          top_p: 0,
          maxOutputTokens: 10,
          max_output_tokens: 0,
        },
      }),
    ).toMatchObject({
      schema: {},
      topP: 1,
      maxOutputTokens: 10,
      operation: "structured-generation",
    });
  });

  it("forwards reasoningEffort from normalized request only when set", () => {
    const withoutEffort = normalizeGenerateContentRequest(
      { contents: [{ parts: [{ text: "hi" }] }] },
      undefined,
    );
    expect("reasoningEffort" in withoutEffort).toBe(false);
    expect("reasoningEffort" in buildOperationPipelineBody(withoutEffort)).toBe(
      false,
    );

    const withEffort = normalizeGenerateContentRequest(
      {
        contents: [{ parts: [{ text: "hi" }] }],
        reasoningEffort: "medium",
      },
      undefined,
    );
    expect(withEffort.reasoningEffort).toBe("medium");
    expect(buildOperationPipelineBody(withEffort)).toEqual({
      operation: "freeform-generation",
      messages: [{ role: "user", content: "hi" }],
      reasoningEffort: "medium",
    });
  });
});
