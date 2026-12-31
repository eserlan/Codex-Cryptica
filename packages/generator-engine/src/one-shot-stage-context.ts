import { avoidNamesExcludingContext } from "./campaign-context";
import type {
  GeneratorRunRequest,
  GeneratorVaultContext,
  VaultContextEntityExcerpt,
} from "./campaign-generator-types";
import { renderLanguageProfilePrompt } from "./language-profile";
import {
  bannedNamesInstruction,
  cultureNamingInstruction,
  findOverusedNamePatterns,
  isTitleBanned,
  nameExamplesInstruction,
  overusedPatternsInstruction,
} from "./naming-policy";
import type { OneShotGeneratorOptions } from "./one-shot-types";
import { themeIdToLabel } from "./theme-id-labels";

const MAX_NEIGHBORS = 5;
const MAX_WORLD_SAMPLE = 6;
const MAX_COMPACT_INSTRUCTION_CHARS = 320;

export interface OneShotStageVaultBlocks {
  core: string;
  compact: string;
}

function optionText(request: GeneratorRunRequest, key: string): string {
  const value = request.options?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function positiveOptionNumber(
  request: GeneratorRunRequest,
  key: string,
): number | undefined {
  const value = Number(request.options?.[key]);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Map an in-app campaign generator request to pure one-shot options. */
export function oneShotOptionsFromRequest(
  request: GeneratorRunRequest,
): OneShotGeneratorOptions {
  const explicitGenre = optionText(request, "genre");
  const themeGenre =
    themeIdToLabel[request.themeId] ??
    (request.themeId !== "workspace"
      ? request.vaultContext?.themeName
      : undefined);

  return {
    genre: explicitGenre || themeGenre || undefined,
    system: optionText(request, "system") || undefined,
    durationHours: positiveOptionNumber(request, "durationHours"),
    partySize: positiveOptionNumber(request, "partySize"),
    partyLevel: optionText(request, "partyLevel") || undefined,
    emphasis: optionText(request, "emphasis") || undefined,
    structure: optionText(request, "structure") || undefined,
    tone: optionText(request, "tone") || undefined,
    premise: optionText(request, "premise") || undefined,
    boundaries: optionText(request, "boundaries") || undefined,
    campaignContext: optionText(request, "campaignContext") || undefined,
  };
}

function boundedEntities(ctx: GeneratorVaultContext | undefined) {
  const neighbors = (ctx?.neighbors ?? []).slice(0, MAX_NEIGHBORS);
  const worldSample = (ctx?.worldSample ?? []).slice(0, MAX_WORLD_SAMPLE);
  const all = [
    ...(ctx?.sourceEntity ? [ctx.sourceEntity] : []),
    ...neighbors,
    ...worldSample,
  ];
  return { source: ctx?.sourceEntity, neighbors, worldSample, all };
}

function visibilityTag(entity: VaultContextEntityExcerpt): string {
  return entity.visibility === "hidden" ? " (GM-only)" : "";
}

function formatExcerptLine(entity: VaultContextEntityExcerpt): string {
  const excerpt = entity.contentExcerpt || entity.loreExcerpt || "";
  return `- ${entity.title} (${entity.type})${visibilityTag(entity)}: ${excerpt}`;
}

function formatInstructions(
  request: GeneratorRunRequest,
  source?: VaultContextEntityExcerpt,
): string {
  const inst = request.instructions?.trim();
  if (!inst) return "";
  const relational = source
    ? ` General relationship references refer to "${source.title}".`
    : "";
  return `[HIGHEST PRIORITY — User instructions, override defaults]\n${inst}\nFollow these instructions first while staying consistent with the world below.${relational}`;
}

function formatThemeAndDate(ctx?: GeneratorVaultContext): string[] {
  if (!ctx) return [];
  const lines: string[] = [];
  if (ctx.themeName && ctx.themeId !== "workspace") {
    const desc = ctx.themeDescription ? ` — ${ctx.themeDescription}` : "";
    const genre = themeIdToLabel[ctx.themeId ?? ""];
    lines.push(`World Theme: ${ctx.themeName}${desc}`);
    if (genre && genre !== "Classic Fantasy") {
      lines.push(
        `Genre: ${genre}. Keep names, technology, factions and tone in this genre.`,
      );
    }
  }
  if (ctx.currentDate) {
    lines.push(
      `Current campaign date: ${ctx.currentDate}. Place the adventure here with no anachronisms.`,
    );
  }
  return lines;
}

function formatGroundedEntities(
  source: VaultContextEntityExcerpt | undefined,
  neighbors: VaultContextEntityExcerpt[],
  worldSample: VaultContextEntityExcerpt[],
): string[] {
  const lines: string[] = [];
  if (source) {
    lines.push(
      `Source Entity (anchor the adventure here):\n${formatExcerptLine(source)}`,
    );
    if (source.loreExcerpt) lines.push(`  Lore: ${source.loreExcerpt}`);
  }
  if (neighbors.length) {
    lines.push(
      `Connected Entities:\n${neighbors.map(formatExcerptLine).join("\n")}`,
    );
  }
  if (worldSample.length) {
    lines.push(
      `Existing World Entities (reuse established names; do not rename them):\n${worldSample.map(formatExcerptLine).join("\n")}`,
    );
  }
  if (lines.length) {
    lines.push(
      "Preserve exact canonical names from the established entities above when referencing or reusing them.",
    );
  }
  return lines;
}

function formatSelectedLanguageLines(
  lang: NonNullable<GeneratorVaultContext["selectedLanguage"]>,
  compactOnly: boolean,
): string[] {
  if (compactOnly) {
    return [`Primary Language — ${lang.title}: keep established terminology.`];
  }
  const rules = lang.languageProfile
    ? renderLanguageProfilePrompt(lang.languageProfile)
    : `Notes: ${lang.loreExcerpt || lang.contentExcerpt || ""}`;
  return [`Primary Language — ${lang.title}:\n${rules}`];
}

function formatCultureNamingLines(
  ctx: GeneratorVaultContext,
  compactOnly: boolean,
): string[] {
  const lines = [
    cultureNamingInstruction(ctx.cultureNaming),
    nameExamplesInstruction(ctx.nameExamples ?? []),
  ];
  if (compactOnly) return lines.filter(Boolean);
  const patterns =
    ctx.overusedNamePatterns ??
    findOverusedNamePatterns(ctx.existingTitles ?? []);
  return [...lines, overusedPatternsInstruction(patterns)].filter(Boolean);
}

function formatNamingLines(
  ctx: GeneratorVaultContext | undefined,
  compactOnly: boolean,
): string[] {
  if (!ctx) return [];
  return ctx.selectedLanguage
    ? formatSelectedLanguageLines(ctx.selectedLanguage, compactOnly)
    : formatCultureNamingLines(ctx, compactOnly);
}

function rawBanNames(
  request: GeneratorRunRequest,
  extraBannedNames?: Iterable<string>,
): string[] {
  const ctx = request.vaultContext;
  return [
    ...(extraBannedNames ?? []),
    ...(ctx?.bannedNames ?? []),
    ...(ctx?.existingTitles ?? []),
  ];
}

export function oneShotEffectiveBanNames(
  request: GeneratorRunRequest,
  allEntities: VaultContextEntityExcerpt[] = boundedEntities(
    request.vaultContext,
  ).all,
  extraBannedNames?: Iterable<string>,
): string[] {
  const rawBans = rawBanNames(request, extraBannedNames);
  if (!rawBans.length) return [];
  const established = allEntities.map((e) => e.title).filter(Boolean);
  const keepContext = [
    request.instructions ?? "",
    optionText(request, "premise"),
    established.length
      ? `Established entities: ${established.join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return avoidNamesExcludingContext(rawBans, keepContext);
}

export function isOneShotTitleBanned(
  title: string,
  request: GeneratorRunRequest,
  extraBannedNames?: Iterable<string>,
): boolean {
  const trimmedLower = title.trim().toLowerCase();
  if (!trimmedLower) return false;
  const exactTitles = new Set(
    rawBanNames(request, extraBannedNames)
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  if (exactTitles.has(trimmedLower)) return true;
  return isTitleBanned(
    title,
    oneShotEffectiveBanNames(request, undefined, extraBannedNames),
  );
}

function computeBanInstruction(
  request: GeneratorRunRequest,
  allEntities: VaultContextEntityExcerpt[],
): string {
  return bannedNamesInstruction(oneShotEffectiveBanNames(request, allEntities));
}

/**
 * Build bounded `core` (full grounding) and `compact` (pinned canonical names,
 * naming cues, note-title bans, GM-only reminder) context blocks for staged
 * campaign one-shot prompts.
 */
export function buildOneShotStageVaultBlocks(
  request: GeneratorRunRequest,
): OneShotStageVaultBlocks {
  const ctx = request.vaultContext;
  const { source, neighbors, worldSample, all } = boundedEntities(ctx);
  const hasHidden = all.some((e) => e.visibility === "hidden");
  const banLine = computeBanInstruction(request, all);
  const instructionBlock = formatInstructions(request, source);

  const coreParts = [
    instructionBlock,
    ...formatThemeAndDate(ctx),
    ...formatGroundedEntities(source, neighbors, worldSample),
    ...(hasHidden
      ? [
          "Any entry marked (GM-only) may shape the hidden truth, antagonist motives, clues, or GM notes, but must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud.",
        ]
      : []),
    ...formatNamingLines(ctx, false),
    banLine,
  ].filter(Boolean);

  const compactParts: string[] = [];
  const trimmedInst = request.instructions?.trim();
  if (trimmedInst) {
    const snippet =
      trimmedInst.length > MAX_COMPACT_INSTRUCTION_CHARS
        ? `${trimmedInst.slice(0, MAX_COMPACT_INSTRUCTION_CHARS - 1)}…`
        : trimmedInst;
    compactParts.push(`User instructions (highest priority): ${snippet}`);
  }
  if (all.length) {
    const pinned = all
      .map((e) => `${e.title} (${e.type})${visibilityTag(e)}`)
      .join(", ");
    compactParts.push(
      `Pinned vault entities (preserve exact spelling; do not rename): ${pinned}`,
    );
  }
  compactParts.push(...formatNamingLines(ctx, true));
  if (banLine) compactParts.push(banLine);
  if (hasHidden) {
    compactParts.push(
      "Keep (GM-only) vault entries out of briefing.premise, briefing.hook, and opening.readAloud.",
    );
  }

  return {
    core: coreParts.join("\n\n"),
    compact: compactParts.filter(Boolean).join("\n"),
  };
}

/** Normalise optional string or prebuilt vault blocks for `runOneShotStages`. */
export function resolveOneShotVaultBlocks(
  input?: string | GeneratorRunRequest | OneShotStageVaultBlocks,
): OneShotStageVaultBlocks {
  if (!input) return { core: "", compact: "" };
  if (typeof input === "string") {
    const trimmed = input.trim();
    return { core: trimmed, compact: trimmed };
  }
  if ("core" in input && "compact" in input) {
    return input;
  }
  return buildOneShotStageVaultBlocks(input);
}
