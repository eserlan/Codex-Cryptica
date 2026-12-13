import type {
  AIGeneratorGateway,
  CampaignGeneratorDefinition,
  GeneratedDraft,
  GeneratorRunRequest,
} from "./campaign-generator-types";
import {
  contextChain,
  isTitleBanned,
  magicSystemCampaignContext,
} from "./campaign-generator-registry";
import { completeText } from "./campaign-generator-service-core";
import {
  buildMagicSystemPrompt,
  extractMagicSystemNames,
  tryParseMagicSystemResponse,
} from "./public-magic-system";

export async function generateCampaignMagicSystemWithAI(
  gateway: AIGeneratorGateway,
  generator: CampaignGeneratorDefinition,
  request: GeneratorRunRequest,
  bannedNames: Set<string>,
  signal?: AbortSignal,
): Promise<GeneratedDraft | null> {
  const options = {
    ...(request.options ?? {}),
    genre: String(
      request.options?.genre ??
        request.vaultContext?.themeName ??
        "Classic Fantasy",
    ),
    campaignContext: magicSystemCampaignContext(request),
    avoidNames: [...bannedNames],
  };
  const prompt = buildMagicSystemPrompt(options, contextChain(request));

  try {
    const raw = await gateway.complete(
      prompt.userMessage,
      prompt.systemInstruction,
      { interaction: request.interaction, signal },
    );
    const output = tryParseMagicSystemResponse(
      completeText(raw),
      prompt.resolved,
    );
    if (!output) return null;
    if (isTitleBanned(output.title, bannedNames)) return null;
    for (const name of extractMagicSystemNames(output)) {
      bannedNames.add(name);
    }
    return generator.mapOutputToDraft(
      {
        title: output.title,
        summary: output.summary ?? "",
        content: output.content,
        lore: output.lore,
        labels: output.labels,
        connections: output.connections,
        magicSystem: output.magicSystem,
      },
      request,
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}
