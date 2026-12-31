import { adventureSourcePackageToAdventureJson } from "../adapter";
import { sortKeysRecursively } from "../canonical";
import { compileAdventureJsonV1Sync } from "../compiler/compile";
import type { AdventureJsonV1 } from "../schema";
import { MAX_ADVENTURE_JSON_BYTES } from "../storage";
import { AdventureSourcePackageSchema } from "../../source-package/schema";
import { validateAdventureJson } from "../validator";
import {
  checkMaterialiseEdgeBudget,
  checkPayloadAndCollectionBounds,
} from "./bounds";
import {
  buildExistingEntityIndex,
  validateConfirmedReuseTargets,
} from "./entity-matcher";
import { allocateAdventureLabel, findUnsafeKeyError } from "./labels-and-ids";
import { adaptOneShotInput } from "./one-shot-adapter";
import { planConnectionEdges } from "./plan-edges";
import { MAX_SNAPSHOT_CHARS, planEntityNodes } from "./plan-nodes";
import {
  MAX_MATERIALISE_EDGES,
  type AdventureMaterialisationInput,
  type AdventureMaterialisationPlan,
  type AdventureMaterialisationResult,
  type MaterialisationDocument,
  type MaterialisationWarning,
  type MaterialisedClue,
  type MaterialisedEncounter,
  type PlannedEntityNode,
  type PlanOptions,
  type SourceFormat,
} from "./types";
import {
  extractAdventureJsonUnknownFields,
  extractLegacyPackageUnknownFields,
  type ExtractedUnknownFields,
} from "./unknown-fields";

export { MAX_ADVENTURE_JSON_BYTES, MAX_MATERIALISE_EDGES, MAX_SNAPSHOT_CHARS };

const UTF8_ENCODER = new TextEncoder();

function groupByKey<T>(
  items: readonly T[],
  keyOf: (item: T) => string | undefined,
) {
  const byKey = new Map<string, T[]>();
  const unattached: T[] = [];
  for (const item of items) {
    const k = keyOf(item);
    if (!k) {
      unattached.push(item);
      continue;
    }
    const list = byKey.get(k) ?? [];
    list.push(item);
    byKey.set(k, list);
  }
  return { byKey, unattached };
}

function collectBriefingUnknown(
  extracted?: ExtractedUnknownFields,
): Record<string, unknown> | undefined {
  if (!extracted) return undefined;
  const out: Record<string, unknown> = {};
  for (const name of ["rumours", "secrets", "unresolved"]) {
    const m = extracted.recordUnknownByBucket.get(name);
    if (m) for (const [, rec] of m) Object.assign(out, rec);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function mapMetaList<
  T extends { id: string; aliases?: string[]; labels?: string[] },
>(items: readonly T[], unk: Map<string, Record<string, unknown>> | undefined) {
  return items.map(({ id, aliases, labels, ...rest }) => ({
    ...rest,
    sourceId: id,
    aliases: [...(aliases ?? [])],
    labels: [...(labels ?? [])],
    unknownFields: unk?.get(id),
  }));
}

function mapAdventureJsonV1ToDoc(
  pkg: AdventureJsonV1,
  sourceFormat: SourceFormat,
  extracted: ExtractedUnknownFields | undefined,
  snapshotPayload: unknown,
): MaterialisationDocument {
  const bucket = (name: string) => extracted?.recordUnknownByBucket.get(name);
  const encGrouped = groupByKey<MaterialisedEncounter>(
    pkg.encounters.map((e) => ({
      ...e,
      actorIds: [...(e.actorIds ?? [])],
      unknownFields: bucket("encounters")?.get(e.id),
    })),
    (e) => e.sceneId,
  );
  const clueGrouped = groupByKey<MaterialisedClue>(
    pkg.clues.map((c) => ({ ...c, unknownFields: bucket("clues")?.get(c.id) })),
    (c) => c.placedSceneId,
  );
  const locById = new Map(pkg.locations.map((l) => [l.id, l]));

  return {
    packageId: pkg.id,
    packageVersion: pkg.version,
    sourceFormat,
    title: pkg.title,
    description: pkg.description,
    isOneShot: false,
    premise: { ...pkg.premise },
    source: { ...pkg.source },
    system: pkg.system ? { ...pkg.system } : undefined,
    extensions: pkg.extensions as Record<string, unknown> | undefined,
    rootUnknownFields:
      extracted && Object.keys(extracted.rootUnknown).length > 0
        ? extracted.rootUnknown
        : undefined,
    snapshotPayload,
    gmBriefing: {
      secrets: [...pkg.secrets],
      rumours: [...pkg.rumours],
      unattachedClues: clueGrouped.unattached,
      unattachedEncounters: encGrouped.unattached,
      unresolved: [...pkg.unresolved],
      unknownFields: collectBriefingUnknown(extracted),
    },
    locations: mapMetaList(pkg.locations, bucket("locations")).map((l) => ({
      ...l,
      connections: [...(l.connections ?? [])],
    })),
    actors: mapMetaList(pkg.actors, bucket("actors")).map((a) => ({
      ...a,
      kind:
        a.kind === "creature" ? ("creature" as const) : ("character" as const),
    })),
    factions: mapMetaList(pkg.factions, bucket("factions")),
    items: mapMetaList(pkg.items, bucket("items")),
    scenes: pkg.scenes.map(({ id, branches, ...rest }, order) => {
      const encList = encGrouped.byKey.get(id) ?? [];
      return {
        ...rest,
        sourceId: id,
        order,
        locationName: rest.locationId
          ? locById.get(rest.locationId)?.name
          : undefined,
        branches: [...(branches ?? [])],
        actorIds: [...new Set(encList.flatMap((e) => e.actorIds))],
        encounters: encList,
        clues: clueGrouped.byKey.get(id) ?? [],
        unknownFields: bucket("scenes")?.get(id),
      };
    }),
    endings: pkg.endings.map(({ id, ...rest }) => ({
      ...rest,
      sourceId: id,
      unknownFields: bucket("endings")?.get(id),
    })),
  };
}

function validateAndBuildV1Doc(
  candidateV1: unknown,
  rawData: unknown,
  sourceFormat: SourceFormat,
  extracted: ExtractedUnknownFields | undefined,
  packageIdOverride?: string,
) {
  const warnings = extracted?.warnings ?? [];
  const validated = validateAdventureJson(candidateV1);
  if (!validated.ok)
    return { ok: false as const, errors: validated.errors, warnings };
  const doc = mapAdventureJsonV1ToDoc(
    validated.value,
    sourceFormat,
    extracted,
    warnings.length > 0 ? rawData : validated.value,
  );
  if (packageIdOverride?.trim()) doc.packageId = packageIdOverride.trim();
  return { ok: true as const, doc, warnings };
}

function resolveScenarioInput(
  input: Extract<AdventureMaterialisationInput, { kind: "adventure-scenario" }>,
) {
  const unsafe = findUnsafeKeyError(input.data);
  if (unsafe)
    return {
      ok: false as const,
      errors: [unsafe],
      warnings: [] as MaterialisationWarning[],
    };
  const compiled = compileAdventureJsonV1Sync(input.data, input.compileOptions);
  if (!compiled.ok)
    return {
      ok: false as const,
      errors: compiled.errors.map((e) => ({ ...e })),
      warnings: [] as MaterialisationWarning[],
    };
  const doc = mapAdventureJsonV1ToDoc(
    compiled.package,
    "adventure-scenario/v1",
    undefined,
    compiled.package,
  );
  if (input.packageId?.trim()) doc.packageId = input.packageId.trim();
  return { ok: true as const, doc, warnings: [] as MaterialisationWarning[] };
}

function resolveLegacyInput(
  input: Extract<
    AdventureMaterialisationInput,
    { kind: "legacy-source-package" }
  >,
  allowUnknownFields: boolean,
) {
  const ext = extractLegacyPackageUnknownFields(input.data, allowUnknownFields);
  if (!ext.ok)
    return {
      ok: false as const,
      errors: [ext.error],
      warnings: [] as MaterialisationWarning[],
    };
  const legacy = AdventureSourcePackageSchema.safeParse(
    ext.extracted.sanitized,
  );
  if (!legacy.success) {
    return {
      ok: false as const,
      errors: legacy.error.issues.map((i) => ({
        code: "SCHEMA_VALIDATION_ERROR" as const,
        message: i.message,
        path: i.path.map(String).join("."),
      })),
      warnings: ext.extracted.warnings,
    };
  }
  return validateAndBuildV1Doc(
    adventureSourcePackageToAdventureJson(legacy.data),
    input.data,
    "legacy-source-package",
    ext.extracted,
    input.packageId,
  );
}

function resolveDocument(
  input: AdventureMaterialisationInput,
  allowUnknownFields: boolean,
) {
  const boundErr = checkPayloadAndCollectionBounds(input.data);
  if (boundErr)
    return {
      ok: false as const,
      errors: [boundErr],
      warnings: [] as MaterialisationWarning[],
    };
  if (input.kind === "one-shot")
    return adaptOneShotInput(input.data, {
      packageId: input.packageId,
      allowUnknownFields,
    });
  if (input.kind === "adventure-scenario") return resolveScenarioInput(input);
  if (input.kind === "legacy-source-package")
    return resolveLegacyInput(input, allowUnknownFields);
  const ext = extractAdventureJsonUnknownFields(input.data, allowUnknownFields);
  if (!ext.ok)
    return {
      ok: false as const,
      errors: [ext.error],
      warnings: [] as MaterialisationWarning[],
    };
  return validateAndBuildV1Doc(
    ext.extracted.sanitized,
    input.data,
    "adventure-json/v1",
    ext.extracted,
    input.packageId,
  );
}

function appendReusedEdgeNotes(
  nodes: PlannedEntityNode[],
  notes: readonly string[],
): void {
  if (notes.length === 0) return;
  const targetNode =
    nodes.find((n) => n.role === "gm-briefing") ??
    nodes.find((n) => n.role === "root");
  if (!targetNode) return;
  const block = `### Reused Entity Relationships\n${notes.map((l) => `- ${l}`).join("\n")}`;
  targetNode.lore = targetNode.lore ? `${targetNode.lore}\n\n${block}` : block;
}

function assemblePlan(
  doc: MaterialisationDocument,
  packageHash: string,
  adventureLabel: string,
  snapshotMode: "embedded" | "external-ref",
  nodeResult: {
    nodes: PlannedEntityNode[];
    reusedEntities: AdventureMaterialisationPlan["reusedEntities"];
    matchDecisions: AdventureMaterialisationPlan["matchDecisions"];
    ambiguities: AdventureMaterialisationPlan["ambiguities"];
  },
  edges: AdventureMaterialisationPlan["edges"],
  warnings: MaterialisationWarning[],
): AdventureMaterialisationPlan {
  const { nodes, reusedEntities, matchDecisions, ambiguities } = nodeResult;
  return {
    packageId: doc.packageId,
    packageVersion: doc.packageVersion,
    packageHash,
    sourceFormat: doc.sourceFormat,
    sourceTitle: doc.source.title,
    adventureLabel,
    rootNodeKey: "root:root",
    snapshotMode,
    nodes,
    edges,
    reusedEntities,
    matchDecisions,
    ambiguities,
    warnings,
    summary: {
      createdCount: nodes.length,
      reusedCount: reusedEntities.length,
      edgeCount: edges.length,
      ambiguityCount: ambiguities.length,
      warningCount: warnings.length,
      hiddenCount: nodes.filter((n) => n.visibility === "hidden").length,
    },
  };
}

function finalizePlan(
  doc: MaterialisationDocument,
  canonicalSnapshotJson: string,
  packageHash: string,
  baseWarnings: MaterialisationWarning[],
  options: PlanOptions,
): AdventureMaterialisationResult {
  const edgeBudgetErr = checkMaterialiseEdgeBudget(doc);
  if (edgeBudgetErr)
    return { ok: false, errors: [edgeBudgetErr], warnings: baseWarnings };
  const existingEntities = options.existingEntities ?? [];
  const existingIndex = buildExistingEntityIndex(existingEntities);
  const reuseErrors = validateConfirmedReuseTargets(
    options.confirmedReuse,
    existingIndex,
  );
  if (reuseErrors.length > 0)
    return { ok: false, errors: reuseErrors, warnings: baseWarnings };

  const forceNewCopy = options.forceNewCopy === true;
  const adventureLabel = allocateAdventureLabel({
    title: doc.title,
    packageId: doc.packageId,
    packageHash,
    existingEntities,
    forceNewCopy,
  });
  const snapshotMode = options.snapshotMode ?? "embedded";
  const nodeRes = planEntityNodes({
    doc,
    packageHash,
    canonicalSnapshotJson,
    adventureLabel,
    snapshotMode,
    gmOnlyDefault: options.gmOnlyDefault ?? true,
    prefixSceneOrder: options.prefixSceneOrder === true,
    parentId: options.parentId,
    existingIndex,
    matchCtx: {
      packageId: doc.packageId,
      packageHash,
      forceNewCopy,
      confirmedReuse: options.confirmedReuse,
    },
  });
  if (!nodeRes.ok)
    return { ok: false, errors: nodeRes.errors, warnings: baseWarnings };

  const { nodes, reusedByNodeKey, hiddenByNodeKey } = nodeRes.result;
  const edgeRes = planConnectionEdges({
    doc,
    hasBriefing:
      nodes.some((n) => n.role === "gm-briefing") ||
      reusedByNodeKey.has("gm-briefing:gm-briefing"),
    hasEndings:
      nodes.some((n) => n.role === "ending") ||
      reusedByNodeKey.has("ending:endings"),
    reusedByNodeKey,
    hiddenByNodeKey,
  });
  if (!edgeRes.ok)
    return { ok: false, errors: edgeRes.errors, warnings: baseWarnings };
  appendReusedEdgeNotes(nodes, edgeRes.result.reusedEdgeNotes);
  return {
    ok: true,
    plan: assemblePlan(
      doc,
      packageHash,
      adventureLabel,
      snapshotMode,
      nodeRes.result,
      edgeRes.result.edges,
      [...baseWarnings, ...edgeRes.result.warnings],
    ),
  };
}

function resolveAndPrepareSnapshot(
  input: AdventureMaterialisationInput,
  options: PlanOptions,
) {
  const resolved = resolveDocument(input, options.allowUnknownFields === true);
  if (!resolved.ok) return resolved;
  const edgeBudgetErr = checkMaterialiseEdgeBudget(resolved.doc);
  if (edgeBudgetErr)
    return {
      ok: false as const,
      errors: [edgeBudgetErr],
      warnings: resolved.warnings,
    };
  return {
    ok: true as const,
    doc: resolved.doc,
    warnings: resolved.warnings,
    canonicalSnapshotJson: JSON.stringify(
      sortKeysRecursively(resolved.doc.snapshotPayload),
    ),
  };
}

export function buildAdventureMaterialisationPlan(
  input: AdventureMaterialisationInput,
  options: PlanOptions = {},
): AdventureMaterialisationResult {
  const prep = resolveAndPrepareSnapshot(input, options);
  if (!prep.ok) return prep;
  const packageHash =
    options.packageHash?.trim() ||
    input.packageHash?.trim() ||
    options.computeDigest?.(prep.canonicalSnapshotJson);
  if (!packageHash) {
    return {
      ok: false,
      errors: [
        {
          code: "MISSING_PACKAGE_HASH",
          message:
            "Sync buildAdventureMaterialisationPlan requires packageHash or computeDigest.",
        },
      ],
      warnings: prep.warnings,
    };
  }
  return finalizePlan(
    prep.doc,
    prep.canonicalSnapshotJson,
    packageHash,
    prep.warnings,
    options,
  );
}

export async function createAdventureMaterialisationPlan(
  input: AdventureMaterialisationInput,
  options: PlanOptions = {},
): Promise<AdventureMaterialisationResult> {
  const prep = resolveAndPrepareSnapshot(input, options);
  if (!prep.ok) return prep;
  let packageHash = options.packageHash?.trim() || input.packageHash?.trim();
  if (!packageHash) {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      UTF8_ENCODER.encode(prep.canonicalSnapshotJson),
    );
    packageHash = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return finalizePlan(
    prep.doc,
    prep.canonicalSnapshotJson,
    packageHash,
    prep.warnings,
    options,
  );
}
