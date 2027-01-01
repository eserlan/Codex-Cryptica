import { isPrivateConnection } from "schema";
import type { Entity } from "schema";
import type { AdventureSession } from "@codex/adventure-engine";
import { isEntityHidden } from "./adventure-context-records";

const MAX_EXPANSION_DEPTH = 4;
const MAX_VISITED_NODES = 64;
const MAX_FANOUT_PER_NODE = 12;
const MAX_INBOUND_PER_NODE = 48;
const MAX_SESSION_ROOTS = 6;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "into",
  "what",
  "where",
  "when",
  "which",
  "who",
  "whom",
  "how",
  "are",
  "was",
  "were",
  "can",
  "could",
  "should",
  "would",
  "will",
  "have",
  "has",
  "had",
  "does",
  "did",
  "about",
  "there",
  "their",
  "they",
  "them",
  "your",
  "you",
]);

export interface RelationshipCandidate {
  entity: Entity;
  depth: number;
  score: number;
  via: string;
}

function extractQueryTokens(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  return [...new Set(tokens)];
}

export function buildPrimaryActionTerms(
  session: AdventureSession,
  action: string,
): Array<string | undefined> {
  return [action, session.visibleState?.location?.text];
}

function buildVisibleEntityMap(
  entities: readonly Entity[],
  includeHidden: boolean,
): Map<string, Entity> {
  const byId = new Map<string, Entity>();
  for (const entity of entities) {
    if (includeHidden || !isEntityHidden(entity)) {
      byId.set(entity.id, entity);
    }
  }
  return byId;
}

/** Walks `parent` links upward from `seedIds` so enclosing cities/polities stay in `roots`. */
export function collectLocationAncestorIds(
  entities: readonly Entity[],
  seedIds: ReadonlyArray<string | undefined>,
  includeHidden: boolean,
  maxHops = MAX_EXPANSION_DEPTH,
): string[] {
  const byId = buildVisibleEntityMap(entities, includeHidden);
  const seen = new Set<string>();
  const ancestors: string[] = [];
  for (const seedId of seedIds) {
    if (!seedId) continue;
    let current = byId.get(seedId);
    for (let hop = 0; hop < maxHops && current?.parent; hop += 1) {
      if (seen.has(current.parent)) break;
      const parent = byId.get(current.parent);
      if (!parent) break;
      seen.add(parent.id);
      ancestors.push(parent.id);
      current = parent;
    }
  }
  return ancestors;
}

function containsWholePhrase(haystack: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(haystack);
}

interface SessionNameEntry {
  entity: Entity;
  names: string[];
  position: number;
}

const sessionNameIndexes = new WeakMap<
  readonly Entity[],
  { entities: Entity[]; index: Map<string, SessionNameEntry[]> }
>();

function buildSessionNameIndex(
  entities: readonly Entity[],
): Map<string, SessionNameEntry[]> {
  const cached = sessionNameIndexes.get(entities);
  if (
    cached &&
    cached.entities.length === entities.length &&
    cached.entities.every((entity, index) => entity === entities[index])
  ) {
    return cached.index;
  }

  const index = new Map<string, SessionNameEntry[]>();
  entities.forEach((entity, position) => {
    const names = [entity.title, ...(entity.aliases ?? [])]
      .map((name) => name.trim())
      .filter((name) => name.length >= 4);
    if (names.length === 0) return;
    const entry = { entity, names, position };
    const firstTokens = new Set(
      names
        .map((name) => name.match(/[a-z0-9]+/i)?.[0].toLowerCase())
        .filter((token): token is string => Boolean(token)),
    );
    for (const token of firstTokens) {
      const entries = index.get(token) ?? [];
      entries.push(entry);
      index.set(token, entries);
    }
  });
  sessionNameIndexes.set(entities, { entities: [...entities], index });
  return index;
}

function buildSessionSearchText(session: AdventureSession): string {
  return [
    session.visibleState?.location?.text,
    session.visibleState?.situation?.text,
    ...(session.places ?? []).map((place) => place.name),
    ...(session.visibleState?.knownFacts ?? []).map((fact) => fact.text),
  ]
    .filter((part): part is string => Boolean(part))
    .join("\n");
}

function findSessionNameCandidates(
  index: ReadonlyMap<string, SessionNameEntry[]>,
  text: string,
): SessionNameEntry[] {
  const textTokens = new Set(
    text.match(/[a-z0-9]+/gi)?.map((token) => token.toLowerCase()) ?? [],
  );
  const candidates = new Map<string, SessionNameEntry>();
  for (const token of textTokens) {
    for (const entry of index.get(token) ?? []) {
      candidates.set(entry.entity.id, entry);
    }
  }
  return [...candidates.values()].sort((a, b) => a.position - b.position);
}

function matchSessionNameCandidates(
  candidates: readonly SessionNameEntry[],
  text: string,
  includeHidden: boolean,
): string[] {
  const matches: string[] = [];
  for (const { entity, names } of candidates) {
    if (!includeHidden && isEntityHidden(entity)) continue;
    if (!names.some((name) => containsWholePhrase(text, name))) continue;
    matches.push(entity.id);
    if (matches.length >= MAX_SESSION_ROOTS) break;
  }
  return matches;
}

/** Matches Vault entity names/aliases already established in places or known facts. */
export function collectSessionEntityRoots(
  entities: readonly Entity[],
  session: AdventureSession,
  includeHidden: boolean,
): string[] {
  const text = buildSessionSearchText(session);
  if (!text) return [];
  const candidates = findSessionNameCandidates(
    buildSessionNameIndex(entities),
    text,
  );
  return matchSessionNameCandidates(candidates, text, includeHidden);
}

export function activeScenarioSearchTerms(
  session: AdventureSession,
  includeHidden: boolean,
): string[] {
  const focusedId = session.scenarioCollection?.focusedScenarioId;
  return (session.scenarioCollection?.items ?? [])
    .filter((item) => {
      if (item.status === "resolved" || item.status === "abandoned") {
        return false;
      }
      return item.knowledge !== "unheard" || item.id === focusedId;
    })
    .flatMap((item) => [
      item.playerVisible.rumour,
      item.playerVisible.lead,
      ...(includeHidden
        ? [
            item.gmOnly.truth,
            ...(item.gmOnly.ifInvestigated ? [item.gmOnly.ifInvestigated] : []),
          ]
        : []),
    ]);
}

interface NeighborEdge {
  targetId: string;
  edgeType: string;
  isParent: boolean;
}

function visibleLinks(
  entity: Entity,
  byId: ReadonlyMap<string, Entity>,
  includeHidden: boolean,
): Array<{ target: string; type: string }> {
  return (entity.connections ?? []).filter(
    (link) =>
      (includeHidden || !isPrivateConnection(link)) && byId.has(link.target),
  );
}

function addInboundEdge(
  inbound: Map<string, NeighborEdge[]>,
  targetId: string,
  sourceId: string,
  edgeType: string,
  isParent = false,
): void {
  const list = inbound.get(targetId) ?? [];
  if (list.length >= MAX_INBOUND_PER_NODE) return;
  list.push({ targetId: sourceId, edgeType, isParent });
  inbound.set(targetId, list);
}

function collectEntityEdges(
  entity: Entity,
  byId: ReadonlyMap<string, Entity>,
  inbound: ReadonlyMap<string, NeighborEdge[]>,
  includeHidden: boolean,
  tokens: readonly string[],
): NeighborEdge[] {
  const parentEdge: NeighborEdge[] =
    entity.parent && byId.has(entity.parent)
      ? [{ targetId: entity.parent, edgeType: "parent", isParent: true }]
      : [];
  const outbound = visibleLinks(entity, byId, includeHidden).map((link) => ({
    targetId: link.target,
    edgeType: link.type,
    isParent: false,
  }));
  const reverse = inbound.get(entity.id) ?? [];
  const other = [...outbound, ...reverse];
  if (
    tokens.length > 0 &&
    other.length > MAX_FANOUT_PER_NODE - parentEdge.length
  ) {
    other.sort((a, b) => {
      const aTarget = byId.get(a.targetId);
      const bTarget = byId.get(b.targetId);
      const aScore = aTarget
        ? scoreNode(aTarget, a.edgeType, a.isParent, 1, tokens)
        : 0;
      const bScore = bTarget
        ? scoreNode(bTarget, b.edgeType, b.isParent, 1, tokens)
        : 0;
      return bScore - aScore;
    });
  }
  return [...parentEdge, ...other].slice(0, MAX_FANOUT_PER_NODE);
}

function buildAdjacency(
  entities: readonly Entity[],
  includeHidden: boolean,
  tokens: readonly string[],
): {
  byId: Map<string, Entity>;
  edgesFor: (entity: Entity) => NeighborEdge[];
} {
  const visible = entities.filter(
    (entity) => includeHidden || !isEntityHidden(entity),
  );
  const byId = new Map(visible.map((entity) => [entity.id, entity]));
  const inbound = new Map<string, NeighborEdge[]>();
  for (const entity of byId.values()) {
    if (entity.parent && byId.has(entity.parent)) {
      addInboundEdge(inbound, entity.parent, entity.id, "parent", true);
    }
    for (const link of visibleLinks(entity, byId, includeHidden)) {
      addInboundEdge(inbound, link.target, entity.id, link.type);
    }
  }
  return {
    byId,
    edgesFor: (entity: Entity) =>
      collectEntityEdges(entity, byId, inbound, includeHidden, tokens),
  };
}

function scoreNode(
  entity: Entity,
  edgeType: string,
  isParent: boolean,
  depth: number,
  tokens: readonly string[],
): number {
  const haystack = `${entity.title} ${entity.type} ${edgeType}`.toLowerCase();
  const matches = tokens.filter((token) => haystack.includes(token)).length;
  const polityBonus =
    isParent ||
    /kingdom|realm|nation|empire|country|capital|seat|polity|city|town/i.test(
      haystack,
    )
      ? 3
      : 0;
  return matches * 10 + polityBonus + 1 / Math.max(1, depth);
}

function recordCandidate(
  candidates: Map<string, RelationshipCandidate>,
  target: Entity,
  edge: NeighborEdge,
  depth: number,
  tokens: readonly string[],
): void {
  const score = scoreNode(target, edge.edgeType, edge.isParent, depth, tokens);
  const existing = candidates.get(target.id);
  if (!existing || score > existing.score) {
    candidates.set(target.id, {
      entity: target,
      depth,
      score,
      via: edge.edgeType,
    });
  }
}

function seedRoots(
  roots: readonly string[],
  byId: ReadonlyMap<string, Entity>,
): { visited: Set<string>; queue: Array<{ id: string; depth: number }> } {
  const visited = new Set<string>();
  const queue: Array<{ id: string; depth: number }> = [];
  for (const rootId of roots) {
    if (!byId.has(rootId) || visited.has(rootId)) continue;
    visited.add(rootId);
    queue.push({ id: rootId, depth: 0 });
  }
  return { visited, queue };
}

async function expandNeighbors(
  entity: Entity,
  nextDepth: number,
  edgesFor: (entity: Entity) => NeighborEdge[],
  byId: ReadonlyMap<string, Entity>,
  visited: Set<string>,
  queue: Array<{ id: string; depth: number }>,
  candidates: Map<string, RelationshipCandidate>,
  tokens: readonly string[],
  canTraverse: (entity: Entity) => boolean | Promise<boolean>,
): Promise<void> {
  for (const edge of edgesFor(entity)) {
    if (visited.size >= MAX_VISITED_NODES) break;
    const target = byId.get(edge.targetId);
    if (!target) continue;
    recordCandidate(candidates, target, edge, nextDepth, tokens);
    if (!visited.has(target.id) && (await canTraverse(target))) {
      visited.add(target.id);
      queue.push({ id: target.id, depth: nextDepth });
    }
  }
}

/**
 * Bounded BFS over the in-memory Vault index. Eligibility checks may hydrate
 * at most the same 64 nodes used by the traversal cap.
 * Prioritizes containment (`parent`) and query-matching typed relationships.
 */
export async function expandRelationshipCandidates(input: {
  entities: readonly Entity[];
  roots: readonly string[];
  query: string;
  includeHidden: boolean;
  maxCandidates: number;
  canTraverse?: (entity: Entity) => boolean | Promise<boolean>;
}): Promise<RelationshipCandidate[]> {
  if (input.maxCandidates <= 0 || input.roots.length === 0) return [];
  const tokens = extractQueryTokens(input.query);
  const { byId, edgesFor } = buildAdjacency(
    input.entities,
    input.includeHidden,
    tokens,
  );
  const { visited, queue } = seedRoots(input.roots, byId);
  const candidates = new Map<string, RelationshipCandidate>();
  const eligibility = new Map<string, boolean>();
  const canTraverse = async (entity: Entity): Promise<boolean> => {
    const cached = eligibility.get(entity.id);
    if (cached !== undefined) return cached;
    if (eligibility.size >= MAX_VISITED_NODES) return false;
    const allowed = await (input.canTraverse?.(entity) ?? true);
    eligibility.set(entity.id, allowed);
    return allowed;
  };

  while (queue.length > 0 && visited.size < MAX_VISITED_NODES) {
    const current = queue.shift()!;
    const entity = byId.get(current.id);
    if (
      !entity ||
      !(await canTraverse(entity)) ||
      current.depth >= MAX_EXPANSION_DEPTH
    )
      continue;
    await expandNeighbors(
      entity,
      current.depth + 1,
      edgesFor,
      byId,
      visited,
      queue,
      candidates,
      tokens,
      canTraverse,
    );
  }

  return [...candidates.values()]
    .sort((a, b) => b.score - a.score || a.depth - b.depth)
    .slice(0, input.maxCandidates);
}
