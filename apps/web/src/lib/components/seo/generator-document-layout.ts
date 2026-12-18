import { findGeneratorLayoutRule } from "./generator-document-layout-rules";
import {
  routeTableCardSecrets,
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

export {
  getSourceHandoffEntityType,
  usesSourceHandoff,
  usesPrivateSummaryHandoff,
  getGeneratorHandoffLayout,
  getInhabitedPlaceHandoffLayout,
} from "./generator-source-handoff";
