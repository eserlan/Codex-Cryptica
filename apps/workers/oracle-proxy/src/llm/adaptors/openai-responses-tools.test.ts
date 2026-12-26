import { describe, it, expect } from "vitest";
import {
  buildOpenAiResponsesToolBody,
  extractOpenAiResponsesToolCalls,
  extractOpenAiResponsesUsage,
  finalizeOpenAiResponsesStreamCalls,
  mapToolChoiceToOpenAiResponses,
  mapToolsToOpenAiResponses,
  processOpenAiResponsesSseChunk,
  translateMessagesToOpenAiResponses,
  type OpenAiResponsesStreamState,
} from "./openai-responses-tools";
import { translateToolsToOpenAi } from "./openai-tools";
import type { LlmMessage, LlmModelDefinition, LlmRequest } from "../types";

const model: LlmModelDefinition = {
  key: "luna-fast",
  provider: "openai",
  modelId: "gpt-6-luna",
  displayName: "GPT-6 Luna",
  capabilities: {
    structuredOutput: true,
    freeformGeneration: true,
    revision: false,
  },
  costTier: "low",
  pricing: { inputPer1kTokens: 0, outputPer1kTokens: 0 },
  availability: { public: true, authenticated: true, admin: true },
  enabled: true,
  defaultParameters: { maxOutputTokens: 2048 },
};

describe("mapToolsToOpenAiResponses & mapToolChoiceToOpenAiResponses", () => {
  it("maps OpenAiTool[] into flat /v1/responses function tools with strict: false", () => {
    const openAiTools = translateToolsToOpenAi([
      {
        functionDeclarations: [
          {
            name: "search_vault",
            description: "Search the vault",
            parameters: {
              type: "OBJECT",
              properties: { query: { type: "STRING" } },
              required: ["query"],
            },
          },
          { name: "ping" },
        ],
      },
    ])!;

    expect(mapToolsToOpenAiResponses(openAiTools)).toEqual([
      {
        type: "function",
        name: "search_vault",
        description: "Search the vault",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
        strict: false,
      },
      {
        type: "function",
        name: "ping",
        parameters: { type: "object", properties: {} },
        strict: false,
      },
    ]);
  });

  it("maps toolConfig modes into /v1/responses tool_choice", () => {
    expect(
      mapToolChoiceToOpenAiResponses({
        functionCallingConfig: { mode: "AUTO" },
      }),
    ).toBe("auto");
    expect(
      mapToolChoiceToOpenAiResponses({
        functionCallingConfig: { mode: "NONE" },
      }),
    ).toBe("none");
    expect(
      mapToolChoiceToOpenAiResponses({
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: ["a", "b"],
        },
      }),
    ).toBe("required");
    expect(
      mapToolChoiceToOpenAiResponses({
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: ["search_vault"],
        },
      }),
    ).toEqual({ type: "function", name: "search_vault" });
    expect(mapToolChoiceToOpenAiResponses(undefined)).toBeUndefined();
  });
});

describe("translateMessagesToOpenAiResponses", () => {
  it("joins system messages into instructions and translates multi-turn function_call / function_call_output without mutating inputs", () => {
    const messages = [
      { role: "system", content: "System A." },
      { role: "system", content: "System B." },
      { role: "user", content: "Who rules Pagen?" },
      {
        role: "model",
        content: "",
        parts: [
          {
            functionCall: {
              name: "search_vault",
              args: { query: "Pagen" },
            },
          },
        ],
      },
      {
        role: "user",
        content: "",
        parts: [
          {
            functionResponse: {
              name: "search_vault",
              response: { ruler: "Tamas VII" },
            },
          },
        ],
      },
      {
        role: "assistant",
        content: "fallback",
        parts: [
          { text: "Checking one more." },
          {
            functionCall: {
              id: "call_explicit",
              name: "read_entry",
              args: { id: "king-tamas" },
            },
          },
        ],
      },
      {
        role: "user",
        content: "",
        parts: [
          {
            functionResponse: {
              id: "call_explicit",
              name: "read_entry",
              response: { title: "Király Tamas VII" },
            },
          },
          {
            functionResponse: {
              name: "unmatched_fn",
              response: undefined,
            },
          },
          { text: "Summarize now." },
        ],
      },
    ] as unknown as LlmMessage[];

    const snapshot = structuredClone(messages);
    const translated = translateMessagesToOpenAiResponses(messages);

    expect(messages).toEqual(snapshot);
    expect(translated.instructions).toBe("System A.\n\nSystem B.");
    expect(translated.input).toEqual([
      { role: "user", content: "Who rules Pagen?" },
      {
        type: "function_call",
        call_id: "tc_0_0",
        name: "search_vault",
        arguments: '{"query":"Pagen"}',
      },
      {
        type: "function_call_output",
        call_id: "tc_0_0",
        output: '{"ruler":"Tamas VII"}',
      },
      { role: "assistant", content: "Checking one more." },
      {
        type: "function_call",
        call_id: "call_explicit",
        name: "read_entry",
        arguments: '{"id":"king-tamas"}',
      },
      {
        type: "function_call_output",
        call_id: "call_explicit",
        output: '{"title":"Király Tamas VII"}',
      },
      {
        type: "function_call_output",
        call_id: "tc_orphan_0",
        output: "{}",
      },
      { role: "user", content: "Summarize now." },
    ]);
  });
});

describe("buildOpenAiResponsesToolBody", () => {
  const openAiTools = translateToolsToOpenAi([
    {
      functionDeclarations: [
        {
          name: "search_vault",
          parameters: {
            type: "OBJECT",
            properties: { query: { type: "STRING" } },
          },
        },
      ],
    },
  ])!;

  it("builds store: false body with reasoning, tool_choice, and flattened oneOf json_schema", () => {
    const request: LlmRequest = {
      operation: "structured-generation",
      messages: [
        { role: "system", content: "Be concise." },
        { role: "user", content: "Who rules Pagen?" },
      ],
      reasoningEffort: "medium",
      topP: 0.9,
      maxOutputTokens: 700,
      tools: [{ functionDeclarations: [{ name: "search_vault" }] }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      schema: {
        oneOf: [
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["complete"] },
              narration: { type: "string" },
            },
            required: ["kind", "narration"],
          },
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["roll"] },
              prompt: { type: "string" },
            },
            required: ["kind", "prompt"],
          },
        ],
      },
    };

    const body = buildOpenAiResponsesToolBody(request, model, openAiTools);

    expect(body).toEqual({
      model: "gpt-6-luna",
      instructions: "Be concise.",
      input: [{ role: "user", content: "Who rules Pagen?" }],
      store: false,
      max_output_tokens: 700,
      top_p: 0.9,
      reasoning: { effort: "medium" },
      tools: [
        {
          type: "function",
          name: "search_vault",
          parameters: {
            type: "object",
            properties: { query: { type: "string" } },
          },
          strict: false,
        },
      ],
      tool_choice: "auto",
      text: {
        format: {
          type: "json_schema",
          name: "response",
          strict: false,
          schema: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["complete", "roll"] },
              narration: { type: "string" },
              prompt: { type: "string" },
            },
            required: ["kind"],
          },
        },
      },
    });
  });

  it("ensures 'json' appears in both instructions and input for json_object fallback", () => {
    const request: LlmRequest = {
      operation: "structured-generation",
      messages: [
        { role: "system", content: "Be terse." },
        { role: "user", content: "Who rules Pagen?" },
      ],
      reasoningEffort: "low",
    };

    const body = buildOpenAiResponsesToolBody(request, model, openAiTools);

    expect(body.text).toEqual({ format: { type: "json_object" } });
    expect(body.instructions).toBe("Be terse.\n\nRespond with valid JSON.");
    expect(body.input).toEqual([
      { role: "user", content: "Respond with valid JSON." },
      { role: "user", content: "Who rules Pagen?" },
    ]);
  });

  it("does not duplicate json instructions when already present in instructions and input", () => {
    const request: LlmRequest = {
      operation: "structured-generation",
      messages: [
        { role: "system", content: "Return JSON only." },
        { role: "user", content: "Output JSON for Pagen." },
      ],
    };

    const body = buildOpenAiResponsesToolBody(request, model, openAiTools);

    expect(body.text).toEqual({ format: { type: "json_object" } });
    expect(body.instructions).toBe("Return JSON only.");
    expect(body.input).toEqual([
      { role: "user", content: "Output JSON for Pagen." },
    ]);
  });
});

describe("extractOpenAiResponsesToolCalls, usage & SSE helpers", () => {
  it("extracts function_call items and usage from buffered /v1/responses output", () => {
    const payload = {
      output: [
        { type: "reasoning", content: [] },
        {
          type: "function_call",
          call_id: "call_1",
          name: "search_vault",
          arguments: '{"query":"Pagen"}',
        },
        {
          type: "function_call",
          call_id: "call_2",
          name: "ping",
          arguments: "",
        },
      ],
      usage: { input_tokens: 42, output_tokens: 17 },
    };

    expect(extractOpenAiResponsesToolCalls(payload)).toEqual([
      { name: "search_vault", args: { query: "Pagen" } },
      { name: "ping", args: {} },
    ]);
    expect(extractOpenAiResponsesUsage(payload)).toEqual({
      promptTokens: 42,
      completionTokens: 17,
    });
  });

  it("processes text deltas and deduplicates function_call events across output_item.done and response.completed", () => {
    const state: OpenAiResponsesStreamState = { doneItemCalls: [] };

    expect(
      processOpenAiResponsesSseChunk(
        { type: "response.output_text.delta", delta: "Checking " },
        state,
      ),
    ).toBe("Checking ");
    expect(
      processOpenAiResponsesSseChunk(
        {
          type: "response.output_item.done",
          item: {
            type: "function_call",
            call_id: "call_1",
            name: "search_vault",
            arguments: '{"query":"Pagen"}',
          },
        },
        state,
      ),
    ).toBeUndefined();
    expect(
      processOpenAiResponsesSseChunk(
        {
          type: "response.completed",
          response: {
            output: [
              {
                type: "function_call",
                call_id: "call_1",
                name: "search_vault",
                arguments: '{"query":"Pagen"}',
              },
            ],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        },
        state,
      ),
    ).toBeUndefined();

    expect(finalizeOpenAiResponsesStreamCalls(state)).toEqual([
      { name: "search_vault", args: { query: "Pagen" } },
    ]);
    expect(state.usage).toEqual({ promptTokens: 10, completionTokens: 5 });
  });
});
