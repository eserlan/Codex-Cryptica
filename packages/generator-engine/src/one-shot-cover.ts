/**
 * Cover location and visual cues for a staged one-shot adventure.
 *
 * Pure helpers: no model calls. Picks the defining scene location and delegates
 * cue validation, name scrubbing and flattening to `adventure-cover.ts`.
 */

import { locationCoverFields } from "./adventure/adventure-cover";
import { findNamed, trimmedText } from "./adventure-name";
import type { OneShotAdventure, OneShotScene } from "./one-shot-types";
import type { VisualCueGroups } from "./visual-cues-field";

/**
 * The cover location: a scene's `location` matching `requestedName`
 * (case/punctuation-insensitive via {@link findNamed}), else the climax
 * scene's `location`, else the opening scene's `location`, else the first
 * scene with a non-empty `location`, else `undefined`.
 */
export function pickOneShotCoverLocation(
  scenes: readonly Pick<OneShotScene, "kind" | "location">[],
  requestedName?: unknown,
): string | undefined {
  const withLocation = scenes
    .map((s) => ({ kind: s.kind, location: trimmedText(s.location) }))
    .filter((s) => s.location.length > 0);
  if (withLocation.length === 0) return undefined;

  const wanted = trimmedText(requestedName);
  if (wanted) {
    const match = findNamed(withLocation, wanted, (s) => s.location);
    if (match) return match.location;
  }

  return (
    withLocation.find((s) => s.kind === "climax")?.location ??
    withLocation.find((s) => s.kind === "opening")?.location ??
    withLocation[0]?.location
  );
}

/**
 * Extracts `coverLocation`, `visualCues` and `visualCueGroups` from a staged
 * one-shot structure draft against the final reviewed adventure, scrubbing
 * every scene location, NPC name and the adventure title.
 */
export function oneShotCoverFields(
  structure: Record<string, unknown>,
  adventure: Pick<OneShotAdventure, "title" | "scenes" | "npcs">,
): {
  coverLocation?: string;
  visualCues?: string[];
  visualCueGroups?: VisualCueGroups;
} {
  const coverLocation = pickOneShotCoverLocation(
    adventure.scenes,
    structure.coverLocation,
  );
  if (!coverLocation) return {};
  const blockedNames = [
    adventure.title,
    ...adventure.scenes.map((s) => s.location),
    ...adventure.npcs.map((n) => n.name),
  ].filter(Boolean);
  return locationCoverFields(
    { name: coverLocation, visualCues: structure.coverVisualCues },
    blockedNames,
  );
}
