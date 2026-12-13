import {
  buildSocialHubPrompt,
  parseSocialHubResponse,
  generateSocialHubLocal,
  buildTavernPrompt,
  parseTavernResponse,
  generateTavernLocal,
  type SocialHubGeneratorOptions,
  type TavernGeneratorOptions,
} from "generator-engine/public-social-hub";
import {
  buildOriginPrompt,
  parseOriginResponse,
  generateOriginLocal,
  type OriginGeneratorOptions,
} from "generator-engine/public-origin";
import {
  buildCouncilVoteFoundationPrompt,
  runCouncilVoteStaged,
  generateCouncilVoteLocal,
  extractCouncilVoteNames,
  type CouncilVoteGeneratorOptions,
} from "generator-engine/public-council-vote";
import {
  buildHeistPrompt,
  generateHeistLocal,
  extractHeistNames,
  type HeistGeneratorOptions,
} from "generator-engine/public-heist";
import {
  generateHeistStaged,
  heistStatsLog,
} from "generator-engine/heist-staged";
import { generateConceptSeed } from "generator-engine/concept-seed";
import {
  buildSecretSocietyPrompt,
  parseSecretSocietyResponse,
  generateSecretSocietyLocal,
  type SecretSocietyGeneratorOptions,
} from "generator-engine/public-secret-society";
import {
  buildKingdomPrompt,
  parseKingdomResponse,
  generateKingdomLocal,
  type KingdomGeneratorOptions,
} from "generator-engine/public-kingdom";
import {
  buildNationPrompt,
  parseNationResponse,
  generateNationLocal,
  type NationGeneratorOptions,
} from "generator-engine/public-nation";
import {
  buildPantheonPrompt,
  parsePantheonResponse,
  generatePantheonLocal,
  type PantheonGeneratorOptions,
} from "generator-engine/public-pantheon";
import {
  buildNamesPrompt,
  parseNamesResponse,
  generateNamesLocal,
  type NamesGeneratorOptions,
} from "generator-engine/public-names";
import {
  buildShipPrompt,
  parseShipResponse,
  generateShipLocal,
  type ShipGeneratorOptions,
} from "generator-engine/public-ship";
import {
  buildLanguagePrompt,
  generateLanguageLocal,
  type LanguageGeneratorOptions,
  languageConfig,
} from "generator-engine/public-language";
import {
  buildNewsSheetPrompt,
  parseNewsSheetResponse,
  generateNewsSheetLocal,
  type NewsSheetGeneratorOptions,
} from "generator-engine/public-news-sheet";
import {
  buildMagicSystemPrompt,
  extractMagicSystemNames,
  generateMagicSystemLocal,
  tryParseMagicSystemResponse,
  type MagicSystemGeneratorOptions,
} from "generator-engine/public-magic-system";
import { type OneShotProgressStep } from "generator-engine/one-shot-staged";
import { getSessionContext } from "./session-context";
import {
  generationInputHistoryStore,
  generationNameHistoryStore,
  generationSeedHistoryStore,
  summarizeResolvedInputs,
  formatRecentInputsNote,
} from "./generation-input-history";
import { runLanguageGenerationWithRepair } from "./language-generation-repair";
import { runSeoHeistGeneration } from "./heist-generation-orchestration";

import type { GeneratorOutput } from "./generator-helpers";

import { GeneratorEngineCore } from "./generator-engine-core";

type GeneratedConceptSeed = NonNullable<
  Awaited<ReturnType<typeof generateConceptSeed>>
>;

export class GeneratorEngineWorldbuilding extends GeneratorEngineCore {
  async generateHeist(
    options: HeistGeneratorOptions & {
      useAI?: boolean;
      onProgress?: (steps: OneShotProgressStep[]) => void;
      signal?: AbortSignal;
      staged?: boolean;
    } = {},
  ): Promise<GeneratorOutput> {
    const {
      useAI,
      onProgress,
      signal,
      staged = true,
      ...heistOptions
    } = options;
    const recentInputs = generationInputHistoryStore.recent("heist");
    const recentNames = generationNameHistoryStore.recent("heist");
    const recentSeeds = generationSeedHistoryStore.recent("heist");
    const combinedAvoid = [
      ...new Set([...(heistOptions.avoidNames ?? []), ...recentNames]),
    ];

    return this.runWithAIFallback(
      useAI,
      // fallow-ignore-next-line complexity
      async () => {
        let seed = heistOptions.seed ?? null;
        if (!seed) {
          try {
            seed = await generateConceptSeed(
              {
                genre: heistOptions.genre ?? "Classic Fantasy",
                tone: "Tense",
                domain: "heist",
                subType: heistOptions.heistType,
                context: getSessionContext(),
                recent: recentSeeds,
                avoidTropes: [
                  "gem in a mansion vault",
                  "laser grid corridor",
                  "stealing from an eccentric art collector",
                  "sleeping guard with brass key",
                ],
              },
              {
                complete: async (instruction, message) => {
                  if (signal?.aborted) {
                    throw (
                      signal.reason ??
                      new DOMException(
                        "The operation was aborted",
                        "AbortError",
                      )
                    );
                  }
                  return this.runModel(
                    instruction,
                    message,
                    undefined,
                    true,
                    signal,
                  );
                },
                signal,
              },
            );
            generationSeedHistoryStore.record("heist", seed);
          } catch (err) {
            if (signal?.aborted) throw err;
            // Seed failure is non-blocking
          }
        }

        const prompt = buildHeistPrompt(
          { ...heistOptions, avoidNames: combinedAvoid, seed },
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        const { resolved } = prompt;
        generationInputHistoryStore.record(
          "heist",
          summarizeResolvedInputs(resolved),
        );
        if (signal?.aborted) {
          throw (
            signal.reason ??
            new DOMException("The operation was aborted", "AbortError")
          );
        }
        if (staged !== false) {
          try {
            const stagedResult = await generateHeistStaged(
              prompt,
              { ...heistOptions, avoidNames: combinedAvoid },
              {
                signal,
                seed,
                onProgress,
                onStats: (stats) => {
                  if (import.meta.env.DEV) {
                    console.debug("[HeistStagedStats]", heistStatsLog(stats));
                  }
                },
                complete: async (instruction, message) => {
                  if (signal?.aborted) {
                    throw (
                      signal.reason ??
                      new DOMException(
                        "The operation was aborted",
                        "AbortError",
                      )
                    );
                  }
                  return this.runModel(
                    instruction,
                    message,
                    undefined,
                    true,
                    signal,
                  );
                },
              },
            );
            if (stagedResult) {
              const names = extractHeistNames(stagedResult.output);
              generationNameHistoryStore.record("heist", names);
              return stagedResult.output;
            }
          } catch (err) {
            if (signal?.aborted) throw err;
            if (err instanceof DOMException && err.name === "AbortError") {
              throw err;
            }
            // Unexpected errors fall through to the one-pass route
          }
        }
        const onePassOutput = await runSeoHeistGeneration(
          prompt,
          this.startChat.bind(this),
          this.sendChatMessage.bind(this),
        );
        const names = extractHeistNames(onePassOutput);
        generationNameHistoryStore.record("heist", names);
        return onePassOutput;
      },
      () => {
        const local = generateHeistLocal({
          ...heistOptions,
          avoidNames: combinedAvoid,
        });
        const names = extractHeistNames(local);
        generationNameHistoryStore.record("heist", names);
        return local;
      },
      signal,
    );
  }

  async generateCouncilVote(
    options: CouncilVoteGeneratorOptions & {
      useAI?: boolean;
      onProgress?: (steps: OneShotProgressStep[]) => void;
      signal?: AbortSignal;
    } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, onProgress, signal, ...councilVoteOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("council-vote");
    const recentNames = generationNameHistoryStore.recent("council-vote");
    const recentSeeds = generationSeedHistoryStore.recent("council-vote");
    const combinedAvoid = [
      ...new Set([...(councilVoteOptions.avoidNames ?? []), ...recentNames]),
    ];

    return this.runWithAIFallback(
      useAI,
      async () => {
        const seed = await this.generateCouncilVoteSeed(
          councilVoteOptions,
          recentSeeds,
          signal,
        );

        const prompt = buildCouncilVoteFoundationPrompt(
          { ...councilVoteOptions, avoidNames: combinedAvoid, seed },
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "council-vote",
          summarizeResolvedInputs(prompt.resolved),
        );
        if (signal?.aborted) {
          throw (
            signal.reason ??
            new DOMException("The operation was aborted", "AbortError")
          );
        }
        const chat = await this.startChat(prompt.systemInstruction);
        const output = await runCouncilVoteStaged(prompt, {
          send: (message) => this.sendChatMessage(chat, message, signal),
          onProgress,
          signal,
        });
        if (!output) {
          throw new Error(
            "Council Vote staged generation returned no usable draft.",
          );
        }
        const names = extractCouncilVoteNames(output);
        generationNameHistoryStore.record("council-vote", names);
        return output;
      },
      () => {
        const local = generateCouncilVoteLocal({
          ...councilVoteOptions,
          avoidNames: combinedAvoid,
        });
        const names = extractCouncilVoteNames(local);
        generationNameHistoryStore.record("council-vote", names);
        return local;
      },
      signal,
    );
  }

  private async generateCouncilVoteSeed(
    options: CouncilVoteGeneratorOptions,
    recentSeeds: readonly GeneratedConceptSeed[],
    signal?: AbortSignal,
  ): Promise<GeneratedConceptSeed | null> {
    if (options.seed) return options.seed;
    try {
      const seed = await generateConceptSeed(
        {
          genre: options.genre ?? "Classic Fantasy",
          tone: options.tone ?? "Grounded",
          domain: "council-vote",
          context: getSessionContext(),
          recent: recentSeeds,
          avoidTropes: [
            "simple monetary bribe",
            "evil tax increase vote",
            "predictable tie-breaker vote",
            "fetch quest for a lost signet ring",
          ],
        },
        {
          complete: (instruction, message) =>
            this.runModel(instruction, message, undefined, true, signal),
          signal,
        },
      );
      generationSeedHistoryStore.record("council-vote", seed);
      return seed;
    } catch (error) {
      if (signal?.aborted) throw error;
      // Seed failure is non-blocking.
      return null;
    }
  }

  async generateSecretSociety(
    options: SecretSocietyGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...secretSocietyOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("secret-society");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildSecretSocietyPrompt(
            secretSocietyOptions,
            getSessionContext() + formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "secret-society",
          summarizeResolvedInputs(resolved),
        );
        return parseSecretSocietyResponse(
          await this.runModel(systemInstruction, userMessage),
          resolved,
        );
      },
      () => generateSecretSocietyLocal(secretSocietyOptions),
    );
  }

  async generateOrigin(
    options: OriginGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...originOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("origin");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } = buildOriginPrompt(
          originOptions,
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "origin",
          summarizeResolvedInputs(resolved),
        );
        return parseOriginResponse(
          await this.runModel(systemInstruction, userMessage),
          resolved,
        );
      },
      () => generateOriginLocal(originOptions),
    );
  }

  /** Name generation delegates to the generator-engine package (#1351). */
  async generateNames(
    options: NamesGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...nameOptions } = options;
    return this.runWithAIFallback(
      useAI,
      async () => {
        // buildNamesPrompt has no sessionContext param, so this is track-only
        // (no variety feedback into the prompt).
        const { systemInstruction, userMessage, resolved } =
          buildNamesPrompt(nameOptions);
        generationInputHistoryStore.record(
          "names",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseNamesResponse(text, resolved);
      },
      () => generateNamesLocal(nameOptions),
    );
  }

  async generateSocialHub(
    options: SocialHubGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...hubOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("social-hub");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildSocialHubPrompt(
            hubOptions,
            getSessionContext() + formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "social-hub",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseSocialHubResponse(text);
      },
      () => generateSocialHubLocal(hubOptions),
    );
  }

  async generateTavern(
    options: TavernGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...tavernOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("tavern");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } = buildTavernPrompt(
          tavernOptions,
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "tavern",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseTavernResponse(text);
      },
      () => generateTavernLocal(tavernOptions),
    );
  }

  async generateKingdom(
    options: KingdomGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...kingdomOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("kingdom");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } = buildKingdomPrompt(
          kingdomOptions,
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "kingdom",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseKingdomResponse(text);
      },
      () => generateKingdomLocal(kingdomOptions),
    );
  }

  /** Nation generation delegates to the generator-engine package (#1351). */
  async generateNation(
    options: NationGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...nationOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("nation");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } = buildNationPrompt(
          nationOptions,
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "nation",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseNationResponse(text);
      },
      () => generateNationLocal(nationOptions),
    );
  }

  /** Pantheon generation delegates to the generator-engine package (#1351). */
  async generatePantheon(
    options: PantheonGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...pantheonOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("pantheon");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildPantheonPrompt(
            pantheonOptions,
            getSessionContext() + formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "pantheon",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parsePantheonResponse(text, resolved);
      },
      () => generatePantheonLocal(pantheonOptions),
    );
  }

  /** Ship generation delegates to the generator-engine package (#1500). */
  async generateShip(
    options: ShipGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...shipOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("ship");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } = buildShipPrompt(
          shipOptions,
          getSessionContext() + formatRecentInputsNote(recentInputs),
        );
        generationInputHistoryStore.record(
          "ship",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseShipResponse(text, resolved);
      },
      () => generateShipLocal(shipOptions),
    );
  }

  async generateLanguage(
    options: Partial<LanguageGeneratorOptions> & {
      useAI?: boolean;
      campaignContext?: string;
    } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...rest } = options;
    const langOptions = {
      genre: rest.genre || languageConfig.genres[0],
      tone: rest.tone || languageConfig.tones[0],
      role: rest.role || languageConfig.roles[0],
      structure: rest.structure || languageConfig.structures[0],
      context: rest.context || rest.campaignContext || "",
    };
    const recentInputs = generationInputHistoryStore.recent("language");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildLanguagePrompt(
            langOptions,
            getSessionContext({ excludeLanguageDrafts: true }) +
              formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "language",
          summarizeResolvedInputs(resolved),
        );
        const expected = {
          genre: resolved.genre,
          tone: resolved.tone,
          role: resolved.role,
          structure: resolved.structure,
          ...(resolved.context ? { worldContext: resolved.context } : {}),
        };
        return runLanguageGenerationWithRepair({
          systemInstruction,
          userMessage,
          expected,
          bannedNames: resolved.bannedNames ?? [],
          runModel: (instruction, message, config) =>
            this.runModel(instruction, message, config),
        });
      },
      () => generateLanguageLocal(langOptions),
    );
  }

  /** News Sheet generation delegates to the generator-engine package (#1639). */
  async generateNewsSheet(
    options: NewsSheetGeneratorOptions & { useAI?: boolean } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, ...sheetOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("news-sheet");
    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildNewsSheetPrompt(
            sheetOptions,
            getSessionContext() + formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "news-sheet",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(systemInstruction, userMessage);
        return parseNewsSheetResponse(text);
      },
      () => generateNewsSheetLocal(sheetOptions),
    );
  }

  /** Magic system generation delegates to generator-engine (#5694). */
  async generateMagicSystem(
    options: MagicSystemGeneratorOptions & {
      useAI?: boolean;
      signal?: AbortSignal;
    } = {},
  ): Promise<GeneratorOutput> {
    const { useAI, signal, ...magicOptions } = options;
    const recentInputs = generationInputHistoryStore.recent("magic-system");
    const recentNames = generationNameHistoryStore.recent("magic-system");
    const combinedAvoid = [
      ...new Set([...(magicOptions.avoidNames ?? []), ...recentNames]),
    ];

    return this.runWithAIFallback(
      useAI,
      async () => {
        const { systemInstruction, userMessage, resolved } =
          buildMagicSystemPrompt(
            { ...magicOptions, avoidNames: combinedAvoid },
            getSessionContext() + formatRecentInputsNote(recentInputs),
          );
        generationInputHistoryStore.record(
          "magic-system",
          summarizeResolvedInputs(resolved),
        );
        const text = await this.runModel(
          systemInstruction,
          userMessage,
          undefined,
          false,
          signal,
        );
        const parsed = tryParseMagicSystemResponse(text, resolved);
        if (!parsed) {
          throw new Error("Invalid AI magic system response");
        }
        generationNameHistoryStore.record(
          "magic-system",
          extractMagicSystemNames(parsed),
        );
        return parsed;
      },
      () => {
        const local = generateMagicSystemLocal({
          ...magicOptions,
          avoidNames: combinedAvoid,
        });
        generationNameHistoryStore.record(
          "magic-system",
          extractMagicSystemNames(local),
        );
        return local;
      },
      signal,
    );
  }
}
