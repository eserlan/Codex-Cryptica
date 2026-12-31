import { isTitleBanned } from "./campaign-generator-registry";
import {
  assertValidLanguageFallback,
  LanguageGenerationError,
} from "./campaign-generator-language";
import type {
  CampaignGeneratorDefinition,
  GeneratedDraft,
  GeneratorOutput,
  GeneratorRunRequest,
} from "./campaign-generator-types";
import {
  ensureUnbannedOneShotTitle,
  isOneShotTitleBanned,
} from "./one-shot-stage-context";
import { oneShotToOutput } from "./public-one-shot";

const MAX_LOCAL_TITLE_ATTEMPTS = 5;

function withUnbannedOneShotTitle(
  output: GeneratorOutput,
  request: GeneratorRunRequest,
  bannedNames: Set<string>,
): GeneratorOutput {
  const safeTitle = ensureUnbannedOneShotTitle(
    output.title,
    request,
    bannedNames,
  );
  if (!safeTitle) {
    throw new Error(
      "Unable to generate a unique one-shot title; all candidate titles collide with existing entries.",
    );
  }
  if (!output.oneShot) return { ...output, title: safeTitle };
  const rerendered = oneShotToOutput({ ...output.oneShot, title: safeTitle });
  return {
    ...output,
    title: rerendered.title,
    summary: rerendered.summary ?? output.summary,
    content: rerendered.content,
    lore: rerendered.lore,
    oneShot: rerendered.oneShot,
  };
}

/** The table-based draft used when AI is off, unavailable or failed. */
export function generateLocalDraft(
  generator: CampaignGeneratorDefinition,
  request: GeneratorRunRequest,
  bannedNames: Set<string>,
): GeneratedDraft {
  let output: GeneratorOutput;
  try {
    output = generator.generate(request);
  } catch (error) {
    if (request.generatorId === "language") {
      throw new LanguageGenerationError(
        "The local language generator could not produce a valid profile. Please try again.",
      );
    }
    throw error;
  }
  if (request.generatorId === "language") {
    assertValidLanguageFallback(output, bannedNames);
    return generator.mapOutputToDraft(output, request);
  }
  const isBanned = (title: string) =>
    request.generatorId === "one-shot"
      ? isOneShotTitleBanned(title, request, bannedNames)
      : isTitleBanned(title, bannedNames);
  for (
    let attempt = 0;
    attempt < MAX_LOCAL_TITLE_ATTEMPTS && isBanned(output.title);
    attempt++
  ) {
    output = generator.generate(request);
  }
  if (request.generatorId === "one-shot" && isBanned(output.title)) {
    output = withUnbannedOneShotTitle(output, request, bannedNames);
  }
  return generator.mapOutputToDraft(output, request);
}
