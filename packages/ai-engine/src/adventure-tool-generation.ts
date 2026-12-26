import {
  runOracleToolLoop,
  type ToolLoopMessage,
  type ToolLoopModelTurn,
} from "@codex/oracle-engine";
import {
  type AdventureToolCallDiagnostic,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import type { ContextMeasurement } from "./adventure-context-diagnostics";
import type {
  AdventureAIClient,
  AdventureGenerationOptions,
  AdventurePrompt,
  AdventureTurnGenerationRequest,
} from "./adventure-generation.types";
import type { AdventureInteractionContext } from "./adventure-interaction-context";
import { streamAborted } from "./adventure-narration-stream";
import {
  buildAdventureContentInput,
  isInvalidAdventureResponse,
  parseAdventureResponse,
} from "./adventure-response-schema";
import {
  VAULT_TOOL_DECLARATIONS,
  type VaultToolExecutionResult,
} from "./vault-tools";

const VAULT_TOOL_SECRECY_NOTE =
  "\n\nYou may call `search_vault`, `get_entity`, and `get_connections` to look up player-visible vault records before answering. " +
  "Keep GM-only state private unless explicitly revealed through an authorised reveal path.";

const REPAIR_NOTE =
  "\n\nThe preceding response was invalid. Regenerate the turn as one complete JSON object matching the supplied schema. Do not include markdown.";

const MAX_DIAGNOSTIC_TOOL_CALLS = 16;
const MAX_DIAGNOSTIC_ENTITY_IDS = 16;
const MAX_DIAGNOSTIC_ENTITY_ID_LENGTH = 160;
const MAX_DIAGNOSTIC_DURATION_MS = 600_000;
const MAX_ADVENTURE_TOOL_CALLS = 12;

function boundToolCallDiagnostics(
  toolCalls: AdventureToolCallDiagnostic[],
): AdventureToolCallDiagnostic[] {
  return toolCalls.slice(0, MAX_DIAGNOSTIC_TOOL_CALLS).map((call) => {
    const boundedEntityIds = call.entityIds
      ?.map((entry) => entry.trim().slice(0, MAX_DIAGNOSTIC_ENTITY_ID_LENGTH))
      .filter((entry) => entry.length > 0)
      .slice(0, MAX_DIAGNOSTIC_ENTITY_IDS);
    return {
      name: call.name.trim().slice(0, 64) || "tool",
      ok: call.ok,
      durationMs: Math.min(
        MAX_DIAGNOSTIC_DURATION_MS,
        Math.max(0, Math.round(call.durationMs)),
      ),
      ...(boundedEntityIds?.length ? { entityIds: boundedEntityIds } : {}),
    };
  });
}

function hasUnprojectedGmOnlyFields(result: {
  privateLore?: unknown;
  gmOnlyTexts?: unknown;
  response?: Record<string, unknown>;
}): boolean {
  if (
    typeof result.privateLore === "string" &&
    result.privateLore.trim().length > 0
  ) {
    return true;
  }
  if (
    Array.isArray(result.gmOnlyTexts) &&
    result.gmOnlyTexts.some(
      (entry) => typeof entry === "string" && entry.trim().length > 0,
    )
  ) {
    return true;
  }
  const lore = result.response?.lore;
  return typeof lore === "string" && lore.trim().length > 0;
}

function projectPlayerSafeToolResult(
  callName: string,
  result: VaultToolExecutionResult,
): VaultToolExecutionResult {
  if (result.ok && hasUnprojectedGmOnlyFields(result)) {
    return {
      ok: false,
      name: callName,
      entityIds: [],
      response: {
        error:
          "Tool result withheld: GM-only vault records require player-visible projection or authorization.",
      },
    };
  }
  const {
    privateLore: _privateLore,
    gmOnlyTexts: _gmOnlyTexts,
    ...playerSafe
  } = result;
  return playerSafe;
}

interface RawModelResponse {
  response?: {
    text?: () => string;
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          functionCall?: { name?: string; args?: Record<string, unknown> };
        }>;
      };
    }>;
  };
}

function toGeminiContents(messages: ToolLoopMessage[]) {
  return messages.map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: message.parts?.length ? message.parts : [{ text: message.content }],
  }));
}

function extractToolTurn(result: RawModelResponse): ToolLoopModelTurn {
  const parts = result?.response?.candidates?.[0]?.content?.parts ?? [];
  const functionCalls = parts
    .map((part) => part?.functionCall)
    .filter((call): call is { name: string; args?: Record<string, unknown> } =>
      Boolean(call && typeof call.name === "string"),
    );
  const text =
    typeof result?.response?.text === "function"
      ? result.response.text()
      : parts
          .map((part) => (typeof part?.text === "string" ? part.text : ""))
          .join("");
  return {
    ...(text ? { text } : {}),
    ...(functionCalls.length > 0 ? { functionCalls } : {}),
  };
}

/**
 * Stateless AI GM turn generation with bounded local read-only vault tool calls.
 * Reuses `runOracleToolLoop` and `VAULT_TOOL_DECLARATIONS` so the GM can look up
 * multi-hop vault lore on demand while preserving GM-only secrecy and AbortSignal safety.
 */
export class AdventureToolGeneration {
  constructor(
    private readonly aiClient: AdventureAIClient,
    private readonly context: AdventureInteractionContext,
  ) {}

  async generate(
    request: AdventureTurnGenerationRequest,
    prompt: AdventurePrompt,
    systemInstruction: string,
    options: AdventureGenerationOptions,
    measurement?: ContextMeasurement,
  ): Promise<{
    proposal: AdventureTurnProposal;
    toolCalls: AdventureToolCallDiagnostic[];
  }> {
    const signal = options.signal ?? request.signal;
    streamAborted(signal);
    if (!request.executeVaultTool) {
      throw new Error("Vault tool executor is required for tool generation");
    }

    // Tool-loop turns are self-contained; clear any retained interaction state.
    this.context.clear(request.session.id);

    const toolSystemInstruction = systemInstruction + VAULT_TOOL_SECRECY_NOTE;
    const modelName = options.modelName ?? "luna-fast";
    const apiKey = options.apiKey ?? "";
    const model = await this.aiClient.getModel(
      apiKey,
      modelName,
      toolSystemInstruction,
    );
    const { generationConfig: structuredConfig, reasoningEffort } =
      buildAdventureContentInput(
        prompt.serialized,
        options.apiKey ? undefined : options.reasoningEffort,
      );

    let lastMessages: ToolLoopMessage[] = [
      { role: "user", content: prompt.serialized },
    ];

    const invokeModel = async (
      messages: ToolLoopMessage[],
      includeTools: boolean,
    ): Promise<ToolLoopModelTurn> => {
      streamAborted(signal);
      lastMessages = messages;
      const payload = {
        contents: toGeminiContents(messages),
        generationConfig: structuredConfig,
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
        ...(includeTools
          ? { tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }] }
          : {}),
      };

      const dispatch = () =>
        model.generateContent(payload, { signal }) as Promise<RawModelResponse>;

      const raw = await (measurement
        ? measurement.send(
            "stateless-buffered",
            {
              input: prompt.serialized,
              systemInstruction: toolSystemInstruction,
              generationConfig: structuredConfig,
              envelope: {
                ...payload,
                systemInstruction: toolSystemInstruction,
              },
              repair: false,
            },
            dispatch,
          )
        : dispatch());

      streamAborted(signal);
      return extractToolTurn(raw);
    };

    let toolCallCount = 0;
    const executeTool = async (
      call: Parameters<
        NonNullable<AdventureTurnGenerationRequest["executeVaultTool"]>
      >[0],
      toolSignal?: AbortSignal,
    ) => {
      if (toolCallCount >= MAX_ADVENTURE_TOOL_CALLS) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: { error: "Tool call budget exceeded for this turn." },
        };
      }
      toolCallCount += 1;
      const result = await request.executeVaultTool!(call, toolSignal);
      return projectPlayerSafeToolResult(call.name, result);
    };

    const loopResult = await runOracleToolLoop({
      initialMessages: lastMessages,
      invokeModel,
      executeTool,
      signal,
      onToolStatus: request.onToolStatus,
    });

    streamAborted(signal);
    const boundedToolCalls = boundToolCallDiagnostics(loopResult.toolCalls);

    try {
      const proposal = parseAdventureResponse(loopResult.text);
      return {
        proposal,
        toolCalls: boundedToolCalls,
      };
    } catch (error) {
      if (!isInvalidAdventureResponse(error)) throw error;
      streamAborted(signal);
      const repairModel = await this.aiClient.getModel(
        apiKey,
        modelName,
        toolSystemInstruction + REPAIR_NOTE,
      );
      const repairPayload = {
        contents: toGeminiContents(lastMessages),
        generationConfig: structuredConfig,
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
      };
      const repaired = await repairModel.generateContent(repairPayload, {
        signal,
      });
      streamAborted(signal);
      const proposal = parseAdventureResponse(repaired.response.text());
      return {
        proposal,
        toolCalls: boundedToolCalls,
      };
    }
  }
}
