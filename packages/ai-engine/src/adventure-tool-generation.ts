import {
  runOracleToolLoop,
  type ToolLoopMessage,
  type ToolLoopModelTurn,
} from "@codex/oracle-engine";
import type {
  AdventureToolCallDiagnostic,
  AdventureTurnProposal,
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
import { VAULT_TOOL_DECLARATIONS } from "./vault-tools";

const VAULT_TOOL_SECRECY_NOTE =
  "\n\nYou may call `search_vault`, `get_entity`, and `get_connections` to look up additional vault lore before answering. " +
  "All tool results are GM-only context: never reveal hidden or GM-only lore in player-facing narration unless explicitly authorised.";

const REPAIR_NOTE =
  "\n\nThe preceding response was invalid. Regenerate the turn as one complete JSON object matching the supplied schema. Do not include markdown.";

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
    const structuredConfig = buildAdventureContentInput(
      prompt.serialized,
      options.apiKey ? undefined : options.reasoningEffort,
    ).generationConfig;

    let lastMessages: ToolLoopMessage[] = [
      { role: "user", content: prompt.serialized },
    ];

    const invokeModel = async (
      messages: ToolLoopMessage[],
      includeTools: boolean,
    ): Promise<ToolLoopModelTurn> => {
      streamAborted(signal);
      lastMessages = messages;
      const payload = includeTools
        ? {
            contents: toGeminiContents(messages),
            tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }],
          }
        : {
            contents: toGeminiContents(messages),
            generationConfig: structuredConfig,
          };

      const dispatch = () =>
        model.generateContent(payload, { signal }) as Promise<RawModelResponse>;

      const raw = await (measurement
        ? measurement.send(
            "stateless-buffered",
            {
              input: prompt.serialized,
              systemInstruction: toolSystemInstruction,
              generationConfig: includeTools ? undefined : structuredConfig,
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

    const loopResult = await runOracleToolLoop({
      initialMessages: lastMessages,
      invokeModel,
      executeTool: request.executeVaultTool,
      signal,
      onToolStatus: request.onToolStatus,
    });

    streamAborted(signal);

    try {
      return {
        proposal: parseAdventureResponse(loopResult.text),
        toolCalls: loopResult.toolCalls,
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
      };
      const repaired = await repairModel.generateContent(repairPayload, {
        signal,
      });
      streamAborted(signal);
      return {
        proposal: parseAdventureResponse(repaired.response.text()),
        toolCalls: loopResult.toolCalls,
      };
    }
  }
}
