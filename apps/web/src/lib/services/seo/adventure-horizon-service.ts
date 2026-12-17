/**
 * Web DI wrapper around `@codex/generator-engine` progressive Horizon expansion.
 */

import {
  expandAdventureHorizonTarget,
  type AdventureExpandResult,
  type AdventureExpandTarget,
  type AdventureScenarioDocument,
} from "generator-engine/adventure";
import { LANGUAGE_GENERATION_CONFIG } from "./generator-ai-transport";

export interface AdventureHorizonDependencies {
  runModel: (
    systemInstruction: string,
    userMessage: string,
    generationConfig?: typeof LANGUAGE_GENERATION_CONFIG,
    emitPreview?: boolean,
    signal?: AbortSignal,
  ) => Promise<string>;
  isAIAllowed: () => boolean;
}

export interface ExpandHorizonServiceOptions {
  useAI?: boolean;
  partyChoices?: string;
  signal?: AbortSignal;
}

export class AdventureHorizonService {
  constructor(private readonly dependencies: AdventureHorizonDependencies) {}

  expandHorizonTarget(
    doc: AdventureScenarioDocument,
    target: AdventureExpandTarget,
    options: ExpandHorizonServiceOptions = {},
  ): Promise<AdventureExpandResult> {
    const canUseAI = Boolean(options.useAI) && this.dependencies.isAIAllowed();
    return expandAdventureHorizonTarget(doc, target, {
      useAI: canUseAI,
      partyChoices: options.partyChoices,
      signal: options.signal,
      complete: canUseAI
        ? (systemInstruction, userMessage) =>
            this.dependencies.runModel(
              systemInstruction,
              userMessage,
              LANGUAGE_GENERATION_CONFIG,
              false,
              options.signal,
            )
        : undefined,
    });
  }
}
