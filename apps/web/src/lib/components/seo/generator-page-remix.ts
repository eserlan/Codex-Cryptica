import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { parseGeneratorShareMarkdown } from "./generator-copy";
import { resolveGeneratorShareTheme } from "./generator-page-identity";
import { getSourceHandoffEntityType } from "./generator-document-layout";

/**
 * Canonical-route entity type policy for text-only shared remixes.
 * Share links concatenate public content and GM lore without a reliable
 * delimiter, so remixes always retain the combined text in GM notes (`lore`)
 * and preserve the route's known entity type (or a safe `note` fallback).
 */
const REMIX_ENTITY_TYPE_BY_SLUG: Readonly<
  Record<string, GeneratorOutput["type"]>
> = {
  "alien-race": "creature",
  "artifact-generator": "item",
  "comic-book-event-generator": "event",
  constellation: "location",
  "council-vote": "event",
  creature: "creature",
  "dark-fantasy-faction": "faction",
  "god-generator": "character",
  heist: "event",
  holiday: "event",
  item: "item",
  kingdom: "location",
  "magic-item": "item",
  "magic-system": "note",
  "minor-magic-item": "item",
  nation: "location",
  "nomad-clan": "faction",
  personality: "character",
  "secret-society": "faction",
  settlement: "location",
  "ship-generator": "location",
  "social-hub": "location",
  "star-system": "location",
  tavern: "location",
  tome: "item",
  "urban-fantasy-faction": "faction",
  "vampire-clan": "faction",
  world: "location",
};

function getTextOnlyRemixEntityType(
  targetPath: string | undefined,
): GeneratorOutput["type"] {
  const slug = targetPath?.split("/").at(-1);
  if (!slug) return "note";
  return (
    getSourceHandoffEntityType(slug) ??
    REMIX_ENTITY_TYPE_BY_SLUG[slug] ??
    "note"
  );
}

interface SharedGeneratorSnapshot {
  title: string;
  content: string;
  metadata: {
    generatorPath: string;
    labels?: string[];
    theme?: string;
  };
}

export interface GeneratorRemixLoaderOptions {
  remixId: string;
  targetPath: string | undefined;
  loadVersion: number;
  getCurrentLoadVersion: () => number;
  getShared: (remixId: string) => Promise<SharedGeneratorSnapshot | null>;
}

export interface GeneratorRemixResult {
  draft: GeneratorOutput;
  theme?: string;
}

/** Resolve a shared generator snapshot into the draft consumed by the page. */
export async function loadGeneratorRemixDraft(
  options: GeneratorRemixLoaderOptions,
): Promise<GeneratorRemixResult | null> {
  try {
    const shared = await options.getShared(options.remixId);
    if (
      options.loadVersion !== options.getCurrentLoadVersion() ||
      !shared ||
      shared.metadata.generatorPath !== options.targetPath
    ) {
      return null;
    }

    const parsed = parseGeneratorShareMarkdown(shared.content);
    // Share markdown combines the original content and lore without a reliable
    // delimiter. Retain the combined text in GM notes instead of guessing
    // which sections are player-safe or fabricating structured batch entities.
    return {
      draft: {
        type: getTextOnlyRemixEntityType(options.targetPath),
        title: shared.title,
        summary: "",
        content: "",
        lore: [parsed.summary ? `*${parsed.summary}*` : "", parsed.content]
          .filter(Boolean)
          .join("\n\n"),
        labels: shared.metadata.labels ?? [],
        status: "draft",
      },
      theme: resolveGeneratorShareTheme(shared.metadata.theme),
    };
  } catch {
    // A remix is an enhancement; the normal generator remains usable when
    // the shared snapshot cannot be reached.
    return null;
  }
}

/** Coordinate successive route loads without allowing an older request to win. */
export function createGeneratorRemixLoader(dependencies: {
  getShared: GeneratorRemixLoaderOptions["getShared"];
  onReset: () => void;
  onLoaded: (result: GeneratorRemixResult) => void;
}) {
  let loadVersion = 0;
  return async (remixId: string | null, targetPath: string | undefined) => {
    const version = ++loadVersion;
    dependencies.onReset();
    if (!remixId) return;
    const result = await loadGeneratorRemixDraft({
      remixId,
      targetPath,
      loadVersion: version,
      getCurrentLoadVersion: () => loadVersion,
      getShared: dependencies.getShared,
    });
    if (result) dependencies.onLoaded(result);
  };
}
