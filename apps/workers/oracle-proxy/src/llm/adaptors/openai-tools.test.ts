import { describe, it, expect } from "vitest";
import {
  accumulateOpenAiToolCallDeltas,
  extractOpenAiToolCalls,
  finalizeOpenAiToolCalls,
  normalizeToolParametersSchema,
  parseToolArguments,
  translateMessagesToOpenAi,
  translateToolConfigToOpenAi,
  translateToolsToOpenAi,
  type OpenAiToolCallAccumulator,
} from "./openai-tools";
import type { LlmMessage } from "../types";

describe("normalizeToolParametersSchema", () => {
  it("lowercases uppercase Gemini schema types recursively without mutating input", () => {
    const input = {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Search QUERY" },
        limit: { type: "INTEGER", minimum: 1 },
        score: { type: "NUMBER" },
        active: { type: "BOOLEAN" },
        tags: {
          type: "ARRAY",
          items: { type: "STRING", enum: ["UPPER_ENUM", "MixedCase"] },
        },
        KIND: { type: "STRING", const: "KEEP_ME" },
        unionField: {
          anyOf: [{ type: "STRING" }, { type: "NULL" }],
        },
        oneOfField: {
          oneOf: [{ type: "BOOLEAN" }, { type: "INTEGER" }],
        },
        allOfField: {
          allOf: [{ type: ["STRING", "NULL"] }],
        },
        extra: {
          type: "OBJECT",
          additionalProperties: { type: "STRING" },
        },
        tupleField: {
          type: "ARRAY",
          items: [{ type: "STRING" }, { type: "NUMBER" }],
        },
      },
      required: ["query", "KIND"],
      default: { KIND: "KEEP_DEFAULT" },
    };
    const snapshot = structuredClone(input);

    const normalized = normalizeToolParametersSchema(input);

    expect(input).toEqual(snapshot);
    expect(normalized).not.toBe(input);
    expect(normalized).toEqual({
      type: "object",
      properties: {
        query: { type: "string", description: "Search QUERY" },
        limit: { type: "integer", minimum: 1 },
        score: { type: "number" },
        active: { type: "boolean" },
        tags: {
          type: "array",
          items: { type: "string", enum: ["UPPER_ENUM", "MixedCase"] },
        },
        KIND: { type: "string", const: "KEEP_ME" },
        unionField: {
          anyOf: [{ type: "string" }, { type: "null" }],
        },
        oneOfField: {
          oneOf: [{ type: "boolean" }, { type: "integer" }],
        },
        allOfField: {
          allOf: [{ type: ["string", "null"] }],
        },
        extra: {
          type: "object",
          additionalProperties: { type: "string" },
        },
        tupleField: {
          type: "array",
          items: [{ type: "string" }, { type: "number" }],
        },
      },
      required: ["query", "KIND"],
      default: { KIND: "KEEP_DEFAULT" },
    });
  });

  it("leaves lowercase and unknown type strings unchanged", () => {
    const input = {
      type: "object",
      properties: {
        known: { type: "string" },
        custom: { type: "custom-type" },
      },
    };
    expect(normalizeToolParametersSchema(input)).toEqual(input);
  });
});

describe("translateToolsToOpenAi", () => {
  it("translates Gemini functionDeclarations with uppercase types and parametersJsonSchema", () => {
    const tools = [
      {
        functionDeclarations: [
          {
            name: "search_vault",
            description: "Search the adventure vault",
            parameters: {
              type: "OBJECT",
              properties: {
                query: { type: "STRING" },
                limit: { type: "INTEGER" },
              },
              required: ["query"],
            },
          },
          {
            name: "read_entry",
            parametersJsonSchema: {
              type: "OBJECT",
              properties: { id: { type: "STRING" } },
              required: ["id"],
            },
          },
          {
            name: "ping",
          },
          {
            name: "",
            description: "ignored invalid declaration",
          },
        ],
      },
    ];
    const snapshot = structuredClone(tools);

    const translated = translateToolsToOpenAi(tools);

    expect(tools).toEqual(snapshot);
    expect(translated).toEqual([
      {
        type: "function",
        function: {
          name: "search_vault",
          description: "Search the adventure vault",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string" },
              limit: { type: "integer" },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_entry",
          parameters: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "ping",
          parameters: { type: "object", properties: {} },
        },
      },
    ]);
    expect(translated?.every((t) => !("strict" in t.function))).toBe(true);
  });

  it("passes through OpenAI-shaped function tools without forcing strict", () => {
    const tools = [
      {
        type: "function",
        function: {
          name: "lookup_lore",
          description: "Lookup lore",
          parameters: {
            type: "object",
            properties: { topic: { type: "string" } },
          },
        },
      },
    ];
    const translated = translateToolsToOpenAi(tools);
    expect(translated).toEqual(tools);
    expect(translated![0]).not.toBe(tools[0]);
    expect("strict" in translated![0].function).toBe(false);
  });

  it("returns undefined for empty or invalid tool arrays", () => {
    expect(translateToolsToOpenAi(undefined)).toBeUndefined();
    expect(translateToolsToOpenAi([])).toBeUndefined();
    expect(
      translateToolsToOpenAi([{ functionDeclarations: [] }]),
    ).toBeUndefined();
    expect(
      translateToolsToOpenAi([{ functionDeclarations: [{ name: "" }] }]),
    ).toBeUndefined();
  });
});

describe("translateToolConfigToOpenAi", () => {
  it("maps AUTO, NONE, VALIDATED, and ANY modes (camelCase and snake_case)", () => {
    expect(
      translateToolConfigToOpenAi({ functionCallingConfig: { mode: "AUTO" } }),
    ).toBe("auto");
    expect(
      translateToolConfigToOpenAi({
        function_calling_config: { mode: "none" },
      }),
    ).toBe("none");
    expect(
      translateToolConfigToOpenAi({
        functionCallingConfig: { mode: "VALIDATED" },
      }),
    ).toBe("auto");
    expect(
      translateToolConfigToOpenAi({
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: ["search_vault"],
        },
      }),
    ).toEqual({ type: "function", function: { name: "search_vault" } });
    expect(
      translateToolConfigToOpenAi({
        function_calling_config: {
          mode: "ANY",
          allowed_function_names: ["search_vault", "read_entry"],
        },
      }),
    ).toBe("required");
    expect(
      translateToolConfigToOpenAi({ functionCallingConfig: { mode: "ANY" } }),
    ).toBe("required");
  });

  it("returns undefined for missing or unknown modes", () => {
    expect(translateToolConfigToOpenAi(undefined)).toBeUndefined();
    expect(translateToolConfigToOpenAi({})).toBeUndefined();
    expect(
      translateToolConfigToOpenAi({
        functionCallingConfig: { mode: "UNKNOWN_MODE" },
      }),
    ).toBeUndefined();
  });
});

describe("translateMessagesToOpenAi", () => {
  it("keeps tool-less messages unchanged for parity", () => {
    const messages: LlmMessage[] = [
      { role: "system", content: "Be terse." },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi", parts: [{ text: "hi" }] },
    ];
    expect(translateMessagesToOpenAi(messages)).toEqual([
      { role: "system", content: "Be terse." },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ]);
  });

  it("translates multi-turn functionCall and functionResponse parts with deterministic <= 40 char IDs without mutating input", () => {
    const longName = "very_long_tool_name_exceeding_forty_characters_easily";
    const messages: LlmMessage[] = [
      { role: "user", content: "Who rules Pagen?" },
      {
        role: "assistant",
        content: "",
        parts: [
          { functionCall: { name: longName, args: { query: "Pagen" } } },
          { functionCall: { name: longName, args: { query: "Tamas" } } },
        ],
      },
      {
        role: "user",
        content: "",
        parts: [
          {
            functionResponse: {
              name: longName,
              response: { results: ["a"] },
            },
          },
          {
            functionResponse: {
              name: longName,
              response: { results: ["b"] },
            },
          },
        ],
      },
    ];
    const snapshot = structuredClone(messages);

    const translated = translateMessagesToOpenAi(messages);

    expect(messages).toEqual(snapshot);
    expect(translated).toEqual([
      { role: "user", content: "Who rules Pagen?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "tc_0_0",
            type: "function",
            function: {
              name: longName,
              arguments: '{"query":"Pagen"}',
            },
          },
          {
            id: "tc_0_1",
            type: "function",
            function: {
              name: longName,
              arguments: '{"query":"Tamas"}',
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "tc_0_0",
        content: '{"results":["a"]}',
      },
      {
        role: "tool",
        tool_call_id: "tc_0_1",
        content: '{"results":["b"]}',
      },
    ]);
    expect(translated[1].tool_calls!.every((tc) => tc.id.length <= 40)).toBe(
      true,
    );
  });

  it("preserves assistant text alongside tool_calls, explicit IDs, orphan IDs, and trailing text after functionResponse", () => {
    const messages: LlmMessage[] = [
      {
        role: "assistant",
        content: "fallback text",
        parts: [
          { text: "Checking vault..." },
          {
            functionCall: {
              id: "call_explicit",
              name: "search_vault",
              args: {},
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
              name: "search_vault",
              response: { hits: 1 },
            },
          },
          {
            functionResponse: {
              name: "unmatched_tool",
              response: undefined,
            },
          },
          { text: "Continue." },
        ],
      },
    ];

    expect(translateMessagesToOpenAi(messages)).toEqual([
      {
        role: "assistant",
        content: "Checking vault...",
        tool_calls: [
          {
            id: "call_explicit",
            type: "function",
            function: { name: "search_vault", arguments: "{}" },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "call_explicit",
        content: '{"hits":1}',
      },
      {
        role: "tool",
        tool_call_id: "tc_orphan_0",
        content: "{}",
      },
      {
        role: "user",
        content: "Continue.",
      },
    ]);
  });
});

describe("parseToolArguments & extractOpenAiToolCalls", () => {
  it("normalizes plain objects, JSON strings, empty strings, and malformed JSON safely", () => {
    expect(parseToolArguments({ q: "Pagen" })).toEqual({ q: "Pagen" });
    expect(parseToolArguments('{"q":"Pagen"}')).toEqual({ q: "Pagen" });
    expect(parseToolArguments("   ")).toEqual({});
    expect(parseToolArguments("{bad json")).toEqual({});
    expect(parseToolArguments("[1,2,3]")).toEqual({});
    expect(parseToolArguments(null)).toEqual({});
  });

  it("extracts valid function tool calls and ignores unsupported entries", () => {
    expect(
      extractOpenAiToolCalls([
        {
          id: "call_1",
          type: "function",
          function: { name: "search_vault", arguments: '{"query":"Pagen"}' },
        },
        {
          function: { name: "no_type_call", arguments: "{bad" },
        },
        {
          type: "custom",
          function: { name: "ignored" },
        },
        null,
      ]),
    ).toEqual([
      { name: "search_vault", args: { query: "Pagen" } },
      { name: "no_type_call", args: {} },
    ]);
  });
});

describe("accumulateOpenAiToolCallDeltas & finalizeOpenAiToolCalls", () => {
  it("reassembles split streaming tool call chunks in index order", () => {
    const acc: OpenAiToolCallAccumulator = new Map();
    accumulateOpenAiToolCallDeltas(acc, [
      {
        index: 1,
        id: "tc_1",
        type: "function",
        function: { name: "read_entry", arguments: '{"id":' },
      },
    ]);
    accumulateOpenAiToolCallDeltas(acc, [
      {
        index: 0,
        id: "tc_0",
        type: "function",
        function: { name: "search_", arguments: '{"query":' },
      },
    ]);
    accumulateOpenAiToolCallDeltas(acc, [
      { index: 0, function: { name: "vault", arguments: '"Pagen"}' } },
      { index: 1, function: { arguments: '"king-tamas"}' } },
    ]);

    expect(finalizeOpenAiToolCalls(acc)).toEqual([
      { name: "search_vault", args: { query: "Pagen" } },
      { name: "read_entry", args: { id: "king-tamas" } },
    ]);
  });
});
