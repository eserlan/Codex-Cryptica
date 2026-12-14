/**
 * Unmet artwork demand ranking (#5868). Pure and deterministic: it scores
 * observations that were already validated and re-evaluated against the
 * current catalogue, and never changes the stored counts it is given.
 *
 * score = Σ observations × signal weight × match deficiency, one factor per row.
 */

const DEMAND_SIGNAL_KINDS = ["generated", "encountered"] as const;
export type DemandSignalKind = (typeof DEMAND_SIGNAL_KINDS)[number];
export const UNMET_QUALITIES = [
  "missing",
  "fallback",
  "partial",
  "exact",
] as const;
export type UnmetQuality = (typeof UNMET_QUALITIES)[number];

export type DemandWeights = Record<DemandSignalKind, number>;
/** Exact matches are fixed at zero so covered requests never score. */
export type DeficiencyFactors = Record<Exclude<UnmetQuality, "exact">, number>;

export const DEFAULT_DEMAND_WEIGHTS: Readonly<DemandWeights> = Object.freeze({
  generated: 1,
  encountered: 3,
});
export const DEFAULT_DEFICIENCY_FACTORS: Readonly<DeficiencyFactors> =
  Object.freeze({ missing: 1, fallback: 0.75, partial: 0.5 });
export const MAX_DEMAND_WEIGHT = 100;

/** Shown beside the scores. Hypotheses to test against evidence, not measurements. */
export const DEMAND_WEIGHT_RATIONALE = {
  generated:
    "1×: a completed public generator run. Cheap to repeat and bulk generators can emit several subjects per run (at most three observations).",
  encountered:
    "3×: a subject met during Adventure play. Rarer and closer to a table actually needing the picture.",
  deficiency:
    "Missing 100%, generic fallback 75%, partial 50%, exact 0%. One factor per row, from the current catalogue.",
  deferred:
    "Retained/exported (3×) and unmet search (5×) are not implemented signals and carry no weight until they are.",
} as const;

export interface PriorityObservation {
  type: string;
  /** Requested semantic genre before substitution. */
  requestedGenre: string;
  /** Matcher evaluation genre. */
  genre: string;
  /** Genre of the current public candidate, null when there is none. */
  matchedGenre: string | null;
  /** Reviewed subject cues (primary and demographic). */
  cues: readonly string[];
  signalKind: DemandSignalKind;
  /** Current quality after catalogue re-evaluation. */
  quality: UnmetQuality;
  observations: number;
  candidateId?: string | null;
  matcherVersion?: number | null;
}

export interface PriorityOptions {
  weights?: Partial<DemandWeights>;
  deficiency?: Partial<DeficiencyFactors>;
  /** Length of the top lists (default 20, at most 100). */
  limit?: number;
}

type Counts = Record<DemandSignalKind, number> & { total: number };
const emptyCounts = (): Counts => ({ generated: 0, encountered: 0, total: 0 });
const emptyQualities = (): Record<UnmetQuality, number> => ({
  missing: 0,
  fallback: 0,
  partial: 0,
  exact: 0,
});

export interface DemandOpportunity {
  key: string;
  type: string;
  requestedGenre: string;
  genre: string;
  matchedGenres: string[];
  cues: string[];
  candidateId: string | null;
  /** Raw stored observations, unchanged by weights. */
  observations: Counts;
  /** Raw observations that are not exactly covered. */
  unmetObservations: number;
  byQuality: Record<UnmetQuality, number>;
  /** Weighted contribution by signal kind. */
  weighted: Counts;
  score: number;
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

function factor(value: number | undefined, fallback: number, max: number) {
  const resolved = value ?? fallback;
  if (!Number.isFinite(resolved) || resolved < 0 || resolved > max)
    throw new Error("Invalid demand weight");
  return resolved;
}

function resolveFactors<T extends Record<string, number>>(
  defaults: Readonly<T>,
  supplied: Partial<T> | undefined,
  max: number,
): T {
  return Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [
      key,
      factor(supplied?.[key], value, max),
    ]),
  ) as T;
}

function resolvePriorityOptions(options: PriorityOptions = {}) {
  const limit = options.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Invalid priority limit");
  return {
    weights: resolveFactors(
      DEFAULT_DEMAND_WEIGHTS,
      options.weights,
      MAX_DEMAND_WEIGHT,
    ),
    deficiency: resolveFactors(
      DEFAULT_DEFICIENCY_FACTORS,
      options.deficiency,
      1,
    ),
    limit,
  };
}

type Resolved = ReturnType<typeof resolvePriorityOptions>;

function opportunityKey(
  row: Pick<PriorityObservation, "type" | "requestedGenre" | "cues">,
) {
  return [row.type, row.requestedGenre, [...row.cues].sort().join("+")].join(
    ":",
  );
}

function deficiencyOf(quality: UnmetQuality, resolved: Resolved) {
  return quality === "exact" ? 0 : resolved.deficiency[quality];
}

function validObservation(row: PriorityObservation) {
  return (
    Number.isSafeInteger(row.observations) &&
    row.observations > 0 &&
    DEMAND_SIGNAL_KINDS.includes(row.signalKind) &&
    UNMET_QUALITIES.includes(row.quality)
  );
}

function newOpportunity(row: PriorityObservation, key: string) {
  return {
    key,
    type: row.type,
    requestedGenre: row.requestedGenre,
    genre: row.genre,
    matchedGenres: [] as string[],
    cues: [...row.cues].sort(),
    candidateId: row.candidateId ?? null,
    observations: emptyCounts(),
    unmetObservations: 0,
    byQuality: emptyQualities(),
    weighted: emptyCounts(),
    score: 0,
  } satisfies DemandOpportunity;
}

function accumulate(
  rows: readonly PriorityObservation[],
  resolved: Resolved,
): DemandOpportunity[] {
  const groups = new Map<string, DemandOpportunity>();
  for (const row of rows) {
    if (!validObservation(row)) throw new Error("Invalid priority observation");
    const key = opportunityKey(row);
    const group = groups.get(key) ?? newOpportunity(row, key);
    groups.set(key, group);
    const count = row.observations;
    const contribution =
      count *
      resolved.weights[row.signalKind] *
      deficiencyOf(row.quality, resolved);
    group.observations[row.signalKind] += count;
    group.observations.total += count;
    group.byQuality[row.quality] += count;
    if (row.quality !== "exact") group.unmetObservations += count;
    group.weighted[row.signalKind] += contribution;
    group.weighted.total += contribution;
    if (row.matchedGenre && !group.matchedGenres.includes(row.matchedGenre))
      group.matchedGenres.push(row.matchedGenre);
    group.candidateId ??= row.candidateId ?? null;
  }
  return [...groups.values()].map((group) => ({
    ...group,
    matchedGenres: group.matchedGenres.toSorted(),
    weighted: {
      generated: round(group.weighted.generated),
      encountered: round(group.weighted.encountered),
      total: round(group.weighted.total),
    },
    score: round(group.weighted.total),
  }));
}

const byScore = (a: DemandOpportunity, b: DemandOpportunity) =>
  b.score - a.score ||
  b.unmetObservations - a.unmetObservations ||
  a.key.localeCompare(b.key);
const byRaw = (a: DemandOpportunity, b: DemandOpportunity) =>
  b.unmetObservations - a.unmetObservations || a.key.localeCompare(b.key);

function scored(rows: readonly PriorityObservation[], resolved: Resolved) {
  const groups = accumulate(rows, resolved);
  // Coverage depends on the catalogue, never on weights: a zero weight or
  // factor can drop an unmet subject from the weighted queue, not cover it.
  const unmet = groups.filter((group) => group.unmetObservations > 0);
  return {
    queue: unmet.filter((group) => group.score > 0).toSorted(byScore),
    unmet,
    covered: groups
      .filter((group) => group.unmetObservations === 0)
      .toSorted(byRaw),
  };
}

function totalsOf(groups: readonly DemandOpportunity[]) {
  const observations = emptyCounts();
  const score = emptyCounts();
  let unmet = 0;
  for (const group of groups) {
    for (const kind of DEMAND_SIGNAL_KINDS) {
      observations[kind] += group.observations[kind];
      score[kind] += group.weighted[kind];
    }
    observations.total += group.observations.total;
    score.total += group.weighted.total;
    unmet += group.unmetObservations;
  }
  return {
    observations,
    unmetObservations: unmet,
    score: {
      generated: round(score.generated),
      encountered: round(score.encountered),
      total: round(score.total),
    },
  };
}

/** How much of the weighted queue one origin or one opportunity holds. */
function influence(
  queue: readonly DemandOpportunity[],
  score: Counts,
): {
  generatedShare: number | null;
  encounteredShare: number | null;
  largestOpportunityShare: number | null;
  largestOpportunityKey: string | null;
} {
  if (!score.total)
    return {
      generatedShare: null,
      encounteredShare: null,
      largestOpportunityShare: null,
      largestOpportunityKey: null,
    };
  const top = queue[0]!;
  return {
    generatedShare: round(score.generated / score.total),
    encounteredShare: round(score.encountered / score.total),
    largestOpportunityShare: round(top.score / score.total),
    largestOpportunityKey: top.key,
  };
}

const SENSITIVITY_SCENARIOS: readonly {
  label: string;
  weights: DemandWeights;
}[] = [
  { label: "Equal weights (raw)", weights: { generated: 1, encountered: 1 } },
  { label: "Encounters 2×", weights: { generated: 1, encountered: 2 } },
  { label: "Encounters 5×", weights: { generated: 1, encountered: 5 } },
];

function sensitivity(
  rows: readonly PriorityObservation[],
  resolved: Resolved,
  current: readonly string[],
) {
  return SENSITIVITY_SCENARIOS.map(({ label, weights }) => {
    const top = scored(rows, { ...resolved, weights })
      .queue.slice(0, resolved.limit)
      .map((group) => group.key);
    return {
      label,
      weights,
      top,
      entered: top.filter((key) => !current.includes(key)),
      left: current.filter((key) => !top.includes(key)),
    };
  });
}

/** Rank opportunities, keeping raw counts, origin views and sensitivity side by side. */
export function rankUnmetDemand(
  rows: readonly PriorityObservation[],
  options: PriorityOptions = {},
) {
  const resolved = resolvePriorityOptions(options);
  const { queue, unmet, covered } = scored(rows, resolved);
  const totals = totalsOf([...unmet, ...covered]);
  const top = queue.slice(0, resolved.limit);
  const view = (kind: DemandSignalKind) =>
    scored(
      rows.filter((row) => row.signalKind === kind),
      resolved,
    ).queue.slice(0, resolved.limit);
  return {
    countUnit: "observations" as const,
    weights: resolved.weights,
    deficiency: { ...resolved.deficiency, exact: 0 },
    rationale: DEMAND_WEIGHT_RATIONALE,
    totals,
    influence: influence(queue, totals.score),
    totalOpportunities: queue.length,
    opportunities: queue,
    top,
    rawTop: unmet.toSorted(byRaw).slice(0, resolved.limit),
    views: { generated: view("generated"), encountered: view("encountered") },
    covered,
    sensitivity: sensitivity(
      rows,
      resolved,
      top.map((group) => group.key),
    ),
  };
}
