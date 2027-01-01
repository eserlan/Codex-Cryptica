/**
 * One-Shot Adventure Builder (#6808) — graph materialisation adapter & save orchestration.
 *
 * Dynamically loads `@codex/adventure-engine/materialiser` (keeping `/` and
 * marketing entry graphs clean), builds deterministic materialisation plans with
 * parent/reuse/source-edge controls, and applies them atomically through
 * `AdventureGraphMaterialiser`.
 */

import type {
  AdventureMaterialisationPlan,
  EntityMatchDecision,
  ExistingEntitySummary,
  MaterialisationWarning,
  PlannedConnectionEdge,
  PlanOptions,
} from "@codex/adventure-engine/materialiser";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import { adventureGraphMaterialiser } from "#lib/services/adventure/adventure-graph-materialiser.js";
import {
  createDefaultVaultGateway,
  toExistingEntitySummaries,
  type DefaultVaultGatewaySource,
} from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
import type {
  AdventureMaterialiserVaultGateway,
  MaterialiserEntitySnapshot,
} from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type { OneShotSaveChoices } from "./one-shot-save-choices";
import type {
  BuildOneShotMaterialisePlanOptions,
  MaterialiseOneShotOptions,
  MaterialiserModuleLoader,
  OneShotMaterialiseChoices,
  OneShotMaterialiseError,
  OneShotMaterialiseOutcome,
  OneShotMaterialisePlanResult,
  OneShotMaterialiseSource,
  OneShotParentCandidate,
} from "./one-shot-materialise-types";

const defaultLoadMaterialiser: MaterialiserModuleLoader = () =>
  import("@codex/adventure-engine/materialiser");

function isHiddenEntity(entity: {
  visibility?: "visible" | "hidden";
  labels?: readonly string[];
}): boolean {
  return (
    entity.visibility === "hidden" ||
    Boolean(entity.labels?.some((l) => l.trim().toLowerCase() === "hidden"))
  );
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw (
      signal.reason ??
      new DOMException("Adventure materialisation aborted.", "AbortError")
    );
  }
}

function normalizeMatchText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Build sorted parent selector candidates from vault entities, filtering out
 * hidden entries whenever the spoiler shield is active.
 */
export function buildOneShotParentCandidates(
  entities:
    | Record<string, MaterialiserEntitySnapshot>
    | readonly ExistingEntitySummary[]
    | undefined,
  options: { spoilerShielded?: boolean } = {},
): OneShotParentCandidate[] {
  if (!entities) return [];
  const list = Array.isArray(entities)
    ? entities
    : Object.entries(entities).map(([id, entity]) => ({
        id: entity.id ?? id,
        title: entity.title ?? id,
        type: entity.type ?? "note",
        visibility: entity.visibility,
        labels: entity.labels,
      }));
  return list
    .filter((entity) => !(options.spoilerShielded && isHiddenEntity(entity)))
    .map((entity) => ({
      id: entity.id,
      title: entity.title,
      type: entity.type,
      ...(entity.visibility ? { visibility: entity.visibility } : {}),
    }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

function findLegacyMatchAction(
  matchActions: Readonly<Record<string, string>>,
  decision: EntityMatchDecision,
): string | undefined {
  if (matchActions[decision.sourceId] !== undefined) {
    return matchActions[decision.sourceId];
  }
  if (decision.role !== "location") return undefined;
  const trimmedKey = `loc:${decision.title.trim().toLowerCase()}`;
  const normKey = `loc:${normalizeMatchText(decision.title)}`;
  return matchActions[trimmedKey] ?? matchActions[normKey];
}

/**
 * Temporary PR 1 bridge: maps explicit `"link"` decisions from legacy
 * `matchActions` on unambiguous single-candidate matches into `confirmedReuse`.
 */
export function bridgeLegacyMatchActionsToConfirmedReuse(
  matchActions: Readonly<Record<string, string>> | undefined,
  decisions: readonly EntityMatchDecision[],
): Record<string, string> {
  if (!matchActions) return {};
  const confirmed: Record<string, string> = {};
  for (const decision of decisions) {
    if (
      decision.status !== "ambiguous-title" ||
      decision.candidates.length !== 1
    ) {
      continue;
    }
    const entityId = decision.candidates[0]!.entityId;
    if (entityId && findLegacyMatchAction(matchActions, decision) === "link") {
      confirmed[decision.sourceId] = entityId;
    }
  }
  return confirmed;
}

function defaultConnectionDedupeKey(
  targetRef: string,
  type: string,
  label = "",
): string {
  return `${targetRef}::${type.trim().toLowerCase()}::${label.trim().toLowerCase()}`;
}

/**
 * Append an atomic contextual `root -> sourceEntityId` edge onto a shallow copy
 * of `plan.edges` so rollback cleans it up automatically with the root node.
 * Omits the edge with a warning if the source entity no longer exists.
 */
export function attachContextualSourceEdge(
  plan: AdventureMaterialisationPlan,
  source: OneShotMaterialiseSource | undefined,
  existingEntities: readonly ExistingEntitySummary[],
  options: {
    sourceTicked?: boolean;
    sourceLabel?: string;
    buildDedupeKey?: (
      targetRef: string,
      type: string,
      label?: string,
    ) => string;
  } = {},
): AdventureMaterialisationPlan {
  if (!source?.entityId || options.sourceTicked === false) return plan;

  const reusedRoot = plan.reusedEntities.find(
    (r) => r.nodeKey === plan.rootNodeKey,
  );
  if (reusedRoot?.entityId === source.entityId) return plan;

  const sourceEntity = existingEntities.find((e) => e.id === source.entityId);
  if (!sourceEntity) {
    const warning: MaterialisationWarning = {
      code: "REUSED_ENTITY_EDGE_SKIPPED",
      message: `Contextual source entity "${source.entityId}" was not found; skipped linking adventure root to source.`,
      entityId: source.entityId,
    };
    const warnings = [...plan.warnings, warning];
    return {
      ...plan,
      warnings,
      summary: { ...plan.summary, warningCount: warnings.length },
    };
  }

  const label = options.sourceLabel?.trim() || "related";
  const type: PlannedConnectionEdge["type"] =
    label.toLowerCase() === "set in" ? "located_in" : "related_to";
  const buildKey = options.buildDedupeKey ?? defaultConnectionDedupeKey;
  const dedupeKey = buildKey(source.entityId, type, label);
  const targetNodeKey = `existing:${source.entityId}`;
  const isDuplicate = plan.edges.some(
    (edge) =>
      edge.sourceNodeKey === plan.rootNodeKey &&
      (edge.dedupeKey === dedupeKey ||
        ((edge.targetEntityId === source.entityId ||
          edge.targetNodeKey === targetNodeKey) &&
          edge.type === type &&
          edge.label.trim().toLowerCase() === label.toLowerCase())),
  );
  if (isDuplicate) return plan;

  const rootNode = plan.nodes.find((n) => n.nodeKey === plan.rootNodeKey);
  const rootIsHidden = rootNode
    ? rootNode.visibility === "hidden"
    : Boolean(reusedRoot?.isHidden);
  const hidden = rootIsHidden || isHiddenEntity(sourceEntity);

  const edge: PlannedConnectionEdge = {
    sourceNodeKey: plan.rootNodeKey,
    targetNodeKey,
    targetEntityId: source.entityId,
    targetSourceId: source.entityId,
    type,
    label,
    hidden,
    dedupeKey,
  };
  const edges = [...plan.edges, edge];
  return {
    ...plan,
    edges,
    summary: { ...plan.summary, edgeCount: edges.length },
  };
}

function resolveParentId(
  choices: OneShotMaterialiseChoices | OneShotSaveChoices | undefined,
  source: OneShotMaterialiseSource | undefined,
  existingEntities: readonly ExistingEntitySummary[],
):
  | { ok: true; parentId: string | undefined }
  | { ok: false; error: OneShotMaterialiseError } {
  if (choices?.parentId !== undefined) {
    if (choices.parentId === null || choices.parentId.trim() === "") {
      return { ok: true, parentId: undefined };
    }
    const requested = choices.parentId.trim();
    if (!existingEntities.some((e) => e.id === requested)) {
      return {
        ok: false,
        error: {
          code: "INVALID_PARENT",
          message: `Selected parent entry "${requested}" no longer exists in this vault.`,
          entityId: requested,
        },
      };
    }
    return { ok: true, parentId: requested };
  }
  if (
    source?.entityId &&
    existingEntities.some((e) => e.id === source.entityId)
  ) {
    return { ok: true, parentId: source.entityId };
  }
  return { ok: true, parentId: undefined };
}

type LoadedMaterialiser = Awaited<ReturnType<MaterialiserModuleLoader>>;

async function resolvePlanWithLegacyBridge(
  materialiser: LoadedMaterialiser,
  planInput: {
    kind: "one-shot";
    data: OneShotAdventure;
    packageId?: string;
  },
  basePlanOptions: PlanOptions,
  choices: OneShotMaterialiseChoices | OneShotSaveChoices | undefined,
): ReturnType<LoadedMaterialiser["createAdventureMaterialisationPlan"]> {
  const initial = await materialiser.createAdventureMaterialisationPlan(
    planInput,
    basePlanOptions,
  );
  assertNotAborted(choices?.signal);
  const legacyMatchActions = (choices as OneShotSaveChoices | undefined)
    ?.matchActions;
  if (
    !initial.ok ||
    choices?.confirmedReuse !== undefined ||
    !legacyMatchActions
  ) {
    return initial;
  }
  const bridged = bridgeLegacyMatchActionsToConfirmedReuse(
    legacyMatchActions,
    initial.plan.matchDecisions,
  );
  if (Object.keys(bridged).length === 0) return initial;
  const replanned = await materialiser.createAdventureMaterialisationPlan(
    planInput,
    {
      ...basePlanOptions,
      confirmedReuse: bridged,
      packageHash: initial.plan.packageHash,
    },
  );
  assertNotAborted(choices?.signal);
  return replanned;
}

/**
 * Build a deterministic, spoiler-safe materialisation plan for a structured
 * one-shot draft without writing to the vault or invoking any LLM.
 */
export async function buildOneShotMaterialisePlan(
  adventure: OneShotAdventure,
  options: BuildOneShotMaterialisePlanOptions,
): Promise<OneShotMaterialisePlanResult> {
  const { existingEntities, choices, source } = options;
  assertNotAborted(choices?.signal);

  const parentRes = resolveParentId(choices, source, existingEntities);
  if (!parentRes.ok) {
    return { ok: false, errors: [parentRes.error], warnings: [] };
  }

  const trimmedTitle = choices?.noteTitle?.trim();
  const effectiveAdventure =
    trimmedTitle && trimmedTitle !== adventure.title
      ? { ...adventure, title: trimmedTitle }
      : adventure;

  const materialiser = await (
    options.loadMaterialiser ?? defaultLoadMaterialiser
  )();
  assertNotAborted(choices?.signal);

  const packageId = choices?.packageId?.trim() || undefined;
  const planned = await resolvePlanWithLegacyBridge(
    materialiser,
    {
      kind: "one-shot",
      data: effectiveAdventure,
      ...(packageId ? { packageId } : {}),
    },
    {
      ...(parentRes.parentId ? { parentId: parentRes.parentId } : {}),
      gmOnlyDefault: choices?.gmOnly ?? true,
      existingEntities,
      ...(choices?.confirmedReuse !== undefined
        ? { confirmedReuse: choices.confirmedReuse }
        : {}),
    },
    choices,
  );
  if (!planned.ok) return planned;

  return {
    ok: true,
    plan: attachContextualSourceEdge(planned.plan, source, existingEntities, {
      sourceTicked: choices?.sourceTicked,
      sourceLabel: choices?.sourceLabel,
      buildDedupeKey: materialiser.buildVaultConnectionDedupeKey,
    }),
  };
}

/**
 * Adapt a `VaultStore` or lightweight vault gateway mock to
 * `AdventureMaterialiserVaultGateway`, enabling batched source edges when
 * `updateEntity` is supported.
 */
export function toMaterialiserVaultGateway(
  vault: unknown,
): AdventureMaterialiserVaultGateway {
  const v = vault as AdventureMaterialiserVaultGateway &
    Partial<DefaultVaultGatewaySource>;
  if (typeof v.updateEntity === "function") {
    return createDefaultVaultGateway(v as DefaultVaultGatewaySource);
  }
  const optionalKeys = [
    "deleteInVault",
    "getSpecificVaultHandle",
    "commitEntityConditionally",
    "removeLabel",
    "flushPendingSaves",
  ] as const;
  const gateway: AdventureMaterialiserVaultGateway = {
    get activeVaultId() {
      return v.activeVaultId;
    },
    get entities() {
      return v.entities;
    },
    createEntity: (type, title, initialData) =>
      v.createEntity(type, title, initialData),
    addConnection: (sourceId, targetId, type, label, strength, options) =>
      v.addConnection(sourceId, targetId, type, label, strength, options),
    bulkDelete: (ids, expectedVaultId) => v.bulkDelete(ids, expectedVaultId),
  };
  for (const key of optionalKeys) {
    const fn = v[key] as ((...args: never[]) => unknown) | undefined;
    if (typeof fn === "function") {
      (gateway as unknown as Record<string, unknown>)[key] = (
        ...args: never[]
      ) => fn.apply(v, args);
    }
  }
  return gateway;
}

function getLiveVaultId(
  vault: AdventureMaterialiserVaultGateway,
  choices: OneShotMaterialiseChoices | undefined,
): string | null {
  return (
    (choices?.getActiveVaultId
      ? choices.getActiveVaultId()
      : vault.activeVaultId) ?? null
  );
}

function assertSameVaultScope(
  expectedVaultId: string | null,
  vault: AdventureMaterialiserVaultGateway,
  choices: OneShotMaterialiseChoices | undefined,
): void {
  if (getLiveVaultId(vault, choices) !== expectedVaultId) {
    throw new Error(
      "World changed while saving this one-shot. Please review and retry.",
    );
  }
}

/**
 * Plan and atomically materialise a structured `OneShotAdventure` into the
 * active vault through `AdventureGraphMaterialiser`.
 */
export async function materialiseOneShotToVault(
  adventure: OneShotAdventure,
  options: MaterialiseOneShotOptions,
): Promise<OneShotMaterialiseOutcome> {
  const { vault, choices, source, deps } = options;
  const expectedVaultId =
    choices?.requestVaultId !== undefined
      ? (choices.requestVaultId ?? null)
      : getLiveVaultId(vault, choices);

  assertSameVaultScope(expectedVaultId, vault, choices);
  assertNotAborted(choices?.signal);

  const existingEntities = toExistingEntitySummaries(vault.entities);
  const planned = await buildOneShotMaterialisePlan(adventure, {
    existingEntities,
    choices,
    source,
    loadMaterialiser: deps?.loadMaterialiser,
  });

  assertSameVaultScope(expectedVaultId, vault, choices);
  assertNotAborted(choices?.signal);

  if (!planned.ok) {
    const messages = planned.errors.map((e) => e.message).filter(Boolean);
    throw new Error(
      messages.length > 0
        ? messages.join("; ")
        : "Cannot materialise one-shot adventure.",
    );
  }

  const applier = deps?.materialiser ?? adventureGraphMaterialiser;
  const applied = await applier.applyPlan(planned.plan, {
    vault,
    requestVaultId: expectedVaultId,
    getActiveVaultId: () => getLiveVaultId(vault, choices),
    signal: choices?.signal,
  });

  const rootNode = planned.plan.nodes.find(
    (n) => n.nodeKey === planned.plan.rootNodeKey,
  );
  const rootReused = planned.plan.reusedEntities.find(
    (r) => r.nodeKey === planned.plan.rootNodeKey,
  );
  const rootTitle =
    rootNode?.title ?? rootReused?.title ?? planned.plan.sourceTitle;

  return {
    rootEntityId: applied.rootEntityId,
    rootTitle,
    adventureLabel: applied.adventureLabel,
    packageId: planned.plan.packageId,
    packageHash: planned.plan.packageHash,
    createdCount: applied.createdEntityIds.length,
    reusedCount: applied.reusedEntityIds.length,
    edgesCreated: applied.edgesCreated,
    edgesSkipped: applied.edgesSkipped,
    hiddenCount: planned.plan.summary.hiddenCount,
    warnings: planned.plan.warnings,
    reusedEntityIds: applied.reusedEntityIds,
    createdEntityIds: applied.createdEntityIds,
    addedLabels: applied.addedLabels,
  };
}
