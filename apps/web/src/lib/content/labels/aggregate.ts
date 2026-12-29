import {
  getAllAnswerSummaries,
  answerPath,
} from "../answers/metadata-registry";
import { getAllLandingPages, landingPageLabels } from "../for/registry";
import { getLandingPageCanonicalUrl } from "../for/canonical";
import { getAllExamples, examplePath } from "../examples/registry";
import { slugMeta } from "#lib/components/seo/generator-page-meta.js";
import { isContentClusterSlug, isPublicLabel } from "../labels";
import { HUB_THEME_LABELS, HUB_THEME_SLUGS } from "../hub-themes";
import { getEntryByPath } from "../discovery/registry";
import { importsConfig } from "#lib/config/seo-imports.js";
import { IMPORT_GUIDES } from "#lib/config/import-guides.js";

/**
 * "world" is produced by the `/explore` loader (from the public directory
 * API), not by this module — it's part of the shared result type so the
 * loader can merge both sources into one typed list.
 */
export type PublicContentKind =
  | "answer"
  | "for"
  | "example"
  | "generator"
  | "world"
  | "topic"
  | "import";

export interface PublicLabelResult {
  kind: PublicContentKind;
  title: string;
  summary: string;
  href: string;
}

const TOPIC_HUBS: Record<string, PublicLabelResult> = {
  heist: {
    kind: "topic",
    title: "Running and Designing RPG Heists",
    summary:
      "The central cluster hub for tabletop RPG heists: core running frameworks, prize design checklists, worked examples across genres, and generator tools.",
    href: "/topics/heists",
  },
  puzzle: {
    kind: "topic",
    title: "Designing and Running RPG Puzzles",
    summary:
      "The central cluster hub for tabletop RPG puzzles: stall-proof design, hint ladders, worked examples with alternate solutions, and the puzzle generator.",
    href: "/topics/puzzles",
  },
  "solo-rpg": {
    kind: "topic",
    title: "Solo RPGs: Tools, Oracles, Generators & Guides for Playing Alone",
    summary:
      "The central hub for solo tabletop play: how to start, how oracles work, how to avoid random-feeling play, how to keep a campaign log, and the generators that feed the loop.",
    href: "/topics/solo-rpg",
  },
  pirate: {
    kind: "topic",
    title: "Planning a Pirate or High-Seas Campaign",
    summary:
      "The campaign guide hub for pirate games, exploration, sea travel, ship combat, islands, ports, and factions, with a worked adventure and generators.",
    href: "/topics/pirates",
  },
  modern: {
    kind: "topic",
    title: "Crime & Urban Sandbox Campaigns",
    summary:
      "Build a modern tabletop crime sandbox: choose a system, create a city and rival crews, run jobs, track heat, and play solo.",
    href: "/topics/crime-campaigns",
  },
  "sci-fi": {
    kind: "topic",
    title: "Star Systems & Sci-Fi Campaign Building",
    summary:
      "The campaign guide hub for sci-fi play: destinations, routes, resource flows, competing factions and a flashpoint, with guides and generators.",
    href: "/topics/star-systems",
  },
};

const answerResults = (label: string, isCluster: boolean) =>
  getAllAnswerSummaries()
    .filter(
      (answer) =>
        (answer.labels as string[]).includes(label) ||
        (isCluster && (answer.discovery?.clusters ?? []).includes(label)),
    )
    .map((answer): PublicLabelResult => ({
      kind: "answer",
      title: answer.question,
      summary: answer.shortAnswer,
      href: answerPath(answer),
    }));

const landingPageResults = (label: string) =>
  getAllLandingPages()
    .filter((page) => landingPageLabels(page).includes(label))
    .map((page): PublicLabelResult => ({
      kind: "for",
      title: page.hero.title,
      summary: page.hero.tagline,
      href: getLandingPageCanonicalUrl(page),
    }));

const exampleResults = (label: string, isCluster: boolean) =>
  getAllExamples()
    .filter(
      (example) =>
        (example.labels as string[]).includes(label) ||
        (isCluster && example.kind === label),
    )
    .map((example): PublicLabelResult => ({
      kind: "example",
      title: example.title,
      summary: example.summary,
      href: examplePath(example),
    }));

const generatorResults = (label: string) =>
  Object.values(slugMeta)
    .filter((entry) => entry.labels?.includes(label))
    .map((entry): PublicLabelResult => ({
      kind: "generator",
      title: entry.pageTitle,
      summary: entry.metaDescription,
      href: entry.canonicalPath,
    }));

/**
 * Public content across every family tagged with `label` (#2762). Mirrors
 * `groupExamplesByKind` in spirit — a small read-only aggregation, not a new
 * registry — so `/explore?label=X` has something to show without touching
 * `discovery/entries`, which is governance metadata, not rendering content.
 */
export function getPublicContentByLabel(label: string): PublicLabelResult[] {
  if (!isPublicLabel(label)) {
    return [];
  }

  const isCluster = isContentClusterSlug(label);
  const hub = Object.hasOwn(TOPIC_HUBS, label) ? [TOPIC_HUBS[label]] : [];

  return [
    ...hub,
    ...answerResults(label, isCluster),
    ...landingPageResults(label),
    ...exampleResults(label, isCluster),
    ...generatorResults(label),
  ];
}

/** Results grouped by content kind, for a sectioned discovery view. */
export function groupPublicLabelResults(
  results: PublicLabelResult[],
): Map<PublicContentKind, PublicLabelResult[]> {
  const groups = new Map<PublicContentKind, PublicLabelResult[]>();
  for (const result of results) {
    groups.set(result.kind, [...(groups.get(result.kind) ?? []), result]);
  }
  return groups;
}

/**
 * A public page plus the extra words a visitor might type to find it (labels
 * and, for `/for` guides, the discovery registry's intent aliases). Feeds
 * `/explore` search (#3339).
 */
export interface SearchablePublicContent extends PublicLabelResult {
  keywords: string[];
}

/** The words a page's discovery entry says visitors search for. */
const intentKeywords = (path: string): string[] => {
  const entry = getEntryByPath(path);
  return entry ? [entry.primaryIntent, ...entry.intentAliases] : [];
};

/** The import hub, the AI import guides and every supported source. */
const importContent = (): SearchablePublicContent[] =>
  [
    {
      title: "Migration Hub",
      summary:
        "Every way to bring a campaign into Codex Cryptica, from other tools or from your own notes.",
      href: "/migrations",
    },
    ...IMPORT_GUIDES,
    ...Object.values(importsConfig).map((page) => ({
      title: page.h1,
      summary: page.subheading,
      href: `/import/${page.slug}`,
    })),
  ].map(({ title, summary, href }) => ({
    kind: "import",
    title,
    summary,
    href,
    keywords: ["import", ...intentKeywords(href)],
  }));

/** Every public answer, guide, example, generator and import page, unfiltered. */
export function getAllPublicContent(): SearchablePublicContent[] {
  return [
    ...getAllAnswerSummaries().map((answer): SearchablePublicContent => ({
      kind: "answer",
      title: answer.question,
      summary: answer.shortAnswer,
      href: answerPath(answer),
      keywords: [...answer.labels],
    })),
    ...getAllLandingPages().map((page): SearchablePublicContent => ({
      kind: "for",
      title: page.hero.title,
      summary: page.hero.tagline,
      href: getLandingPageCanonicalUrl(page),
      keywords: [
        ...landingPageLabels(page),
        ...intentKeywords(`/for/${page.slug}`),
      ],
    })),
    ...getAllExamples().map((example): SearchablePublicContent => ({
      kind: "example",
      title: example.title,
      summary: example.summary,
      href: examplePath(example),
      keywords: [...example.labels],
    })),
    ...Object.values(slugMeta).map((entry): SearchablePublicContent => ({
      kind: "generator",
      title: entry.pageTitle,
      summary: entry.metaDescription,
      href: entry.canonicalPath,
      keywords: [...(entry.labels ?? [])],
    })),
    ...HUB_THEME_SLUGS.map((slug): SearchablePublicContent => ({
      kind: "generator",
      title: `${HUB_THEME_LABELS[slug]} Generators`,
      summary: `Generators suited to a ${HUB_THEME_LABELS[slug]} campaign.`,
      href: `/generators/${slug}`,
      keywords: [slug],
    })),
    ...Object.values(TOPIC_HUBS).map((hub): SearchablePublicContent => ({
      ...hub,
      keywords: [],
    })),
    ...importContent(),
  ];
}
