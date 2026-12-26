// fallow-ignore-file code-duplication -- Legacy provider/worker forwarding boilerplate is intentionally retained while the conversation migration is validated; extract shared paths separately.
/**
 * OpenAI-compatible provider adaptor. Handles every OpenAI-family model
 * (including GPT-5.6 Luna) — differentiated only by `modelId` in the
 * model's registry entry, never by adaptor code (FR-002/FR-005/FR-006).
 */

import type {
  GenerationEvent,
  LlmAdaptorResult,
  LlmModelDefinition,
  LlmRequest,
  LlmUsage,
} from "../types";
import {
  validateAgainstSchema,
  validateStructuredStreamText,
  wantsStructuredOutput,
} from "../schema-validation";
import { readSseData } from "../sse";
import { createAdaptorSignal } from "./abort-signal";
import {
  accumulateOpenAiToolCallDeltas,
  extractOpenAiToolCalls,
  finalizeOpenAiToolCalls,
  translateMessagesToOpenAi,
  translateToolConfigToOpenAi,
  translateToolsToOpenAi,
  type OpenAiToolCallAccumulator,
} from "./openai-tools";

/** See the matching constant in gemini-adaptor.ts. */
const PROVIDER_TIMEOUT_MS = 120_000;
const OPENAI_CHAT_COMPLETIONS_URL =
  "https://api.openai.com/v1/chat/completions";
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasValidObjectSchemaShape(
  schema: unknown,
): schema is Record<string, unknown> {
  if (!isPlainObject(schema) || schema.type !== "object") {
    return false;
  }
  if (schema.properties !== undefined && !isPlainObject(schema.properties)) {
    return false;
  }
  if (
    schema.required !== undefined &&
    (!Array.isArray(schema.required) ||
      !schema.required.every((item) => typeof item === "string"))
  ) {
    return false;
  }
  return true;
}

function supportsOpenAiJsonSchema(schema: unknown): boolean {
  return hasValidObjectSchemaShape(schema) && !Array.isArray(schema.oneOf);
}

type ObjectSchemaVariant = {
  type: "object";
  properties: Record<string, unknown>;
  required?: unknown[];
};

function isObjectSchemaVariant(
  variant: unknown,
): variant is ObjectSchemaVariant {
  return (
    isPlainObject(variant) &&
    variant.type === "object" &&
    isPlainObject(variant.properties)
  );
}

function getObjectVariants(schema: unknown): ObjectSchemaVariant[] | undefined {
  if (!isPlainObject(schema)) {
    return undefined;
  }
  const oneOf = schema.oneOf;
  if (
    !Array.isArray(oneOf) ||
    oneOf.length === 0 ||
    !oneOf.every(isObjectSchemaVariant)
  ) {
    return undefined;
  }
  return oneOf;
}

function extractStringLiterals(def: unknown): string[] {
  if (!def || typeof def !== "object") {
    return [];
  }
  const record = def as { enum?: unknown; const?: unknown };
  if (Array.isArray(record.enum)) {
    return record.enum.filter((v): v is string => typeof v === "string");
  }
  return typeof record.const === "string" ? [record.const] : [];
}

function mergeKindProperty(defs: unknown[]): unknown {
  const kindEnums = Array.from(new Set(defs.flatMap(extractStringLiterals)));
  if (kindEnums.length > 0) {
    return { type: "string", enum: kindEnums };
  }
  return defs.length === 1 ? defs[0] : { anyOf: defs };
}

function mergeVariantProperties(
  variants: ObjectSchemaVariant[],
): Record<string, unknown> {
  const propDefs = new Map<string, { seen: Set<string>; defs: unknown[] }>();
  for (const variant of variants) {
    for (const [key, def] of Object.entries(variant.properties)) {
      const entry = propDefs.get(key) ?? { seen: new Set(), defs: [] };
      const serialized = JSON.stringify(def);
      if (!entry.seen.has(serialized)) {
        entry.seen.add(serialized);
        entry.defs.push(def);
      }
      propDefs.set(key, entry);
    }
  }

  const properties: Record<string, unknown> = {};
  for (const [key, { defs }] of propDefs.entries()) {
    properties[key] =
      key === "kind"
        ? mergeKindProperty(defs)
        : defs.length === 1
          ? defs[0]
          : { anyOf: defs };
  }
  return properties;
}

function intersectRequiredFields(variants: ObjectSchemaVariant[]): string[] {
  const first = variants[0].required;
  if (!Array.isArray(first)) {
    return [];
  }
  const uniqueFirst = Array.from(
    new Set(first.filter((item): item is string => typeof item === "string")),
  );
  return uniqueFirst.filter((field) =>
    variants.every(
      (variant) =>
        Array.isArray(variant.required) && variant.required.includes(field),
    ),
  );
}

/**
 * Resolves a caller schema into an OpenAI Responses API `json_schema` object.
 * Flattens top-level `oneOf` object variants (e.g. `adventureTurnResponseSchema`)
 * into a single `type: "object"` schema with merged `properties` and
 * intersected `required` fields; returns `undefined` for unsupported shapes.
 */
function resolveOpenAiInteractionSchema(
  schema: unknown,
): Record<string, unknown> | undefined {
  if (supportsOpenAiJsonSchema(schema)) {
    return schema as Record<string, unknown>;
  }
  const variants = getObjectVariants(schema);
  if (!variants) {
    return undefined;
  }
  const properties = mergeVariantProperties(variants);
  const required = intersectRequiredFields(variants);
  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function ensureJsonInstruction(
  messages: Array<{ role: string; content: string | null }>,
): void {
  if (
    messages.some(
      (message) =>
        typeof message.content === "string" &&
        message.content.toLowerCase().includes("json"),
    )
  ) {
    return;
  }
  messages.unshift({
    role: "system",
    content: "Respond with valid JSON.",
  });
}

interface OpenAiEnv {
  OPENAI_API_KEY?: string;
}

/**
 * Translates an `LlmRequest` into an OpenAI-compatible `chat/completions`
 * call and normalizes the response into `LlmResponse`. Enforces the
 * provider-call timeout itself (FR-005) — the resolver never
 * calls `fetch`/a provider directly.
 */
function applyStructuredOutputFormat(
  body: Record<string, unknown>,
  messages: Array<{ role: string; content: string | null }>,
  request: LlmRequest,
): void {
  if (!wantsStructuredOutput(request)) return;

  const resolvedSchema = request.schema
    ? resolveOpenAiInteractionSchema(request.schema)
    : undefined;
  if (resolvedSchema) {
    // OpenAI's `strict: true` structured-output mode rejects any schema
    // that doesn't set `additionalProperties: false` on every object level
    // and list every property as `required` — callers of this pipeline
    // aren't expected to know or satisfy that OpenAI-specific constraint.
    // Non-strict json_schema mode is more lenient, and schema-validation.ts
    // already re-validates the parsed response against `request.schema`
    // afterward, so correctness doesn't depend on OpenAI's strict enforcement.
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: "response",
        schema: resolvedSchema,
        strict: false,
      },
    };
    return;
  }

  // Schema-less structured-generation: OpenAI's dedicated "give me
  // valid JSON, no schema" mode — mirrors Gemini's schema-less
  // response_mime_type: "application/json". Note: OpenAI requires the
  // word "json" to appear somewhere in the messages when using this
  // mode, or the API rejects the request — callers should ensure their
  // prompt mentions JSON when requesting structured-generation without
  // a schema.
  body.response_format = { type: "json_object" };
  ensureJsonInstruction(messages);
}

/**
 * Builds the `chat/completions` request body shared by `callOpenAi` and its
 * streaming counterpart `streamOpenAi` — every field below (except `stream`
 * itself) must apply identically to both, or the two calls would silently
 * diverge in generated content, not just in how it's delivered.
 */
function buildChatCompletionsBody(
  request: LlmRequest,
  model: LlmModelDefinition,
): Record<string, unknown> {
  const messages = translateMessagesToOpenAi(request.messages);

  const body: Record<string, unknown> = {
    model: model.modelId,
    messages,
  };

  // GPT-5.6-family models (confirmed live against gpt-5.6-luna) reject an
  // explicit `temperature` — they only support the fixed default — and use
  // `max_completion_tokens` rather than the legacy `max_tokens` parameter,
  // matching OpenAI's newer reasoning-tier model convention. Since every
  // OpenAI-provider registry entry today is in that family, `temperature`
  // is intentionally never forwarded; revisit if a non-reasoning
  // OpenAI-compatible model is ever added to the registry.
  const maxOutputTokens =
    request.maxOutputTokens ?? model.defaultParameters?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    body.max_completion_tokens = maxOutputTokens;
  }
  if (request.topP !== undefined) body.top_p = request.topP;
  // Reasoning-tier models (GPT-5.6-family) spend variable internal
  // "thinking" time before responding; most of our tasks are constrained
  // generation/classification following an already-detailed prompt, not
  // genuine multi-step reasoning, so the registry sets this per operation
  // (see OPERATION_DEFAULTS) rather than leaving it at the model's default
  // depth. Omitted entirely when unset, so a future non-reasoning
  // OpenAI-provider model that would reject this field is unaffected.
  if (request.reasoningEffort) {
    body.reasoning_effort = request.reasoningEffort;
  }

  const tools = translateToolsToOpenAi(request.tools);
  if (tools && tools.length > 0) {
    body.tools = tools;
    const toolChoice = translateToolConfigToOpenAi(request.toolConfig);
    if (toolChoice !== undefined) {
      body.tool_choice = toolChoice;
    }
  }

  applyStructuredOutputFormat(body, messages, request);

  return body;
}

// fallow-ignore-next-line complexity -- Adapter orchestration and structured event paths are covered by focused provider/turn tests.
export async function callOpenAi(
  request: LlmRequest,
  model: LlmModelDefinition,
  env: OpenAiEnv,
  fetcher: typeof fetch = fetch,
): Promise<LlmAdaptorResult> {
  if (!env.OPENAI_API_KEY) {
    return { ok: false, reason: "missing-openai-api-key" };
  }
  if (request.signal?.aborted) {
    return { ok: false, reason: "aborted" };
  }

  const body = buildChatCompletionsBody(request, model);

  const signalHandle = createAdaptorSignal(
    request.signal,
    request.timeoutMs ?? PROVIDER_TIMEOUT_MS,
  );

  let response: Response;
  try {
    response = await fetcher(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: signalHandle.signal,
    });
  } catch (err) {
    return { ok: false, reason: signalHandle.classifyError(err) };
  } finally {
    signalHandle.cleanup();
  }

  if (!response.ok) {
    return { ok: false, reason: `upstream-status-${response.status}` };
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    return { ok: false, reason: "invalid-upstream-json" };
  }

  const message = data?.choices?.[0]?.message;
  const text: string =
    typeof message?.content === "string" ? message.content : "";
  const functionCalls = extractOpenAiToolCalls(message?.tool_calls);
  const usage = data?.usage
    ? {
        promptTokens: data.usage.prompt_tokens ?? 0,
        completionTokens: data.usage.completion_tokens ?? 0,
      }
    : undefined;

  if (functionCalls.length > 0) {
    return {
      ok: true,
      response: {
        content: text,
        modelKey: model.key,
        usage,
        functionCalls,
      },
    };
  }

  if (wantsStructuredOutput(request)) {
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      return {
        ok: false,
        reason: "structured-output-invalid",
        structuredOutputValidationFailed: true,
      };
    }
    if (request.schema && !validateAgainstSchema(parsed, request.schema)) {
      return {
        ok: false,
        reason: "structured-output-schema-mismatch",
        structuredOutputValidationFailed: true,
      };
    }
    return {
      ok: true,
      response: {
        content: parsed,
        modelKey: model.key,
        usage,
        structuredOutputValid: true,
      },
    };
  }

  return { ok: true, response: { content: text, modelKey: model.key, usage } };
}

/**
 * Streaming counterpart to `callOpenAi` (#2423). Same request body via
 * `buildChatCompletionsBody`, plus `stream: true`, reading the
 * `chat/completions` SSE stream and re-emitting normalized
 * `GenerationEvent`s. No retry/fallback/structured-output-validation of its
 * own — see the `GenerationEvent` doc comment in `types.ts`. A caller that
 * requested structured output must accumulate `delta` text and parse/
 * validate the buffer itself once `complete` fires.
 */
// fallow-ignore-next-line complexity -- Adapter orchestration and structured event paths are covered by focused provider/turn tests.
export async function* streamOpenAi(
  request: LlmRequest,
  model: LlmModelDefinition,
  env: OpenAiEnv,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): AsyncGenerator<GenerationEvent> {
  if (!env.OPENAI_API_KEY) {
    yield { type: "error", error: "missing-openai-api-key" };
    return;
  }

  const body = {
    ...buildChatCompletionsBody(request, model),
    stream: true,
    // Only OpenAI's streaming mode supports requesting token usage on the
    // final chunk — worth taking since usage is otherwise unavailable here.
    stream_options: { include_usage: true },
  };

  let response: Response;
  try {
    response = await fetcher(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    const isAbort =
      (err as { name?: string } | undefined)?.name === "AbortError";
    yield { type: "error", error: isAbort ? "aborted" : "transport-error" };
    return;
  }

  if (!response.ok || !response.body) {
    yield { type: "error", error: `upstream-status-${response.status}` };
    return;
  }

  yield { type: "started" };

  const reader = response.body.getReader();
  let fullText = "";
  let usage: LlmUsage | undefined;
  const toolCallAccumulator: OpenAiToolCallAccumulator = new Map();

  try {
    for await (const dataStr of readSseData(reader)) {
      if (dataStr === "[DONE]") continue;

      let chunk: any;
      try {
        chunk = JSON.parse(dataStr);
      } catch {
        continue;
      }

      const delta = chunk?.choices?.[0]?.delta;
      const deltaText: string =
        typeof delta?.content === "string" ? delta.content : "";
      if (deltaText) {
        fullText += deltaText;
        yield { type: "delta", text: deltaText };
      }
      if (Array.isArray(delta?.tool_calls)) {
        accumulateOpenAiToolCallDeltas(toolCallAccumulator, delta.tool_calls);
      }
      if (chunk?.usage) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens ?? 0,
          completionTokens: chunk.usage.completion_tokens ?? 0,
        };
      }
    }
  } catch (err) {
    const isAbort =
      (err as { name?: string } | undefined)?.name === "AbortError";
    yield { type: "error", error: isAbort ? "aborted" : "stream-read-error" };
    return;
  }

  const functionCalls = finalizeOpenAiToolCalls(toolCallAccumulator);
  if (functionCalls.length > 0) {
    yield { type: "complete", text: fullText, usage, functionCalls };
    return;
  }

  const validation = validateStructuredStreamText(request, fullText);
  if (!validation.ok) {
    yield { type: "error", error: validation.reason };
    return;
  }

  yield { type: "complete", text: fullText, usage };
}

export interface OpenAiInteractionResult {
  ok: boolean;
  status: number;
  data: unknown;
  parseError?: boolean;
  transportError?: boolean;
}

/**
 * Forward an Interactions-API-shaped request body (the proxy's provider-neutral
 * wire contract: `input`, `previous_interaction_id`, `store`) to OpenAI's
 * Responses API, translating it into that API's own turn-continuation shape
 * (`input`, `previous_response_id`). Lets `handleInteraction` in index.ts treat
 * every provider identically — same request/response shape as
 * `forwardInteractionToGemini` — so chat/revision/generator sessions that
 * already thread a `previousInteractionId` through get server-side turn state
 * on OpenAI models for free, just by naming an OpenAI registry key as `model`.
 */
/** Shared buffered/streaming payload mapping: both paths must have identical continuation semantics. */
// fallow-ignore-next-line complexity -- Adapter orchestration and structured event paths are covered by focused provider/turn tests.
export function buildOpenAiInteractionPayload(
  body: Record<string, any>,
  modelId: string,
): Record<string, unknown> {
  const instructions: string | undefined =
    typeof body.system_instruction === "string"
      ? body.system_instruction
      : typeof body.systemInstruction === "string"
        ? body.systemInstruction
        : body.system_instruction?.parts?.[0]?.text;

  const payload: Record<string, unknown> = {
    model: modelId,
    input: body.input,
    store: body.store ?? true,
    // This path (chat/revision/generator sessions via the Interactions API)
    // has no per-operation registry hook like the resolver-driven pipeline
    // in callOpenAi does — it's routed by which model was requested, not by
    // an LlmOperation. Hardcoding "low" here matches that pipeline's
    // freeform-generation/structured-generation level as a reasonable
    // single default; revisit independently if this path proves too slow
    // or too shallow once it's actually measured.
    reasoning: {
      effort:
        body.reasoning_effort === "medium" ||
        body.reasoning_effort === "high" ||
        body.reasoning_effort === "xhigh" ||
        body.reasoning_effort === "low"
          ? body.reasoning_effort
          : "low",
    },
  };
  if (body.previous_interaction_id) {
    payload.previous_response_id = body.previous_interaction_id;
  }
  if (instructions) {
    payload.instructions = instructions;
  }

  const genConfig = body.generation_config || body.generationConfig;
  if (genConfig) {
    // The Responses API's structured output config moved from
    // chat/completions' `response_format` to `text.format`. Prefer
    // `json_schema` (non-strict so optional properties remain valid) when a
    // supported schema is provided, and fall back to schema-less `json_object`.
    const mimeType = genConfig.responseMimeType ?? genConfig.response_mime_type;
    if (mimeType === "application/json") {
      const rawSchema = genConfig.responseSchema ?? genConfig.response_schema;
      const resolvedSchema = resolveOpenAiInteractionSchema(rawSchema);
      if (resolvedSchema) {
        payload.text = {
          format: {
            type: "json_schema",
            name: "response",
            schema: resolvedSchema,
            strict: false,
          },
        };
      } else {
        payload.text = { format: { type: "json_object" } };
        // The Responses API checks the submitted turn input itself for "json";
        // mentioning it only in `instructions` still produces a 400. Keep the
        // marker in both places: input satisfies that API constraint, while
        // instructions keeps the rule explicit across continued turns.
        if (typeof payload.input === "string") {
          payload.input = `Respond with valid JSON.\n\n${payload.input}`;
        }
        payload.instructions = payload.instructions
          ? `${payload.instructions}\n\nRespond with valid JSON.`
          : "Respond with valid JSON.";
      }
    }
    const maxOutputTokens =
      genConfig.maxOutputTokens ?? genConfig.max_output_tokens;
    if (maxOutputTokens !== undefined) {
      payload.max_output_tokens = maxOutputTokens;
    }
    const topP = genConfig.topP ?? genConfig.top_p;
    if (topP !== undefined) payload.top_p = topP;
    // `temperature` intentionally omitted: GPT-5.6-family models reject an
    // explicit value (see callOpenAi above) and every OpenAI registry entry
    // today is in that family.
  }

  return payload;
}

export async function forwardInteractionToOpenAi(
  body: Record<string, any>,
  modelId: string,
  env: OpenAiEnv,
  fetcher: typeof fetch = fetch,
): Promise<OpenAiInteractionResult> {
  if (!env.OPENAI_API_KEY) {
    return {
      ok: false,
      status: 500,
      data: { error: { message: "missing-openai-api-key" } },
    };
  }

  const payload = buildOpenAiInteractionPayload(body, modelId);

  let upstream: Response;
  try {
    upstream = await fetcher(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("[Oracle Proxy] OpenAI Responses fetch error:", err);
    return { ok: false, status: 502, data: null, transportError: true };
  }

  const text = await upstream.text();
  try {
    const data = text ? JSON.parse(text) : {};
    return { ok: upstream.ok, status: upstream.status, data };
  } catch {
    return { ok: false, status: 502, data: null, parseError: true };
  }
}

/**
 * Extract assistant text from a Responses API payload: `output` is a list of
 * items, of which `message`-typed ones carry `content` blocks of type
 * `output_text`.
 */
export function extractOpenAiResponseText(data: any): string {
  const output: any[] = Array.isArray(data?.output) ? data.output : [];
  return output
    .filter((item) => item?.type === "message")
    .flatMap((item) => (Array.isArray(item?.content) ? item.content : []))
    .filter((c: any) => c?.type === "output_text")
    .map((c: any) => (typeof c?.text === "string" ? c.text : ""))
    .filter(Boolean)
    .join("");
}
