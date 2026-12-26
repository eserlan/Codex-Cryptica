/**
 * A direct road from the opening to the finale (#6411). On a map with travel
 * times it is a real choice against the deadline. When travel costs nothing,
 * taking it skips every place in between for free, so it stays closed until
 * the party has been to one of them. What a clue tells may also be found at the
 * opening, so the prose names the place, never the clue.
 */

import {
  type Skeleton,
  type SkeletonLink,
  locationNodes,
} from "./adventure-skeleton";
import {
  entryNode,
  hasTravelTimes,
  reachableFrom,
  skeletonAdjacency,
} from "./adventure-skeleton-graph";

/** Clues at the places in between, those at the midpoint turn's place first. */
function middleClues(s: Skeleton, entry: string): string[] {
  const middle = new Set(
    locationNodes(s)
      .map((n) => n.id)
      .filter((id) => id !== entry && id !== s.climax.at),
  );
  return s.clues
    .filter((c) => middle.has(c.at))
    .sort(
      (a, b) => Number(b.at === s.midpointAt) - Number(a.at === s.midpointAt),
    )
    .map((c) => c.id);
}

/**
 * The skeleton with a free direct road closed until a clue from a place in
 * between is found there. Kept as it is when travel takes time, when there is no such
 * road, when it is the only way round a lock (a party turned away there would
 * be stuck), or when no clue can be its key without breaking the map.
 */
export function closeFreeShortcut(
  s: Skeleton,
  isSound: (candidate: Skeleton) => boolean,
): Skeleton {
  const entry = entryNode(s)?.id;
  const { at } = s.climax;
  if (!entry || entry === at || hasTravelTimes(s)) return s;
  const isShortcut = (l: SkeletonLink) =>
    !l.gatedBy &&
    ((l.from === entry && l.to === at) || (l.from === at && l.to === entry));
  if (!s.links.some(isShortcut)) return s;
  const open = skeletonAdjacency(s, (l) => !l.gatedBy && !isShortcut(l));
  if (!reachableFrom(open, entry).has(at)) return s;
  for (const key of middleClues(s, entry)) {
    const closed: Skeleton = {
      ...s,
      links: s.links.map((l) =>
        isShortcut(l) ? { ...l, gatedBy: key, closedShortcut: true } : l,
      ),
    };
    if (isSound(closed)) return closed;
  }
  return s;
}

/** The place the party must have been to before a closed direct road opens. */
export const shortcutOpensAt = (
  s: Skeleton,
  l: SkeletonLink,
): string | undefined =>
  l.closedShortcut ? s.clues.find((c) => c.id === l.gatedBy)?.at : undefined;
