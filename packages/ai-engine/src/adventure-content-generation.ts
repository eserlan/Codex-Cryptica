import {
  reportedUsage,
  type ContextMeasurement,
} from "./adventure-context-diagnostics";
import type { AdventureTurnProposal } from "@codex/adventure-engine";
import type {
  AdventureAIClient,
  AdventureTurnGenerationRequest,
  AdventurePrompt,
  AdventureGenerationOptions,
} from "./adventure-generation.types";
import { AdventureInteractionContext } from "./adventure-interaction-context";
import {
  collectAdventureStream,
  createNarrationPreviewPublisher,
  streamAborted,
  type AdventureStream,
  type AdventureStreamEvent,
} from "./adventure-narration-stream";
import {
  buildAdventureContentInput,
  parseAdventureResponse,
} from "./adventure-response-schema";

/** Stateless structured generation for direct keys and providers without history. */
export class AdventureContentGeneration {
  constructor(
    private readonly aiClient: AdventureAIClient,
    private readonly context: AdventureInteractionContext,
  ) {}

  /**
   * Adventure streaming uses the standard structured-generation SSE path.
   * The Interactions endpoint currently buffers complete JSON, so when
   * streaming is available we send a self-contained prompt (recent transcript,
   * world state and selected Vault sources) rather than a delta interaction.
   */
  async stream(
    request: AdventureTurnGenerationRequest,
    prompt: AdventurePrompt,
    systemInstruction: string,
    options: AdventureGenerationOptions,
    measurement?: ContextMeasurement,
    repair = false,
  ): Promise<AdventureTurnProposal | null> {
    const signal = options.signal ?? request.signal;
    const model = await this.aiClient.getModel(
      options.apiKey ?? "",
      options.modelName ?? "luna-fast",
      systemInstruction,
    );
    const streamModel = model as typeof model & {
      generateContentStream?: (
        input: unknown,
        signal?: AbortSignal,
      ) => AsyncIterable<AdventureStreamEvent> | Promise<AdventureStream>;
    };
    if (!streamModel.generateContentStream) return null;
    // The streamed request is self-contained; stale Interactions state is
    // never reused after switching transport.
    this.context.clear(request.session.id);
    const input = buildAdventureContentInput(
      prompt.serialized,
      options.apiKey ? undefined : options.reasoningEffort,
    );
    streamAborted(signal);
    const dispatch = async () => {
      const stream = await streamModel.generateContentStream!(input, signal);
      const publishPreview = createNarrationPreviewPublisher(request);
      let usage: ReturnType<typeof reportedUsage>;
      const text = await collectAdventureStream(
        stream,
        publishPreview,
        signal,
        (result) => {
          usage = reportedUsage(result);
        },
      );
      return { text, usage };
    };
    const buffer = await (measurement
      ? measurement.send(
          "stateless-stream",
          {
            input: prompt.serialized,
            systemInstruction,
            generationConfig: input.generationConfig,
            envelope: { ...input, systemInstruction },
            repair,
          },
          dispatch,
        )
      : dispatch());
    return parseAdventureResponse(buffer.text);
  }

  async buffered(
    request: AdventureTurnGenerationRequest,
    prompt: AdventurePrompt,
    systemInstruction: string,
    options: AdventureGenerationOptions,
    measurement?: ContextMeasurement,
    repair = false,
  ): Promise<AdventureTurnProposal> {
    streamAborted(options.signal ?? request.signal);
    const model = await this.aiClient.getModel(
      options.apiKey ?? "",
      options.modelName ?? "luna-fast",
      systemInstruction,
    );
    const input = buildAdventureContentInput(
      prompt.serialized,
      options.apiKey ? undefined : options.reasoningEffort,
    );
    const dispatch = () =>
      model.generateContent(input, {
        signal: options.signal ?? request.signal,
      });
    const result = await (measurement
      ? measurement.send(
          "stateless-buffered",
          {
            input: prompt.serialized,
            systemInstruction,
            generationConfig: input.generationConfig,
            envelope: { ...input, systemInstruction },
            repair,
          },
          dispatch,
        )
      : dispatch());
    streamAborted(options.signal ?? request.signal);
    return parseAdventureResponse(result.response.text());
  }
}
