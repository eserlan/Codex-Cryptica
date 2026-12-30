/**
 * Pure, non-mutating OpenAI `chat/completions` translation helpers for
 * Gemini-shaped `tools`, `toolConfig`, multi-turn `functionCall`/`functionResponse`
 * message `parts`, and buffered/streaming `tool_calls` extraction (#6442).
 */

import type { LlmFunctionCall, LlmMessage } from "../types";

export interface OpenAiTool {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export interface OpenAiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAiChatMessage {
  role: string;
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
}

export interface AccumulatedOpenAiToolCall {
  index: number;
  id: string;
  type: string;
  function: {
    name: string;
    arguments: string;
  };
}

export type OpenAiToolCallAccumulator = Map<number, AccumulatedOpenAiToolCall>;

const JSON_SCHEMA_TYPE_MAP: Record<string, string> = {
  OBJECT: "object",
  STRING: "string",
  INTEGER: "integer",
  NUMBER: "number",
  BOOLEAN: "boolean",
  ARRAY: "array",
  NULL: "null",
};

const UNION_SCHEMA_KEYS = ["anyOf", "oneOf", "allOf"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeSchemaType(value: unknown): unknown {
  if (typeof value === "string") {
    return JSON_SCHEMA_TYPE_MAP[value.toUpperCase()] ?? value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      typeof item === "string"
        ? (JSON_SCHEMA_TYPE_MAP[item.toUpperCase()] ?? item)
        : item,
    );
  }
  return value;
}

/**
 * Recursively lowercases Gemini-style uppercase JSON Schema `type` values
 * (`OBJECT` -> `object`, etc.) across structural schema keywords without
 * mutating the input or altering property names, `enum`, or `const` values.
 */
export function normalizeToolParametersSchema(
  node: Record<string, unknown>,
): Record<string, unknown> {
  if (!isPlainObject(node)) {
    return node as Record<string, unknown>;
  }

  const out: Record<string, unknown> = { ...node };

  if (node.type !== undefined) {
    out.type = normalizeSchemaType(node.type);
  }

  if (isPlainObject(node.properties)) {
    const properties: Record<string, unknown> = {};
    for (const [key, propSchema] of Object.entries(node.properties)) {
      properties[key] = isPlainObject(propSchema)
        ? normalizeToolParametersSchema(propSchema)
        : propSchema;
    }
    out.properties = properties;
  }

  if (isPlainObject(node.items)) {
    out.items = normalizeToolParametersSchema(node.items);
  } else if (Array.isArray(node.items)) {
    out.items = node.items.map((item) =>
      isPlainObject(item) ? normalizeToolParametersSchema(item) : item,
    );
  }

  for (const unionKey of UNION_SCHEMA_KEYS) {
    const branches = node[unionKey];
    if (Array.isArray(branches)) {
      out[unionKey] = branches.map((branch) =>
        isPlainObject(branch) ? normalizeToolParametersSchema(branch) : branch,
      );
    }
  }

  if (isPlainObject(node.additionalProperties)) {
    out.additionalProperties = normalizeToolParametersSchema(
      node.additionalProperties,
    );
  }

  return out;
}

function translateGeminiDeclaration(decl: unknown): OpenAiTool | undefined {
  if (
    !isPlainObject(decl) ||
    typeof decl.name !== "string" ||
    decl.name.trim().length === 0
  ) {
    return undefined;
  }

  const rawParams = isPlainObject(decl.parameters)
    ? decl.parameters
    : isPlainObject(decl.parametersJsonSchema)
      ? decl.parametersJsonSchema
      : { type: "object", properties: {} };

  return {
    type: "function",
    function: {
      name: decl.name,
      ...(typeof decl.description === "string"
        ? { description: decl.description }
        : {}),
      parameters: normalizeToolParametersSchema(rawParams),
    },
  };
}

function translateOpenAiPassThroughTool(
  entry: unknown,
): OpenAiTool | undefined {
  if (
    !isPlainObject(entry) ||
    entry.type !== "function" ||
    !isPlainObject(entry.function)
  ) {
    return undefined;
  }
  const fn = entry.function;
  if (typeof fn.name !== "string" || fn.name.trim().length === 0) {
    return undefined;
  }
  return {
    type: "function",
    function: {
      ...fn,
      name: fn.name,
      ...(isPlainObject(fn.parameters)
        ? { parameters: normalizeToolParametersSchema(fn.parameters) }
        : {}),
    },
  };
}

function translateToolEntry(entry: unknown): OpenAiTool[] {
  if (!isPlainObject(entry)) return [];

  if (Array.isArray(entry.functionDeclarations)) {
    return entry.functionDeclarations
      .map(translateGeminiDeclaration)
      .filter((tool): tool is OpenAiTool => tool !== undefined);
  }

  const passThrough = translateOpenAiPassThroughTool(entry);
  return passThrough ? [passThrough] : [];
}

/**
 * Translates Gemini `functionDeclarations` (and OpenAI pass-through `function`
 * entries) into OpenAI `chat/completions` `tools` without setting `strict: true`
 * or mutating inputs. Returns `undefined` when no valid tools are present.
 */
export function translateToolsToOpenAi(
  tools: unknown,
): OpenAiTool[] | undefined {
  if (!Array.isArray(tools) || tools.length === 0) {
    return undefined;
  }

  const translated = tools.flatMap(translateToolEntry);
  return translated.length > 0 ? translated : undefined;
}

/**
 * Translates Gemini `toolConfig` / `tool_config` into OpenAI `tool_choice`.
 * Callers must only attach the result when `tools` is non-empty.
 */
export function translateToolConfigToOpenAi(toolConfig: unknown): unknown {
  if (!isPlainObject(toolConfig)) return undefined;

  const fc =
    toolConfig.functionCallingConfig ?? toolConfig.function_calling_config;
  if (!isPlainObject(fc)) return undefined;

  const mode = typeof fc.mode === "string" ? fc.mode.toUpperCase() : undefined;
  const rawAllowed = fc.allowedFunctionNames ?? fc.allowed_function_names;
  const allowed = Array.isArray(rawAllowed)
    ? rawAllowed.filter(
        (name): name is string => typeof name === "string" && name.length > 0,
      )
    : [];

  switch (mode) {
    case "AUTO":
    case "VALIDATED":
      return "auto";
    case "NONE":
      return "none";
    case "ANY":
      return allowed.length === 1
        ? { type: "function", function: { name: allowed[0] } }
        : "required";
    default:
      return undefined;
  }
}

interface FunctionCallPart {
  functionCall: {
    name: string;
    id?: unknown;
    args?: unknown;
  };
}

interface FunctionResponsePart {
  functionResponse: {
    name: string;
    id?: unknown;
    response?: unknown;
  };
}

function isFunctionCallPart(part: unknown): part is FunctionCallPart {
  return (
    isPlainObject(part) &&
    isPlainObject(part.functionCall) &&
    typeof part.functionCall.name === "string" &&
    part.functionCall.name.length > 0
  );
}

function isFunctionResponsePart(part: unknown): part is FunctionResponsePart {
  return (
    isPlainObject(part) &&
    isPlainObject(part.functionResponse) &&
    typeof part.functionResponse.name === "string" &&
    part.functionResponse.name.length > 0
  );
}

function joinPartText(parts: unknown[]): string {
  return parts
    .filter(
      (part): part is { text: string } =>
        isPlainObject(part) && typeof part.text === "string",
    )
    .map((part) => part.text)
    .join("");
}

function resolveToolCallId(
  resp: FunctionResponsePart["functionResponse"],
  pendingIdsByName: Map<string, string[]>,
  nextOrphanId: () => string,
): string {
  const queue = pendingIdsByName.get(resp.name);
  if (typeof resp.id === "string" && resp.id.trim().length > 0) {
    if (queue) {
      const idx = queue.indexOf(resp.id);
      if (idx !== -1) queue.splice(idx, 1);
    }
    return resp.id;
  }
  if (queue && queue.length > 0) {
    return queue.shift()!;
  }
  return nextOrphanId();
}

function translateAssistantFunctionCalls(
  message: LlmMessage,
  functionCallParts: FunctionCallPart[],
  partText: string,
  turnIdx: number,
  pendingIdsByName: Map<string, string[]>,
): OpenAiChatMessage {
  const fallbackText =
    typeof message.content === "string" ? message.content : "";
  const text = partText.length > 0 ? partText : fallbackText;
  const toolCalls: OpenAiToolCall[] = functionCallParts.map((part, callIdx) => {
    const call = part.functionCall;
    const id =
      typeof call.id === "string" && call.id.trim().length > 0
        ? call.id
        : `tc_${turnIdx}_${callIdx}`;
    const queue = pendingIdsByName.get(call.name) ?? [];
    queue.push(id);
    pendingIdsByName.set(call.name, queue);
    return {
      id,
      type: "function",
      function: {
        name: call.name,
        arguments: JSON.stringify(call.args ?? {}),
      },
    };
  });
  return {
    role: "assistant",
    content: text.length > 0 ? text : null,
    tool_calls: toolCalls,
  };
}

function translateFunctionResponses(
  functionResponseParts: FunctionResponsePart[],
  partText: string,
  pendingIdsByName: Map<string, string[]>,
  nextOrphanId: () => string,
): OpenAiChatMessage[] {
  const messages: OpenAiChatMessage[] = functionResponseParts.map((part) => {
    const resp = part.functionResponse;
    const toolCallId = resolveToolCallId(resp, pendingIdsByName, nextOrphanId);
    return {
      role: "tool",
      tool_call_id: toolCallId,
      content: JSON.stringify(resp.response ?? {}),
    };
  });
  if (partText.length > 0) {
    messages.push({ role: "user", content: partText });
  }
  return messages;
}

/**
 * Translates `LlmMessage[]` (including multi-turn `functionCall` and
 * `functionResponse` `parts`) to OpenAI `chat/completions` messages using
 * deterministic `<= 40`-char `tool_call_id`s without mutating inputs.
 */
export function translateMessagesToOpenAi(
  messages: LlmMessage[],
): OpenAiChatMessage[] {
  const translated: OpenAiChatMessage[] = [];
  const pendingIdsByName = new Map<string, string[]>();
  let assistantTurnIndex = 0;
  let orphanIndex = 0;
  const nextOrphanId = () => `tc_orphan_${orphanIndex++}`;

  for (const m of messages) {
    const parts = Array.isArray(m.parts) ? m.parts : [];
    const functionCallParts = parts.filter(isFunctionCallPart);
    const functionResponseParts = parts.filter(isFunctionResponsePart);

    if (functionCallParts.length === 0 && functionResponseParts.length === 0) {
      translated.push({ role: m.role, content: m.content });
      continue;
    }

    const partText = joinPartText(parts);
    const isAssistantRole =
      m.role === "assistant" || (m.role as string) === "model";

    if (isAssistantRole && functionCallParts.length > 0) {
      translated.push(
        translateAssistantFunctionCalls(
          m,
          functionCallParts,
          partText,
          assistantTurnIndex++,
          pendingIdsByName,
        ),
      );
      continue;
    }

    if (functionResponseParts.length > 0) {
      translated.push(
        ...translateFunctionResponses(
          functionResponseParts,
          partText,
          pendingIdsByName,
          nextOrphanId,
        ),
      );
      continue;
    }

    translated.push({ role: m.role, content: m.content });
  }

  return translated;
}

/**
 * Parses OpenAI `function.arguments` (JSON string or plain object), falling back
 * to `{}` on empty, malformed, or non-object JSON without throwing.
 */
export function parseToolArguments(raw: unknown): Record<string, unknown> {
  if (isPlainObject(raw)) {
    return raw;
  }
  if (typeof raw !== "string") {
    return {};
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {};
  }
  try {
    const parsed = JSON.parse(trimmed);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Normalizes OpenAI `message.tool_calls` entries into provider-neutral
 * `LlmFunctionCall[]`.
 */
export function extractOpenAiToolCalls(
  rawToolCalls: unknown,
): LlmFunctionCall[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }

  const calls: LlmFunctionCall[] = [];
  for (const entry of rawToolCalls) {
    if (!isPlainObject(entry)) continue;
    if (entry.type && entry.type !== "function") continue;
    if (!isPlainObject(entry.function)) continue;
    if (
      typeof entry.function.name !== "string" ||
      entry.function.name.length === 0
    ) {
      continue;
    }
    calls.push({
      name: entry.function.name,
      args: parseToolArguments(entry.function.arguments),
    });
  }
  return calls;
}

function mergeToolCallDelta(
  accumulator: OpenAiToolCallAccumulator,
  raw: Record<string, unknown>,
): void {
  const index = typeof raw.index === "number" ? raw.index : 0;
  const existing = accumulator.get(index) ?? {
    index,
    id: "",
    type: "function",
    function: { name: "", arguments: "" },
  };

  if (typeof raw.id === "string") {
    existing.id += raw.id;
  }
  if (typeof raw.type === "string" && raw.type.length > 0) {
    existing.type = raw.type;
  }
  if (isPlainObject(raw.function)) {
    if (typeof raw.function.name === "string") {
      existing.function.name += raw.function.name;
    }
    if (typeof raw.function.arguments === "string") {
      existing.function.arguments += raw.function.arguments;
    }
  }

  accumulator.set(index, existing);
}

/**
 * Accumulates streaming `delta.tool_calls` fragments keyed by `index`.
 */
export function accumulateOpenAiToolCallDeltas(
  accumulator: OpenAiToolCallAccumulator,
  deltaToolCalls: unknown,
): void {
  if (!Array.isArray(deltaToolCalls)) return;

  for (const raw of deltaToolCalls) {
    if (isPlainObject(raw)) {
      mergeToolCallDelta(accumulator, raw);
    }
  }
}

/**
 * Finalizes accumulated streaming tool-call fragments in ascending `index`
 * order into `LlmFunctionCall[]`.
 */
export function finalizeOpenAiToolCalls(
  accumulator: OpenAiToolCallAccumulator,
): LlmFunctionCall[] {
  if (accumulator.size === 0) return [];
  const ordered = Array.from(accumulator.values()).sort(
    (a, b) => a.index - b.index,
  );
  return extractOpenAiToolCalls(ordered);
}
