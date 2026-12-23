/**
 * Cover location and visual cues for a staged adventure (#6072).
 *
 * Pure helpers: no model calls. The cover is the adventure's defining place,
 * so the artwork catalogue can show it like a printed module's cover.
 */

import { asArray, asRecord } from "../llm-response-utils";
import { findNamed, normName, trimmedText as text } from "../adventure-name";
import {
  MAX_VISUAL_CUES,
  parseCategorizedVisualCues,
  type VisualCueGroups,
} from "../visual-cues-field";

type Json = Record<string, unknown>;

const MAX_COVER_CUES = 5;
const MAX_COVER_CUE_CHARS = 60;
const PLACE_CUE_CATEGORIES = ["primary", "setting", "mood", "time"] as const;
const MAX_COVER_PRIMARY_CUES = 2;
const MAX_COVER_GROUP_CUES = 4;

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
    const match = findNamed(locations, text(piece.location), (l) =>
      text(l.name),
    );
    if (match) return match;
  }
  return locations.find((l) => l.isEntry === true) ?? locations[0];
}

const containsWholeName = (cue: string, name: string): boolean => {
  const n = normName(name);
  return n.length > 0 && ` ${normName(cue)} `.includes(` ${n} `);
};

const stripApostrophes = (value: string): string => value.replace(/['’]/g, "");

/** Whether `cue` contains `name` as whole words, ignoring case, apostrophes and punctuation. */
const containsName = (cue: string, name: string): boolean => {
  if (containsWholeName(cue, name)) return true;
  const compactName = stripApostrophes(name);
  return (
    containsWholeName(stripApostrophes(cue), compactName) ||
    containsWholeName(
      stripApostrophes(cue.replace(/['’]s\b/gi, "")),
      compactName,
    )
  );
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

/**
 * A location's grouped place cues (`primary`, `setting`, `mood`, `time`),
 * parsed strictly, stripped of established names before capping (`primary` <= 2,
 * others <= 4), and deduplicated across categories.
 */
export function coverCueGroups(
  location: Json | undefined,
  blockedNames: readonly string[],
): VisualCueGroups | undefined {
  const parsed = parseCategorizedVisualCues(location?.visualCues);
  if (!parsed) return undefined;
  const seen = new Set<string>();
  const groups: VisualCueGroups = {};
  let hasAny = false;
  for (const category of PLACE_CUE_CATEGORIES) {
    const values = parsed[category];
    if (!values?.length) continue;
    const cap =
      category === "primary" ? MAX_COVER_PRIMARY_CUES : MAX_COVER_GROUP_CUES;
    const kept = values
      .filter(
        (cue) =>
          !seen.has(cue) &&
          !blockedNames.some((name) => containsName(cue, name)),
      )
      .slice(0, cap);
    if (kept.length > 0) {
      for (const cue of kept) seen.add(cue);
      groups[category] = kept;
      hasAny = true;
    }
  }
  return hasAny ? groups : undefined;
}

export function flattenPlaceCueGroups(groups: VisualCueGroups): string[] {
  const flat: string[] = [];
  for (const category of PLACE_CUE_CATEGORIES) {
    const values = groups[category];
    if (values) flat.push(...values);
  }
  return [...new Set(flat)].slice(0, MAX_VISUAL_CUES);
}

/**
 * Cover output fields (`coverLocation`, `visualCues`, `visualCueGroups`) for a
 * chosen location record (`{ name, visualCues }`), scrubbing `blockedNames`.
 */
export function locationCoverFields(
  location: Json | undefined,
  blockedNames: readonly string[] = [],
): {
  coverLocation?: string;
  visualCues?: string[];
  visualCueGroups?: VisualCueGroups;
} {
  const coverLocation = text(location?.name);
  if (!coverLocation) return {};
  const groups = coverCueGroups(location, blockedNames);
  if (groups) {
    const visualCues = flattenPlaceCueGroups(groups);
    return {
      coverLocation,
      ...(visualCues.length > 0 ? { visualCues, visualCueGroups: groups } : {}),
    };
  }
  const cues = coverCues(location, blockedNames);
  return {
    coverLocation,
    ...(cues.length > 0 ? { visualCues: cues } : {}),
  };
}

/**
 * The output fields for the cover: `coverLocation` and, when any survive,
 * `visualCues` (plus `visualCueGroups` when grouped place cues are provided).
 */
export function adventureCoverFields(
  cast: Json,
  consequences: Json,
  blockedNames: readonly string[] = [],
): {
  coverLocation?: string;
  visualCues?: string[];
  visualCueGroups?: VisualCueGroups;
} {
  const location = pickCoverLocation(cast, consequences);
  if (!location) return {};
  const castNames = ["keyLocations", "npcs"].flatMap((key) =>
    asArray(cast[key]).map((x) => text(asRecord(x).name)),
  );
  return locationCoverFields(location, [...castNames, ...blockedNames]);
}
