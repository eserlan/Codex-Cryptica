import { describe, it, expect, vi } from "vitest";
import {
  callOpenAi,
  forwardInteractionToOpenAi,
  extractOpenAiResponseText,
  streamOpenAi,
} from "./openai-adaptor";
import type { GenerationEvent, LlmModelDefinition, LlmRequest } from "../types";

/** Builds a `Response` whose body streams the given SSE `data:` payloads. */
function sseResponse(chunks: unknown[], status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`),
        );
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { status });
}

async function collect(
  gen: AsyncGenerator<GenerationEvent>,
): Promise<GenerationEvent[]> {
  const events: GenerationEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

const env = { OPENAI_API_KEY: "test-openai-key" };

const model: LlmModelDefinition = {
  key: "luna-fast",
  provider: "openai",
  modelId: "gpt-5.6-luna",
  displayName: "GPT-5.6 Luna",
  capabilities: {
    structuredOutput: true,
    freeformGeneration: true,
    revision: false,
  },
  costTier: "low",
  pricing: { inputPer1kTokens: 0, outputPer1kTokens: 0 },
  availability: { public: true, authenticated: true, admin: true },
  enabled: true,
};

const request: LlmRequest = {
  operation: "freeform-generation",
  messages: [
    { role: "system", content: "Be terse." },
    { role: "user", content: "hello" },
  ],
};

describe("callOpenAi", () => {
  it("shapes the request with messages, model id, and auth header", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(request, model, env, fetcher as unknown as typeof fetch);

    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("chat/completions");
    expect((init.headers as any).Authorization).toBe("Bearer test-openai-key");
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe("gpt-5.6-luna");
    expect(sent.messages).toEqual([
      { role: "system", content: "Be terse." },
      { role: "user", content: "hello" },
    ]);
  });

  it("forwards topP to top_p", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(
      { ...request, topP: 0.8 },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.top_p).toBe(0.8);
  });

  it("sends maxOutputTokens as max_completion_tokens, never max_tokens", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(
      { ...request, maxOutputTokens: 512 },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.max_completion_tokens).toBe(512);
    expect(sent.max_tokens).toBeUndefined();
  });

  it("never forwards temperature (GPT-5.6-family rejects it)", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(
      { ...request, temperature: 0.85 },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.temperature).toBeUndefined();
  });

  it("forwards reasoningEffort as reasoning_effort when set", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(
      { ...request, reasoningEffort: "minimal" },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.reasoning_effort).toBe("minimal");
  });

  it("omits reasoning_effort entirely when unset", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(request, model, env, fetcher as unknown as typeof fetch);

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.reasoning_effort).toBeUndefined();
  });

  it("sends response_format for structured-generation requests", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: { type: "object" },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format.type).toBe("json_schema");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.content).toEqual({ ok: true });
      expect(result.response.structuredOutputValid).toBe(true);
    }
  });

  it("uses schema-less json_object mode for structured-generation without a schema", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"label":"lore"}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      { ...request, operation: "structured-generation" },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format).toEqual({ type: "json_object" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.content).toEqual({ label: "lore" });
      expect(result.response.structuredOutputValid).toBe(true);
    }
  });

  it("flattens a valid top-level oneOf object-variants schema into json_schema with strict: false", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    kind: "complete",
                    narration: "The vault opens.",
                    sourceRecordIds: ["rec-1"],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const oneOfSchema = {
      oneOf: [
        {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["complete"] },
            narration: { type: "string" },
            sourceRecordIds: { type: "array", items: { type: "string" } },
          },
          required: ["kind", "narration", "sourceRecordIds"],
        },
        {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["roll-required"] },
            prompt: { type: "string" },
            sourceRecordIds: { type: "array", items: { type: "string" } },
          },
          required: ["kind", "prompt", "sourceRecordIds"],
        },
      ],
    };

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: oneOfSchema,
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format).toEqual({
      type: "json_schema",
      json_schema: {
        name: "response",
        strict: false,
        schema: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["complete", "roll-required"] },
            narration: { type: "string" },
            prompt: { type: "string" },
            sourceRecordIds: { type: "array", items: { type: "string" } },
          },
          required: ["kind", "sourceRecordIds"],
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.structuredOutputValid).toBe(true);
    }
  });

  it("still validates parsed JSON against the original oneOf schema after flattening", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  // Satisfies the flattened required ["kind", "sourceRecordIds"],
                  // but violates the "complete" variant's required "narration".
                  content: JSON.stringify({
                    kind: "complete",
                    sourceRecordIds: ["rec-1"],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: {
          oneOf: [
            {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["complete"] },
                narration: { type: "string" },
                sourceRecordIds: { type: "array", items: { type: "string" } },
              },
              required: ["kind", "narration", "sourceRecordIds"],
            },
            {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["roll-required"] },
                prompt: { type: "string" },
                sourceRecordIds: { type: "array", items: { type: "string" } },
              },
              required: ["kind", "prompt", "sourceRecordIds"],
            },
          ],
        },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("structured-output-schema-mismatch");
      expect(result.structuredOutputValidationFailed).toBe(true);
    }
  });

  it("falls back to json_object when oneOf contains non-object or empty variants and handles content: null messages", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        operation: "structured-generation",
        messages: [
          { role: "user", content: "Who rules Pagen?" },
          {
            role: "assistant",
            content: "",
            parts: [{ functionCall: { name: "search_vault", args: {} } }],
          },
          {
            role: "user",
            content: "",
            parts: [
              {
                functionResponse: {
                  name: "search_vault",
                  response: { ok: true },
                },
              },
            ],
          },
        ],
        schema: {
          oneOf: [
            { type: "object", properties: { ok: { type: "boolean" } } },
            { type: "string" },
          ],
        },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format).toEqual({ type: "json_object" });
    expect(sent.messages[0]).toEqual({
      role: "system",
      content: "Respond with valid JSON.",
    });
    expect(sent.messages[2].content).toBeNull();
    expect(result.ok).toBe(true);
  });

  it("uses JSON mode for schemas with malformed properties or required", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"kind":"complete"}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: {
          type: "object",
          properties: "bad",
          required: [123],
        } as unknown as Record<string, unknown>,
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format).toEqual({ type: "json_object" });
    expect(result.ok).toBe(true);
  });

  it("also enables JSON mode when a schema is present on a non-structured-generation operation", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"label":"lore"}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      { ...request, operation: "classification", schema: { type: "object" } },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.response_format.type).toBe("json_schema");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.response.structuredOutputValid).toBe(true);
  });

  it("normalizes usage from prompt_tokens/completion_tokens", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "hi" } }],
            usage: { prompt_tokens: 10, completion_tokens: 4 },
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      request,
      model,
      env,
      fetcher as unknown as typeof fetch,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.usage).toEqual({
        promptTokens: 10,
        completionTokens: 4,
      });
    }
  });

  it("reports a timeout as an unavailable outcome, not an unhandled rejection", async () => {
    const realFetcher = (async (_url: any, init: any) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const err = new Error("The operation was aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as unknown as typeof fetch;

    vi.useFakeTimers();
    const resultPromise = callOpenAi(request, model, env, realFetcher);
    if (typeof (vi as any).advanceTimersByTimeAsync === "function") {
      await (vi as any).advanceTimersByTimeAsync(120_001);
    } else {
      vi.advanceTimersByTime(120_001);
    }
    const result = await resultPromise;
    vi.useRealTimers();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("timeout");
  });

  it("allows a successful request to run past the former 60-second timeout", async () => {
    let signal: AbortSignal | undefined;
    const fetcher = ((_url: string, init: RequestInit) => {
      signal = init.signal as AbortSignal;
      return new Promise<Response>((resolve, reject) => {
        signal?.addEventListener("abort", () => {
          const err = new Error("The operation was aborted");
          err.name = "AbortError";
          reject(err);
        });
        setTimeout(
          () =>
            resolve(
              new Response(
                JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
                { status: 200 },
              ),
            ),
          90_000,
        );
      });
    }) as typeof fetch;

    vi.useFakeTimers();
    try {
      const resultPromise = callOpenAi(request, model, env, fetcher);
      if (typeof (vi as any).advanceTimersByTimeAsync === "function") {
        await (vi as any).advanceTimersByTimeAsync(90_000);
      } else {
        vi.advanceTimersByTime(90_000);
      }
      const result = await resultPromise;

      expect(result.ok).toBe(true);
      expect(signal?.aborted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still classifies the abort as a timeout when it rejects with a non-Error (e.g. DOMException-like) abort reason", async () => {
    const realFetcher = (async (_url: any, init: any) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          reject({ name: "AbortError", message: "The operation was aborted" });
        });
      });
    }) as unknown as typeof fetch;

    vi.useFakeTimers();
    const resultPromise = callOpenAi(request, model, env, realFetcher);
    if (typeof (vi as any).advanceTimersByTimeAsync === "function") {
      await (vi as any).advanceTimersByTimeAsync(120_001);
    } else {
      vi.advanceTimersByTime(120_001);
    }
    const result = await resultPromise;
    vi.useRealTimers();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("timeout");
  });

  it("reports structured-output validation failure without throwing", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "not json" } }] }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: { type: "object" },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.structuredOutputValidationFailed).toBe(true);
  });

  it("reports a validation failure when the parsed JSON does not match the requested schema", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            // Valid JSON, but missing the schema's required "ok" property.
            choices: [{ message: { content: '{"unexpected":true}' } }],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        ...request,
        operation: "structured-generation",
        schema: {
          type: "object",
          required: ["ok"],
          properties: { ok: { type: "boolean" } },
        },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.structuredOutputValidationFailed).toBe(true);
      expect(result.reason).toBe("structured-output-schema-mismatch");
    }
  });

  it("fails clearly when the API key is missing rather than sending an unauthenticated request", async () => {
    const fetcher = vi.fn();
    const result = await callOpenAi(
      request,
      model,
      {},
      fetcher as unknown as typeof fetch,
    );
    expect(result.ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("routes tool-bearing callOpenAi to /v1/responses with store: false, reasoning.effort, and returns functionCalls without failing structured validation", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: [
              {
                type: "function_call",
                call_id: "call_abc",
                name: "search_vault",
                arguments: '{"query":"Pagen"}',
              },
            ],
            usage: { input_tokens: 12, output_tokens: 5 },
          }),
          { status: 200 },
        ),
    );

    const toolReq: LlmRequest = {
      operation: "structured-generation",
      messages: [
        { role: "system", content: "Search before answering." },
        { role: "user", content: "Who rules Pagen?" },
      ],
      reasoningEffort: "medium",
      schema: {
        type: "object",
        required: ["narration"],
        properties: { narration: { type: "string" } },
      },
      tools: [
        {
          functionDeclarations: [
            {
              name: "search_vault",
              description: "Search vault",
              parameters: {
                type: "OBJECT",
                properties: { query: { type: "STRING" } },
                required: ["query"],
              },
            },
          ],
        },
      ],
      toolConfig: {
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: ["search_vault"],
        },
      },
    };
    const snapshot = structuredClone(toolReq);

    const result = await callOpenAi(
      toolReq,
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    expect(toolReq).toEqual(snapshot);
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const sent = JSON.parse(init.body as string);
    expect(sent.store).toBe(false);
    expect(sent.instructions).toBe("Search before answering.");
    expect(sent.input).toEqual([{ role: "user", content: "Who rules Pagen?" }]);
    expect(sent.reasoning).toEqual({ effort: "medium" });
    expect(sent.tools).toEqual([
      {
        type: "function",
        name: "search_vault",
        description: "Search vault",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
        strict: false,
      },
    ]);
    expect(sent.tool_choice).toEqual({
      type: "function",
      name: "search_vault",
    });
    expect(sent.text).toEqual({
      format: {
        type: "json_schema",
        name: "response",
        schema: toolReq.schema,
        strict: false,
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.content).toBe("");
      expect(result.response.functionCalls).toEqual([
        { name: "search_vault", args: { query: "Pagen" } },
      ]);
      expect(result.response.structuredOutputValid).toBeUndefined();
      expect(result.response.usage).toEqual({
        promptTokens: 12,
        completionTokens: 5,
      });
    }
  });

  it("handles a 0-tool direct JSON answer from a tool-bearing /v1/responses call", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: [
              {
                type: "message",
                role: "assistant",
                content: [
                  {
                    type: "output_text",
                    text: '{"narration":"Directly answered."}',
                  },
                ],
              },
            ],
            usage: { input_tokens: 15, output_tokens: 7 },
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        operation: "structured-generation",
        messages: [{ role: "user", content: "Direct answer please." }],
        reasoningEffort: "low",
        schema: {
          type: "object",
          required: ["narration"],
          properties: { narration: { type: "string" } },
        },
        tools: [{ functionDeclarations: [{ name: "search_vault" }] }],
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const sent = JSON.parse(init.body as string);
    expect(sent.store).toBe(false);
    expect(sent.reasoning).toEqual({ effort: "low" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.content).toEqual({
        narration: "Directly answered.",
      });
      expect(result.response.structuredOutputValid).toBe(true);
      expect(result.response.usage).toEqual({
        promptTokens: 15,
        completionTokens: 7,
      });
    }
  });

  it("omits tools and tool_choice for empty tools arrays and keeps tool-less bodies identical", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
          { status: 200 },
        ),
    );

    await callOpenAi(
      {
        ...request,
        tools: [],
        toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("chat/completions");
    const sent = JSON.parse(init.body as string);
    expect("tools" in sent).toBe(false);
    expect("tool_choice" in sent).toBe(false);
  });

  it("replays round-1 functionResponse parts as tool messages and validates structured JSON response", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              { message: { content: '{"narration":"King Tamas rules."}' } },
            ],
          }),
          { status: 200 },
        ),
    );

    const result = await callOpenAi(
      {
        operation: "structured-generation",
        messages: [
          { role: "user", content: "Who rules Pagen?" },
          {
            role: "assistant",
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
        ],
        schema: {
          type: "object",
          properties: { narration: { type: "string" } },
          required: ["narration"],
        },
      },
      model,
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.messages).toEqual([
      { role: "user", content: "Who rules Pagen?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "tc_0_0",
            type: "function",
            function: { name: "search_vault", arguments: '{"query":"Pagen"}' },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "tc_0_0",
        content: '{"ruler":"Tamas VII"}',
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.content).toEqual({
        narration: "King Tamas rules.",
      });
      expect(result.response.structuredOutputValid).toBe(true);
    }
  });
});

describe("extractOpenAiResponseText", () => {
  it("joins output_text blocks from message-typed output items", () => {
    const text = extractOpenAiResponseText({
      output: [
        { type: "reasoning", content: [] },
        {
          type: "message",
          role: "assistant",
          content: [
            { type: "output_text", text: "Hello" },
            { type: "output_text", text: ", world." },
          ],
        },
      ],
    });
    expect(text).toBe("Hello, world.");
  });

  it("returns an empty string for a missing/malformed output array", () => {
    expect(extractOpenAiResponseText({})).toBe("");
    expect(extractOpenAiResponseText({ output: null })).toBe("");
  });
});

describe("forwardInteractionToOpenAi", () => {
  it("translates previous_interaction_id into previous_response_id and posts to /v1/responses", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );

    const result = await forwardInteractionToOpenAi(
      {
        input: "continue the scene",
        previous_interaction_id: "resp_0",
        system_instruction: "Be a helpful oracle.",
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);

    const [calledUrl, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(String(calledUrl)).toContain("/v1/responses");
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe("gpt-5.6-luna");
    expect(sent.input).toBe("continue the scene");
    expect(sent.previous_response_id).toBe("resp_0");
    expect(sent.instructions).toBe("Be a helpful oracle.");
    expect(sent.store).toBe(true);
  });

  it.each(["low", "medium", "high", "xhigh"] as const)(
    "forwards requested %s reasoning effort on the interaction path",
    async (reasoningEffort) => {
      const fetcher = vi.fn(
        async () =>
          new Response(JSON.stringify({ id: "resp_1", output: [] }), {
            status: 200,
          }),
      );

      await forwardInteractionToOpenAi(
        { input: "hi", reasoning_effort: reasoningEffort },
        "gpt-5.6-luna",
        env,
        fetcher as unknown as typeof fetch,
      );

      const [, init] = fetcher.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      const sent = JSON.parse(init.body as string);
      expect(sent.reasoning).toEqual({ effort: reasoningEffort });
    },
  );

  it("defaults an omitted interaction effort to low", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );
    await forwardInteractionToOpenAi(
      { input: "hi" },
      "gpt-6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).reasoning).toEqual({
      effort: "low",
    });
  });

  it("fails clearly when the API key is missing rather than sending an unauthenticated request", async () => {
    const fetcher = vi.fn();
    const result = await forwardInteractionToOpenAi(
      { input: "hi" },
      "gpt-5.6-luna",
      {},
      fetcher as unknown as typeof fetch,
    );
    expect(result.ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requests json_object mode and guarantees "json" appears in the input when responseMimeType is application/json', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );

    await forwardInteractionToOpenAi(
      {
        input: "generate a settlement",
        system_instruction: "Be a helpful oracle.",
        generationConfig: { responseMimeType: "application/json" },
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.text).toEqual({ format: { type: "json_object" } });
    expect(sent.instructions).toBe(
      "Be a helpful oracle.\n\nRespond with valid JSON.",
    );
    expect(sent.input).toBe(
      "Respond with valid JSON.\n\ngenerate a settlement",
    );
  });

  it("still guarantees the json instruction when no system instruction was provided", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );

    await forwardInteractionToOpenAi(
      {
        input: "generate a settlement",
        generationConfig: { responseMimeType: "application/json" },
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.instructions).toBe("Respond with valid JSON.");
  });

  it("sends json_schema with strict: false when an object responseSchema is provided", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );
    const schema = {
      type: "object",
      properties: {
        title: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["title"],
    };

    await forwardInteractionToOpenAi(
      {
        input: "generate a settlement",
        system_instruction: "Be a helpful oracle.",
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.text).toEqual({
      format: {
        type: "json_schema",
        name: "response",
        schema,
        strict: false,
      },
    });
    expect(sent.input).toBe("generate a settlement");
    expect(sent.instructions).toBe("Be a helpful oracle.");
  });

  it("flattens a top-level oneOf object-variants responseSchema into a single object json_schema", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );
    const oneOfSchema = {
      oneOf: [
        {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["complete"] },
            narration: { type: "string" },
            sourceRecordIds: { type: "array", items: { type: "string" } },
            payload: { type: "string" },
          },
          required: ["kind", "narration", "sourceRecordIds"],
        },
        {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["roll"] },
            prompt: { type: "string" },
            sourceRecordIds: { type: "array", items: { type: "string" } },
            payload: { type: "number" },
          },
          required: ["kind", "prompt", "sourceRecordIds"],
        },
      ],
    };

    await forwardInteractionToOpenAi(
      {
        input: "resolve the turn",
        generation_config: {
          response_mime_type: "application/json",
          response_schema: oneOfSchema,
        },
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.text).toEqual({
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
            sourceRecordIds: { type: "array", items: { type: "string" } },
            payload: {
              anyOf: [{ type: "string" }, { type: "number" }],
            },
          },
          required: ["kind", "sourceRecordIds"],
        },
      },
    });
  });

  it("falls back to json_object when responseSchema is not an object or oneOf-of-objects schema", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "resp_1", output: [] }), {
          status: 200,
        }),
    );

    await forwardInteractionToOpenAi(
      {
        input: "list three names",
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: { type: "array", items: { type: "string" } },
        },
      },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.text).toEqual({ format: { type: "json_object" } });
    expect(sent.input).toBe("Respond with valid JSON.\n\nlist three names");
    expect(sent.instructions).toBe("Respond with valid JSON.");
  });

  it.each([
    { label: "null properties", schema: { type: "object", properties: null } },
    {
      label: "string properties",
      schema: { type: "object", properties: "bad" },
    },
    { label: "array properties", schema: { type: "object", properties: [] } },
    { label: "string required", schema: { type: "object", required: "id" } },
    {
      label: "non-string required items",
      schema: { type: "object", required: [123] },
    },
  ])(
    "falls back to json_object when responseSchema has malformed $label",
    async ({ schema }) => {
      const fetcher = vi.fn(
        async () =>
          new Response(JSON.stringify({ id: "resp_1", output: [] }), {
            status: 200,
          }),
      );

      await forwardInteractionToOpenAi(
        {
          input: "describe a room",
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: schema,
          },
        },
        "gpt-5.6-luna",
        env,
        fetcher as unknown as typeof fetch,
      );

      const [, init] = fetcher.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      const sent = JSON.parse(init.body as string);
      expect(sent.text).toEqual({ format: { type: "json_object" } });
      expect(sent.input).toBe("Respond with valid JSON.\n\ndescribe a room");
      expect(sent.instructions).toBe("Respond with valid JSON.");
    },
  );

  it("reports a transport error without throwing", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("network down");
    });
    const result = await forwardInteractionToOpenAi(
      { input: "hi" },
      "gpt-5.6-luna",
      env,
      fetcher as unknown as typeof fetch,
    );
    expect(result.ok).toBe(false);
    expect(result.transportError).toBe(true);
  });
});

describe("streamOpenAi", () => {
  it("yields started, delta chunks, then complete with the joined text", async () => {
    const fetcher = vi.fn(async () =>
      sseResponse([
        { choices: [{ delta: { content: "Hello" } }] },
        { choices: [{ delta: { content: ", world" } }] },
        {
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 5, completion_tokens: 3 },
        },
      ]),
    );

    const events = await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );

    expect(events[0]).toEqual({ type: "started" });
    expect(events.slice(1, -1)).toEqual([
      { type: "delta", text: "Hello" },
      { type: "delta", text: ", world" },
    ]);
    expect(events.at(-1)).toEqual({
      type: "complete",
      text: "Hello, world",
      usage: { promptTokens: 5, completionTokens: 3 },
    });
  });

  it("sets stream:true and stream_options on the request body", async () => {
    const fetcher = vi.fn(async () => sseResponse([]));
    await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.stream).toBe(true);
    expect(sent.stream_options).toEqual({ include_usage: true });
  });

  it("yields an error event without throwing on a transport failure", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("network down");
    });
    const events = await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );
    expect(events).toEqual([{ type: "error", error: "transport-error" }]);
  });

  it("yields an error event on a non-OK upstream status", async () => {
    const fetcher = vi.fn(async () => new Response("", { status: 500 }));
    const events = await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );
    expect(events).toEqual([{ type: "error", error: "upstream-status-500" }]);
  });

  it("yields an error event when the API key is missing", async () => {
    const events = await collect(
      streamOpenAi(request, model, {}, vi.fn() as unknown as typeof fetch),
    );
    expect(events).toEqual([
      { type: "error", error: "missing-openai-api-key" },
    ]);
  });

  it("skips a malformed chunk instead of aborting the stream", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode("data: {not json}\n\n"));
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n\n`,
          ),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    const fetcher = vi.fn(async () => new Response(stream, { status: 200 }));

    const events = await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );

    expect(events).toEqual([
      { type: "started" },
      { type: "delta", text: "ok" },
      { type: "complete", text: "ok", usage: undefined },
    ]);
  });

  it("flushes a trailing event that arrives without a final blank-line separator", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "Hello" } }] })}\n\n`,
          ),
        );
        // No trailing "\n\n" — the connection just closes after this chunk.
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: ", world" } }] })}`,
          ),
        );
        controller.close();
      },
    });
    const fetcher = vi.fn(async () => new Response(stream, { status: 200 }));

    const events = await collect(
      streamOpenAi(request, model, env, fetcher as unknown as typeof fetch),
    );

    expect(events).toEqual([
      { type: "started" },
      { type: "delta", text: "Hello" },
      { type: "delta", text: ", world" },
      { type: "complete", text: "Hello, world", usage: undefined },
    ]);
  });

  it("yields an error instead of complete when a structured-generation stream produces invalid JSON", async () => {
    const structuredRequest: LlmRequest = {
      operation: "structured-generation",
      messages: [{ role: "user", content: "hello" }],
    };
    const fetcher = vi.fn(async () =>
      sseResponse([{ choices: [{ delta: { content: "not valid json" } }] }]),
    );

    const events = await collect(
      streamOpenAi(
        structuredRequest,
        model,
        env,
        fetcher as unknown as typeof fetch,
      ),
    );

    expect(events.at(-1)).toEqual({
      type: "error",
      error: "structured-output-invalid",
    });
  });

  it("yields an error instead of complete when structured output fails schema validation", async () => {
    const structuredRequest: LlmRequest = {
      operation: "structured-generation",
      messages: [{ role: "user", content: "hello" }],
      schema: {
        type: "object",
        required: ["title"],
        properties: { title: { type: "string" } },
      },
    };
    const fetcher = vi.fn(async () =>
      sseResponse([{ choices: [{ delta: { content: '{"wrong":"shape"}' } }] }]),
    );

    const events = await collect(
      streamOpenAi(
        structuredRequest,
        model,
        env,
        fetcher as unknown as typeof fetch,
      ),
    );

    expect(events.at(-1)).toEqual({
      type: "error",
      error: "structured-output-schema-mismatch",
    });
  });

  it("streams tool-bearing requests via /v1/responses SSE and skips structured validation on tool-call turns", async () => {
    const structuredToolRequest: LlmRequest = {
      operation: "structured-generation",
      messages: [{ role: "user", content: "Who rules Pagen?" }],
      reasoningEffort: "low",
      schema: {
        type: "object",
        required: ["narration"],
        properties: { narration: { type: "string" } },
      },
      tools: [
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
      ],
    };

    const fetcher = vi.fn(async () =>
      sseResponse([
        {
          type: "response.output_item.done",
          item: {
            type: "function_call",
            call_id: "call_1",
            name: "search_vault",
            arguments: '{"query":"Pagen"}',
          },
        },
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
            usage: { input_tokens: 8, output_tokens: 4 },
          },
        },
      ]),
    );

    const events = await collect(
      streamOpenAi(
        structuredToolRequest,
        model,
        env,
        fetcher as unknown as typeof fetch,
      ),
    );

    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const sent = JSON.parse(init.body as string);
    expect(sent.store).toBe(false);
    expect(sent.stream).toBe(true);
    expect(sent.stream_options).toBeUndefined();
    expect(sent.reasoning).toEqual({ effort: "low" });
    expect(sent.text).toEqual({
      format: {
        type: "json_schema",
        name: "response",
        schema: structuredToolRequest.schema,
        strict: false,
      },
    });

    expect(events).toEqual([
      { type: "started" },
      {
        type: "complete",
        text: "",
        usage: { promptTokens: 8, completionTokens: 4 },
        functionCalls: [{ name: "search_vault", args: { query: "Pagen" } }],
      },
    ]);
  });

  it("streams text deltas via /v1/responses SSE for tool-bearing requests that answer directly", async () => {
    const structuredToolRequest: LlmRequest = {
      operation: "structured-generation",
      messages: [{ role: "user", content: "Who rules Pagen?" }],
      reasoningEffort: "low",
      schema: {
        type: "object",
        required: ["narration"],
        properties: { narration: { type: "string" } },
      },
      tools: [
        {
          functionDeclarations: [{ name: "search_vault" }],
        },
      ],
    };

    const fetcher = vi.fn(async () =>
      sseResponse([
        { type: "response.output_text.delta", delta: '{"narration":' },
        { type: "response.output_text.delta", delta: '"King Tamas."}' },
        {
          type: "response.completed",
          response: {
            output: [],
            usage: { input_tokens: 11, output_tokens: 6 },
          },
        },
      ]),
    );

    const events = await collect(
      streamOpenAi(
        structuredToolRequest,
        model,
        env,
        fetcher as unknown as typeof fetch,
      ),
    );

    expect(events).toEqual([
      { type: "started" },
      { type: "delta", text: '{"narration":' },
      { type: "delta", text: '"King Tamas."}' },
      {
        type: "complete",
        text: '{"narration":"King Tamas."}',
        usage: { promptTokens: 11, completionTokens: 6 },
      },
    ]);
  });
});
