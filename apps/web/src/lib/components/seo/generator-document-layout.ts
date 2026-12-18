import { findGeneratorLayoutRule } from "./generator-document-layout-rules";
import {
  routeTableCardSecrets,
  extractTableCardSecrets,
  appendGmOnlySecrets,
} from "./generator-table-card-secrets";
export { routeTableCardSecretHandoff } from "./generator-table-card-secrets";
import {
  splitMarkdownSections,
  keepFirstOccurrence,
  deduplicateMarkdownSections,
} from "./generator-markdown-sections";
export { deduplicateMarkdownSections } from "./generator-markdown-sections";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

/** A venue's trouble can be repeated in the body as well as the GM rail. */
function getSocialHubHandoffLayout(data: GeneratorOutput) {
  const observable = new Set(["the place", "the people"]);
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) gm.push(data.content);
  for (const section of sections) {
    (observable.has(section.heading.toLowerCase()) ? content : gm).push(
      section.body,
    );
  }
  return {
    content: content.join("\n\n"),
    lore: [...gm, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

function extractBullets(body: string, labels: Set<string>) {
  const kept: string[] = [];
  const moved: string[] = [];

  for (const line of body.split("\n")) {
    const match = line.match(/^-\s+\*\*(.+?)\*\*/);
    if (match && labels.has(match[1].trim())) {
      moved.push(line.trim());
    } else {
      kept.push(line);
    }
  }

  return { kept: kept.join("\n").trim(), moved };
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
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) {
    (generatorType === "vampire-clan" ? content : gm).push(data.content);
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

/** The reading layout is not the storage or refinement secrecy boundary.
 * Use the trusted route, not generated labels, to preserve the original fields.
 */
function getBaseGeneratorHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
): { content: string; lore: string } {
  if (generatorType === "heist" || generatorType === "magic-system")
    return { content: data.content, lore: data.lore ?? "" };
  if (isRpgNpcGenerator(generatorType)) return getNpcHandoffLayout(data);
  if (getSourceHandoffEntityType(generatorType) === "faction")
    return getFactionHandoffLayout(data);
  return generatorType === "bbeg-generator"
    ? { content: data.content, lore: data.lore ?? "" }
    : generatorType === "dark-fantasy-faction" ||
        generatorType === "vampire-clan"
      ? getDarkOrVampireHandoffLayout(data, generatorType)
      : layout;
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

export function getGeneratorDocumentLayout(
  generatedData: GeneratorOutput | null,
) {
  if (!generatedData) {
    return { content: "", lore: "" };
  }

  const labels = Array.isArray(generatedData.labels)
    ? generatedData.labels
    : [];
  // Deduplicate the reader-facing column first, so its headings are the ones
  // that win against any later repeat in `lore`.
  const seenHeadings = new Set<string>();
  const routedTableCard = routeTableCardSecrets(
    generatedData.content || "",
    generatedData.lore || "",
    labels.includes("table-card"),
  );
  const gmOnlyBullets = routedTableCard.gmOnlyBullets;
  const rawContent = routedTableCard.content;
  const content = deduplicateMarkdownSections(rawContent, seenHeadings);

  const rule = findGeneratorLayoutRule(labels);
  if (!rule) {
    return {
      content,
      lore: appendGmOnlySecrets(
        deduplicateMarkdownSections(routedTableCard.lore, seenHeadings),
        gmOnlyBullets,
      ),
    };
  }

  const splitLore = splitMarkdownSections(routedTableCard.lore);
  // Headingless lore has no sections to route, so it stays in the rail whole —
  // the same passthrough this function has always had for that shape.
  if (splitLore.length === 0) {
    return {
      content,
      lore: appendGmOnlySecrets(routedTableCard.lore, gmOnlyBullets),
    };
  }
  const loreSections = keepFirstOccurrence(splitLore, seenHeadings);

  const mainDocumentSections: string[] = [];
  const railSections: string[] = [];
  const liftedBullets: string[] = [];

  for (const section of loreSections) {
    if (
      !rule.railSections.has(section.heading) &&
      (!rule.unrecognizedLoreToRail ||
        rule.documentSections?.has(section.heading))
    ) {
      mainDocumentSections.push(section.body);
      continue;
    }

    if (rule.documentBullets) {
      const { kept, moved } = extractBullets(
        section.body,
        rule.documentBullets.labels,
      );
      liftedBullets.push(...moved);
      if (kept) railSections.push(kept);
    } else {
      railSections.push(section.body);
    }
  }

  if (liftedBullets.length > 0 && rule.documentBullets) {
    mainDocumentSections.push(
      `### ${rule.documentBullets.heading}\n${liftedBullets.join("\n")}`,
    );
  }

  const lore = railSections.join("\n\n").trim();

  return {
    content: [content, ...mainDocumentSections]
      .filter(Boolean)
      .join("\n\n")
      .trim(),
    lore: appendGmOnlySecrets(lore, gmOnlyBullets),
  };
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
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) gm.push(data.content);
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
