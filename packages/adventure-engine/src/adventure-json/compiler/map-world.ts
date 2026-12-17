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
  const summary = isHorizon
    ? loc.horizon?.hook?.trim() || `Act ${loc.act} Horizon location.`
    : loc.description.trim() || loc.name;
  // Keep Leverage & Dilemma inside gm-only description so they are not duplicated in secrets[].
  const gmDescParts = [
    loc.leverage ? `Leverage: ${loc.leverage.trim()}` : "",
    loc.dilemma ? `Dilemma: ${loc.dilemma.trim()}` : "",
  ].filter(Boolean);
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
    if (loc.horizon?.stakes?.trim()) {
      extraSecrets.push({
        id: alloc.allocate("secret", `horizon-${loc.id}`),
        text: `Act ${loc.act} stakes (${loc.name}): ${loc.horizon.stakes.trim()}`,
        relatedEntityIds: [id],
        visibility: "gm-only",
        epistemicStatus: "inferred",
      });
    }
  }
  const epistemicStatus = !isHorizon
    ? "explicit"
    : loc.horizon?.hook?.trim()
      ? "inferred"
      : "unresolved";
  return {
    id,
    name: loc.name,
    summary,
    ...(gmDescParts.length > 0 ? { description: gmDescParts.join(" | ") } : {}),
    ...(connections.length > 0 ? { connections } : {}),
    visibility: "player-visible",
    ...(gmDescParts.length > 0
      ? { fieldVisibility: { description: "gm-only" as const } }
      : {}),
    epistemicStatus,
    sourceRef: { section: "Key Locations", anchor: loc.id },
  };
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
  const locationSourceToId = new Map<string, string>();
  const locationRecordsByCompiledId = new Map<string, CompilableLocationCard>();
  const gateByLocId = new Map<string, string>();
  const entryLocationIds: string[] = [];
  const crucibleLocationIds: string[] = [];

  for (const loc of orderedLocs) {
    const id = alloc.allocate("loc", loc.name);
    locationSourceToId.set(loc.id, id);
    locationRecordsByCompiledId.set(id, loc);
    nameIndex.addLocation(loc.name, id, loc.id);
    const gate = loc.gatedBy?.trim() || loc.horizon?.gate?.trim();
    if (gate) gateByLocId.set(id, gate);
    if (loc.isEntry || loc.tier === "entry" || (loc.act === 1 && !gate)) {
      entryLocationIds.push(id);
    }
    if (loc.isCrucible || loc.tier === "crucible") {
      crucibleLocationIds.push(id);
    }
  }
  if (entryLocationIds.length === 0 && orderedLocs.length > 0) {
    entryLocationIds.push(locationSourceToId.get(orderedLocs[0]!.id)!);
  }

  const locations: AdventureJsonLocation[] = orderedLocs.map((loc) =>
    compileSingleLocation(
      loc,
      locationSourceToId.get(loc.id)!,
      alloc,
      nameIndex,
      unresolved,
      extraSecrets,
      gateByLocId,
      locationRecordsByCompiledId,
    ),
  );

  const { actors, actorSourceToId } = compileActors(
    scenario,
    alloc,
    nameIndex,
    unresolved,
    extraSecrets,
  );
  const items = compileItems(scenario, alloc, nameIndex, extraSecrets);

  return {
    factions,
    locations,
    actors,
    items,
    locationSourceToId,
    actorSourceToId,
    entryLocationIds,
    crucibleLocationIds,
    locationRecordsByCompiledId,
  };
}
