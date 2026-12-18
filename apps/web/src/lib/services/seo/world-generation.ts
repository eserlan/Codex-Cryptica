import { BANNED_NAMES } from "generator-engine/public-npc";
import {
  buildAlienRacePrompt,
  generateAlienRaceLocal,
  parseAlienRaceResponse,
  type AlienRaceGeneratorOptions,
} from "generator-engine/public-alien-race";
import { generateAlienRaceStaged } from "generator-engine/alien-race-staged";
import type { StagedProgressStep } from "generator-engine/staged-progress";
import {
  buildConstellationPrompt,
  buildNightSkyPrompt,
  generateConstellationLocal,
  generateNightSkyLocal,
  parseConstellationResponse,
  parseNightSkyResponse,
  type ConstellationGeneratorOptions,
} from "generator-engine/public-constellation";
import {
  buildCreaturePrompt,
  generateCreatureLocal,
  parseCreatureResponse,
  type CreatureGeneratorOptions,
} from "generator-engine/public-creature";
import {
  buildStarSystemPrompt,
  generateStarSystemLocal,
  parseStarSystemResponse,
  type StarSystemGeneratorOptions,
} from "generator-engine/public-star-system";
import {
  buildWorldPrompt,
  generateWorldLocal,
  parseWorldResponse,
  type WorldGeneratorOptions,
} from "generator-engine/public-world";
import type { GeneratorOutput } from "./generator-helpers";

type RunWithAIFallback = (
  useAI: boolean | undefined,
  aiAttempt: () => Promise<GeneratorOutput>,
  local: () => GeneratorOutput,
  signal?: AbortSignal,
) => Promise<GeneratorOutput>;

export interface WorldGenerationDependencies {
  runWithAIFallback: RunWithAIFallback;
  runModel: (
    systemInstruction: string,
    userMessage: string,
    generationConfig?: undefined,
    emitPreview?: boolean,
    signal?: AbortSignal,
  ) => Promise<string>;
  getSessionContext: () => string;
  recentInputs: (generatorId: string) => string[];
  recordInputs: (generatorId: string, summary: string) => void;
  summarizeResolvedInputs: (resolved: object) => string;
  formatRecentInputsNote: (recentInputs: readonly string[]) => string;
  /** Show why a staged stage gave up (dev and staging only). */
  showStagedReasons?: boolean;
}

/** Owns the related world, astronomy, and creature generation workflows. */
export class WorldGenerationService {
  constructor(private readonly dependencies: WorldGenerationDependencies) {}

  async generateWorld(
    options: WorldGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...worldOptions } = options;
    return this.dependencies.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage } =
          buildWorldPrompt(worldOptions);
        const text = await this.dependencies.runModel(
          systemInstruction,
          userMessage,
        );
        return parseWorldResponse(text, [
          ...BANNED_NAMES,
          ...(worldOptions.avoidNames ?? []),
        ]) as GeneratorOutput;
      },
      () =>
        generateWorldLocal({
          ...worldOptions,
          avoidNames: [...BANNED_NAMES, ...(worldOptions.avoidNames ?? [])],
        }) as GeneratorOutput,
    );
  }

  async generateStarSystem(
    options: StarSystemGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...starSystemOptions } = options;
    return this.dependencies.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage } =
          buildStarSystemPrompt(starSystemOptions);
        const text = await this.dependencies.runModel(
          systemInstruction,
          userMessage,
        );
        return parseStarSystemResponse(text, [
          ...BANNED_NAMES,
          ...(starSystemOptions.avoidNames ?? []),
        ]) as GeneratorOutput;
      },
      () =>
        generateStarSystemLocal({
          ...starSystemOptions,
          avoidNames: [
            ...BANNED_NAMES,
            ...(starSystemOptions.avoidNames ?? []),
          ],
        }) as GeneratorOutput,
    );
  }

  async generateConstellation(
    options: ConstellationGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...constellationOptions } = options;
    const isNightSky = constellationOptions.mode === "night-sky";
    return this.dependencies.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage } = isNightSky
          ? buildNightSkyPrompt(constellationOptions)
          : buildConstellationPrompt(constellationOptions);
        const text = await this.dependencies.runModel(
          systemInstruction,
          userMessage,
        );
        const avoidNames = [
          ...BANNED_NAMES,
          ...(constellationOptions.avoidNames ?? []),
        ];
        return (
          isNightSky
            ? parseNightSkyResponse(text, avoidNames)
            : parseConstellationResponse(text, avoidNames)
        ) as GeneratorOutput;
      },
      () => {
        const avoidNames = [
          ...BANNED_NAMES,
          ...(constellationOptions.avoidNames ?? []),
        ];
        return (
          isNightSky
            ? generateNightSkyLocal({ ...constellationOptions, avoidNames })
            : generateConstellationLocal({
                ...constellationOptions,
                avoidNames,
              })
        ) as GeneratorOutput;
      },
    );
  }

  async generateAlienRace(
    options: AlienRaceGeneratorOptions & {
      useAI?: boolean;
      onProgress?: (steps: StagedProgressStep[]) => void;
      signal?: AbortSignal;
      /** `false` forces the one-pass route (baseline, tests). */
      staged?: boolean;
    } = {},
  ): Promise<GeneratorOutput> {
    const {
      useAI,
      onProgress,
      signal,
      staged = true,
      ...alienRaceOptions
    } = options;
    const avoidNames = [
      ...BANNED_NAMES,
      ...(alienRaceOptions.avoidNames ?? []),
    ];
    return this.dependencies.runWithAIFallback(
      useAI,
      async () => {
        if (staged) {
          // The staged route adds the shared banned names itself; passing
          // them here would list them in every prompt as campaign names.
          const stagedResult = await this.tryStagedAlienRace(
            alienRaceOptions,
            onProgress,
            signal,
          );
          if (stagedResult) return stagedResult;
        }
        const { systemInstruction, userMessage } =
          buildAlienRacePrompt(alienRaceOptions);
        const text = await this.dependencies.runModel(
          systemInstruction,
          userMessage,
          undefined,
          true,
          signal,
        );
        return parseAlienRaceResponse(text, avoidNames) as GeneratorOutput;
      },
      () =>
        generateAlienRaceLocal({
          ...alienRaceOptions,
          avoidNames,
        }) as GeneratorOutput,
      signal,
    );
  }

  /** The staged route, or null to fall back to one pass. Rethrows cancellation. */
  private async tryStagedAlienRace(
    options: AlienRaceGeneratorOptions,
    onProgress: ((steps: StagedProgressStep[]) => void) | undefined,
    signal: AbortSignal | undefined,
  ): Promise<GeneratorOutput | null> {
    try {
      return (await generateAlienRaceStaged(options, {
        signal,
        onProgress,
        showReasons: this.dependencies.showStagedReasons,
        complete: (instruction, message) =>
          this.dependencies.runModel(
            instruction,
            message,
            undefined,
            true,
            signal,
          ),
      })) as GeneratorOutput | null;
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      return null;
    }
  }

  async generateCreature(
    options: CreatureGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...creatureOptions } = options;
    const historyNote = this.dependencies.formatRecentInputsNote(
      this.dependencies.recentInputs("creature"),
    );
    const sessionContext = [this.dependencies.getSessionContext(), historyNote]
      .filter(Boolean)
      .join("\n\n");
    return this.dependencies.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildCreaturePrompt(creatureOptions, sessionContext);
        const text = await this.dependencies.runModel(
          systemInstruction,
          userMessage,
        );
        this.dependencies.recordInputs(
          "creature",
          this.dependencies.summarizeResolvedInputs(resolved),
        );
        return parseCreatureResponse(text, resolved) as GeneratorOutput;
      },
      () =>
        generateCreatureLocal({
          ...creatureOptions,
          avoidNames: [...BANNED_NAMES, ...(creatureOptions.avoidNames ?? [])],
        }) as GeneratorOutput,
    );
  }
}
