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
import {
  formatClimaxSetPieceText,
  resolveDeclaredTargets,
} from "./unresolved-helpers";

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
  clueId: string,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
) {
  resolveDeclaredTargets(disc.foundAt, {
    ownerId: clueId,
    context: `clues[${clueId}].foundAt`,
    nameIndex,
    alloc,
    unresolved,
  });
  resolveDeclaredTargets(disc.involves, {
    ownerId: clueId,
    context: `clues[${clueId}].involves`,
    nameIndex,
    alloc,
    unresolved,
  });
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

function resolveClueLeadTarget(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
  clueId: string,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): string | undefined {
  // A clue that opens a locked route ("A ↔ B") leads to the far end of it.
  const opens = disc.opens
    .split(/\s+[↔→]\s+/)
    .at(-1)!
    .trim();
  return resolveDeclaredTargets(opens ? [opens] : [], {
    ownerId: clueId,
    context: `clues[${clueId}].leadTargetId`,
    nameIndex,
    alloc,
    unresolved,
  })[0];
}

function recordHorizonClue(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
  clueId: string,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
): { text: string; epistemicStatus: "inferred" | "unresolved" } {
  unresolved.push({
    id: alloc.allocate("unresolved", `horizon-${disc.id}`),
    code: "HORIZON_NODE_UNEXPANDED",
    message: `Act ${disc.act} clue "${disc.title}" is a Horizon sketch; expand before detailed play if visited.`,
    relatedEntityId: clueId,
    context: "prepMode=horizon; detailState=horizon",
    epistemicStatus: "unresolved",
  });
  const hook = disc.horizon?.hook?.trim();
  return {
    text: hook || disc.title,
    epistemicStatus: hook ? "inferred" : "unresolved",
  };
}

function compileSingleClue(
  disc: CompilableAdventureScenarioDocument["discoveries"][number],
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): AdventureJsonClue {
  const id = alloc.allocate("clue", disc.title);
  const { placedLocationId, placedActorId, placedSceneId } =
    resolveCluePlacement(disc, id, scenes, alloc, nameIndex, unresolved);
  const leadTargetId = resolveClueLeadTarget(
    disc,
    id,
    alloc,
    nameIndex,
    unresolved,
  );
  const reveals = resolveClueReveals(disc);
  const isHorizon = disc.detailState === "horizon";
  const statusAndText = isHorizon
    ? recordHorizonClue(disc, id, alloc, unresolved)
    : { text: disc.title, epistemicStatus: "explicit" as const };

  const clue: AdventureJsonClue = {
    id,
    text: statusAndText.text,
    placedSceneId,
    visibility: "player-visible",
    epistemicStatus: statusAndText.epistemicStatus,
    sourceRef: { section: "Clues & Discoveries", anchor: disc.id },
  };
  if (reveals) {
    clue.reveals = reveals;
    clue.fieldVisibility = { reveals: "gm-only" };
  }
  if (leadTargetId) clue.leadTargetId = leadTargetId;
  if (placedLocationId) clue.placedLocationId = placedLocationId;
  if (placedActorId) clue.placedActorId = placedActorId;
  return clue;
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
  world: WorldCompilationResult,
  locId: string | undefined,
  actorIds: readonly string[],
): EncounterAlternativeSolution[] {
  for (const actorId of actorIds) {
    const npc = world.npcRecordsByCompiledId.get(actorId);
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

function resolveThreatPlace(
  involves: readonly string[],
  actorIds: readonly string[],
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  nameIndex: NameIndex,
): { locationId: string | undefined; sceneId: string } {
  const directLoc = involves
    .map((item) => nameIndex.resolveLocationId(item))
    .find(Boolean);
  const actorLoc = actorIds
    .map((aid) => world.actorLocationById.get(aid))
    .find(Boolean);
  const locationId = directLoc ?? actorLoc;
  const sceneId =
    (locationId ? scenes.sceneByLocId.get(locationId) : undefined) ??
    scenes.openingSceneId;
  return { locationId, sceneId };
}

function threatPresentation(
  threat: CompilableAdventureScenarioDocument["threats"][number],
): {
  description: string;
  epistemicStatus: "explicit" | "inferred" | "unresolved";
} {
  if (threat.detailState !== "horizon") {
    return {
      description: threat.text.trim() || threat.title,
      epistemicStatus: "explicit",
    };
  }
  const hook = threat.horizon?.hook?.trim();
  return {
    description: hook || threat.title,
    epistemicStatus: hook ? "inferred" : "unresolved",
  };
}

function compileSingleThreat(
  threat: CompilableAdventureScenarioDocument["threats"][number],
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  worldSecrets: AdventureJsonSecret[],
): AdventureJsonEncounter {
  const id = alloc.allocate("enc", threat.title);
  resolveDeclaredTargets(threat.involves, {
    ownerId: id,
    context: `encounters[${id}].involves`,
    nameIndex,
    alloc,
    unresolved,
  });
  const actorIds = dedupeIds(
    threat.involves.map((item) => nameIndex.resolveActorId(item)),
  );
  const { locationId, sceneId } = resolveThreatPlace(
    threat.involves,
    actorIds,
    world,
    scenes,
    nameIndex,
  );
  if (threat.detailState === "horizon") {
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
  const { description, epistemicStatus } = threatPresentation(threat);
  const escalates = threat.escalates?.trim();
  const encounter: AdventureJsonEncounter = {
    id,
    title: threat.title,
    sceneId,
    description,
    alternativeSolutions: groundedSolutionsFor(world, locationId, actorIds),
    visibility: "player-visible",
    fieldVisibility: { alternativeSolutions: "gm-only" },
    epistemicStatus,
    sourceRef: { section: "Threats & Antagonists", anchor: threat.id },
  };
  if (locationId) encounter.locationId = locationId;
  if (escalates) {
    encounter.conditions = [`Escalation: ${escalates}`];
    encounter.fieldVisibility = {
      ...encounter.fieldVisibility,
      conditions: "gm-only",
    };
  }
  if (actorIds.length > 0) encounter.actorIds = actorIds;
  return encounter;
}

function formatClimaxEncounterDescription(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  isHorizon: boolean,
): string {
  return formatClimaxSetPieceText(piece, isHorizon) || piece.title;
}

function compileClimaxEncounter(
  piece: CompilableAdventureScenarioDocument["climaxSetPieces"][number],
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): AdventureJsonEncounter {
  const id = alloc.allocate("enc", `climax-${piece.title}`);
  const isHorizon = piece.detailState === "horizon";
  const sceneId = scenes.climaxSceneByPieceId.get(piece.id);
  const [locationId] = resolveDeclaredTargets(
    piece.location.trim() ? [piece.location] : [],
    {
      ownerId: id,
      context: `encounters[${id}].locationId`,
      nameIndex,
      alloc,
      unresolved,
      resolver: (raw, selfId) => nameIndex.resolveLocationId(raw, selfId),
    },
  );
  resolveDeclaredTargets(piece.involves, {
    ownerId: id,
    context: `encounters[${id}].involves`,
    nameIndex,
    alloc,
    unresolved,
  });
  const actorIds = dedupeIds(
    (piece.involves ?? []).map((item) => nameIndex.resolveActorId(item)),
  );
  const encounter: AdventureJsonEncounter = {
    id,
    title: piece.title,
    description: formatClimaxEncounterDescription(piece, isHorizon),
    conditions: [`Climax Crucible (Act ${piece.act})`],
    alternativeSolutions: groundedSolutionsFor(world, locationId, actorIds),
    visibility: "gm-only",
    epistemicStatus: isHorizon ? "inferred" : "explicit",
    // The player-visible climax scene carries the "Climax Crucible" section
    // label; this GM-only record keeps just the shared anchor back to it.
    sourceRef: { anchor: piece.id },
  };
  if (sceneId) encounter.sceneId = sceneId;
  if (locationId) encounter.locationId = locationId;
  if (actorIds.length > 0) encounter.actorIds = actorIds;
  return encounter;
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
      world,
      scenes,
      alloc,
      nameIndex,
      unresolved,
      worldSecrets,
    ),
  );
  const climaxes = scenario.climaxSetPieces.map((piece) =>
    compileClimaxEncounter(piece, world, scenes, alloc, nameIndex, unresolved),
  );
  return [...threats, ...climaxes];
}
