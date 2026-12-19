/**
 * Cover location and visual cues for a staged adventure (#6072).
 *
 * Pure helpers: no model calls. The cover is the adventure's defining place,
 * so the artwork catalogue can show it like a printed module's cover.
 */

import { asArray, asRecord } from "../llm-response-utils";
import { normName, sameName, trimmedText as text } from "../adventure-name";

type Json = Record<string, unknown>;

const MAX_COVER_CUES = 5;
const MAX_COVER_CUE_CHARS = 60;

/**
 * The cover location: the first climax set piece's location that matches a
 * key location, else the entry location, else the first location.
 */
export function pickCoverLocation(
  cast: Json,
  consequences: Json,
): Json | undefined {
  const locations = asArray(cast.keyLocations)
    .map(asRecord)
    .filter((l) => text(l.name));
  for (const piece of asArray(consequences.climaxSetPieces).map(asRecord)) {
    const at = text(piece.location);
    const match =
      locations.find((l) => normName(text(l.name)) === normName(at)) ??
      locations.find((l) => sameName(text(l.name), at));
    if (match) return match;
  }
  return locations.find((l) => l.isEntry === true) ?? locations[0];
}

/** Whether `cue` contains `name` as whole words, ignoring case and punctuation. */
const containsName = (cue: string, name: string): boolean => {
  const n = normName(name);
  return n.length > 0 && ` ${normName(cue)} `.includes(` ${n} `);
};

/**
 * A location's cues, cleaned: strings only, trimmed, at most 60 characters,
 * no duplicates (ignoring case), none containing an established name, and at
 * most 5.
 */
export function coverCues(
  location: Json | undefined,
  blockedNames: readonly string[],
): string[] {
  const out: string[] = [];
  for (const raw of asArray(location?.visualCues)) {
    if (typeof raw !== "string") continue;
    const cue = raw.trim().replace(/\s+/g, " ");
    if (!cue || cue.length > MAX_COVER_CUE_CHARS) continue;
    if (out.some((c) => c.toLowerCase() === cue.toLowerCase())) continue;
    if (blockedNames.some((name) => containsName(cue, name))) continue;
    out.push(cue);
    if (out.length === MAX_COVER_CUES) break;
  }
  return out;
}

/** The output fields for the cover: `coverLocation` and, when any survive, `visualCues`. */
export function adventureCoverFields(
  cast: Json,
  consequences: Json,
  blockedNames: readonly string[] = [],
): { coverLocation?: string; visualCues?: string[] } {
  const location = pickCoverLocation(cast, consequences);
  if (!location) return {};
  const castNames = ["keyLocations", "npcs"].flatMap((key) =>
    asArray(cast[key]).map((x) => text(asRecord(x).name)),
  );
  const cues = coverCues(location, [...castNames, ...blockedNames]);
  return {
    coverLocation: text(location.name),
    ...(cues.length > 0 ? { visualCues: cues } : {}),
  };
}
