/**
 * A structure score for a finished skeleton (#6119). Every skeleton that
 * reaches the writing stages already passes the checks, so the score measures
 * how much room the plan gives the party, not whether it is valid. Used by
 * the evaluation harness; nothing in a generated adventure depends on it.
 */

import { matchesShape, shapeFingerprint } from "./adventure-shape-fingerprint";
import type { Skeleton } from "./adventure-skeleton";
import {
  independentRoutesIntoClimax,
  locationNodes,
  shortestRouteCost,
} from "./adventure-skeleton-graph";
import { choicePoints, rewardDeadEnds } from "./adventure-skeleton-quality";

export interface SkeletonScore {
  /** The links make the shape the skeleton declares. */
  shapeFit: boolean;
  /** Places where the party picks between ways on that really differ. */
  choicePoints: number;
  /** Share of the clock left after the shortest route, 0 to 1; null without a route. */
  clockSlack: number | null;
  /** Side trips that hold a clue but lead nowhere towards the climax. */
  rewardDeadEnds: number;
  /** Separate ways into the climax, up to 4. */
  routesIntoClimax: number;
}

const ROUTE_CAP = 4;

export function skeletonScore(s: Skeleton): SkeletonScore {
  const places = locationNodes(s).length;
  const route = shortestRouteCost(s);
  return {
    shapeFit: matchesShape(s.shape, shapeFingerprint(s), places),
    choicePoints: choicePoints(s).length,
    clockSlack:
      route === undefined || !(s.clock.length > 0)
        ? null
        : Math.round(Math.max(0, 1 - route / s.clock.length) * 100) / 100,
    rewardDeadEnds: rewardDeadEnds(s).length,
    routesIntoClimax: independentRoutesIntoClimax(s, ROUTE_CAP),
  };
}
