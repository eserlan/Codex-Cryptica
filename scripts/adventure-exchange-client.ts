/** Adapter confined to evaluation harnesses; the production parser and reducer remain unchanged. */
import type { AdventureAIClient } from "../packages/ai-engine/src/adventure-generation.types";
import { adventureTurnResponseSchema } from "../packages/ai-engine/src/adventure-response-schema";
import {
  ExchangeAliases,
  normalizeSparseResponse,
  prepareExchangeRequest,
  type ExchangeArm,
} from "./adventure-exchange-codec";

interface ContentEnvelope {
  contents: [{ role: string; parts: [{ text: string }] }];
  generationConfig?: Record<string, unknown>;
}
type InteractionParams = Parameters<
  NonNullable<AdventureAIClient["sendInteraction"]>
>[0];
type Model = Awaited<ReturnType<AdventureAIClient["getModel"]>>;

function isTurnInstruction(instruction: string): boolean {
  return instruction.includes(JSON.stringify(adventureTurnResponseSchema));
}

function validatePart(content: ContentEnvelope["contents"][0]): void {
  if (content.parts.length !== 1 || typeof content.parts[0].text !== "string")
    throw new Error("Unexpected experimental content part");
}

function contentEnvelope(input: unknown): ContentEnvelope {
  const envelope = input as ContentEnvelope;
  if (envelope.contents?.length !== 1)
    throw new Error("Unexpected experimental content envelope");
  validatePart(envelope.contents[0]);
  return envelope;
}

function transformConfig(
  config: Record<string, unknown> | undefined,
  schema: unknown,
) {
  if (!config || schema === undefined) return config;
  return { ...config, responseSchema: schema };
}

function transformContent(
  input: unknown,
  instruction: string,
  arm: ExchangeArm,
  aliases: ExchangeAliases,
) {
  const envelope = contentEnvelope(input);
  const content = envelope.contents[0];
  const part = content.parts[0];
  const prepared = prepareExchangeRequest(
    {
      input: part.text,
      instruction,
      schema: envelope.generationConfig?.responseSchema,
    },
    arm,
    aliases,
  );
  return {
    ...envelope,
    contents: [{ ...content, parts: [{ ...part, text: prepared.input }] }],
    generationConfig: transformConfig(
      envelope.generationConfig,
      prepared.schema,
    ),
  };
}

function wrapModel(
  model: Model,
  instruction: string,
  arm: ExchangeArm,
  aliases: ExchangeAliases,
): Model {
  const normalize = arm === "sparse-output" && isTurnInstruction(instruction);
  return {
    async generateContent(input, options) {
      const result = await model.generateContent(
        transformContent(input, instruction, arm, aliases),
        options,
      );
      return normalize
        ? {
            ...result,
            response: {
              ...result.response,
              text: () => normalizeSparseResponse(result.response.text()),
            },
          }
        : result;
    },
  };
}

function prepareInteraction(
  params: InteractionParams,
  arm: ExchangeArm,
  aliases: ExchangeAliases,
) {
  const { systemInstruction: instruction = "", generationConfig } = params;
  const prepared = prepareExchangeRequest(
    {
      input: params.input,
      instruction,
      schema: generationConfig?.responseSchema,
    },
    arm,
    aliases,
  );
  return {
    ...params,
    input: prepared.input,
    systemInstruction: prepared.instruction,
    generationConfig: transformConfig(generationConfig, prepared.schema),
  };
}

function wrapInteraction(
  send: NonNullable<AdventureAIClient["sendInteraction"]>,
  arm: ExchangeArm,
  aliases: ExchangeAliases,
) {
  return async (params: InteractionParams) => {
    const result = await send(prepareInteraction(params, arm, aliases));
    return arm === "sparse-output" &&
      isTurnInstruction(params.systemInstruction ?? "")
      ? { ...result, text: normalizeSparseResponse(result.text) }
      : result;
  };
}

export function exchangeClient(
  client: AdventureAIClient,
  arm: ExchangeArm,
): AdventureAIClient {
  if (arm === "baseline") return client;
  const aliases = new ExchangeAliases();
  return {
    async getModel(apiKey, modelName, systemInstruction = "") {
      const scope = isTurnInstruction(systemInstruction)
        ? aliases
        : new ExchangeAliases();
      const prepared = prepareExchangeRequest(
        { input: "{}", instruction: systemInstruction },
        arm,
        scope,
      );
      const model = await client.getModel(
        apiKey,
        modelName,
        prepared.instruction,
      );
      return wrapModel(model, systemInstruction, arm, scope);
    },
    sendInteraction: client.sendInteraction
      ? wrapInteraction(client.sendInteraction.bind(client), arm, aliases)
      : undefined,
  };
}
