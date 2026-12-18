import type {
  AdventureJsonActor,
  AdventureJsonFaction,
  AdventureJsonItem,
  AdventureJsonLocation,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
  LocationConnection,
} from "../schema";
import {
  normalizeLookupName,
  type NameIndex,
  type ScopedIdAllocator,
} from "./id-allocator";
import {
  compileActors,
  compileFactions,
  compileItems,
} from "./map-actors-items";
import type {
  CompilableAdventureScenarioDocument,
  CompilableLocationCard,
  CompilableNpcCard,
} from "./types";
import { pushHorizonNotice, pushUnresolvedLink } from "./unresolved-helpers";

export interface WorldCompilationResult {
  factions: AdventureJsonFaction[];
  locations: AdventureJsonLocation[];
  actors: AdventureJsonActor[];
  items: AdventureJsonItem[];
  locationSourceToId: Map<string, string>;
  actorSourceToId: Map<string, string>;
  entryLocationIds: string[];
  crucibleLocationIds: string[];
  locationRecordsByCompiledId: Map<string, CompilableLocationCard>;
  npcRecordsByCompiledId: Map<string, CompilableNpcCard>;
  actorLocationById: Map<string, string>;
}

function sortLocations(
  locations: readonly CompilableLocationCard[],
): CompilableLocationCard[] {
  const rank = (loc: CompilableLocationCard): number => {
    if (loc.isEntry || loc.tier === "entry") return 0;
    if (loc.isCrucible || loc.tier === "crucible") return 2;
    if (loc.act === 1 && !loc.gatedBy) return 0;
    return 1;
  };
  return [...locations].sort((a, b) => rank(a) - rank(b));
}

function buildLocationConnections(
  loc: CompilableLocationCard,
  id: string,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  gateByLocId: Map<string, string>,
  locationRecordsByCompiledId: Map<string, CompilableLocationCard>,
): LocationConnection[] {
  const seenTargets = new Set<string>();
  const connections: LocationConnection[] = [];
  for (const rawTarget of loc.connectsTo) {
    if (!rawTarget.trim()) continue;
    const targetId = nameIndex.resolveLocationId(rawTarget, id);
    if (!targetId) {
      if (normalizeLookupName(rawTarget) !== normalizeLookupName(loc.name)) {
        pushUnresolvedLink(
          unresolved,
          alloc,
          id,
          rawTarget,
          `locations[${id}].connectsTo`,
        );
      }
      continue;
    }
    if (seenTargets.has(targetId)) continue;
    seenTargets.add(targetId);
    const gate = gateByLocId.get(targetId);
    const targetName = locationRecordsByCompiledId.get(targetId)!.name;
    connections.push({
      targetLocationId: targetId,
      description: `To ${targetName}.`,
      ...(gate ? { travelConditions: [`Gated by: ${gate}`] } : {}),
    });
  }
  return connections;
}

function locationGmDescription(loc: CompilableLocationCard): string {
  const parts: string[] = [];
  if (loc.leverage) parts.push(`Leverage: ${loc.leverage.trim()}`);
  if (loc.dilemma) parts.push(`Dilemma: ${loc.dilemma.trim()}`);
  return parts.join(" | ");
}

function recordHorizonLocation(
  loc: CompilableLocationCard,
  id: string,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
): void {
  pushHorizonNotice(
    unresolved,
    alloc,
    loc.act,
    "location",
    loc.name,
    id,
    "Key Locations",
    loc.id,
  );
  const stakes = loc.horizon?.stakes?.trim();
  if (!stakes) return;
  extraSecrets.push({
    id: alloc.allocate("secret", `horizon-${loc.id}`),
    text: `Act ${loc.act} stakes (${loc.name}): ${stakes}`,
    relatedEntityIds: [id],
    visibility: "gm-only",
    epistemicStatus: "inferred",
  });
}

function resolveLocationStatus(
  isHorizon: boolean,
  horizonHook: string | undefined,
): "explicit" | "inferred" | "unresolved" {
  if (!isHorizon) return "explicit";
  return horizonHook ? "inferred" : "unresolved";
}

function compileSingleLocation(
  loc: CompilableLocationCard,
  id: string,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
  gateByLocId: Map<string, string>,
  locationRecordsByCompiledId: Map<string, CompilableLocationCard>,
): AdventureJsonLocation {
  const isHorizon = loc.detailState === "horizon";
  const horizonHook = loc.horizon?.hook?.trim();
  const summary = isHorizon
    ? horizonHook || `Act ${loc.act} Horizon location.`
    : loc.description.trim() || loc.name;
  // Keep Leverage & Dilemma inside gm-only description so they are not duplicated in secrets[].
  const gmDesc = locationGmDescription(loc);
  const connections = buildLocationConnections(
    loc,
    id,
    alloc,
    nameIndex,
    unresolved,
    gateByLocId,
    locationRecordsByCompiledId,
  );
  if (isHorizon) {
    recordHorizonLocation(loc, id, alloc, unresolved, extraSecrets);
  }
  const result: AdventureJsonLocation = {
    id,
    name: loc.name,
    summary,
    visibility: "player-visible",
    epistemicStatus: resolveLocationStatus(isHorizon, horizonHook),
    sourceRef: { section: "Key Locations", anchor: loc.id },
  };
  if (gmDesc) {
    result.description = gmDesc;
    result.fieldVisibility = { description: "gm-only" };
  }
  if (connections.length > 0) result.connections = connections;
  return result;
}

interface LocationIndexState {
  locationSourceToId: Map<string, string>;
  locationRecordsByCompiledId: Map<string, CompilableLocationCard>;
  gateByLocId: Map<string, string>;
  entryLocationIds: string[];
  crucibleLocationIds: string[];
}

function registerLocationInIndex(
  loc: CompilableLocationCard,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  state: LocationIndexState,
): void {
  const id = alloc.allocate("loc", loc.name);
  state.locationSourceToId.set(loc.id, id);
  state.locationRecordsByCompiledId.set(id, loc);
  nameIndex.addLocation(loc.name, id, loc.id);
  const gate = loc.gatedBy?.trim() || loc.horizon?.gate?.trim();
  if (gate) state.gateByLocId.set(id, gate);
  if (loc.isEntry || loc.tier === "entry" || (loc.act === 1 && !gate)) {
    state.entryLocationIds.push(id);
  }
  if (loc.isCrucible || loc.tier === "crucible") {
    state.crucibleLocationIds.push(id);
  }
}

function indexSortedLocations(
  orderedLocs: readonly CompilableLocationCard[],
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
): LocationIndexState {
  const state: LocationIndexState = {
    locationSourceToId: new Map<string, string>(),
    locationRecordsByCompiledId: new Map<string, CompilableLocationCard>(),
    gateByLocId: new Map<string, string>(),
    entryLocationIds: [],
    crucibleLocationIds: [],
  };
  for (const loc of orderedLocs) {
    registerLocationInIndex(loc, alloc, nameIndex, state);
  }
  if (state.entryLocationIds.length === 0 && orderedLocs.length > 0) {
    const firstId = state.locationSourceToId.get(orderedLocs[0]!.id);
    if (firstId) state.entryLocationIds.push(firstId);
  }
  return state;
}

function indexActorLookups(
  npcs: readonly CompilableNpcCard[],
  actorSourceToId: ReadonlyMap<string, string>,
  actors: readonly AdventureJsonActor[],
) {
  const npcRecordsByCompiledId = new Map<string, CompilableNpcCard>();
  for (const npc of npcs) {
    const compiledId = actorSourceToId.get(npc.id);
    if (compiledId) npcRecordsByCompiledId.set(compiledId, npc);
  }
  const actorLocationById = new Map<string, string>();
  for (const actor of actors) {
    if (actor.locationId) actorLocationById.set(actor.id, actor.locationId);
  }
  return { npcRecordsByCompiledId, actorLocationById };
}

/** Compile factions, entry-ordered locations, actors, and items while collecting GM secrets. */
export function compileWorldCollections(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
): WorldCompilationResult {
  const factions = compileFactions(scenario, alloc, nameIndex);
  const orderedLocs = sortLocations(scenario.locations);
  const indexedLocs = indexSortedLocations(orderedLocs, alloc, nameIndex);
  const locations = orderedLocs.map((loc) =>
    compileSingleLocation(
      loc,
      indexedLocs.locationSourceToId.get(loc.id)!,
      alloc,
      nameIndex,
      unresolved,
      extraSecrets,
      indexedLocs.gateByLocId,
      indexedLocs.locationRecordsByCompiledId,
    ),
  );
  const { actors, actorSourceToId } = compileActors(
    scenario,
    alloc,
    nameIndex,
    unresolved,
    extraSecrets,
  );
  const actorLookups = indexActorLookups(
    scenario.npcs,
    actorSourceToId,
    actors,
  );
  const items = compileItems(scenario, alloc, nameIndex, extraSecrets);
  return {
    factions,
    locations,
    actors,
    items,
    actorSourceToId,
    ...indexedLocs,
    ...actorLookups,
  };
}
