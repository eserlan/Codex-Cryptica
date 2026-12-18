import { isPlainRecord } from "./extract-canvas-helpers";
import type { CompilableAdventureScenarioDocument } from "./types";

function hasStrings(
  obj: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return keys.every((key) => typeof obj[key] === "string");
}

function hasStringArrays(
  obj: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return keys.every((key) => isStringList(obj[key]));
}

function isStringList(val: unknown): boolean {
  return Array.isArray(val) && val.every((item) => typeof item === "string");
}

function isOptStr(val: unknown): boolean {
  return val === undefined || typeof val === "string";
}

function isAct(val: unknown): boolean {
  return val === 1 || val === 2 || val === 3 || val === 4;
}

function isDetailState(val: unknown): boolean {
  return val === "detailed" || val === "horizon";
}

function isOptTier(val: unknown): boolean {
  return (
    val === undefined || val === "entry" || val === "core" || val === "crucible"
  );
}

function isOptHorizon(val: unknown): boolean {
  if (val === undefined) return true;
  if (!isPlainRecord(val)) return false;
  return (
    hasStrings(val, ["hook", "stakes"]) &&
    isOptStr(val.gate) &&
    isOptStr(val.factionOwner)
  );
}

function isOptStringList(val: unknown): boolean {
  return val === undefined || isStringList(val);
}

function everyRecord(
  val: unknown,
  check: (item: Record<string, unknown>) => boolean,
): boolean {
  return (
    Array.isArray(val) &&
    val.every((item) => isPlainRecord(item) && check(item))
  );
}

function isCardHeader(
  item: Record<string, unknown>,
  nameKey: "name" | "title",
  hasHorizon = true,
): boolean {
  return (
    typeof item.id === "string" &&
    typeof item[nameKey] === "string" &&
    isAct(item.act) &&
    isDetailState(item.detailState) &&
    (!hasHorizon || isOptHorizon(item.horizon))
  );
}

function isLockedTruth(val: unknown): boolean {
  if (!isPlainRecord(val)) return false;
  const truthKeys = [
    "coldOpen",
    "initialSituation",
    "primaryObjective",
    "hiddenTruth",
    "midpointTurn",
  ];
  return (
    hasStrings(val, truthKeys) &&
    everyRecord(val.assets, (a) =>
      hasStrings(a, ["name", "status", "place", "heldBy"]),
    )
  );
}

function isGraph(val: unknown): boolean {
  if (!isPlainRecord(val)) return false;
  const validNodes = everyRecord(
    val.nodes,
    (n) =>
      hasStrings(n, ["id", "kind", "title"]) &&
      isAct(n.act) &&
      isDetailState(n.detailState) &&
      isOptTier(n.tier) &&
      isOptHorizon(n.horizon),
  );
  const validEdges = everyRecord(
    val.edges,
    (e) => hasStrings(e, ["from", "to", "type"]) && isOptStr(e.label),
  );
  return validNodes && validEdges;
}

function hasValidCollections(raw: Record<string, unknown>): boolean {
  const validLocs = everyRecord(
    raw.locations,
    (l) =>
      isCardHeader(l, "name") &&
      isOptTier(l.tier) &&
      typeof l.description === "string" &&
      isStringList(l.connectsTo),
  );
  const validNpcs = everyRecord(
    raw.npcs,
    (n) => isCardHeader(n, "name") && typeof n.role === "string",
  );
  const validThreats = everyRecord(
    raw.threats,
    (t) =>
      isCardHeader(t, "title") &&
      typeof t.text === "string" &&
      isStringList(t.involves),
  );
  const validDiscs = everyRecord(
    raw.discoveries,
    (d) =>
      isCardHeader(d, "title") &&
      hasStrings(d, ["text", "opens"]) &&
      hasStringArrays(d, ["foundAt", "involves"]),
  );
  return validLocs && validNpcs && validThreats && validDiscs;
}

function hasValidNarrativeMeta(raw: Record<string, unknown>): boolean {
  const validBeats = everyRecord(
    raw.escalationBeats,
    (b) =>
      hasStrings(b, ["phase", "trigger", "consequence"]) &&
      (b.act === undefined || isAct(b.act)) &&
      isOptStringList(b.involves),
  );
  const validClimax = everyRecord(
    raw.climaxSetPieces,
    (c) =>
      isCardHeader(c, "title") &&
      hasStrings(c, ["location", "situation", "dynamicElements", "stakes"]) &&
      isOptStringList(c.involves),
  );
  const validLists = hasStringArrays(raw, [
    "complications",
    "rewards",
    "outcomes",
    "hooks",
  ]);
  const validUpdates =
    raw.playUpdates === undefined ||
    everyRecord(raw.playUpdates, (u) =>
      hasStrings(u, ["id", "targetLabel", "summary", "timestamp"]),
    );
  return validBeats && validClimax && validLists && validUpdates;
}

/** Structurally validates a scenario payload including every nested array element. */
export function isScenarioDoc(
  raw: unknown,
): raw is CompilableAdventureScenarioDocument {
  if (!isPlainRecord(raw)) return false;
  if (raw.version !== undefined && raw.version !== 1) return false;
  if (raw.prepMode !== "full" && raw.prepMode !== "horizon") return false;
  const headerKeys = [
    "themeId",
    "genre",
    "archetype",
    "scale",
    "tone",
    "title",
    "summary",
    "throughline",
  ];
  if (!hasStrings(raw, headerKeys) || !String(raw.title).trim()) return false;
  return (
    isLockedTruth(raw.lockedTruth) &&
    isGraph(raw.graph) &&
    hasValidCollections(raw) &&
    hasValidNarrativeMeta(raw)
  );
}
