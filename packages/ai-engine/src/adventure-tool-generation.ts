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

function collectToolStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
  } else if (Array.isArray(value)) {
    for (const item of value) collectToolStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectToolStrings(item, out);
  }
}

function collectPlayerFacingText(proposal: AdventureTurnProposal): string {
  const parts: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      parts.push(value);
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (value && typeof value === "object") {
      for (const item of Object.values(value)) visit(item);
    }
  };
  if (proposal.kind === "complete") {
    const {
      hiddenPatch: _hidden,
      revealSecretIds: _reveals,
      packageEvents: _packageEvents,
      actorEvents: _actorEvents,
      causalCommitments: _commitments,
      timeAdvance,
      ...visible
    } = proposal;
    visit(visible);
    if (timeAdvance) {
      visit({ minutes: timeAdvance.minutes, cause: timeAdvance.cause });
    }
  } else {
    visit(proposal);
  }
  return parts.join("\n").toLowerCase();
}

function assertNoRetrievedLoreLeakage(
  proposal: AdventureTurnProposal,
  retrievedPrivateLore: readonly string[],
): void {
  if (retrievedPrivateLore.length === 0) return;
  const playerText = collectPlayerFacingText(proposal);
  for (const lore of retrievedPrivateLore) {
    const segments = lore
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length >= 8);
    for (const segment of segments) {
      if (playerText.includes(segment.toLowerCase())) {
        throw new Error(
          "Player-facing narration leaked GM-only vault lore retrieved during tool execution.",
        );
      }
    }
  }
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

    const retrievedPrivateLore: string[] = [];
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
      const privateLore = (result as { privateLore?: string }).privateLore;
      if (typeof privateLore === "string" && privateLore.trim()) {
        retrievedPrivateLore.push(privateLore.trim());
      }
      if (result.ok) {
        collectToolStrings(result.response, retrievedPrivateLore);
      }
      return result;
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
      assertNoRetrievedLoreLeakage(proposal, retrievedPrivateLore);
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
      };
      const repaired = await repairModel.generateContent(repairPayload, {
        signal,
      });
      streamAborted(signal);
      const proposal = parseAdventureResponse(repaired.response.text());
      assertNoRetrievedLoreLeakage(proposal, retrievedPrivateLore);
      return {
        proposal,
        toolCalls: boundedToolCalls,
      };
    }
  }
}
