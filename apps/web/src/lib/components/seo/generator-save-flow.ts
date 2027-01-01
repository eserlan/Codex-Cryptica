import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type {
  ProvenanceRecord,
  SessionEntity,
} from "generator-engine/session-hub-helpers";
import {
  trackSaveHandoffFailed,
  type SaveHandoffFailedInput,
} from "#lib/services/analytics/generator-save-tracking.js";
import {
  buildGeneratorSavePayload,
  buildHubSaveDrafts,
  type GeneratorSaveLayout,
} from "./generator-save";

import { countStructuredAdventureItems } from "./structured-adventure-count.js";

export interface GeneratorSaveFlowDependencies {
  store: (key: string, value: string) => void;
  track: (details: {
    generatorType: string;
    isHubBatch: boolean;
    itemCount: number;
    relatedEntityCount: number;
  }) => void;
  countRelatedEntities: (content: string, references?: string[]) => number;
  /** Defaults to `trackSaveHandoffFailed`. */
  trackFailure?: (details: SaveHandoffFailedInput) => void;
  /** Optional deterministic ID generator for pinned pending adventure packages. */
  generateId?: () => string;
}

const PENDING_IMPORT_KEY = "__codex_pending_import";

function defaultGeneratePackageId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function stagePendingAdventure(
  adventureKind: "one-shot" | "adventure-scenario",
  structuredData: Record<string, unknown>,
  utmSlug: string,
  itemCount: number,
  generatorType: string,
  dependencies: GeneratorSaveFlowDependencies,
): Promise<string> {
  const failure: SaveHandoffFailedInput = {
    generatorType,
    isHubBatch: true,
    itemCount,
  };
  try {
    const { createPendingAdventureEnvelope } =
      await import("#lib/services/seo/pending-adventure-handoff.js");
    const packageId = (dependencies.generateId ?? defaultGeneratePackageId)();
    const envelope = createPendingAdventureEnvelope({
      packageId,
      sourceGeneratorType: generatorType || utmSlug,
      adventureKind,
      data: structuredData,
    });
    dependencies.store(PENDING_IMPORT_KEY, JSON.stringify(envelope));
  } catch (error) {
    try {
      (dependencies.trackFailure ?? trackSaveHandoffFailed)(failure);
    } catch {
      // Analytics must never mask the staging or size error.
    }
    throw error;
  }
  dependencies.track({
    generatorType,
    isHubBatch: true,
    itemCount,
    relatedEntityCount: 0,
  });
  return `?utm_source=generator-${utmSlug}&utm_medium=save-to-vault&utm_campaign=seo-funnel`;
}

function attachSourceGeneratorType(
  value: unknown,
  generatorType: string,
): unknown {
  if (!generatorType) return value;
  if (Array.isArray(value)) {
    return value.map((item) =>
      item && typeof item === "object"
        ? { ...item, sourceGeneratorType: generatorType }
        : item,
    );
  }
  if (value && typeof value === "object") {
    return { ...value, sourceGeneratorType: generatorType };
  }
  return value;
}

// Store runs before track, so a throwing store yields the failure signal and
// never entity_saved; the original error is always the one rethrown.
function stagePendingImport(
  value: unknown,
  failure: SaveHandoffFailedInput,
  dependencies: GeneratorSaveFlowDependencies,
): void {
  const staged = attachSourceGeneratorType(value, failure.generatorType);
  try {
    dependencies.store(PENDING_IMPORT_KEY, JSON.stringify(staged));
  } catch (error) {
    try {
      (dependencies.trackFailure ?? trackSaveHandoffFailed)(failure);
    } catch {
      // Analytics must never mask the storage error.
    }
    throw error;
  }
}

type BatchDraftItem = {
  content: string;
  relationships?: ReadonlyArray<{ title: string }>;
};

function commitBatchSave(
  drafts: readonly unknown[],
  utmSource: string,
  generatorType: string,
  dependencies: GeneratorSaveFlowDependencies,
  countRelated = true,
): string {
  stagePendingImport(
    drafts,
    { generatorType, isHubBatch: true, itemCount: drafts.length },
    dependencies,
  );
  const relatedEntityCount = countRelated
    ? drafts.reduce<number>((sum, item) => {
        const draft = item as BatchDraftItem | null | undefined;
        return typeof draft?.content === "string"
          ? sum +
              dependencies.countRelatedEntities(
                draft.content,
                draft.relationships?.map((r) => r.title),
              )
          : sum;
      }, 0)
    : 0;
  dependencies.track({
    generatorType,
    isHubBatch: true,
    itemCount: drafts.length,
    relatedEntityCount,
  });
  return `?utm_source=${utmSource}&utm_medium=save-to-vault&utm_campaign=seo-funnel`;
}

/** Prepare and persist one generated result, returning its outbound URL query. */
export async function saveGeneratorOutput(
  data: GeneratorOutput,
  layout: GeneratorSaveLayout,
  generatorType: string,
  dependencies: GeneratorSaveFlowDependencies,
  exportMapImage?: () => Promise<string | undefined>,
  selectedNodeIds?: string[],
): Promise<string> {
  let mapImageDataUrl: string | undefined;
  if (exportMapImage) {
    try {
      mapImageDataUrl = await exportMapImage();
    } catch (error) {
      // Map export is best effort; saving the generated draft remains available.
      console.error("Failed to rasterize generator diagram:", error);
    }
  }

  if (data.business) {
    const { buildBusinessImportDrafts } =
      await import("generator-engine/business-save");
    // The public page hands over the business and its people; outside parties
    // stay in the text (no vault here to match them against). The shown text
    // carries an accepted refinement into the business entry (#5772).
    return commitBatchSave(
      buildBusinessImportDrafts(data.business, undefined, {
        title: data.title,
        content: data.content,
        lore: data.lore,
        labels: data.labels,
      }),
      "generator-business",
      generatorType,
      dependencies,
      false,
    );
  }

  if (data.magicSystem) {
    const { buildMagicSystemImportDrafts } =
      await import("generator-engine/public-magic-system");
    // An accepted refinement changes the output but not the structured
    // document inside it, so save what the page is showing.
    return commitBatchSave(
      buildMagicSystemImportDrafts({
        ...data.magicSystem,
        title: data.title,
        summary: data.summary ?? data.magicSystem.summary,
        content: data.content,
        lore: data.lore ?? data.magicSystem.lore,
        labels: data.labels ?? data.magicSystem.labels,
      }),
      "generator-magic-system",
      generatorType,
      dependencies,
    );
  }

  const pointCrawl = data.pointCrawl ?? (data.metadata?.pointCrawlState as any);
  if (pointCrawl) {
    const { buildPointCrawlSaveDrafts } =
      await import("generator-engine/point-crawl-save");
    const drafts = buildPointCrawlSaveDrafts(pointCrawl, {
      selectedNodeIds,
      mapImageDataUrl,
      status: data.status,
      // Carries an accepted refinement into the overview note (#5773).
      shown: {
        title: data.title,
        summary: data.summary,
        content: data.content ?? "",
        lore: data.lore,
        labels: data.labels,
      },
    });
    return commitBatchSave(
      drafts,
      "generator-point-crawl",
      generatorType,
      dependencies,
    );
  }

  if (data.oneShot) {
    return stagePendingAdventure(
      "one-shot",
      data.oneShot as unknown as Record<string, unknown>,
      "one-shot",
      countStructuredAdventureItems(data) ?? 1,
      generatorType,
      dependencies,
    );
  }

  if (data.adventureScenario) {
    return stagePendingAdventure(
      "adventure-scenario",
      data.adventureScenario as unknown as Record<string, unknown>,
      "adventure",
      countStructuredAdventureItems(data) ?? 1,
      generatorType,
      dependencies,
    );
  }

  const payload = buildGeneratorSavePayload(
    data,
    layout,
    mapImageDataUrl,
    generatorType,
  );
  stagePendingImport(
    payload,
    { generatorType, isHubBatch: false, itemCount: 1 },
    dependencies,
  );
  dependencies.track({
    generatorType,
    isHubBatch: false,
    itemCount: 1,
    relatedEntityCount: dependencies.countRelatedEntities(
      payload.content,
      undefined,
    ),
  });
  return `?utm_source=generator-${data.type}&utm_medium=save-to-vault&utm_campaign=seo-funnel`;
}

/** Prepare and persist selected session-hub entities with provenance references. */
export function saveSessionHubEntities(
  entities: SessionEntity[],
  provenance: Record<string, ProvenanceRecord>,
  allEntities: SessionEntity[],
  generatorType: string,
  dependencies: GeneratorSaveFlowDependencies,
): string {
  const drafts = buildHubSaveDrafts(entities, provenance, allEntities);
  stagePendingImport(
    drafts,
    { generatorType, isHubBatch: true, itemCount: drafts.length },
    dependencies,
  );
  dependencies.track({
    generatorType,
    isHubBatch: true,
    itemCount: drafts.length,
    relatedEntityCount: drafts.reduce(
      (sum, draft) =>
        sum +
        dependencies.countRelatedEntities(draft.content, draft.references),
      0,
    ),
  });
  return "?utm_source=generator-session-hub&utm_medium=save-all&utm_campaign=seo-funnel";
}
