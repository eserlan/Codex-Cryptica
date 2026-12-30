import { UNKNOWN_SCENE_PROGRESSION } from "../unresolved-codes";
import type {
  AdventureJsonScene,
  AdventureJsonUnresolved,
  SceneTransitionBranch,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";
import { formatClimaxSetPieceText } from "./unresolved-helpers";

export interface CompiledScenesResult {
  openingSceneId: string;
  scenes: AdventureJsonScene[];
  sceneByLocId: Map<string, string>;
  climaxSceneByPieceId: Map<string, string>;
}

function computeBfsDepths(
  entryId: string,
  adjacency: Map<string, string[]>,
): Map<string, number> {
  const depth = new Map<string, number>([[entryId, 0]]);
  const queue = [entryId];
  for (let i = 0; i < queue.length; i += 1) {
    const cur = queue[i]!;
    const curDepth = depth.get(cur)!;
    for (const next of adjacency.get(cur) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, curDepth + 1);
        queue.push(next);
      }
    }
  }
  return depth;
}

type CandidateBranch = { to: string; desc: string; cond?: string };

function compileLocationScenes(
  world: WorldCompilationResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
): { locScenes: AdventureJsonScene[]; sceneByLocId: Map<string, string> } {
  const sceneByLocId = new Map<string, string>();
  const locScenes: AdventureJsonScene[] = world.locations.map((loc) => {
    const src = world.locationRecordsByCompiledId.get(loc.id)!;
    const sceneId = alloc.allocate("scene", `loc-${loc.name}`);
    sceneByLocId.set(loc.id, sceneId);
    nameIndex.addScene(loc.name, sceneId);
    const body =
      src.detailState === "horizon"
        ? undefined
        : [src.hazard, src.role, src.relation].filter(Boolean).join(" ") ||
          undefined;
    return {
      id: sceneId,
      title: loc.name,
      summary: loc.summary,
      locationId: loc.id,
      ...(body ? { body } : {}),
      visibility: "player-visible",
      epistemicStatus: loc.epistemicStatus,
      sourceRef: { section: "Key Locations", anchor: src.id },
    };
  });
  return { locScenes, sceneByLocId };
}

function resolveClimaxSceneMeta(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  sceneId: string,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
): {
  summary: string;
  body: string;
  epistemicStatus: "explicit" | "inferred" | "unresolved";
} {
  const isHorizon = piece.detailState === "horizon";
  const body = formatClimaxSetPieceText(piece, isHorizon);
  if (!isHorizon) {
    const locSuffix = piece.location ? ` at ${piece.location}` : "";
    return {
      summary: `Final confrontation${locSuffix}.`,
      body,
      epistemicStatus: "explicit",
    };
  }
  unresolved.push({
    id: alloc.allocate("unresolved", `horizon-${piece.id}`),
    code: "HORIZON_NODE_UNEXPANDED",
    message: `Act ${piece.act} climax "${piece.title}" is a Horizon sketch; expand before detailed play if visited.`,
    relatedEntityId: sceneId,
    context: "prepMode=horizon; detailState=horizon",
    epistemicStatus: "unresolved",
  });
  const hook = piece.horizon?.hook?.trim();
  return {
    summary: hook || `Approaching ${piece.title}.`,
    body,
    epistemicStatus: hook ? "inferred" : "unresolved",
  };
}

function compileSingleClimaxScene(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): { scene: AdventureJsonScene; locId: string | undefined } {
  const sceneId = alloc.allocate("scene", `climax-${piece.title}`);
  const locId = nameIndex.resolveLocationId(piece.location);
  const meta = resolveClimaxSceneMeta(piece, sceneId, alloc, unresolved);
  const scene: AdventureJsonScene = {
    id: sceneId,
    title: piece.title,
    summary: meta.summary,
    conditions: [`Act ${piece.act} Climax Crucible`],
    branches: [],
    visibility: "player-visible",
    // Climax titles are GM-only set-piece names; players get the neutral summary.
    fieldVisibility: {
      title: "gm-only",
      body: "gm-only",
      conditions: "gm-only",
    },
    epistemicStatus: meta.epistemicStatus,
    sourceRef: { section: "Climax Crucible", anchor: piece.id },
  };
  if (locId) scene.locationId = locId;
  if (meta.body) scene.body = meta.body;
  return { locId, scene };
}

function compileClimaxScenes(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): {
  climaxScenes: AdventureJsonScene[];
  climaxSceneByPieceId: Map<string, string>;
  climaxTargetLocIds: Map<string, string | undefined>;
} {
  const climaxScenes: AdventureJsonScene[] = [];
  const climaxSceneByPieceId = new Map<string, string>();
  const climaxTargetLocIds = new Map<string, string | undefined>();
  for (const piece of scenario.climaxSetPieces) {
    const { scene, locId } = compileSingleClimaxScene(
      piece,
      alloc,
      nameIndex,
      unresolved,
    );
    climaxScenes.push(scene);
    climaxSceneByPieceId.set(piece.id, scene.id);
    climaxTargetLocIds.set(scene.id, locId);
  }
  return { climaxScenes, climaxSceneByPieceId, climaxTargetLocIds };
}

function addCandidateBranch(
  candidateAdj: Map<string, CandidateBranch[]>,
  seenTargets: Map<string, Set<string>>,
  from: string,
  to: string | undefined,
  desc: string,
  cond?: string,
): void {
  if (!to || from === to) return;
  let seen = seenTargets.get(from);
  if (!seen) {
    seen = new Set<string>();
    seenTargets.set(from, seen);
  }
  if (seen.has(to)) return;
  seen.add(to);
  const list = candidateAdj.get(from) ?? [];
  list.push({ to, desc, cond });
  candidateAdj.set(from, list);
}

function indexEdgesByFrom(
  edges: CompilableAdventureScenarioDocument["graph"]["edges"],
): Map<
  string,
  CompilableAdventureScenarioDocument["graph"]["edges"][number][]
> {
  const byFrom = new Map<
    string,
    CompilableAdventureScenarioDocument["graph"]["edges"][number][]
  >();
  for (const edge of edges) {
    const list = byFrom.get(edge.from) ?? [];
    list.push(edge);
    byFrom.set(edge.from, list);
  }
  return byFrom;
}

function collectSituationEdges(
  scenario: CompilableAdventureScenarioDocument,
  edgesByFrom: ReturnType<typeof indexEdgesByFrom>,
): CompilableAdventureScenarioDocument["graph"]["edges"][number][] {
  const sitNodes = scenario.graph.nodes.filter((n) => n.kind === "situation");
  const sitIds = new Set(
    sitNodes.length > 0 ? sitNodes.map((n) => n.id) : ["situation"],
  );
  const sitEdges: CompilableAdventureScenarioDocument["graph"]["edges"][number][] =
    [];
  for (const sitId of sitIds) {
    for (const edge of edgesByFrom.get(sitId) ?? []) {
      if (edge.type === "leads_to" || edge.type === "resolves_to") {
        sitEdges.push(edge);
      }
    }
  }
  return sitEdges;
}

interface BranchBuilderCtx {
  candidateAdj: Map<string, CandidateBranch[]>;
  seenTargets: Map<string, Set<string>>;
  world: WorldCompilationResult;
  sceneByLocId: Map<string, string>;
  locationById: Map<string, WorldCompilationResult["locations"][number]>;
}

function addFallbackEntryCandidates(
  ctx: BranchBuilderCtx,
  openingSceneId: string,
): void {
  for (const entryLocId of ctx.world.entryLocationIds) {
    const locName = ctx.locationById.get(entryLocId)?.name ?? "starting area";
    addCandidateBranch(
      ctx.candidateAdj,
      ctx.seenTargets,
      openingSceneId,
      ctx.sceneByLocId.get(entryLocId),
      `Enter ${locName}.`,
    );
  }
}

function addOpeningSceneCandidates(
  ctx: BranchBuilderCtx,
  openingSceneId: string,
  scenario: CompilableAdventureScenarioDocument,
  sitEdges: CompilableAdventureScenarioDocument["graph"]["edges"][number][],
): void {
  if (sitEdges.length === 0) {
    if (scenario.graph.edges.length === 0) {
      addFallbackEntryCandidates(ctx, openingSceneId);
    }
    return;
  }
  for (const edge of sitEdges) {
    const targetLocId = ctx.world.locationSourceToId.get(edge.to);
    const targetSceneId = targetLocId
      ? ctx.sceneByLocId.get(targetLocId)
      : undefined;
    if (!targetSceneId || !targetLocId) continue;
    const name = ctx.locationById.get(targetLocId)?.name ?? "entry";
    addCandidateBranch(
      ctx.candidateAdj,
      ctx.seenTargets,
      openingSceneId,
      targetSceneId,
      `Begin at ${name}.`,
    );
  }
}

function addConnectionCandidatesForLocation(
  ctx: BranchBuilderCtx,
  loc: WorldCompilationResult["locations"][number],
): void {
  const fromScene = ctx.sceneByLocId.get(loc.id)!;
  for (const conn of loc.connections ?? []) {
    const targetLoc = ctx.locationById.get(conn.targetLocationId);
    const targetName = targetLoc?.name ?? conn.targetLocationId;
    addCandidateBranch(
      ctx.candidateAdj,
      ctx.seenTargets,
      fromScene,
      ctx.sceneByLocId.get(conn.targetLocationId),
      `Travel to ${targetName}.`,
      conn.travelConditions?.[0],
    );
  }
}

function addGraphEdgeBranch(
  ctx: BranchBuilderCtx,
  edge: CompilableAdventureScenarioDocument["graph"]["edges"][number],
): void {
  if (edge.type !== "leads_to" && edge.type !== "resolves_to") return;
  const fromLoc = ctx.world.locationSourceToId.get(edge.from);
  const toLoc = ctx.world.locationSourceToId.get(edge.to);
  if (!fromLoc || !toLoc) return;
  const targetName = ctx.locationById.get(toLoc)?.name ?? toLoc;
  addCandidateBranch(
    ctx.candidateAdj,
    ctx.seenTargets,
    ctx.sceneByLocId.get(fromLoc)!,
    ctx.sceneByLocId.get(toLoc),
    `Proceed to ${targetName}.`,
  );
}

function addLocationAndGraphCandidates(
  ctx: BranchBuilderCtx,
  scenario: CompilableAdventureScenarioDocument,
): void {
  for (const loc of ctx.world.locations) {
    addConnectionCandidatesForLocation(ctx, loc);
  }
  for (const edge of scenario.graph.edges) {
    addGraphEdgeBranch(ctx, edge);
  }
}

function collectSceneCandidates(
  openingSceneId: string,
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  sceneByLocId: Map<string, string>,
  locationById: Map<string, WorldCompilationResult["locations"][number]>,
  sitEdges: CompilableAdventureScenarioDocument["graph"]["edges"][number][],
  climaxScenes: AdventureJsonScene[],
  climaxTargetLocIds: Map<string, string | undefined>,
): Map<string, CandidateBranch[]> {
  const ctx: BranchBuilderCtx = {
    candidateAdj: new Map<string, CandidateBranch[]>(),
    seenTargets: new Map<string, Set<string>>(),
    world,
    sceneByLocId,
    locationById,
  };
  addOpeningSceneCandidates(ctx, openingSceneId, scenario, sitEdges);
  addLocationAndGraphCandidates(ctx, scenario);
  const fallbackCrucible = world.crucibleLocationIds[0]
    ? sceneByLocId.get(world.crucibleLocationIds[0])
    : undefined;
  for (const climaxScene of climaxScenes) {
    const locId = climaxTargetLocIds.get(climaxScene.id);
    const parentSceneId =
      (locId ? sceneByLocId.get(locId) : undefined) ??
      fallbackCrucible ??
      openingSceneId;
    addCandidateBranch(
      ctx.candidateAdj,
      ctx.seenTargets,
      parentSceneId,
      climaxScene.id,
      `Face ${climaxScene.title}.`,
    );
  }
  return ctx.candidateAdj;
}

function attachCycleSafeBranches(
  allScenes: AdventureJsonScene[],
  climaxScenes: AdventureJsonScene[],
  openingSceneId: string,
  candidateAdj: Map<string, CandidateBranch[]>,
): void {
  const depth = computeBfsDepths(
    openingSceneId,
    new Map(
      [...candidateAdj.entries()].map(([k, v]) => [k, v.map((b) => b.to)]),
    ),
  );
  const climaxIds = new Set(climaxScenes.map((c) => c.id));
  for (const scene of allScenes) {
    if (climaxIds.has(scene.id)) continue;
    const candidates = candidateAdj.get(scene.id) ?? [];
    if (candidates.length === 0) continue;
    const fromDepth = depth.get(scene.id) ?? Infinity;
    const branches: SceneTransitionBranch[] = candidates.map((c) => ({
      targetSceneId: c.to,
      description: c.desc,
      ...(c.cond ? { condition: c.cond } : {}),
      ...((depth.get(c.to) ?? Infinity) <= fromDepth ? { optional: true } : {}),
    }));
    scene.branches = branches;
  }
}

function recordUnreachableScenes(
  allScenes: AdventureJsonScene[],
  openingSceneId: string,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
): void {
  const reachable = computeBfsDepths(
    openingSceneId,
    new Map(
      allScenes.map((s) => [
        s.id,
        (s.branches ?? []).map((b) => b.targetSceneId),
      ]),
    ),
  );
  for (let i = 1; i < allScenes.length; i += 1) {
    const scene = allScenes[i]!;
    if (reachable.has(scene.id)) continue;
    unresolved.push({
      id: alloc.allocate("unresolved", `progression-${scene.id}`),
      code: UNKNOWN_SCENE_PROGRESSION,
      message: `Scene "${scene.title}" has no authored progression path from the opening scene.`,
      relatedEntityId: scene.id,
      epistemicStatus: "unresolved",
      ...(scene.sourceRef ? { sourceRef: scene.sourceRef } : {}),
    });
  }
}

/** Compile opening, location, and climax scenes plus cycle-safe graph branches. */
/**
 * Canvas and scenario graph edges are validated only as strings, so an edge can
 * name a node that is not in the graph. Branch building skips such an edge, so
 * record each missing endpoint instead of silently losing the authored link.
 */
function recordDanglingGraphEdges(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
): void {
  const titleById = new Map(scenario.graph.nodes.map((n) => [n.id, n.title]));
  for (const edge of scenario.graph.edges) {
    for (const [missing, other] of [
      [edge.to, edge.from],
      [edge.from, edge.to],
    ] as const) {
      if (titleById.has(missing)) continue;
      const otherLabel = titleById.get(other) ?? other;
      unresolved.push({
        id: alloc.allocate("unresolved", `link-${other}-${missing}`),
        code: "UNRESOLVED_LINK_TARGET",
        message: `A link from "${otherLabel}" points to a node that no longer exists, so it was left out.`,
        context: `graph edge ${edge.from} -> ${edge.to}`,
        epistemicStatus: "unresolved",
      });
    }
  }
}

export function compileScenesAndBranches(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): CompiledScenesResult {
  recordDanglingGraphEdges(scenario, alloc, unresolved);
  const openingSceneId = alloc.allocate("scene", "opening");
  const locationById = new Map(world.locations.map((l) => [l.id, l]));
  const edgesByFrom = indexEdgesByFrom(scenario.graph.edges);
  const sitEdges = collectSituationEdges(scenario, edgesByFrom);
  const sitLocId = sitEdges
    .map((e) => world.locationSourceToId.get(e.to))
    .find(Boolean);
  const primaryEntryLocId = sitLocId ?? world.entryLocationIds[0];
  const openingReadAloud = scenario.lockedTruth.coldOpen.trim() || undefined;
  const openingSummary =
    scenario.summary.trim() ||
    openingReadAloud ||
    `The crisis of ${scenario.title} begins.`;
  const openingGmNote = scenario.lockedTruth.initialSituation.trim();
  const hasDistinctGmNote =
    Boolean(openingGmNote) &&
    openingGmNote !== openingSummary &&
    openingGmNote !== openingReadAloud;

  const openingScene: AdventureJsonScene = {
    id: openingSceneId,
    title: `Opening: ${scenario.title}`,
    summary: openingSummary,
    ...(primaryEntryLocId ? { locationId: primaryEntryLocId } : {}),
    ...(openingReadAloud ? { readAloud: openingReadAloud } : {}),
    ...(hasDistinctGmNote
      ? {
          body: openingGmNote,
          fieldVisibility: { body: "gm-only" as const },
        }
      : {}),
    visibility: "player-visible",
    epistemicStatus: "explicit",
    sourceRef: { section: "Initial Situation", anchor: "situation" },
  };

  const { locScenes, sceneByLocId } = compileLocationScenes(
    world,
    alloc,
    nameIndex,
  );
  const { climaxScenes, climaxSceneByPieceId, climaxTargetLocIds } =
    compileClimaxScenes(scenario, alloc, nameIndex, unresolved);

  const allScenes = [openingScene, ...locScenes, ...climaxScenes];
  const candidateAdj = collectSceneCandidates(
    openingSceneId,
    scenario,
    world,
    sceneByLocId,
    locationById,
    sitEdges,
    climaxScenes,
    climaxTargetLocIds,
  );
  attachCycleSafeBranches(
    allScenes,
    climaxScenes,
    openingSceneId,
    candidateAdj,
  );
  recordUnreachableScenes(allScenes, openingSceneId, alloc, unresolved);

  return {
    openingSceneId,
    scenes: allScenes,
    sceneByLocId,
    climaxSceneByPieceId,
  };
}
