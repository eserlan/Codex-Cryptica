import { type Clock, systemClock } from "./runtime";
import type {
  OracleGenerationUsageDiagnostic,
  OracleToolCallDiagnostic,
} from "./types";

export const MAX_TOOL_ROUNDS = 3;
export const DEFAULT_TOOL_CHAR_BUDGET = 16_000;

export interface OracleToolCall {
  name: string;
  args?: Record<string, unknown>;
}

export interface OracleToolExecutionResult {
  ok: boolean;
  name: string;
  entityIds: string[];
  response: Record<string, unknown>;
}

export interface ToolLoopMessage {
  role: "user" | "assistant";
  content: string;
  parts?: unknown[];
}

export interface ToolLoopModelTurn {
  text?: string;
  functionCalls?: OracleToolCall[];
  transport?: "interaction" | "stateless";
  usage?: OracleGenerationUsageDiagnostic | null;
}

export interface RunOracleToolLoopOptions {
  initialMessages: ToolLoopMessage[];
  invokeModel: (
    messages: ToolLoopMessage[],
    includeTools: boolean,
  ) => Promise<ToolLoopModelTurn>;
  executeTool: (
    call: OracleToolCall,
    signal?: AbortSignal,
  ) => Promise<OracleToolExecutionResult>;
  maxRounds?: number;
  maxToolResponseChars?: number;
  signal?: AbortSignal;
  onToolStatus?: (searching: boolean) => void;
  clock?: Clock;
}

export interface RunOracleToolLoopResult {
  text: string;
  toolCalls: OracleToolCallDiagnostic[];
  retrievedEntityIds: string[];
  roundsUsed: number;
  transport?: "interaction" | "stateless";
  usage?: OracleGenerationUsageDiagnostic | null;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const err = new Error("Oracle tool loop aborted");
  err.name = "AbortError";
  throw err;
}

const MAX_BUDGET_SCAN_DEPTH = 16;

function minJsonArrayChars(
  items: readonly unknown[],
  budget: { remaining: number },
  depth: number,
): boolean {
  budget.remaining -= 2;
  for (let i = 0; i < items.length; i++) {
    if (i > 0) budget.remaining -= 1;
    if (minJsonValueChars(items[i], budget, depth + 1)) return true;
  }
  return budget.remaining < 0;
}

function minJsonObjectChars(
  record: object,
  budget: { remaining: number },
  depth: number,
): boolean {
  budget.remaining -= 2;
  let first = true;
  for (const [key, entry] of Object.entries(record)) {
    if (entry === undefined) continue;
    if (!first) budget.remaining -= 1;
    first = false;
    budget.remaining -= key.length + 3;
    if (minJsonValueChars(entry, budget, depth + 1)) return true;
  }
  return budget.remaining < 0;
}

function minJsonValueChars(
  value: unknown,
  budget: { remaining: number },
  depth = 0,
): boolean {
  if (budget.remaining < 0) return true;
  if (value == null || typeof value === "boolean") {
    budget.remaining -= value === false ? 5 : 4;
    return budget.remaining < 0;
  }
  if (typeof value === "number") {
    budget.remaining -= 1;
    return budget.remaining < 0;
  }
  if (typeof value === "string") {
    budget.remaining -= value.length + 2;
    return budget.remaining < 0;
  }
  if (typeof value !== "object" || depth >= MAX_BUDGET_SCAN_DEPTH) {
    return false;
  }
  return Array.isArray(value)
    ? minJsonArrayChars(value, budget, depth)
    : minJsonObjectChars(value, budget, depth);
}

function fitResponseToBudget(
  response: Record<string, unknown>,
  remainingChars: number,
): { payload: Record<string, unknown>; usedChars: number } {
  const truncated = {
    error: "Tool response truncated due to context budget",
    ...(Array.isArray(response.results)
      ? { resultCount: response.results.length }
      : {}),
    ...(typeof response.id === "string"
      ? { id: response.id.slice(0, 256) }
      : {}),
  };
  if (minJsonValueChars(response, { remaining: remainingChars })) {
    return {
      payload: truncated,
      usedChars: JSON.stringify(truncated).length,
    };
  }
  const serialized = JSON.stringify(response);
  if (serialized.length <= remainingChars) {
    return { payload: response, usedChars: serialized.length };
  }
  return {
    payload: truncated,
    usedChars: JSON.stringify(truncated).length,
  };
}

function awaitWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      const error = new Error("Oracle tool loop aborted");
      error.name = "AbortError";
      reject(error);
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
  });
}

async function executeToolRound(
  calls: OracleToolCall[],
  options: RunOracleToolLoopOptions,
  state: {
    remainingChars: number;
    toolCalls: OracleToolCallDiagnostic[];
    retrievedEntityIds: Set<string>;
  },
  clock: Clock,
): Promise<{ modelParts: unknown[]; responseParts: unknown[] }> {
  const modelParts = calls.map((c) => ({
    functionCall: { name: c.name, args: c.args ?? {} },
  }));
  const responseParts: unknown[] = [];

  for (const call of calls) {
    assertNotAborted(options.signal);
    const startedAt = clock.now();
    const result = await awaitWithAbort(
      options.executeTool(call, options.signal),
      options.signal,
    );
    assertNotAborted(options.signal);
    const durationMs = Math.max(0, clock.now() - startedAt);
    for (const id of result.entityIds) {
      state.retrievedEntityIds.add(id);
    }
    state.toolCalls.push({
      name: call.name,
      ok: result.ok,
      durationMs,
      ...(result.entityIds.length > 0 ? { entityIds: result.entityIds } : {}),
    });

    const { payload, usedChars } = fitResponseToBudget(
      result.response,
      Math.max(0, state.remainingChars),
    );
    if (usedChars > state.remainingChars) {
      throw new Error("Oracle tool response budget exhausted");
    }
    state.remainingChars = Math.max(0, state.remainingChars - usedChars);
    responseParts.push({
      functionResponse: { name: call.name, response: payload },
    });
  }

  return { modelParts, responseParts };
}

/**
 * Runs a bounded browser-side tool-calling loop for regular Oracle chat.
 * Executes read-only vault tools locally up to `maxRounds` (default 3),
 * enforces `AbortSignal` and total character budget, and forces a final
 * text synthesis turn with tools omitted if `maxRounds` is reached.
 */
export async function runOracleToolLoop(
  options: RunOracleToolLoopOptions,
): Promise<RunOracleToolLoopResult> {
  const maxRounds = Math.max(0, options.maxRounds ?? MAX_TOOL_ROUNDS);
  const clock = options.clock ?? systemClock;
  const messages: ToolLoopMessage[] = [...options.initialMessages];
  const state = {
    remainingChars: options.maxToolResponseChars ?? DEFAULT_TOOL_CHAR_BUDGET,
    toolCalls: [] as OracleToolCallDiagnostic[],
    retrievedEntityIds: new Set<string>(),
  };
  let roundsUsed = 0;
  let lastTurn: ToolLoopModelTurn = { text: "" };

  try {
    for (let round = 0; round < maxRounds; round++) {
      assertNotAborted(options.signal);
      lastTurn = await awaitWithAbort(
        options.invokeModel(messages, true),
        options.signal,
      );
      assertNotAborted(options.signal);
      const calls = lastTurn.functionCalls ?? [];
      if (calls.length === 0) {
        return {
          text: lastTurn.text ?? "",
          toolCalls: state.toolCalls,
          retrievedEntityIds: Array.from(state.retrievedEntityIds),
          roundsUsed,
          transport: lastTurn.transport,
          usage: lastTurn.usage,
        };
      }

      roundsUsed += 1;
      options.onToolStatus?.(true);
      const { modelParts, responseParts } = await executeToolRound(
        calls,
        options,
        state,
        clock,
      );
      options.onToolStatus?.(false);
      messages.push({ role: "assistant", content: "", parts: modelParts });
      messages.push({ role: "user", content: "", parts: responseParts });
    }

    assertNotAborted(options.signal);
    const finalTurn = await awaitWithAbort(
      options.invokeModel(messages, false),
      options.signal,
    );
    assertNotAborted(options.signal);
    return {
      text: finalTurn.text ?? lastTurn.text ?? "",
      toolCalls: state.toolCalls,
      retrievedEntityIds: Array.from(state.retrievedEntityIds),
      roundsUsed,
      transport: finalTurn.transport ?? lastTurn.transport,
      usage: finalTurn.usage ?? lastTurn.usage,
    };
  } finally {
    options.onToolStatus?.(false);
  }
}
