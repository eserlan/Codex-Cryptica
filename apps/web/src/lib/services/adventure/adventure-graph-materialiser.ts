import type { Entity } from "schema";
import type {
  AdventureMaterialisationInput,
  AdventureMaterialisationPlan,
  ExistingEntitySummary,
  PlannedConnectionEdge,
  PlannedEntityNode,
} from "@codex/adventure-engine/materialiser";
import {
  assertSameVaultAndSignal,
  attachLabelsToReusedEntities,
  findMissingLabels,
  rollbackMaterialisation,
} from "./adventure-graph-materialiser-rollback";
import type {
  AddedLabelRecord,
  AdventureGraphMaterialiserDeps,
  AdventureMaterialiserVaultGateway,
  ApplyMaterialisationOptions,
  ApplyMaterialisationResult,
  MaterialiseAdventureOptions,
  MaterialiseAdventureResult,
  MaterialiserEntitySnapshot,
} from "./adventure-graph-materialiser-types";

export * from "./adventure-graph-materialiser-types";

interface ApplyExecutionContext {
  gateway: AdventureMaterialiserVaultGateway;
  expectedVaultId: string | null;
  getActiveVaultId: () => string | null;
  signal?: AbortSignal;
  createdEntityIds: string[];
  knownPaths: Map<string, string[]>;
  addedLabels: AddedLabelRecord[];
  nodeKeyToEntityId: Map<string, string>;
}

function captureKnownPath(
  knownPaths: Map<string, string[]>,
  gateway: AdventureMaterialiserVaultGateway,
  entityId: string,
): void {
  const path = gateway.entities?.[entityId]?._path;
  if (Array.isArray(path) && path.length > 0) {
    knownPaths.set(entityId, [...path]);
  } else if (typeof path === "string" && path.length > 0) {
    knownPaths.set(entityId, path.split("/").filter(Boolean));
  } else {
    knownPaths.set(entityId, [`${entityId}.md`]);
  }
}

function isNodeParentReady(
  node: PlannedEntityNode,
  available: ReadonlySet<string>,
): boolean {
  return (
    Boolean(node.parentEntityId) ||
    !node.parentNodeKey ||
    available.has(node.parentNodeKey)
  );
}

function orderNodesParentBeforeChild(
  nodes: readonly PlannedEntityNode[],
  rootNodeKey: string,
  initialKeys: ReadonlySet<string>,
): PlannedEntityNode[] {
  const available = new Set(initialKeys);
  const ordered: PlannedEntityNode[] = [];
  const remaining = [...nodes];
  const rootIdx = remaining.findIndex(
    (n) => n.nodeKey === rootNodeKey || !n.parentNodeKey,
  );
  if (rootIdx !== -1) {
    const [root] = remaining.splice(rootIdx, 1);
    ordered.push(root);
    available.add(root.nodeKey);
  }
  while (remaining.length > 0) {
    let progressed = false;
    for (let i = 0; i < remaining.length;) {
      const n = remaining[i]!;
      if (!isNodeParentReady(n, available)) {
        i += 1;
        continue;
      }
      remaining.splice(i, 1);
      ordered.push(n);
      available.add(n.nodeKey);
      progressed = true;
    }
    if (!progressed) {
      throw new Error(
        `Cannot order materialisation nodes; unresolved parentNodeKey for "${remaining[0]!.nodeKey}".`,
      );
    }
  }
  return ordered;
}

function matchesPlanProvenance(
  src: MaterialiserEntitySnapshot["adventureSource"],
  plan: AdventureMaterialisationPlan,
): src is NonNullable<MaterialiserEntitySnapshot["adventureSource"]> & {
  sourceId: string;
} {
  if (!src?.sourceId) return false;
  if (
    src.packageId !== plan.packageId ||
    src.packageHash !== plan.packageHash
  ) {
    return false;
  }
  return !src.adventureLabel || src.adventureLabel === plan.adventureLabel;
}

function buildProvenanceRetryMap(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
  plan: AdventureMaterialisationPlan,
): Map<string, string> {
  const bySourceId = new Map<string, string>();
  if (!entities) return bySourceId;
  for (const [id, entity] of Object.entries(entities)) {
    if (!matchesPlanProvenance(entity.adventureSource, plan)) continue;
    const key = entity.adventureSource.sourceId;
    if (!bySourceId.has(key)) bySourceId.set(key, entity.id ?? id);
  }
  return bySourceId;
}

function makeEdgeKey(
  sourceId: string,
  targetId: string,
  type: string,
  label = "",
): string {
  return `${sourceId}\0${targetId}\0${type.trim().toLowerCase()}\0${label.trim().toLowerCase()}`;
}

function buildExistingEdgeKeys(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
): Set<string> {
  const keys = new Set<string>();
  if (!entities) return keys;
  for (const [id, entity] of Object.entries(entities)) {
    const sourceId = entity.id ?? id;
    for (const c of entity.connections ?? []) {
      keys.add(makeEdgeKey(sourceId, c.target, c.type, c.label));
    }
  }
  return keys;
}

function buildCreateInitialData(
  node: PlannedEntityNode,
  resolvedParentId: string | undefined,
): Partial<Entity> {
  const src = node.adventureSource;
  return {
    content: node.content,
    lore: node.lore,
    labels: [...node.labels],
    aliases: [...node.aliases],
    status: "active",
    visibility: node.visibility,
    adventureSource: {
      ...src,
      actorIds: [...src.actorIds],
      encounterIds: [...src.encounterIds],
      ...(src.sourceAuthors ? { sourceAuthors: [...src.sourceAuthors] } : {}),
    },
    ...(node.kind ? { kind: node.kind } : {}),
    ...(resolvedParentId ? { parent: resolvedParentId } : {}),
  };
}

function queueLabelAddition(
  pendingLabels: Map<string, string[]>,
  entityId: string,
  labels: readonly string[],
): void {
  const current = pendingLabels.get(entityId) ?? [];
  const missing = findMissingLabels(current, labels);
  if (missing.length > 0) pendingLabels.set(entityId, [...current, ...missing]);
}

async function createOrReuseNodes(
  ctx: ApplyExecutionContext,
  plan: AdventureMaterialisationPlan,
  pendingLabels: Map<string, string[]>,
  reusedEntityIds: Set<string>,
): Promise<void> {
  const ordered = orderNodesParentBeforeChild(
    plan.nodes,
    plan.rootNodeKey,
    new Set(ctx.nodeKeyToEntityId.keys()),
  );
  const provenanceMatches = buildProvenanceRetryMap(ctx.gateway.entities, plan);

  for (const node of ordered) {
    const retryMatchId = provenanceMatches.get(node.sourceId);
    if (retryMatchId) {
      ctx.nodeKeyToEntityId.set(node.nodeKey, retryMatchId);
      reusedEntityIds.add(retryMatchId);
      queueLabelAddition(pendingLabels, retryMatchId, [plan.adventureLabel]);
      continue;
    }
    const parentId =
      node.parentEntityId ??
      (node.parentNodeKey
        ? ctx.nodeKeyToEntityId.get(node.parentNodeKey)
        : undefined);
    assertSameVaultAndSignal(ctx);
    const created = await ctx.gateway.createEntity(
      node.type,
      node.title,
      buildCreateInitialData(node, parentId),
    );
    const id = typeof created === "string" ? created : created.id;
    ctx.createdEntityIds.push(id);
    captureKnownPath(ctx.knownPaths, ctx.gateway, id);
    assertSameVaultAndSignal(ctx);
    ctx.nodeKeyToEntityId.set(node.nodeKey, id);
  }
}

function resolveEdgeEndpoints(
  ctx: ApplyExecutionContext,
  edge: PlannedConnectionEdge,
): { sourceId: string; targetId: string } {
  const sourceId = ctx.nodeKeyToEntityId.get(edge.sourceNodeKey);
  const targetId =
    edge.targetEntityId ?? ctx.nodeKeyToEntityId.get(edge.targetNodeKey);
  if (!sourceId || !targetId) {
    throw new Error(
      `Cannot wire edge "${edge.label}": missing resolved endpoint (${edge.sourceNodeKey} -> ${edge.targetNodeKey}).`,
    );
  }
  return { sourceId, targetId };
}

async function wireSingleEdge(
  ctx: ApplyExecutionContext,
  edge: PlannedConnectionEdge,
  existing: ReadonlySet<string>,
  seen: Set<string>,
  reusedPlanEntityIds: ReadonlySet<string>,
): Promise<"created" | "skipped"> {
  const { sourceId, targetId } = resolveEdgeEndpoints(ctx, edge);
  const edgeKey = makeEdgeKey(sourceId, targetId, edge.type, edge.label);
  if (
    reusedPlanEntityIds.has(sourceId) ||
    existing.has(edgeKey) ||
    seen.has(edgeKey)
  ) {
    return "skipped";
  }
  assertSameVaultAndSignal(ctx);
  const added = await ctx.gateway.addConnection(
    sourceId,
    targetId,
    edge.type,
    edge.label,
    1.0,
    edge.hidden ? { hidden: true } : undefined,
  );
  assertSameVaultAndSignal(ctx);
  if (added === false) {
    throw new Error(
      `Failed to add connection "${edge.label}" (${edge.type}) from "${sourceId}" to "${targetId}".`,
    );
  }
  seen.add(edgeKey);
  return "created";
}

async function applyPlannedEdges(
  ctx: ApplyExecutionContext,
  plan: AdventureMaterialisationPlan,
  reusedPlanEntityIds: ReadonlySet<string>,
): Promise<{ edgesCreated: number; edgesSkipped: number }> {
  const existing = buildExistingEdgeKeys(ctx.gateway.entities);
  const seen = new Set<string>();
  let edgesCreated = 0;
  let edgesSkipped = 0;

  for (const edge of plan.edges) {
    const status = await wireSingleEdge(
      ctx,
      edge,
      existing,
      seen,
      reusedPlanEntityIds,
    );
    if (status === "created") edgesCreated += 1;
    else edgesSkipped += 1;
  }
  return { edgesCreated, edgesSkipped };
}

function toSummaryAdventureSource(
  src: MaterialiserEntitySnapshot["adventureSource"],
): ExistingEntitySummary["adventureSource"] | undefined {
  if (!src) return undefined;
  return {
    packageId: src.packageId,
    packageVersion: src.packageVersion,
    packageHash: src.packageHash,
    ...(src.sourceId ? { sourceId: src.sourceId } : {}),
    ...(src.adventureLabel ? { adventureLabel: src.adventureLabel } : {}),
  };
}

function toSummaryItem(
  id: string,
  entity: MaterialiserEntitySnapshot,
): ExistingEntitySummary {
  const adventureSource = toSummaryAdventureSource(entity.adventureSource);
  const optional = {
    kind: entity.kind,
    parent: entity.parent,
    visibility: entity.visibility,
    aliases: entity.aliases ? [...entity.aliases] : undefined,
    labels: entity.labels ? [...entity.labels] : undefined,
    connections: entity.connections?.map((c) => ({ ...c })),
    adventureSource,
  };
  const summary: ExistingEntitySummary = {
    id: entity.id ?? id,
    type: entity.type ?? "note",
    title: entity.title ?? id,
  };
  for (const [k, v] of Object.entries(optional)) {
    if (v !== undefined) {
      (summary as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return summary;
}

function toExistingEntitySummaries(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
): ExistingEntitySummary[] {
  if (!entities) return [];
  return Object.entries(entities).map(([id, entity]) =>
    toSummaryItem(id, entity),
  );
}

export class AdventureGraphMaterialiser {
  constructor(private readonly deps: AdventureGraphMaterialiserDeps = {}) {}

  private async resolveGateway(
    override?: AdventureMaterialiserVaultGateway,
  ): Promise<AdventureMaterialiserVaultGateway> {
    if (override) return override;
    if (this.deps.vault) return this.deps.vault;
    if (this.deps.getDefaultVault) return this.deps.getDefaultVault();
    const { vault } = await import("#lib/stores/vault.svelte.js");
    return vault;
  }

  private loadMaterialiserModule() {
    return this.deps.loadMaterialiser
      ? this.deps.loadMaterialiser()
      : import("@codex/adventure-engine/materialiser");
  }

  async applyPlan(
    plan: AdventureMaterialisationPlan,
    options: ApplyMaterialisationOptions = {},
  ): Promise<ApplyMaterialisationResult> {
    const gateway = await this.resolveGateway(options.vault);
    const getActiveVaultId = () =>
      (options.getActiveVaultId
        ? options.getActiveVaultId()
        : gateway.activeVaultId) ?? null;
    const expectedVaultId =
      options.requestVaultId !== undefined
        ? (options.requestVaultId ?? null)
        : getActiveVaultId();
    assertSameVaultAndSignal({
      expectedVaultId,
      getActiveVaultId,
      signal: options.signal,
    });

    const nodeKeyToEntityId = new Map<string, string>();
    const pendingLabels = new Map<string, string[]>();
    const reusedPlanIds = new Set<string>();
    const reusedIds = new Set<string>();
    for (const reused of plan.reusedEntities) {
      nodeKeyToEntityId.set(reused.nodeKey, reused.entityId);
      reusedPlanIds.add(reused.entityId);
      reusedIds.add(reused.entityId);
      queueLabelAddition(pendingLabels, reused.entityId, reused.labelsToAdd);
    }

    const ctx: ApplyExecutionContext = {
      gateway,
      expectedVaultId,
      getActiveVaultId,
      signal: options.signal,
      createdEntityIds: [],
      knownPaths: new Map<string, string[]>(),
      addedLabels: [],
      nodeKeyToEntityId,
    };

    try {
      await createOrReuseNodes(ctx, plan, pendingLabels, reusedIds);
      const { edgesCreated, edgesSkipped } = await applyPlannedEdges(
        ctx,
        plan,
        reusedPlanIds,
      );
      await attachLabelsToReusedEntities(ctx, pendingLabels);
      const rootEntityId = nodeKeyToEntityId.get(plan.rootNodeKey);
      if (!rootEntityId) {
        throw new Error(
          `Materialisation plan did not resolve root node "${plan.rootNodeKey}".`,
        );
      }
      return {
        rootEntityId,
        adventureLabel: plan.adventureLabel,
        createdEntityIds: ctx.createdEntityIds,
        reusedEntityIds: [...reusedIds],
        nodeIdMap: Object.fromEntries(nodeKeyToEntityId),
        addedLabels: ctx.addedLabels,
        edgesCreated,
        edgesSkipped,
      };
    } catch (error) {
      return rollbackMaterialisation({
        gateway,
        expectedVaultId,
        getActiveVaultId,
        createdEntityIds: ctx.createdEntityIds,
        knownPaths: ctx.knownPaths,
        addedLabels: ctx.addedLabels,
        originalError: error,
        revertLabelInVault: options.revertLabelInVault,
      });
    }
  }

  async materialise(
    input: AdventureMaterialisationInput,
    options: MaterialiseAdventureOptions = {},
  ): Promise<MaterialiseAdventureResult> {
    const gateway = await this.resolveGateway(options.vault);
    const materialiser = await this.loadMaterialiserModule();
    const existingEntities =
      options.existingEntities ?? toExistingEntitySummaries(gateway.entities);
    const planned = await materialiser.createAdventureMaterialisationPlan(
      input,
      { ...options, existingEntities },
    );
    if (!planned.ok) return planned;
    const applied = await this.applyPlan(planned.plan, {
      ...options,
      vault: gateway,
    });
    return { ok: true, plan: planned.plan, applied };
  }
}

export const adventureGraphMaterialiser = new AdventureGraphMaterialiser();

export async function applyAdventureMaterialisationPlan(
  plan: AdventureMaterialisationPlan,
  options: ApplyMaterialisationOptions = {},
): Promise<ApplyMaterialisationResult> {
  return adventureGraphMaterialiser.applyPlan(plan, options);
}
