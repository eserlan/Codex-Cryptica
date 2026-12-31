import { normalizeEntityLabels } from "./labels-and-ids";
import type {
  EntityMatchCandidate,
  EntityMatchDecision,
  ExistingEntitySummary,
  MaterialisationError,
  ReusedEntityPlan,
  SourceRole,
} from "./types";

export function normalizeMatchName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

const COMPATIBLE_TYPES: Record<string, readonly string[]> = {
  character: ["character", "creature", "npc"],
  creature: ["creature", "character", "npc"],
  location: ["location"],
  faction: ["faction"],
  item: ["item"],
  note: ["note"],
};

function compatibleTypesFor(entityType: string): readonly string[] {
  const key = entityType.trim().toLowerCase();
  return COMPATIBLE_TYPES[key] ?? [key];
}

interface IndexedNameHit {
  entity: ExistingEntitySummary;
  matchedBy: "title" | "alias";
}

export interface ExistingEntityIndex {
  byId: Map<string, ExistingEntitySummary>;
  byPackageHashSource: Map<string, ExistingEntitySummary[]>;
  byPackageSource: Map<string, ExistingEntitySummary[]>;
  byTypeAndName: Map<string, Map<string, IndexedNameHit[]>>;
}

function addNameHit(
  byTypeAndName: Map<string, Map<string, IndexedNameHit[]>>,
  entityType: string,
  rawName: string,
  entity: ExistingEntitySummary,
  matchedBy: "title" | "alias",
): void {
  const normName = normalizeMatchName(rawName);
  if (!normName) return;
  let typeBucket = byTypeAndName.get(entityType);
  if (!typeBucket) {
    typeBucket = new Map();
    byTypeAndName.set(entityType, typeBucket);
  }
  const list = typeBucket.get(normName) ?? [];
  list.push({ entity, matchedBy });
  typeBucket.set(normName, list);
}

function pushToMap<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key) ?? [];
  list.push(value);
  map.set(key, list);
}

export function buildExistingEntityIndex(
  existingEntities: readonly ExistingEntitySummary[],
): ExistingEntityIndex {
  const byId = new Map<string, ExistingEntitySummary>();
  const byPackageHashSource = new Map<string, ExistingEntitySummary[]>();
  const byPackageSource = new Map<string, ExistingEntitySummary[]>();
  const byTypeAndName = new Map<string, Map<string, IndexedNameHit[]>>();

  for (const entity of existingEntities) {
    byId.set(entity.id, entity);
    const src = entity.adventureSource;
    if (src?.packageId && src.sourceId) {
      pushToMap(byPackageSource, `${src.packageId}\0${src.sourceId}`, entity);
      if (src.packageHash) {
        pushToMap(
          byPackageHashSource,
          `${src.packageId}\0${src.packageHash}\0${src.sourceId}`,
          entity,
        );
      }
    }
    const normType = entity.type.trim().toLowerCase();
    addNameHit(byTypeAndName, normType, entity.title, entity, "title");
    for (const alias of entity.aliases ?? []) {
      addNameHit(byTypeAndName, normType, alias, entity, "alias");
    }
  }

  return { byId, byPackageHashSource, byPackageSource, byTypeAndName };
}

export interface MatchableEntityTarget {
  sourceId: string;
  nodeKey: string;
  role: SourceRole;
  title: string;
  entityType: string;
  aliases?: readonly string[];
}

export interface MatchEntityContext {
  packageId: string;
  packageHash: string;
  forceNewCopy: boolean;
  confirmedReuse?: Readonly<Record<string, string>>;
}

function sortCandidatesById(
  candidates: EntityMatchCandidate[],
): EntityMatchCandidate[] {
  return [...candidates].sort((a, b) => a.entityId.localeCompare(b.entityId));
}

function findProvenanceMatch(
  sourceId: string,
  index: ExistingEntityIndex,
  ctx: MatchEntityContext,
): ExistingEntitySummary[] {
  if (ctx.forceNewCopy) return [];
  const exactHash =
    index.byPackageHashSource.get(
      `${ctx.packageId}\0${ctx.packageHash}\0${sourceId}`,
    ) ?? [];
  if (exactHash.length > 0) {
    return [...exactHash].sort((a, b) => a.id.localeCompare(b.id));
  }
  const samePkg =
    index.byPackageSource.get(`${ctx.packageId}\0${sourceId}`) ?? [];
  return [...samePkg].sort((a, b) => a.id.localeCompare(b.id));
}

function findTitleAliasCandidates(
  target: MatchableEntityTarget,
  index: ExistingEntityIndex,
): EntityMatchCandidate[] {
  const names = [target.title, ...(target.aliases ?? [])]
    .map(normalizeMatchName)
    .filter(Boolean);
  const byId = new Map<string, EntityMatchCandidate>();
  const types = compatibleTypesFor(target.entityType);

  for (const type of types) {
    const typeBucket = index.byTypeAndName.get(type);
    if (!typeBucket) continue;
    for (const normName of names) {
      for (const hit of typeBucket.get(normName) ?? []) {
        const existing = byId.get(hit.entity.id);
        if (!existing || hit.matchedBy === "title") {
          byId.set(hit.entity.id, {
            entityId: hit.entity.id,
            title: hit.entity.title,
            type: hit.entity.type,
            matchedBy: hit.matchedBy,
          });
        }
      }
    }
  }
  return sortCandidatesById([...byId.values()]);
}

export function validateConfirmedReuseTargets(
  confirmedReuse: Readonly<Record<string, string>> | undefined,
  index: ExistingEntityIndex,
): MaterialisationError[] {
  if (!confirmedReuse) return [];
  const errors: MaterialisationError[] = [];
  for (const [sourceId, entityId] of Object.entries(confirmedReuse)) {
    if (!entityId || !index.byId.has(entityId)) {
      errors.push({
        code: "INVALID_REUSE_TARGET",
        message: `Confirmed reuse target "${entityId}" for source "${sourceId}" does not exist in existing vault entities.`,
        entityId: sourceId,
      });
    }
  }
  return errors;
}

export function matchEntityTarget(
  target: MatchableEntityTarget,
  index: ExistingEntityIndex,
  ctx: MatchEntityContext,
):
  | { ok: true; decision: EntityMatchDecision }
  | { ok: false; error: MaterialisationError } {
  const confirmedId = ctx.confirmedReuse?.[target.sourceId];
  if (confirmedId !== undefined) {
    const entity = index.byId.get(confirmedId);
    if (!entity) {
      return {
        ok: false,
        error: {
          code: "INVALID_REUSE_TARGET",
          message: `Confirmed reuse target "${confirmedId}" for source "${target.sourceId}" was not found.`,
          entityId: target.sourceId,
        },
      };
    }
    const compat = compatibleTypesFor(target.entityType);
    if (!compat.includes(entity.type.trim().toLowerCase())) {
      return {
        ok: false,
        error: {
          code: "INVALID_REUSE_TARGET",
          message: `Confirmed reuse target "${confirmedId}" has incompatible type "${entity.type}" for "${target.entityType}".`,
          entityId: target.sourceId,
        },
      };
    }
    return {
      ok: true,
      decision: {
        sourceId: target.sourceId,
        nodeKey: target.nodeKey,
        role: target.role,
        title: target.title,
        entityType: target.entityType,
        status: "reuse-confirmed",
        matchedEntityId: entity.id,
        candidates: [
          {
            entityId: entity.id,
            title: entity.title,
            type: entity.type,
            matchedBy: "title",
          },
        ],
      },
    };
  }

  const provenanceMatches = findProvenanceMatch(target.sourceId, index, ctx);
  if (provenanceMatches.length > 0) {
    const best = provenanceMatches[0]!;
    return {
      ok: true,
      decision: {
        sourceId: target.sourceId,
        nodeKey: target.nodeKey,
        role: target.role,
        title: target.title,
        entityType: target.entityType,
        status: "reuse-provenance",
        matchedEntityId: best.id,
        candidates: provenanceMatches.map((entity) => ({
          entityId: entity.id,
          title: entity.title,
          type: entity.type,
          matchedBy: "provenance",
        })),
      },
    };
  }

  const candidates = findTitleAliasCandidates(target, index);
  if (candidates.length === 1) {
    return {
      ok: true,
      decision: {
        sourceId: target.sourceId,
        nodeKey: target.nodeKey,
        role: target.role,
        title: target.title,
        entityType: target.entityType,
        status: "ambiguous-title",
        candidates,
        reason: `Exact title/alias match with existing ${candidates[0]!.type} "${candidates[0]!.title}" requires explicit confirmation.`,
      },
    };
  }
  if (candidates.length > 1) {
    return {
      ok: true,
      decision: {
        sourceId: target.sourceId,
        nodeKey: target.nodeKey,
        role: target.role,
        title: target.title,
        entityType: target.entityType,
        status: "ambiguous-duplicate",
        candidates,
        reason: `Multiple existing entities (${candidates.length}) match "${target.title}"; confirm which entity to reuse or leave unconfirmed to create a new entry.`,
      },
    };
  }

  return {
    ok: true,
    decision: {
      sourceId: target.sourceId,
      nodeKey: target.nodeKey,
      role: target.role,
      title: target.title,
      entityType: target.entityType,
      status: "create",
      candidates: [],
    },
  };
}

export function matchEntityTargets(
  targets: ReadonlyArray<MatchableEntityTarget & { isHidden: boolean }>,
  existingIndex: ExistingEntityIndex,
  matchCtx: MatchEntityContext,
  adventureLabel: string,
) {
  const matchDecisions: EntityMatchDecision[] = [];
  const reusedEntities: ReusedEntityPlan[] = [];
  const reusedByNodeKey = new Map<string, ReusedEntityPlan>();
  const errors: MaterialisationError[] = [];
  for (const t of targets) {
    const res = matchEntityTarget(t, existingIndex, matchCtx);
    if (!res.ok) {
      errors.push(res.error);
      continue;
    }
    matchDecisions.push(res.decision);
    const st = res.decision.status;
    if (st !== "reuse-provenance" && st !== "reuse-confirmed") continue;
    const ex = existingIndex.byId.get(res.decision.matchedEntityId!)!;
    const needsLabel = !normalizeEntityLabels(ex.labels).includes(
      adventureLabel,
    );
    const reused: ReusedEntityPlan = {
      sourceId: t.sourceId,
      nodeKey: t.nodeKey,
      role: t.role,
      entityId: ex.id,
      title: ex.title,
      type: ex.type,
      matchStatus: st,
      needsAdventureLabel: needsLabel,
      labelsToAdd: needsLabel ? [adventureLabel] : [],
      isHidden: t.isHidden,
    };
    reusedEntities.push(reused);
    reusedByNodeKey.set(t.nodeKey, reused);
  }
  return { errors, matchDecisions, reusedEntities, reusedByNodeKey };
}
