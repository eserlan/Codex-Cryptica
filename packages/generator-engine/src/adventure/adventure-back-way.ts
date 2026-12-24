/**
 * A back way to the objective's target (#6355). In a small heist the target
 * is behind the locked front way, and the long way round goes straight to the
 * climax past it, so nobody could steal anything without that one lock. The
 * target then gets a slower way in that is not locked.
 */

import { findBeatNode } from "./adventure-find-target";
import { fitCostsToClock } from "./adventure-shapes";
import type { Skeleton } from "./adventure-skeleton";
import {
  entryNode,
  reachableFrom,
  skeletonAdjacency,
  travelLinks,
} from "./adventure-skeleton-graph";

/** The skeleton with an open way to its find place; one that has it is kept. */
export function withBackWay(s: Skeleton): Skeleton {
  const target = findBeatNode(s)?.id;
  const entry = entryNode(s)?.id;
  const { at } = s.climax;
  if (!target || !entry) return s;
  const open = skeletonAdjacency(
    { ...s, links: travelLinks(s) },
    (l) => !l.gatedBy && l.from !== at && l.to !== at,
  );
  if (reachableFrom(open, entry).has(target)) return s;
  const lock = s.links.find((l) => l.gatedBy && l.to === target);
  if (!lock) return s;
  const backWay = {
    from: lock.from,
    to: target,
    cost: (lock.cost ?? 1) * 2,
    long: true,
  };
  return fitCostsToClock({ ...s, links: [...s.links, backWay] });
}
