/**
 * Pure, non-mutating OpenAI `/v1/responses` (`store: false`) translation and
 * response/SSE helpers for tool-bearing `LlmRequest`s (#6442).
 */

import type {
  LlmFunctionCall,
  LlmMessage,
  LlmModelDefinition,
  LlmRequest,
  LlmUsage,
} from "../types";
import { wantsStructuredOutput } from "../schema-validation";
import {
  parseToolArguments,
  translateMessagesToOpenAi,
  translateToolConfigToOpenAi,
  type OpenAiTool,
} from "./openai-tools";

export interface OpenAiResponsesTool {
  type: "function";
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
  strict: false;
}

export type OpenAiResponsesInputItem =
  | { role: string; content: string }
  | {
      type: "function_call";
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: "function_call_output";
      call_id: string;
      output: string;
    };

export interface OpenAiResponsesStreamState {
  doneItemCalls: LlmFunctionCall[];
  completedCalls?: LlmFunctionCall[];
  usage?: LlmUsage;
}

type ObjectSchemaVariant = {
  type: "object";
  properties: Record<string, unknown>;
  required?: unknown[];
};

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
export function resolveOpenAiInteractionSchema(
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

/**
 * Maps `OpenAiTool[]` (from `translateToolsToOpenAi`) into `/v1/responses`
 * top-level `tools` with `strict: false`.
 */
export function mapToolsToOpenAiResponses(
  tools: OpenAiTool[],
): OpenAiResponsesTool[] {
  return tools.map((tool) => ({
    type: "function",
    name: tool.function.name,
    ...(tool.function.description
      ? { description: tool.function.description }
      : {}),
    parameters: tool.function.parameters ?? { type: "object", properties: {} },
    strict: false,
  }));
}

/**
 * Maps Gemini `toolConfig` into `/v1/responses` `tool_choice`.
 */
export function mapToolChoiceToOpenAiResponses(toolConfig: unknown): unknown {
  const chatChoice = translateToolConfigToOpenAi(toolConfig);
  if (typeof chatChoice === "string") {
    return chatChoice;
  }
  if (
    isPlainObject(chatChoice) &&
    chatChoice.type === "function" &&
    isPlainObject(chatChoice.function) &&
    typeof chatChoice.function.name === "string"
  ) {
    return { type: "function", name: chatChoice.function.name };
  }
  return undefined;
}

function appendToolCallItems(
  toolCalls: NonNullable<
    ReturnType<typeof translateMessagesToOpenAi>[number]["tool_calls"]
  >,
  input: OpenAiResponsesInputItem[],
): void {
  for (const tc of toolCalls) {
    input.push({
      type: "function_call",
      call_id: tc.id,
      name: tc.function.name,
      arguments: tc.function.arguments,
    });
  }
}

function appendNonSystemResponsesMessage(
  msg: ReturnType<typeof translateMessagesToOpenAi>[number],
  input: OpenAiResponsesInputItem[],
): void {
  if (msg.role === "tool" && msg.tool_call_id) {
    input.push({
      type: "function_call_output",
      call_id: msg.tool_call_id,
      output: msg.content ?? "{}",
    });
    return;
  }

  const role = msg.role === "model" ? "assistant" : msg.role;
  const toolCalls = msg.tool_calls ?? [];
  if (
    typeof msg.content === "string" &&
    (msg.content.length > 0 || toolCalls.length === 0)
  ) {
    input.push({ role, content: msg.content });
  }
  appendToolCallItems(toolCalls, input);
}

/**
 * Translates `LlmMessage[]` (including multi-turn `functionCall` and
 * `functionResponse` `parts`) into `/v1/responses` `instructions` + `input`
 * without mutating inputs.
 */
export function translateMessagesToOpenAiResponses(messages: LlmMessage[]): {
  instructions?: string;
  input: OpenAiResponsesInputItem[];
} {
  const systemParts: string[] = [];
  const input: OpenAiResponsesInputItem[] = [];

  for (const msg of translateMessagesToOpenAi(messages)) {
    if (msg.role === "system") {
      if (typeof msg.content === "string" && msg.content.length > 0) {
        systemParts.push(msg.content);
      }
      continue;
    }
    appendNonSystemResponsesMessage(msg, input);
  }

  const instructions = systemParts.join("\n\n");
  return {
    ...(instructions.length > 0 ? { instructions } : {}),
    input,
  };
}

function ensureResponsesJsonConstraint(
  body: Record<string, unknown>,
  input: OpenAiResponsesInputItem[],
  instructions: string | undefined,
): void {
  const hasJsonInInstructions =
    typeof instructions === "string" &&
    instructions.toLowerCase().includes("json");
  if (!hasJsonInInstructions) {
    body.instructions = instructions
      ? `${instructions}\n\nRespond with valid JSON.`
      : "Respond with valid JSON.";
  }

  // OpenAI /v1/responses rejects `json_object` with 400 unless "json" appears
  // in at least one input message (instructions alone is insufficient).
  const hasJsonInInput = input.some(
    (item) =>
      "role" in item &&
      typeof item.content === "string" &&
      item.content.toLowerCase().includes("json"),
  );
  if (!hasJsonInInput) {
    input.unshift({
      role: "user",
      content: "Respond with valid JSON.",
    });
  }
}

/**
 * Builds a `/v1/responses` (`store: false`) request body for tool-bearing
 * `callOpenAi` and `streamOpenAi` calls so `reasoning.effort` works alongside
 * function tools across all rounds.
 */
export function buildOpenAiResponsesToolBody(
  request: LlmRequest,
  model: LlmModelDefinition,
  openAiTools: OpenAiTool[],
): Record<string, unknown> {
  const { instructions, input } = translateMessagesToOpenAiResponses(
    request.messages,
  );

  const body: Record<string, unknown> = {
    model: model.modelId,
    input,
    store: false,
    tools: mapToolsToOpenAiResponses(openAiTools),
  };

  if (instructions) {
    body.instructions = instructions;
  }

  const maxOutputTokens =
    request.maxOutputTokens ?? model.defaultParameters?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    body.max_output_tokens = maxOutputTokens;
  }
  if (request.topP !== undefined) {
    body.top_p = request.topP;
  }
  if (request.reasoningEffort) {
    body.reasoning = { effort: request.reasoningEffort };
  }

  const toolChoice = mapToolChoiceToOpenAiResponses(request.toolConfig);
  if (toolChoice !== undefined) {
    body.tool_choice = toolChoice;
  }

  if (wantsStructuredOutput(request)) {
    const resolvedSchema = request.schema
      ? resolveOpenAiInteractionSchema(request.schema)
      : undefined;
    if (resolvedSchema) {
      body.text = {
        format: {
          type: "json_schema",
          name: "response",
          schema: resolvedSchema,
          strict: false,
        },
      };
    } else {
      body.text = { format: { type: "json_object" } };
      ensureResponsesJsonConstraint(body, input, instructions);
    }
  }

  return body;
}

/**
 * Extracts `type === "function_call"` items from a `/v1/responses` payload
 * into provider-neutral `LlmFunctionCall[]`.
 */
export function extractOpenAiResponsesToolCalls(
  data: unknown,
): LlmFunctionCall[] {
  const output =
    isPlainObject(data) && Array.isArray(data.output) ? data.output : [];
  const calls: LlmFunctionCall[] = [];
  for (const item of output) {
    if (!isPlainObject(item) || item.type !== "function_call") continue;
    if (typeof item.name !== "string" || item.name.length === 0) continue;
    calls.push({
      name: item.name,
      args: parseToolArguments(item.arguments),
    });
  }
  return calls;
}

/**
 * Normalizes `/v1/responses` `usage.input_tokens` / `usage.output_tokens`
 * into `LlmUsage`.
 */
export function extractOpenAiResponsesUsage(
  data: unknown,
): LlmUsage | undefined {
  if (!isPlainObject(data) || !isPlainObject(data.usage)) {
    return undefined;
  }
  return {
    promptTokens:
      typeof data.usage.input_tokens === "number" ? data.usage.input_tokens : 0,
    completionTokens:
      typeof data.usage.output_tokens === "number"
        ? data.usage.output_tokens
        : 0,
  };
}

/**
 * Applies a parsed `/v1/responses` SSE event onto streaming state and returns
 * any `response.output_text.delta` text chunk.
 */
export function processOpenAiResponsesSseChunk(
  chunk: unknown,
  state: OpenAiResponsesStreamState,
): string | undefined {
  if (!isPlainObject(chunk) || typeof chunk.type !== "string") {
    return undefined;
  }
  if (chunk.type === "response.output_text.delta") {
    return typeof chunk.delta === "string" && chunk.delta.length > 0
      ? chunk.delta
      : undefined;
  }
  if (chunk.type === "response.output_item.done") {
    if (isPlainObject(chunk.item) && chunk.item.type === "function_call") {
      state.doneItemCalls.push(
        ...extractOpenAiResponsesToolCalls({ output: [chunk.item] }),
      );
    }
    return undefined;
  }
  if (chunk.type === "response.completed") {
    const completedUsage = extractOpenAiResponsesUsage(chunk.response);
    if (completedUsage) {
      state.usage = completedUsage;
    }
    const completedCalls = extractOpenAiResponsesToolCalls(chunk.response);
    if (completedCalls.length > 0) {
      state.completedCalls = completedCalls;
    }
  }
  return undefined;
}

/**
 * Returns the deduplicated final tool-call list for a `/v1/responses` stream,
 * preferring `response.completed` output items over `response.output_item.done`.
 */
export function finalizeOpenAiResponsesStreamCalls(
  state: OpenAiResponsesStreamState,
): LlmFunctionCall[] {
  return state.completedCalls && state.completedCalls.length > 0
    ? state.completedCalls
    : state.doneItemCalls;
}
