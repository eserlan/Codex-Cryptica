import {
  runOracleToolLoop,
  type RunOracleToolLoopResult,
  type ToolLoopMessage,
} from "../oracle-tool-loop";
import { type Clock, systemClock } from "../runtime";
import type { OracleExecutionContext } from "../types";

export const MAX_GUEST_CHAT_TOOL_ROUNDS = 2;
export const MAX_GUEST_CHAT_TOOL_CALLS_PER_ROUND = 3;

function canRunGuestChatToolLoop(context: OracleExecutionContext): boolean {
  return (
    typeof context.textGeneration?.generateToolTurn === "function" &&
    typeof context.textGeneration?.executeVaultTool === "function"
  );
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

function buildInitialMessages(
  context: OracleExecutionContext,
  query: string,
): ToolLoopMessage[] {
  const history: ToolLoopMessage[] = (context.chatHistory.messages || [])
    .slice(0, -1)
    .filter((m: any) => m.role === "user" || m.role === "assistant")
    .map((m: any) => ({
      role: m.role as "user" | "assistant",
      content: String(m.content ?? ""),
    }));

  const last = history[history.length - 1];
  if (!last || last.role !== "user" || last.content !== query) {
    history.push({ role: "user", content: query });
  }
  return history;
}

/**
 * Runs a bounded, strictly guest-scoped vault tool-calling loop for Guest
 * Character Chat. Always forces `isGuest: true` on the vault passed to tool
 * execution and `guestMode: true` on model tool turns.
 */
async function runGuestChatToolTurn(options: {
  apiKey: string;
  query: string;
  systemInstruction: string;
  context: OracleExecutionContext;
  clock?: Clock;
}): Promise<RunOracleToolLoopResult> {
  const { apiKey, query, systemInstruction, context } = options;
  const clock = options.clock ?? systemClock;
  const guestScopedVault = {
    ...context.vault,
    isGuest: true,
  };

  return runOracleToolLoop({
    initialMessages: buildInitialMessages(context, query),
    maxRounds: MAX_GUEST_CHAT_TOOL_ROUNDS,
    invokeModel: async (messages, includeTools) => {
      const turn = await context.textGeneration.generateToolTurn({
        apiKey,
        messages,
        systemInstruction,
        modelName: context.modelName,
        demoMode: context.isDemoMode,
        guestMode: true,
        categories: [],
        tools:
          includeTools && context.textGeneration.vaultToolDeclarations
            ? [
                {
                  functionDeclarations:
                    context.textGeneration.vaultToolDeclarations,
                },
              ]
            : undefined,
        signal: context.abortSignal,
      });
      return {
        ...turn,
        ...(turn.functionCalls
          ? {
              functionCalls: turn.functionCalls.slice(
                0,
                MAX_GUEST_CHAT_TOOL_CALLS_PER_ROUND,
              ),
            }
          : {}),
      };
    },
    executeTool: (call, signal) =>
      context.textGeneration.executeVaultTool(call, {
        vault: guestScopedVault,
        searchService: context.searchService,
        signal,
      }),
    signal: context.abortSignal,
    onToolStatus: context.onToolStatus,
    clock,
  });
}

/**
 * Generates a guest-chat reply using the strictly guest-scoped vault tool loop
 * when available, falling back to standard `generateResponse` on non-abort
 * errors. Returns `{ aborted: true }` when cancelled via `AbortSignal`.
 */
export async function executeGuestChatReply(options: {
  apiKey: string;
  query: string;
  systemInstruction: string;
  assistantMsgId: string;
  context: OracleExecutionContext;
  onPartial: (partial: string) => void;
  clock?: Clock;
}): Promise<{ aborted: boolean }> {
  const {
    apiKey,
    query,
    systemInstruction,
    assistantMsgId,
    context,
    onPartial,
    clock,
  } = options;

  if (canRunGuestChatToolLoop(context)) {
    try {
      const loopResult = await runGuestChatToolTurn({
        apiKey,
        query,
        systemInstruction,
        context,
        clock,
      });
      if (loopResult.text) {
        onPartial(loopResult.text);
      }
      return { aborted: false };
    } catch (toolErr) {
      if (isAbortError(toolErr, context.abortSignal)) {
        return { aborted: true };
      }
      console.warn(
        "[GuestChatExecutor] Vault tool loop failed; falling back to standard generation:",
        toolErr,
      );
    }
  }

  await context.textGeneration.generateResponse(
    apiKey,
    query,
    context.chatHistory.messages.slice(0, -1),
    "",
    context.modelName,
    onPartial,
    context.isDemoMode,
    [],
    {
      requestId: assistantMsgId,
      vaultId: context.vaultId,
      systemInstructionOverride: systemInstruction,
    },
  );
  return { aborted: false };
}
