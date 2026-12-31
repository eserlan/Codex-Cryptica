import type {
  AIGeneratorChatSession,
  AIGeneratorCompleteOptions,
  AIGeneratorGateway,
  GenerationEvent,
} from "generator-engine";
import { createIncrementalJsonScanner } from "generator-engine";
import { extractJsonObject } from "@codex/runtime";
import type { VaultToolDependencies } from "@codex/ai-engine/vault-tools";
import { ensureAiSession } from "#lib/services/ai/session-bootstrap.js";
import { runGeneratorVaultToolLoop } from "./generator-vault-tools";

type DefaultAIClientManager =
  (typeof import("@codex/ai-engine/client-manager"))["aiClientManager"];

// Only matters for the non-interaction Gemini-SDK-shaped path below —
// the Interactions path uses GENERATOR_INTERACTION_MODEL_KEY instead, which
// is deliberately separate from the chat/revision key (see client-manager).
const GENERATOR_MODEL = "gemini-3.5-flash-lite";
const GENERATOR_GENERATION_CONFIG = {
  temperature: 0.85,
  topP: 0.95,
  maxOutputTokens: 4096,
  responseMimeType: "application/json",
};

export class ProxyAIGeneratorGateway implements AIGeneratorGateway {
  constructor(
    private readonly clientManager?: DefaultAIClientManager,
    private readonly prepareProxySession: () => Promise<void> = ensureAiSession,
    private readonly getVaultToolDeps?: () => VaultToolDependencies | null,
  ) {}

  private async loadClientManager(): Promise<DefaultAIClientManager> {
    return (
      this.clientManager ??
      (await import("@codex/ai-engine/client-manager")).aiClientManager
    );
  }

  private resolveVaultToolDeps(options?: AIGeneratorCompleteOptions) {
    if (options?.disableVaultTools) return null;
    return this.getVaultToolDeps?.() ?? null;
  }

  private shouldUseSingleEventStream(
    options?: AIGeneratorCompleteOptions,
  ): boolean {
    return Boolean(options?.interaction || this.resolveVaultToolDeps(options));
  }

  private async completeStateless(
    model: Awaited<ReturnType<DefaultAIClientManager["getModel"]>>,
    prompt: string,
    generationConfig: Record<string, unknown>,
    options?: AIGeneratorCompleteOptions,
  ): Promise<string> {
    const vaultToolDeps = this.resolveVaultToolDeps(options);
    if (vaultToolDeps) {
      const text = await runGeneratorVaultToolLoop({
        model,
        prompt,
        generationConfig,
        vaultToolDeps,
        signal: options?.signal,
      });
      return extractJsonObject(text);
    }
    const response = await model.generateContent(
      {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      },
      options?.signal ? { signal: options.signal } : undefined,
    );
    return extractJsonObject(response.response.text());
  }

  private async *completeAsSingleEvent(
    prompt: string,
    systemInstruction: string,
    options?: AIGeneratorCompleteOptions,
  ): AsyncGenerator<GenerationEvent> {
    yield { type: "started" };
    try {
      const result = await this.complete(prompt, systemInstruction, options);
      const text = typeof result === "string" ? result : result.text;
      const interactionId =
        typeof result === "string" ? undefined : result.interactionId;
      const replayed = typeof result === "string" ? undefined : result.replayed;
      yield { type: "complete", text, interactionId, replayed };
    } catch (err) {
      yield {
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async complete(
    prompt: string,
    systemInstruction: string,
    options?: AIGeneratorCompleteOptions,
  ) {
    const interaction = options?.interaction;
    await this.prepareProxySession();
    const clientModule = await import("@codex/ai-engine/client-manager");
    const clientManager = this.clientManager ?? clientModule.aiClientManager;
    const generationConfig = {
      ...GENERATOR_GENERATION_CONFIG,
      ...options?.generationConfig,
    };
    if (interaction) {
      try {
        const result = await clientManager.sendInteraction({
          model: clientModule.GENERATOR_INTERACTION_MODEL_KEY,
          input: interaction.input,
          systemInstruction,
          previousInteractionId: interaction.previousInteractionId,
          storeConversation: interaction.store ?? true,
          generationConfig,
          signal: options?.signal,
        });
        return {
          text: extractJsonObject(result.text),
          interactionId: result.id,
          usedInteraction: true,
        };
      } catch (err) {
        if (!(err instanceof clientModule.InteractionExpiredError)) throw err;
        const result = await clientManager.sendInteraction({
          model: clientModule.GENERATOR_INTERACTION_MODEL_KEY,
          input: interaction.replayPrompt ?? prompt,
          systemInstruction,
          previousInteractionId: null,
          storeConversation: interaction.store ?? true,
          generationConfig,
          signal: options?.signal,
        });
        return {
          text: extractJsonObject(result.text),
          interactionId: result.id,
          usedInteraction: true,
          replayed: true,
        };
      }
    }

    const model = await clientManager.getModel(
      "",
      GENERATOR_MODEL,
      systemInstruction,
    );
    return this.completeStateless(model, prompt, generationConfig, options);
  }

  /**
   * Streaming counterpart to `complete()` (#2423). Only the non-interaction
   * (operation-pipeline) path actually streams — an interaction-backed
   * request degrades to a single `started`→`complete` pair built from the
   * existing buffered `sendInteraction()` flow, since the Interactions API's
   * own streaming support isn't built in this slice (see `types.ts`'s
   * `completeStream?` doc comment for why that's an acceptable degrade).
   */
  async *completeStream(
    prompt: string,
    systemInstruction: string,
    options?: AIGeneratorCompleteOptions,
  ): AsyncGenerator<GenerationEvent> {
    if (this.shouldUseSingleEventStream(options)) {
      yield* this.completeAsSingleEvent(prompt, systemInstruction, options);
      return;
    }

    const generationConfig = {
      ...GENERATOR_GENERATION_CONFIG,
      ...options?.generationConfig,
    };
    await this.prepareProxySession();
    const clientManager = await this.loadClientManager();
    const model = await clientManager.getModel(
      "",
      GENERATOR_MODEL,
      systemInstruction,
    );
    const modelWithStream = model as unknown as {
      generateContentStream(
        request: unknown,
        signal?: AbortSignal,
      ): AsyncGenerator<GenerationEvent>;
    };

    if (typeof modelWithStream.generateContentStream !== "function") {
      if (import.meta.env.DEV) {
        console.debug(
          "[Generator stream] current AI client has no stream method; falling back to one final response",
        );
      }
      // Direct-key (Custom Key) mode uses the real Google SDK model, which
      // has no streaming method wired here — degrade the same way the
      // interaction branch above does.
      yield { type: "started" };
      try {
        const response = await model.generateContent({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig,
        });
        yield {
          type: "complete",
          text: extractJsonObject(response.response.text()),
        };
      } catch (err) {
        yield {
          type: "error",
          error: err instanceof Error ? err.message : String(err),
        };
      }
      return;
    }

    const scan = createIncrementalJsonScanner();
    let buffer = "";

    for await (const event of modelWithStream.generateContentStream(
      {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      },
      options?.signal,
    )) {
      if (import.meta.env.DEV) {
        console.debug("[Generator stream] gateway event", {
          type: event.type,
          textLength: event.type === "delta" ? event.text.length : undefined,
        });
      }
      if (event.type === "delta") {
        buffer += event.text;
        for (const field of scan(buffer)) {
          yield { type: "field", key: field.key, value: field.value };
        }
        yield event;
      } else if (event.type === "complete") {
        // Re-derive from the accumulated buffer, not `event.text`: the
        // buffer is what every `delta`/`field` event above was scanned
        // from, so the final parse must match what the UI already saw.
        yield {
          type: "complete",
          text: extractJsonObject(buffer || event.text),
          usage: event.usage,
        };
      } else {
        yield event;
      }
    }
  }

  async startChat(systemInstruction: string): Promise<AIGeneratorChatSession> {
    await this.prepareProxySession();
    const clientManager = await this.loadClientManager();
    const model = await clientManager.getModel(
      "",
      GENERATOR_MODEL,
      systemInstruction,
    );
    const chat = model.startChat({ history: [] });
    return {
      async send(userMessage: string, signal?: AbortSignal): Promise<string> {
        if (signal?.aborted) {
          throw (
            signal.reason ??
            new DOMException("The operation was aborted", "AbortError")
          );
        }
        const result = signal
          ? await chat.sendMessageStream(userMessage, { signal })
          : await chat.sendMessageStream(userMessage);
        let text = "";
        for await (const chunk of result.stream) {
          if (signal?.aborted) {
            throw (
              signal.reason ??
              new DOMException("The operation was aborted", "AbortError")
            );
          }
          text += chunk.text();
        }
        return extractJsonObject(text.trim());
      },
      async *sendStream(
        userMessage: string,
        signal?: AbortSignal,
      ): AsyncGenerator<GenerationEvent> {
        yield { type: "started" };
        const scan = createIncrementalJsonScanner();
        let buffer = "";
        try {
          const result = await chat.sendMessageStream(
            userMessage,
            signal ? { signal } : undefined,
          );
          for await (const chunk of result.stream) {
            const text = chunk.text();
            buffer += text;
            for (const field of scan(buffer)) {
              yield { type: "field", key: field.key, value: field.value };
            }
            yield { type: "delta", text };
          }
        } catch (err) {
          yield {
            type: "error",
            error: err instanceof Error ? err.message : String(err),
          };
          return;
        }
        yield { type: "complete", text: extractJsonObject(buffer) };
      },
    };
  }
}

export const aiGeneratorGateway: AIGeneratorGateway =
  new ProxyAIGeneratorGateway();
