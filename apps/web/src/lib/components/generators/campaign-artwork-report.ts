import {
  artworkGenreForTheme,
  extractCandidateWords,
  isArtworkGenre,
  type CandidateType,
  type GeneratedSubject,
} from "@codex/adventure-artwork-engine";
import { getGenerator } from "generator-engine/campaign-registry";
import { creatureConfig } from "generator-engine/public-creature";
import type {
  GeneratedDraft,
  GeneratorId,
  GeneratorOptionDefinition,
  GeneratorRunRequest,
  GeneratorVaultContext,
  VaultContextEntityExcerpt,
} from "generator-engine/campaign-generator-types";
import type { GeneratorArtworkReporter } from "#lib/components/seo/generator-artwork-report.js";
import { browserReporter } from "#lib/components/seo/generator-artwork-report.js";
import { getThemedChoices } from "./generator-option-rules.js";

const CAMPAIGN_SUBJECT_TYPES: Partial<Record<GeneratorId, CandidateType>> = {
  npc: "npc",
  settlement: "location",
  creature: "monster",
  dungeon: "location",
  ship: "location",
  villain: "npc",
  business: "location",
};

const SCI_FI_SHIP_GENRES = new Set([
  "Sci-Fi",
  "Space Opera",
  "Optimistic Exploration Sci-Fi",
  "Space Opera Resistance",
  "Cyberpunk",
  "Space Western",
  "Lancer",
]);

export interface CampaignArtworkBatch {
  genre: string;
  subjects: GeneratedSubject[];
  candidates: string[];
  candidateType: CandidateType;
}

function allowedChoicesForOption(
  request: GeneratorRunRequest,
  option: GeneratorOptionDefinition,
): Set<string> {
  const baseChoices = (option.choices ?? []).map((c) => c.value);
  const themed =
    getThemedChoices(request.themeId || "workspace", request.options)[
      `${request.generatorId}:${option.id}`
    ] ?? [];
  const extraChoices =
    request.generatorId === "creature" && option.id === "habitat"
      ? Object.values(creatureConfig.habitatByTheme).flat()
      : [];
  return new Set([...baseChoices, ...themed, ...extraChoices]);
}

function allowlistedOption(
  request: GeneratorRunRequest,
  optionId: string,
): string | undefined {
  const raw = request.options?.[optionId];
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value || value === "Random") return undefined;
  const option = getGenerator(request.generatorId).options.find(
    (o) => o.id === optionId,
  );
  if (!option || (option.control !== "select" && option.control !== "radio")) {
    return undefined;
  }
  return allowedChoicesForOption(request, option).has(value)
    ? value
    : undefined;
}

function resolveCampaignGenre(request: GeneratorRunRequest): string {
  const optionGenre = allowlistedOption(request, "genre");
  if (optionGenre) {
    const resolved = artworkGenreForTheme(optionGenre);
    if (isArtworkGenre(resolved)) return optionGenre;
  }
  return request.themeId || "workspace";
}

function allowlistedFields(
  request: GeneratorRunRequest,
  genre: string,
): Array<string | undefined> {
  switch (request.generatorId) {
    case "npc":
      return [
        allowlistedOption(request, "role"),
        allowlistedOption(request, "race"),
      ];
    case "settlement":
      return [allowlistedOption(request, "type")];
    case "creature":
      return [
        allowlistedOption(request, "category"),
        allowlistedOption(request, "size"),
      ];
    case "dungeon":
      return [
        allowlistedOption(request, "purpose"),
        allowlistedOption(request, "currentState"),
      ];
    case "ship": {
      const resolvedGenre = artworkGenreForTheme(genre);
      const isSciFi =
        SCI_FI_SHIP_GENRES.has(genre) || resolvedGenre === "science-fiction";
      return [
        isSciFi ? "starship" : undefined,
        allowlistedOption(request, "role"),
      ];
    }
    case "villain":
      return [allowlistedOption(request, "archetype")];
    default:
      return [];
  }
}

function collectOptionStrings(value: unknown, out: string[], depth = 0): void {
  if (typeof value === "string") {
    if (value.trim()) out.push(value);
    return;
  }
  if (depth >= 2 || !value || typeof value !== "object") return;
  const values = Array.isArray(value) ? value : Object.values(value);
  for (const inner of values) collectOptionStrings(inner, out, depth + 1);
}

function pushNonEmptyStrings(values: Iterable<unknown>, out: string[]): void {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) out.push(value);
  }
}

function pushExcerptStrings(
  excerpt: Pick<
    VaultContextEntityExcerpt,
    "title" | "contentExcerpt" | "loreExcerpt" | "labels"
  >,
  out: string[],
): void {
  pushNonEmptyStrings(
    [
      excerpt.title,
      excerpt.contentExcerpt,
      excerpt.loreExcerpt,
      ...(excerpt.labels ?? []),
    ],
    out,
  );
}

function collectVaultBlocklist(
  ctx: GeneratorVaultContext | undefined,
  out: string[],
): void {
  if (!ctx) return;
  pushNonEmptyStrings(
    [
      ctx.themeName,
      ctx.themeDescription,
      ctx.currentDate,
      ctx.templateOutline,
      ctx.cultureNaming?.culture,
      ...(ctx.cultureNaming?.guidance ?? []),
      ...(ctx.existingTitles ?? []),
      ...(ctx.bannedNames ?? []),
      ...(ctx.nameExamples ?? []),
      ...(ctx.labelSuggestions ?? []),
    ],
    out,
  );
  for (const entity of [
    ctx.sourceEntity,
    ...(ctx.neighbors ?? []),
    ...(ctx.worldSample ?? []),
    ctx.selectedLanguage,
  ]) {
    if (entity) pushExcerptStrings(entity, out);
  }
}

/** Collects every user-authored or vault-derived string so candidate extraction never echoes them. */
function collectUserTextBlocklist(request: GeneratorRunRequest): string[] {
  const out: string[] = [];
  if (typeof request.instructions === "string" && request.instructions.trim()) {
    out.push(request.instructions);
  }
  if (
    typeof request.relationshipLabel === "string" &&
    request.relationshipLabel.trim()
  ) {
    out.push(request.relationshipLabel);
  }
  if (
    typeof request.nameSuggestion === "string" &&
    request.nameSuggestion.trim()
  ) {
    out.push(request.nameSuggestion);
  }
  collectOptionStrings(request.options, out);
  collectVaultBlocklist(request.vaultContext, out);
  return out;
}

function projectCampaignSubjects(
  generatorId: GeneratorId,
  subjectType: CandidateType,
  fields: Array<string | undefined>,
  draft: GeneratedDraft,
): GeneratedSubject[] {
  if (generatorId === "business") {
    const business = draft.business;
    if (!business) return [];
    return [
      { type: "location", fields: [business.identity.type] },
      { type: "npc", fields: [business.leadership.role] },
    ];
  }
  const combined = [...fields, ...(draft.visualCues ?? [])]
    .filter(
      (value): value is string =>
        typeof value === "string" && value.length <= 48,
    )
    .slice(0, 24);
  return [{ type: subjectType, fields: combined }];
}

/**
 * Snapshot finite options and user/vault blocklists before generation starts so
 * form or vault edits during streaming never alter attribution or echo filtering.
 */
export function captureCampaignGeneration(
  request: GeneratorRunRequest,
): ((draft: GeneratedDraft) => CampaignArtworkBatch | undefined) | undefined {
  const subjectType = CAMPAIGN_SUBJECT_TYPES[request.generatorId];
  if (!subjectType) return undefined;
  const genre = resolveCampaignGenre(request);
  const fields = allowlistedFields(request, genre);
  const userText = collectUserTextBlocklist(request);

  return (draft: GeneratedDraft) => {
    if (
      !draft.title?.trim() ||
      (!draft.lore?.trim() && !draft.content?.trim())
    ) {
      return undefined;
    }
    const subjects = projectCampaignSubjects(
      request.generatorId,
      subjectType,
      fields,
      draft,
    );
    const candidates = draft.visualCues?.length
      ? extractCandidateWords({
          visualCues: draft.visualCues,
          title: draft.title,
          generatedText: [
            draft.title,
            draft.summary,
            draft.content,
            draft.lore,
          ],
          userText,
        })
      : [];
    return {
      genre,
      subjects,
      candidates,
      candidateType: subjectType,
    };
  };
}

let sharedReporter: GeneratorArtworkReporter | undefined;

export function reportCampaignArtworkDemand(
  run: object,
  batch: CampaignArtworkBatch,
  signal: AbortSignal,
  reporter: Pick<GeneratorArtworkReporter, "report"> = (sharedReporter ??=
    browserReporter()),
): Promise<void> {
  return reporter.report(run, batch, signal);
}
