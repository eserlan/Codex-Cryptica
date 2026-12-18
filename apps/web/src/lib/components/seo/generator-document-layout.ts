import { routeGeneratorLore } from "./generator-lore-layout";
import { findGeneratorLayoutRule } from "./generator-document-layout-rules";
import {
  routeTableCardSecrets,
  appendGmOnlySecrets,
} from "./generator-table-card-secrets";
import { deduplicateMarkdownSections } from "./generator-markdown-sections";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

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

  const routedLore = routeGeneratorLore(
    routedTableCard.lore,
    seenHeadings,
    findGeneratorLayoutRule(labels),
  );
  // Structured lore routing historically trims the assembled document.
  const documentContent = routedLore.trimContent
    ? [content, ...routedLore.documentSections]
        .filter(Boolean)
        .join("\n\n")
        .trim()
    : content;
  return {
    content: documentContent,
    lore: appendGmOnlySecrets(routedLore.lore, gmOnlyBullets),
  };
}

export { routeTableCardSecretHandoff } from "./generator-table-card-secrets";
export { deduplicateMarkdownSections } from "./generator-markdown-sections";
export {
  getSourceHandoffEntityType,
  usesSourceHandoff,
  usesPrivateSummaryHandoff,
  getGeneratorHandoffLayout,
  getInhabitedPlaceHandoffLayout,
} from "./generator-source-handoff";
