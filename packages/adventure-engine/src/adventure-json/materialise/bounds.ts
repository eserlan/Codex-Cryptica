import {
  MAX_COMPILER_LIST_ITEMS,
  MAX_COMPILER_LOCATIONS,
  MAX_COMPILER_NPCS,
} from "../compiler/compile";
import { MAX_ADVENTURE_JSON_BYTES } from "../storage";
import {
  MAX_CLUE_EXPANSION_CHARS,
  MAX_MATERIALISE_EDGES,
  type MaterialisationDocument,
  type MaterialisationError,
  type MaterialisedClue,
  type MaterialisedScene,
} from "./types";

export { MAX_CLUE_EXPANSION_CHARS };

const UTF8_ENCODER = new TextEncoder();

const COLLECTION_LIMITS: ReadonlyArray<[string, number]> = [
  ["locations", MAX_COMPILER_LOCATIONS],
  ["actors", MAX_COMPILER_NPCS],
  ["npcs", MAX_COMPILER_NPCS],
  ["scenes", MAX_COMPILER_LIST_ITEMS],
  ["factions", MAX_COMPILER_LIST_ITEMS],
  ["items", MAX_COMPILER_LIST_ITEMS],
  ["encounters", MAX_COMPILER_LIST_ITEMS],
  ["clues", MAX_COMPILER_LIST_ITEMS],
  ["endings", MAX_COMPILER_LIST_ITEMS],
];

function countRawArrayField(list: unknown, fields: readonly string[]): number {
  if (!Array.isArray(list)) return 0;
  let total = 0;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    for (const field of fields) {
      const val = rec[field];
      if (Array.isArray(val)) total += val.length;
    }
  }
  return total;
}

export function checkPayloadAndCollectionBounds(
  rawData: unknown,
): MaterialisationError | null {
  if (!rawData || typeof rawData !== "object") return null;
  const r = rawData as Record<string, unknown>;
  for (const [key, max] of COLLECTION_LIMITS) {
    const val = r[key];
    if (Array.isArray(val) && val.length > max) {
      return {
        code: "PAYLOAD_TOO_LARGE",
        message: `Collection "${key}" (${val.length}) exceeds limit (${max}).`,
        path: key,
      };
    }
  }
  const rawEdges =
    countRawArrayField(r.scenes, ["branches", "next"]) +
    countRawArrayField(r.locations, ["connections"]);
  if (rawEdges > MAX_MATERIALISE_EDGES) {
    return {
      code: "PAYLOAD_TOO_LARGE",
      message: `Estimated graph edges (${rawEdges}) exceed MAX_MATERIALISE_EDGES (${MAX_MATERIALISE_EDGES}).`,
    };
  }
  const serialized = JSON.stringify(rawData);
  if (
    serialized &&
    UTF8_ENCODER.encode(serialized).byteLength > MAX_ADVENTURE_JSON_BYTES
  ) {
    return {
      code: "PAYLOAD_TOO_LARGE",
      message: `Payload exceeds MAX_ADVENTURE_JSON_BYTES (${MAX_ADVENTURE_JSON_BYTES} bytes).`,
    };
  }
  return null;
}

const countPresent = (vals: readonly (string | undefined)[]): number =>
  vals.filter(Boolean).length;

function countClueRefs(
  clues: readonly MaterialisedClue[],
  includePlacedScene: boolean,
): number {
  let count = 0;
  for (const c of clues) {
    count += countPresent([
      c.leadTargetId,
      c.placedLocationId,
      c.placedActorId,
      includePlacedScene ? c.placedSceneId : undefined,
      c.alternativeSourceId,
    ]);
  }
  return count;
}

function countSceneEdges(sc: MaterialisedScene): number {
  const sceneActors = new Set(sc.actorIds);
  for (const enc of sc.encounters) {
    for (const aId of enc.actorIds) sceneActors.add(aId);
  }
  return (
    sc.branches.length +
    1 +
    (sc.locationId ? 1 : 0) +
    sceneActors.size +
    countClueRefs(sc.clues, false)
  );
}

function countEstimatedGraphEdges(doc: MaterialisationDocument): number {
  let count =
    (doc.scenes.length > 0 ? 1 : 0) +
    2 +
    doc.actors.length +
    doc.locations.length +
    doc.factions.length +
    doc.items.length +
    countClueRefs(doc.gmBriefing.unattachedClues, true);

  for (const sc of doc.scenes) count += countSceneEdges(sc);
  for (const loc of doc.locations)
    count += (loc.parentLocationId ? 1 : 0) + loc.connections.length;
  for (const a of doc.actors)
    count += countPresent([a.factionId, a.locationId]);
  for (const item of doc.items)
    count += countPresent([item.locationId, item.actorId]);
  return count;
}

export function checkMaterialiseEdgeBudget(
  doc: MaterialisationDocument,
): MaterialisationError | null {
  const estimated = countEstimatedGraphEdges(doc);
  if (estimated <= MAX_MATERIALISE_EDGES) return null;
  return {
    code: "PAYLOAD_TOO_LARGE",
    message: `Estimated graph edges (${estimated}) exceed MAX_MATERIALISE_EDGES (${MAX_MATERIALISE_EDGES}).`,
  };
}
