import type {
  AdventureJsonClue,
  AdventureJsonEncounter,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
  EncounterAlternativeSolution,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import type { CompiledScenesResult } from "./map-scenes";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";

export function dedupeIds(ids: readonly (string | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

function resolveClueReveals(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
): string | undefined {
  if (disc.detailState === "horizon") {
    return (
      disc.horizon?.stakes?.trim() ||
      (disc.opens ? `Opens path toward ${disc.opens}.` : undefined)
    );
  }
  const text = disc.text.trim();
  if (text && text !== disc.title.trim()) return text;
  return disc.opens ? `Opens path toward ${disc.opens}.` : undefined;
}

function resolveCluePlacement(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
  scenes: CompiledScenesResult,
  nameIndex: NameIndex,
) {
  const placedLocationId = disc.foundAt
    .map((f) => nameIndex.resolveLocationId(f))
    .find(Boolean);
  const placedActorId =
    disc.foundAt.map((f) => nameIndex.resolveActorId(f)).find(Boolean) ??
    disc.involves.map((i) => nameIndex.resolveActorId(i)).find(Boolean);
  const placedSceneId =
    (placedLocationId
      ? scenes.sceneByLocId.get(placedLocationId)
      : undefined) ?? scenes.openingSceneId;
  return { placedLocationId, placedActorId, placedSceneId };
}

function compileSingleClue(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): AdventureJsonClue {
  const id = alloc.allocate("clue", disc.title);
  const isHorizon = disc.detailState === "horizon";
  const { placedLocationId, placedActorId, placedSceneId } =
    resolveCluePlacement(disc, scenes, nameIndex);
  const opens = disc.opens.trim();
  const leadTargetId = opens
    ? nameIndex.resolveAnyEntityId(opens, id)
    : undefined;
  if (opens && !leadTargetId) {
    unresolved.push({
      id: alloc.allocate("unresolved", `clue-lead-${id}`),
      code: "UNRESOLVED_LINK_TARGET",
      message: `Clue "${disc.title}" opens "${disc.opens}" which could not be resolved.`,
      relatedEntityId: id,
      context: `clues[${id}].leadTargetId`,
      epistemicStatus: "unresolved",
    });
  }
  const reveals = resolveClueReveals(disc);
  if (isHorizon) {
    unresolved.push({
      id: alloc.allocate("unresolved", `horizon-${disc.id}`),
      code: "HORIZON_NODE_UNEXPANDED",
      message: `Act ${disc.act} clue "${disc.title}" is a Horizon sketch; expand before detailed play if visited.`,
      relatedEntityId: id,
      context: "prepMode=horizon; detailState=horizon",
      epistemicStatus: "unresolved",
    });
  }
  const epistemicStatus = !isHorizon
    ? "explicit"
    : disc.horizon?.hook?.trim()
      ? "inferred"
      : "unresolved";
  return {
    id,
    text: isHorizon ? disc.horizon?.hook?.trim() || disc.title : disc.title,
    ...(reveals ? { reveals } : {}),
    ...(leadTargetId ? { leadTargetId } : {}),
    ...(placedLocationId ? { placedLocationId } : {}),
    ...(placedActorId ? { placedActorId } : {}),
    placedSceneId,
    visibility: "player-visible",
    ...(reveals ? { fieldVisibility: { reveals: "gm-only" as const } } : {}),
    epistemicStatus,
    sourceRef: { section: "Clues & Discoveries", anchor: disc.id },
  };
}

/** Compile discoveries into player-discoverable clues with GM-only reveals. */
export function compileClues(
  scenario: CompilableAdventureScenarioDocument,
  _world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): AdventureJsonClue[] {
  return scenario.discoveries.map((disc) =>
    compileSingleClue(disc, scenes, alloc, nameIndex, unresolved),
  );
}

function groundedSolutionsFor(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  locId: string | undefined,
  actorIds: readonly string[],
): EncounterAlternativeSolution[] {
  for (const actorId of actorIds) {
    const npc = scenario.npcs.find(
      (n) => world.actorSourceToId.get(n.id) === actorId,
    );
    if (npc?.leverage?.trim()) {
      return [
        {
          method: `Leverage over ${npc.name}`,
          description: npc.leverage.trim(),
          socialBypassOfCombat: true,
        },
      ];
    }
  }
  if (locId) {
    const card = world.locationRecordsByCompiledId.get(locId);
    if (card?.leverage?.trim()) {
      return [
        {
          method: `Use ${card.name} leverage`,
          description: card.leverage.trim(),
          socialBypassOfCombat: true,
        },
      ];
    }
  }
  return [];
}

function recordUnexpandedThreat(
  threat: CompilableAdventureScenarioDocument["threats"][number],
  id: string,
  sceneId: string,
  locationId: string | undefined,
  actorIds: string[],
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
  worldSecrets: AdventureJsonSecret[],
): void {
  unresolved.push({
    id: alloc.allocate("unresolved", `horizon-${threat.id}`),
    code: "HORIZON_NODE_UNEXPANDED",
    message: `Act ${threat.act} threat "${threat.title}" is a Horizon sketch; expand before detailed play if visited.`,
    relatedEntityId: id,
    context: "prepMode=horizon; detailState=horizon",
    epistemicStatus: "unresolved",
  });
  const stakes = threat.horizon?.stakes?.trim();
  if (!stakes) return;
  worldSecrets.push({
    id: alloc.allocate("secret", `horizon-threat-${threat.id}`),
    text: `Act ${threat.act} threat stakes (${threat.title}): ${stakes}`,
    relatedEntityIds: dedupeIds([id, sceneId, locationId, ...actorIds]),
    visibility: "gm-only",
    epistemicStatus: "inferred",
  });
}

function compileSingleThreat(
  threat: CompilableAdventureScenarioDocument["threats"][number],
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  worldSecrets: AdventureJsonSecret[],
): AdventureJsonEncounter {
  const id = alloc.allocate("enc", threat.title);
  const isHorizon = threat.detailState === "horizon";
  const actorIds = dedupeIds(
    threat.involves.map((i) => nameIndex.resolveActorId(i)),
  );
  const directLoc = threat.involves
    .map((i) => nameIndex.resolveLocationId(i))
    .find(Boolean);
  const actorLoc = actorIds
    .map((aid) => world.actors.find((a) => a.id === aid)?.locationId)
    .find(Boolean);
  const locationId = directLoc ?? actorLoc;
  const sceneId =
    (locationId ? scenes.sceneByLocId.get(locationId) : undefined) ??
    scenes.openingSceneId;
  const escalates = threat.escalates?.trim();
  const conditions = escalates ? [`Escalation: ${escalates}`] : undefined;
  if (isHorizon) {
    recordUnexpandedThreat(
      threat,
      id,
      sceneId,
      locationId,
      actorIds,
      alloc,
      unresolved,
      worldSecrets,
    );
  }
  const hook = threat.horizon?.hook?.trim();
  const epistemicStatus = !isHorizon
    ? "explicit"
    : hook
      ? "inferred"
      : "unresolved";
  return {
    id,
    title: threat.title,
    sceneId,
    ...(locationId ? { locationId } : {}),
    description: isHorizon
      ? hook || threat.title
      : threat.text.trim() || threat.title,
    ...(conditions ? { conditions } : {}),
    ...(actorIds.length > 0 ? { actorIds } : {}),
    alternativeSolutions: groundedSolutionsFor(
      scenario,
      world,
      locationId,
      actorIds,
    ),
    visibility: "player-visible",
    fieldVisibility: {
      ...(conditions ? { conditions: "gm-only" as const } : {}),
      alternativeSolutions: "gm-only",
    },
    epistemicStatus,
    sourceRef: { section: "Threats & Antagonists", anchor: threat.id },
  };
}

function compileClimaxEncounter(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
): AdventureJsonEncounter {
  const id = alloc.allocate("enc", `climax-${piece.title}`);
  const isHorizon = piece.detailState === "horizon";
  const sceneId = scenes.climaxSceneByPieceId.get(piece.id);
  const locationId = nameIndex.resolveLocationId(piece.location);
  const actorIds = dedupeIds(
    (piece.involves ?? []).map((i) => nameIndex.resolveActorId(i)),
  );
  const desc = isHorizon
    ? [piece.horizon?.hook, piece.horizon?.stakes].filter(Boolean).join(" ") ||
      piece.title
    : [
        piece.situation,
        piece.dynamicElements ? `Dynamic: ${piece.dynamicElements}` : "",
        piece.stakes ? `Stakes: ${piece.stakes}` : "",
      ]
        .filter(Boolean)
        .join(" ");
  return {
    id,
    title: piece.title,
    ...(sceneId ? { sceneId } : {}),
    ...(locationId ? { locationId } : {}),
    description: desc,
    conditions: [`Climax Crucible (Act ${piece.act})`],
    ...(actorIds.length > 0 ? { actorIds } : {}),
    alternativeSolutions: groundedSolutionsFor(
      scenario,
      world,
      locationId,
      actorIds,
    ),
    visibility: "gm-only",
    epistemicStatus: isHorizon ? "inferred" : "explicit",
    sourceRef: { section: "Climax Crucible", anchor: piece.id },
  };
}

/** Compile threats and climax set pieces into grounded encounters. */
export function compileEncounters(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  worldSecrets: AdventureJsonSecret[],
): AdventureJsonEncounter[] {
  const threats = scenario.threats.map((threat) =>
    compileSingleThreat(
      threat,
      scenario,
      world,
      scenes,
      alloc,
      nameIndex,
      unresolved,
      worldSecrets,
    ),
  );
  const climaxes = scenario.climaxSetPieces.map((piece) =>
    compileClimaxEncounter(piece, scenario, world, scenes, alloc, nameIndex),
  );
  return [...threats, ...climaxes];
}
