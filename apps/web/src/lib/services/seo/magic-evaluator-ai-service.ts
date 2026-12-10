import { classifyApiError } from "@codex/ai-engine/api-error-classifier";
import {
  MAGIC_EVALUATOR_SYSTEM_INSTRUCTION,
  buildMagicEvaluatorAiPrompt,
  hasMagicEvaluationContent,
  parseMagicEvaluatorAiResponse,
  type MagicEvaluation,
  type MagicSystemAiCritique,
} from "generator-engine/magic-evaluator";
import {
  GeneratorAITransport,
  LANGUAGE_GENERATION_CONFIG,
} from "./generator-ai-transport";

export interface MagicEvaluatorAiTransport {
  runModel(
    systemInstruction: string,
    userMessage: string,
    generationConfig?: typeof LANGUAGE_GENERATION_CONFIG,
    emitPreview?: boolean,
    signal?: AbortSignal,
  ): Promise<string>;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  return (
    signal?.aborted === true ||
    (err !== null &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "AbortError")
  );
}

export class MagicEvaluatorAiService {
  constructor(private readonly transport: MagicEvaluatorAiTransport) {}

  async critique(
    evaluation: MagicEvaluation,
    signal?: AbortSignal,
  ): Promise<MagicSystemAiCritique> {
    if (!hasMagicEvaluationContent(evaluation)) {
      throw new Error(
        "Add a system name, premise, or dimension notes before asking for an AI second opinion.",
      );
    }

    let raw: string;
    try {
      raw = await this.transport.runModel(
        MAGIC_EVALUATOR_SYSTEM_INSTRUCTION,
        buildMagicEvaluatorAiPrompt(evaluation),
        LANGUAGE_GENERATION_CONFIG,
        false,
        signal,
      );
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      const classified = classifyApiError(error);
      const userSafeMessage =
        classified.type === "unknown"
          ? "The optional AI check is unavailable right now. Your local evaluation is untouched — please try again."
          : classified.message;
      throw new Error(userSafeMessage, { cause: error });
    }

    return parseMagicEvaluatorAiResponse(raw);
  }
}

export function createMagicEvaluatorAiService(
  transport: MagicEvaluatorAiTransport = new GeneratorAITransport(),
): MagicEvaluatorAiService {
  return new MagicEvaluatorAiService(transport);
}
