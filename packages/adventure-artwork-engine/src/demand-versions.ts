/**
 * One Worker serves staging and production, so it must accept the matcher and
 * catalogue pair that production released as well as its own. Refresh this list
 * with `bun scripts/artwork-demand-versions.ts --write --ref origin/main`; the
 * staging Worker deploy fails until production's pair is recorded.
 */
export interface DemandVersionPair {
  readonly matcherVersion: number;
  readonly catalogueVersion: string;
}

/** Pairs released to production, oldest first. Keep at most three. */
export const RELEASED_DEMAND_VERSIONS: readonly DemandVersionPair[] = [
  {
    matcherVersion: 8,
    catalogueVersion:
      "3a6d1c9bb3ec55c242ad04c282029f9926f95837946963992aa8845f933bfbf4",
  },
  {
    matcherVersion: 11,
    catalogueVersion:
      "3a6d1c9bb3ec55c242ad04c282029f9926f95837946963992aa8845f933bfbf4",
  },
];

export const MAX_RELEASED_DEMAND_VERSIONS = 3;

const key = (pair: DemandVersionPair) =>
  `${pair.matcherVersion}:${pair.catalogueVersion}`;

/** The accepted pairs as `<matcher>:<catalogue>` keys. Pairs are never mixed. */
export function acceptedDemandVersions(
  current: DemandVersionPair,
  released: readonly DemandVersionPair[] = RELEASED_DEMAND_VERSIONS,
): ReadonlySet<string> {
  return new Set([current, ...released].map(key));
}

export function isAcceptedDemandVersion(
  accepted: ReadonlySet<string>,
  payload: DemandVersionPair,
): boolean {
  return accepted.has(key(payload));
}

/**
 * Matcher versions accepted when a `#5924` full-catalogue release is active:
 * the Worker's current matcher plus any matcher version recorded from production.
 */
export function acceptedMatcherVersions(
  currentMatcher: number,
  released: readonly DemandVersionPair[] = RELEASED_DEMAND_VERSIONS,
): ReadonlySet<number> {
  return new Set([
    currentMatcher,
    ...released.map((entry) => entry.matcherVersion),
  ]);
}

/** The list with `pair` appended (when new), trimmed to the newest entries. */
export function withReleasedDemandVersion(
  released: readonly DemandVersionPair[],
  pair: DemandVersionPair,
): DemandVersionPair[] {
  const next = released.some((entry) => key(entry) === key(pair))
    ? [...released]
    : [...released, pair];
  return next.slice(-MAX_RELEASED_DEMAND_VERSIONS);
}
