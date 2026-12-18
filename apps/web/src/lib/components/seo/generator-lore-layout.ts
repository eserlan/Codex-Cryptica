import type { LayoutRule } from "./generator-document-layout-rules";
import {
  splitMarkdownSections,
  keepFirstOccurrence,
  deduplicateMarkdownSections,
  type MarkdownSection,
} from "./generator-markdown-sections";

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

function belongsInDocument(section: MarkdownSection, rule: LayoutRule) {
  return (
    !rule.railSections.has(section.heading) &&
    (!rule.unrecognizedLoreToRail ||
      rule.documentSections?.has(section.heading))
  );
}

function partitionLoreSections(sections: MarkdownSection[], rule: LayoutRule) {
  const documentSections: string[] = [];
  const railSections: string[] = [];
  const liftedBullets: string[] = [];
  for (const section of sections) {
    if (belongsInDocument(section, rule)) {
      documentSections.push(section.body);
    } else if (rule.documentBullets) {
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
    documentSections.push(
      `### ${rule.documentBullets.heading}\n${liftedBullets.join("\n")}`,
    );
  }
  return { documentSections, lore: railSections.join("\n\n").trim() };
}

/** Route reference lore after the reading column has claimed its headings. */
export function routeGeneratorLore(
  lore: string,
  seenHeadings: Set<string>,
  rule: LayoutRule | undefined,
): { documentSections: string[]; lore: string; trimContent: boolean } {
  if (!rule) {
    return {
      documentSections: [],
      lore: deduplicateMarkdownSections(lore, seenHeadings),
      trimContent: false,
    };
  }
  const sections = splitMarkdownSections(lore);
  // Headingless lore stays in the rail whole, preserving whitespace.
  if (sections.length === 0)
    return { documentSections: [], lore, trimContent: false };
  return {
    ...partitionLoreSections(keepFirstOccurrence(sections, seenHeadings), rule),
    trimContent: true,
  };
}
