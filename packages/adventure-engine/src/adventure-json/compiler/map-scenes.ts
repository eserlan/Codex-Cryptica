import { UNKNOWN_SCENE_PROGRESSION } from "../unresolved-codes";
import type {
  AdventureJsonScene,
  AdventureJsonUnresolved,
  SceneTransitionBranch,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";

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

function compileSingleClimaxScene(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): { scene: AdventureJsonScene; locId: string | undefined } {
  const sceneId = alloc.allocate("scene", `climax-${piece.title}`);
  const locId = nameIndex.resolveLocationId(piece.location);
  const isHorizon = piece.detailState === "horizon";
  const body = isHorizon
    ? [piece.horizon?.hook, piece.horizon?.stakes].filter(Boolean).join(" ")
    : [
        piece.situation,
        piece.dynamicElements ? `Dynamic: ${piece.dynamicElements}` : "",
        piece.stakes ? `Stakes: ${piece.stakes}` : "",
      ]
        .filter(Boolean)
        .join(" ");
  if (isHorizon) {
    unresolved.push({
      id: alloc.allocate("unresolved", `horizon-${piece.id}`),
      code: "HORIZON_NODE_UNEXPANDED",
      message: `Act ${piece.act} climax "${piece.title}" is a Horizon sketch; expand before detailed play if visited.`,
      relatedEntityId: sceneId,
      context: "prepMode=horizon; detailState=horizon",
      epistemicStatus: "unresolved",
    });
  }
  const summary = isHorizon
    ? piece.horizon?.hook?.trim() || `Approaching ${piece.title}.`
    : `Final confrontation${piece.location ? ` at ${piece.location}` : ""}.`;
  const epistemicStatus = !isHorizon
    ? "explicit"
    : piece.horizon?.hook?.trim()
      ? "inferred"
      : "unresolved";
  return {
    locId,
    scene: {
      id: sceneId,
      title: piece.title,
      summary,
      ...(locId ? { locationId: locId } : {}),
      ...(body ? { body } : {}),
      conditions: [`Act ${piece.act} Climax Crucible`],
      branches: [],
      visibility: "player-visible",
      fieldVisibility: { body: "gm-only", conditions: "gm-only" },
      epistemicStatus,
      sourceRef: { section: "Climax Crucible", anchor: piece.id },
    },
  };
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
  from: string,
  to: string | undefined,
  desc: string,
  cond?: string,
): void {
  if (!to || from === to) return;
  const list = candidateAdj.get(from) ?? [];
  if (!list.some((b) => b.to === to)) list.push({ to, desc, cond });
  candidateAdj.set(from, list);
}

function addOpeningSceneCandidates(
  candidateAdj: Map<string, CandidateBranch[]>,
  openingSceneId: string,
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  sceneByLocId: Map<string, string>,
): void {
  const sitEdges = scenario.graph.edges.filter(
    (e) =>
      e.from === "situation" &&
      (e.type === "leads_to" || e.type === "resolves_to"),
  );
  if (sitEdges.length === 0) {
    for (const entryLocId of world.entryLocationIds) {
      const locName = world.locations.find((l) => l.id === entryLocId)?.name;
      addCandidateBranch(
        candidateAdj,
        openingSceneId,
        sceneByLocId.get(entryLocId),
        `Enter ${locName ?? "starting area"}.`,
      );
    }
    return;
  }
  for (const edge of sitEdges) {
    const targetLocId = world.locationSourceToId.get(edge.to);
    const targetSceneId = targetLocId
      ? sceneByLocId.get(targetLocId)
      : undefined;
    if (!targetSceneId) continue;
    const name = world.locations.find((l) => l.id === targetLocId)?.name;
    addCandidateBranch(
      candidateAdj,
      openingSceneId,
      targetSceneId,
      `Begin at ${name ?? "entry"}.`,
    );
  }
}

function addLocationAndGraphCandidates(
  candidateAdj: Map<string, CandidateBranch[]>,
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  sceneByLocId: Map<string, string>,
): void {
  for (const loc of world.locations) {
    const fromScene = sceneByLocId.get(loc.id)!;
    for (const conn of loc.connections ?? []) {
      const targetLoc = world.locations.find(
        (l) => l.id === conn.targetLocationId,
      );
      addCandidateBranch(
        candidateAdj,
        fromScene,
        sceneByLocId.get(conn.targetLocationId),
        `Travel to ${targetLoc?.name ?? conn.targetLocationId}.`,
        conn.travelConditions?.[0],
      );
    }
  }
  for (const edge of scenario.graph.edges) {
    if (edge.type !== "leads_to" && edge.type !== "resolves_to") continue;
    const fromLoc = world.locationSourceToId.get(edge.from);
    const toLoc = world.locationSourceToId.get(edge.to);
    if (!fromLoc || !toLoc) continue;
    const targetName =
      world.locations.find((l) => l.id === toLoc)?.name ?? toLoc;
    addCandidateBranch(
      candidateAdj,
      sceneByLocId.get(fromLoc)!,
      sceneByLocId.get(toLoc),
      `Proceed to ${targetName}.`,
    );
  }
}

function collectSceneCandidates(
  openingSceneId: string,
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  sceneByLocId: Map<string, string>,
  climaxScenes: AdventureJsonScene[],
  climaxTargetLocIds: Map<string, string | undefined>,
): Map<string, CandidateBranch[]> {
  const candidateAdj = new Map<string, CandidateBranch[]>();
  addOpeningSceneCandidates(
    candidateAdj,
    openingSceneId,
    scenario,
    world,
    sceneByLocId,
  );
  addLocationAndGraphCandidates(candidateAdj, scenario, world, sceneByLocId);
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
      candidateAdj,
      parentSceneId,
      climaxScene.id,
      `Face ${climaxScene.title}.`,
    );
  }
  return candidateAdj;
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
export function compileScenesAndBranches(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): CompiledScenesResult {
  const openingSceneId = alloc.allocate("scene", "opening");
  const primaryEntryLocId = world.entryLocationIds[0];
  const openingReadAloud = scenario.lockedTruth.coldOpen.trim() || undefined;
  const openingSummary =
    scenario.lockedTruth.initialSituation.trim() ||
    scenario.summary.trim() ||
    `The crisis of ${scenario.title} begins.`;

  const openingScene: AdventureJsonScene = {
    id: openingSceneId,
    title: `Opening: ${scenario.title}`,
    summary: openingSummary,
    ...(primaryEntryLocId ? { locationId: primaryEntryLocId } : {}),
    ...(openingReadAloud ? { readAloud: openingReadAloud } : {}),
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
