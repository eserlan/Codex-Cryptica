import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { splitMarkdownSections } from "./generator-markdown-sections";
import {
  extractTableCardSecrets,
  appendGmOnlySecrets,
} from "./generator-table-card-secrets";

/** Partition source prose without promoting unrecognised headings into public text. */
function partitionSourceContent(
  data: GeneratorOutput,
  publicHeadings: Set<string>,
  headinglessIsPublic = false,
) {
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) {
    (headinglessIsPublic ? content : gm).push(data.content);
  }
  for (const section of sections) {
    (publicHeadings.has(section.heading.toLowerCase()) ? content : gm).push(
      section.body,
    );
  }
  return {
    content: content.join("\n\n"),
    lore: [...gm, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

/** A venue's trouble can be repeated in the body as well as the GM rail. */
function getSocialHubHandoffLayout(data: GeneratorOutput) {
  return partitionSourceContent(data, new Set(["the place", "the people"]));
}

/** Preserve the factions' source secrecy boundary rather than promoting
 * GM reference prose from the generator reading layout into vault content. */
function getDarkOrVampireHandoffLayout(
  data: GeneratorOutput,
  generatorType: string,
) {
  const publicHeadings = new Set(
    generatorType === "dark-fantasy-faction"
      ? ["what they control", "what they want"]
      : ["", "overview", "history", "public facade", "public role"],
  );
  return partitionSourceContent(
    data,
    publicHeadings,
    generatorType === "vampire-clan",
  );
}

/** Canonical RPG and D&D NPC routes share one generator and import contract. */
function isRpgNpcGenerator(generatorType?: string) {
  return (
    generatorType === "npc" ||
    generatorType === "rpg-npc-generator" ||
    generatorType === "dnd-npc" ||
    generatorType === "dnd-npc-generator"
  );
}

export function getSourceHandoffEntityType(generatorType?: string) {
  if (generatorType === "faction" || generatorType === "faction-generator")
    return "faction";
  if (generatorType === "bbeg-generator" || isRpgNpcGenerator(generatorType))
    return "character";
  return undefined;
}

export function usesSourceHandoff(generatorType?: string) {
  return getSourceHandoffEntityType(generatorType) !== undefined;
}

function getFactionHandoffLayout(data: GeneratorOutput) {
  // The faction's danger paragraph can repeat its explicitly labelled secret.
  // Keep GM-facing sections and source lore together, not the preview layout.
  // Only the two explicitly public sections are safe to show in the entry body.
  // Model-added headings (including nested headings) stay in GM notes by default.
  const publicHeadings = new Set(["what they control", "what they want"]);
  const publicSections: string[] = [];
  const gmSections: string[] = [];
  for (const section of splitMarkdownSections(data.content)) {
    const heading = section.heading.toLowerCase();
    const sectionLines = section.body.split(/\r?\n/).slice(1);
    const hasAdditionalHeading = sectionLines.some((line, index) => {
      if (/^ {0,3}#{1,6}(?:[ \t]+|$)/.test(line)) return true;
      const previousLine = sectionLines[index - 1];
      return Boolean(
        previousLine?.trim() && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line),
      );
    });
    const isPublic = publicHeadings.has(heading) && !hasAdditionalHeading;
    (isPublic ? publicSections : gmSections).push(section.body);
  }
  return {
    content: publicSections.join("\n\n"),
    lore: [...gmSections, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

export function usesPrivateSummaryHandoff(generatorType?: string) {
  return (
    generatorType === "urban-fantasy-faction" ||
    generatorType === "social-hub" ||
    generatorType === "plot-twist-generator"
  );
}

function getNpcHandoffLayout(data: GeneratorOutput) {
  const lore = data.lore ?? "";
  // Table Card repeats the labelled secret in its body. Keep the original
  // reference notes private and preserve any distinct secret from the body.
  if (!data.content.includes("**Knowledge & Secrets**")) {
    return { content: data.content, lore };
  }
  const secrets: string[] = [];
  const content = extractTableCardSecrets(data.content, secrets);
  return { content, lore: appendGmOnlySecrets(lore, secrets) };
}

function preservesSourceFields(generatorType?: string) {
  return (
    generatorType === "heist" ||
    generatorType === "magic-system" ||
    generatorType === "bbeg-generator"
  );
}

/** The reading layout is not the storage or refinement secrecy boundary.
 * Use the trusted route, not generated labels, to preserve the original fields.
 */
function getBaseGeneratorHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
): { content: string; lore: string } {
  if (preservesSourceFields(generatorType))
    return { content: data.content, lore: data.lore ?? "" };
  if (isRpgNpcGenerator(generatorType)) return getNpcHandoffLayout(data);
  if (getSourceHandoffEntityType(generatorType) === "faction")
    return getFactionHandoffLayout(data);
  if (
    generatorType === "dark-fantasy-faction" ||
    generatorType === "vampire-clan"
  )
    return getDarkOrVampireHandoffLayout(data, generatorType);
  return layout;
}

export function getGeneratorHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
): { content: string; lore: string } {
  if (!data.summary?.trim() && !data.content.trim() && data.lore?.trim()) {
    return { content: "", lore: data.lore };
  }
  if (generatorType === "urban-fantasy-faction") {
    return {
      content: "",
      lore: [data.summary, data.content, data.lore ?? ""]
        .filter(Boolean)
        .join("\n\n"),
    };
  }
  if (generatorType === "social-hub") {
    const layout = getSocialHubHandoffLayout(data);
    return {
      ...layout,
      lore: [data.summary, layout.lore].filter(Boolean).join("\n\n"),
    };
  }
  return getBaseGeneratorHandoffLayout(data, layout, generatorType);
}

/** The three inhabited-place routes have source GM reference rather than
 * player-ready text in the reading layout's promoted sections. */
export function getInhabitedPlaceHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
) {
  if (generatorType === "settlement") {
    return { content: data.content, lore: data.lore ?? "" };
  }
  if (generatorType !== "tavern" && generatorType !== "kingdom") return layout;
  const publicHeadings = new Set(
    generatorType === "tavern"
      ? ["the place", "the people"]
      : ["the realm", "society & culture"],
  );
  return partitionSourceContent(data, publicHeadings);
}
