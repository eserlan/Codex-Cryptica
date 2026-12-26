// fallow-ignore-file code-duplication -- Legacy provider/worker forwarding boilerplate is intentionally retained while the conversation migration is validated; extract shared paths separately.
/**
 * Gemini provider adaptor.
 *
 * Two entry points live here:
 *
 * - `forwardToGemini` / `forwardInteractionToGemini`: the pre-existing
 *   request/response translation logic, mechanically lifted out of
 *   `index.ts` (research.md R3). Behavior is unchanged — these exist so the
 *   Worker's two legacy branches (raw `contents` passthrough, and the
 *   Interactions API) can keep working exactly as before (FR-007) while
 *   sharing this file with the new pipeline below.
 * - `callGemini`: the new provider-neutral adaptor used by `resolver.ts`
 *   for the operation-typed request pipeline (FR-005). Translates the
 *   common `LlmRequest` into a Gemini `generateContent` call and normalizes
 *   the response into `LlmResponse`, enforcing the provider call timeout.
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
import { getModel } from "../registry";
import { createAdaptorSignal } from "./abort-signal";

/**
 * Longest a buffered (non-streaming) provider call may take. A long structured
 * generation, such as a full one-shot adventure, can legitimately run past a
 * minute; streaming calls are not bound by this.
 */
const PROVIDER_TIMEOUT_MS = 120_000;

interface GeminiEnv {
  GEMINI_API_KEY?: string;
}

/**
 * Map camelCase/snake_case generation config fields to the snake_case shape
 * the Google REST API expects. Mirrors the mapping previously inlined in
 * `index.ts`'s root POST handler.
 */
const GENERATION_CONFIG_FIELD_MAP: Record<string, string> = {
  stopSequences: "stop_sequences",
  stop_sequences: "stop_sequences",
  maxOutputTokens: "max_output_tokens",
  max_output_tokens: "max_output_tokens",
  responseMimeType: "response_mime_type",
  response_mime_type: "response_mime_type",
  responseModalities: "response_modalities",
  response_modalities: "response_modalities",
  candidateCount: "candidate_count",
  candidate_count: "candidate_count",
  temperature: "temperature",
  topP: "top_p",
  top_p: "top_p",
  topK: "top_k",
  top_k: "top_k",
};

// fallow-ignore-next-line complexity -- Adapter orchestration and structured event paths are covered by focused provider/turn tests.
function mapGenerationConfig(rawConfig: Record<string, unknown>) {
  const generation_config: Record<string, unknown> = {};
  for (const [inputKey, snakeKey] of Object.entries(
    GENERATION_CONFIG_FIELD_MAP,
  )) {
    if (rawConfig[inputKey] !== undefined) {
      generation_config[snakeKey] = rawConfig[inputKey];
    }
  }

  // speechConfig → speech_config: only written when a concrete voice name is
  // present — an empty speech_config object causes a 400 from Google.
  const rawSpeechConfig =
    (rawConfig as any).speechConfig ?? (rawConfig as any).speech_config;
  if (rawSpeechConfig) {
    const rawVoiceConfig =
      rawSpeechConfig.voiceConfig ?? rawSpeechConfig.voice_config;
    if (rawVoiceConfig) {
      const rawPrebuilt =
        rawVoiceConfig.prebuiltVoiceConfig ??
        rawVoiceConfig.prebuilt_voice_config;
      const voiceName = rawPrebuilt?.voiceName ?? rawPrebuilt?.voice_name;
      if (voiceName) {
        generation_config.speech_config = {
          voice_config: {
            prebuilt_voice_config: { voice_name: voiceName },
          },
        };
      }
    }
  }

  return generation_config;
}

export interface GeminiForwardResult {
  status: number;
  data: unknown;
  parseError?: boolean;
}

/**
 * Forward a raw `generateContent`-shaped request body to Gemini, exactly as
 * `index.ts` did inline before extraction. No behavior change (FR-007).
 */
export async function forwardToGemini(
  body: Record<string, any>,
  env: GeminiEnv,
  fetcher: typeof fetch = fetch,
): Promise<GeminiForwardResult> {
  const targetModel = body.model || "gemini-3.5-flash-lite";

  const rawConfig = {
    ...(body.generation_config || body.generationConfig || {}),
  } as Record<string, unknown>;
  const generation_config = mapGenerationConfig(rawConfig);

  const safety_settings = body.safety_settings || body.safetySettings;
  let system_instruction = body.system_instruction || body.systemInstruction;

  const systemKeys = [
    "systemInstruction",
    "system_instruction",
    "system-instruction",
  ];
  for (const key of systemKeys) {
    if ((rawConfig as any)[key]) {
      system_instruction = system_instruction || (rawConfig as any)[key];
    }
  }

  const formattedSystemInstruction =
    typeof system_instruction === "string"
      ? { parts: [{ text: system_instruction }] }
      : system_instruction;

  const outgoingPayload: Record<string, unknown> = {
    contents: body.contents,
    generation_config,
    system_instruction: formattedSystemInstruction,
    safety_settings,
  };
  if (body.tools !== undefined) {
    outgoingPayload.tools = body.tools;
  }
  if (body.tool_config !== undefined || body.toolConfig !== undefined) {
    outgoingPayload.tool_config = body.tool_config ?? body.toolConfig;
  }

  console.log(`[Oracle Proxy] Forwarding to Google model: ${targetModel}`);

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${env.GEMINI_API_KEY}`;

  const geminiResponse = await fetcher(geminiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(outgoingPayload),
  });

  const responseText = await geminiResponse.text();
  try {
    const data = responseText ? JSON.parse(responseText) : {};
    return { status: geminiResponse.status, data };
  } catch {
    return { status: geminiResponse.status, data: null, parseError: true };
  }
}

export interface GeminiInteractionResult {
  ok: boolean;
  status: number;
  data: unknown;
  parseError?: boolean;
  transportError?: boolean;
}

/**
 * Forward a raw Interactions-API-shaped request body to Gemini, exactly as
 * `index.ts`'s `handleInteraction` did inline before extraction. No
 * behavior change (FR-007).
 */
const GEMINI_THINKING_LEVELS: Record<string, string> = {
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "high", // Gemini 3.x does not offer an xhigh thinking level.
};

function extractInteractionSystemInstruction(
  body: Record<string, any>,
): string | undefined {
  if (typeof body.system_instruction === "string") {
    return body.system_instruction;
  }
  if (typeof body.systemInstruction === "string") {
    return body.systemInstruction;
  }
  return body.system_instruction?.parts?.[0]?.text;
}

/** Shared buffered/streaming Interactions payload mapping. */
export function buildGeminiInteractionPayload(
  body: Record<string, any>,
): Record<string, unknown> {
  const targetModel = body.model || "gemini-3.5-flash-lite";
  const systemInstruction = extractInteractionSystemInstruction(body);

  const payload: Record<string, unknown> = {
    model: targetModel,
    input: body.input,
    store: body.store ?? true,
  };
  if (body.previous_interaction_id) {
    payload.previous_interaction_id = body.previous_interaction_id;
  }
  if (systemInstruction) {
    payload.system_instruction = systemInstruction;
  }
  const rawGenerationConfig = body.generation_config || body.generationConfig;
  const generationConfig: Record<string, unknown> = rawGenerationConfig
    ? mapGenerationConfig({ ...rawGenerationConfig } as Record<string, unknown>)
    : {};
  // Gemini Interactions API removed response_mime_type from generation_config
  // in its June 2026 schema revision. Keep JSON mode in response_format.
  const mimeType = generationConfig.response_mime_type;
  delete generationConfig.response_mime_type;
  if (mimeType === "application/json") {
    payload.response_format = {
      type: "text",
      mime_type: "application/json",
    };
  }
  const thinkingLevel =
    body.reasoning_effort === "xhigh" &&
    targetModel === getModel("gemini-4-hydrogen")?.modelId
      ? "xhigh"
      : typeof body.reasoning_effort === "string"
        ? GEMINI_THINKING_LEVELS[body.reasoning_effort]
        : undefined;
  if (thinkingLevel) {
    generationConfig.thinking_level = thinkingLevel;
  }
  if (Object.keys(generationConfig).length > 0) {
    payload.generation_config = generationConfig;
  }

  return payload;
}

export async function forwardInteractionToGemini(
  body: Record<string, any>,
  env: GeminiEnv,
  fetcher: typeof fetch = fetch,
): Promise<GeminiInteractionResult> {
  const payload = buildGeminiInteractionPayload(body);

  const url = `https://generativelanguage.googleapis.com/v1beta/interactions?key=${env.GEMINI_API_KEY}`;

  let upstream: Response;
  try {
    upstream = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("[Oracle Proxy] Interactions fetch error:", err);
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
 * New provider-neutral adaptor: translates an `LlmRequest` into a Gemini
 * `generateContent` call and normalizes the response into `LlmResponse`.
 * Enforces the provider-call timeout itself (FR-005) — the
 * resolver never calls `fetch`/a provider directly.
 */
// fallow-ignore-next-line complexity -- Adapter orchestration and structured event paths are covered by focused provider/turn tests.
export async function callGemini(
  request: LlmRequest,
  model: LlmModelDefinition,
  env: GeminiEnv,
  fetcher: typeof fetch = fetch,
): Promise<LlmAdaptorResult> {
  if (!env.GEMINI_API_KEY) {
    return { ok: false, reason: "missing-gemini-api-key" };
  }
  if (request.signal?.aborted) {
    return { ok: false, reason: "aborted" };
  }
  const systemMessages = request.messages.filter((m) => m.role === "system");
  const conversational = request.messages.filter((m) => m.role !== "system");

  const contents = conversational.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts:
      Array.isArray(m.parts) && m.parts.length > 0
        ? m.parts
        : [{ text: m.content }],
  }));

  const generation_config: Record<string, unknown> = {};
  const temperature =
    request.temperature ?? model.defaultParameters?.temperature;
  if (temperature !== undefined) generation_config.temperature = temperature;
  const maxOutputTokens =
    request.maxOutputTokens ?? model.defaultParameters?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    generation_config.max_output_tokens = maxOutputTokens;
  }
  if (request.topP !== undefined) generation_config.top_p = request.topP;
  if (wantsStructuredOutput(request)) {
    // Gemini's JSON mode is schema-less by nature — asking for it doesn't
    // require `request.schema` to be present.
    generation_config.response_mime_type = "application/json";
  }

  const payload: Record<string, unknown> = {
    contents,
    generation_config,
    system_instruction: systemMessages.length
      ? { parts: [{ text: systemMessages.map((m) => m.content).join("\n\n") }] }
      : undefined,
  };
  if (request.tools !== undefined) {
    payload.tools = request.tools;
  }
  if (request.toolConfig !== undefined) {
    payload.tool_config = request.toolConfig;
  }

  const signalHandle = createAdaptorSignal(
    request.signal,
    request.timeoutMs ?? PROVIDER_TIMEOUT_MS,
  );

  let response: Response;
  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model.modelId}:generateContent?key=${env.GEMINI_API_KEY}`;
    response = await fetcher(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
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

  const candidate = data?.candidates?.[0];
  const parts: any[] = Array.isArray(candidate?.content?.parts)
    ? candidate.content.parts
    : [];
  const text: string = parts.map((p: any) => p?.text ?? "").join("");
  const functionCalls = parts
    .filter(
      (p: any) => p?.functionCall && typeof p.functionCall.name === "string",
    )
    .map((p: any) => ({
      name: p.functionCall.name as string,
      ...(p.functionCall.args && typeof p.functionCall.args === "object"
        ? { args: p.functionCall.args as Record<string, unknown> }
        : {}),
    }));

  const usage = data?.usageMetadata
    ? {
        promptTokens: data.usageMetadata.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata.candidatesTokenCount ?? 0,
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
    // Only validate against a schema when one was actually supplied —
    // a schema-less structured-generation request just wants valid JSON.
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

  return {
    ok: true,
    response: {
      content: text,
      modelKey: model.key,
      usage,
    },
  };
}

/**
 * Streaming counterpart to `callGemini` (#2423). Calls Gemini's real
 * `:streamGenerateContent` REST endpoint with `alt=sse` and re-emits each
 * upstream chunk as a normalized `GenerationEvent`. Deliberately has no
 * retry/fallback/structured-output-validation logic of its own — see the
 * `GenerationEvent` doc comment in `types.ts` for why. Callers that need
 * structured JSON must accumulate `delta` text themselves and parse/validate
 * the buffer once `complete` fires.
 */
// fallow-ignore-next-line complexity
export async function* streamGemini(
  request: LlmRequest,
  model: LlmModelDefinition,
  env: GeminiEnv,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): AsyncGenerator<GenerationEvent> {
  const systemMessages = request.messages.filter((m) => m.role === "system");
  const conversational = request.messages.filter((m) => m.role !== "system");

  const contents = conversational.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts:
      Array.isArray(m.parts) && m.parts.length > 0
        ? m.parts
        : [{ text: m.content }],
  }));

  const generation_config: Record<string, unknown> = {};
  const temperature =
    request.temperature ?? model.defaultParameters?.temperature;
  if (temperature !== undefined) generation_config.temperature = temperature;
  const maxOutputTokens =
    request.maxOutputTokens ?? model.defaultParameters?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    generation_config.max_output_tokens = maxOutputTokens;
  }
  if (request.topP !== undefined) generation_config.top_p = request.topP;
  if (wantsStructuredOutput(request)) {
    generation_config.response_mime_type = "application/json";
  }

  const payload: Record<string, unknown> = {
    contents,
    generation_config,
    system_instruction: systemMessages.length
      ? { parts: [{ text: systemMessages.map((m) => m.content).join("\n\n") }] }
      : undefined,
  };
  if (request.tools !== undefined) {
    payload.tools = request.tools;
  }
  if (request.toolConfig !== undefined) {
    payload.tool_config = request.toolConfig;
  }

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model.modelId}:streamGenerateContent?alt=sse&key=${env.GEMINI_API_KEY}`;

  let response: Response;
  try {
    response = await fetcher(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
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
  let usage: LlmUsage | undefined;
  let fullText = "";
  const functionCalls: Array<{ name: string; args?: Record<string, unknown> }> =
    [];

  try {
    for await (const dataStr of readSseData(reader)) {
      if (dataStr === "[DONE]") continue;

      let chunk: any;
      try {
        chunk = JSON.parse(dataStr);
      } catch {
        // Skip a malformed chunk rather than aborting the whole stream —
        // Gemini has not been observed to send these, but a partial
        // network read landing on a chunk boundary shouldn't be fatal.
        continue;
      }

      const candidate = chunk?.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) {
        const call = part?.functionCall;
        if (typeof call?.name === "string") {
          functionCalls.push({
            name: call.name,
            ...(call.args && typeof call.args === "object"
              ? { args: call.args }
              : {}),
          });
        }
      }
      const deltaText: string =
        candidate?.content?.parts?.map((p: any) => p?.text ?? "").join("") ??
        "";
      if (deltaText) {
        fullText += deltaText;
        yield { type: "delta", text: deltaText };
      }
      if (chunk?.usageMetadata) {
        usage = {
          promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
          completionTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
        };
      }
    }
  } catch (err) {
    const isAbort =
      (err as { name?: string } | undefined)?.name === "AbortError";
    yield { type: "error", error: isAbort ? "aborted" : "stream-read-error" };
    return;
  }

  if (functionCalls.length > 0) {
    yield {
      type: "complete",
      text: fullText,
      usage,
      functionCalls,
    };
    return;
  }

  const validation = validateStructuredStreamText(request, fullText);
  if (!validation.ok) {
    yield { type: "error", error: validation.reason };
    return;
  }

  yield {
    type: "complete",
    text: fullText,
    usage,
  };
}
