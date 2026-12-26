import type {
  MatchedOutcomeBand,
  OutcomeBand,
  SuppliedRollOutcome,
} from "./types";

function hasFiniteNumber(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Formats an outcome band's numeric bounds as a concise table-ready range label. */
export function formatOutcomeBandRange(
  band: Pick<OutcomeBand, "minimum" | "maximum">,
): string {
  const hasMin = hasFiniteNumber(band.minimum);
  const hasMax = hasFiniteNumber(band.maximum);
  if (hasMin && hasMax) return `${band.minimum}–${band.maximum}`;
  if (hasMin) return `${band.minimum}+`;
  if (hasMax) return `≤${band.maximum}`;
  return "Any";
}

function bandMatchesTotal(band: OutcomeBand, total: number): boolean {
  if (hasFiniteNumber(band.minimum) && total < band.minimum) return false;
  if (hasFiniteNumber(band.maximum) && total > band.maximum) return false;
  return true;
}

/**
 * Matches a numeric roll outcome inclusively against declared `outcomeBands`.
 * Bounded bands take precedence in declaration order; unbounded bands act as an
 * explicit fallback only when no bounded band matches.
 */
export function matchOutcomeBand(
  bands: readonly OutcomeBand[] | undefined,
  outcome: SuppliedRollOutcome | undefined,
): MatchedOutcomeBand | undefined {
  if (
    !bands?.length ||
    !outcome ||
    outcome.kind !== "numeric" ||
    typeof outcome.value !== "number" ||
    !Number.isFinite(outcome.value)
  ) {
    return undefined;
  }
  const total = outcome.value;
  for (const band of bands) {
    if (!hasFiniteNumber(band.minimum) && !hasFiniteNumber(band.maximum)) {
      continue;
    }
    if (bandMatchesTotal(band, total)) {
      return {
        id: band.id,
        label: band.label,
        range: formatOutcomeBandRange(band),
      };
    }
  }
  const fallback = bands.find(
    (band) => !hasFiniteNumber(band.minimum) && !hasFiniteNumber(band.maximum),
  );
  return fallback
    ? {
        id: fallback.id,
        label: fallback.label,
        range: formatOutcomeBandRange(fallback),
      }
    : undefined;
}

/**
 * Appends ` — <band.label>` to an existing `outcome.label` when a numeric
 * roll matches a band and is not already suffixed, leaving `value` and `parts` intact.
 */
export function enrichOutcomeWithMatchedBand(
  bands: readonly OutcomeBand[] | undefined,
  outcome: SuppliedRollOutcome,
): { outcome: SuppliedRollOutcome; matchedBand?: MatchedOutcomeBand } {
  const matchedBand = matchOutcomeBand(bands, outcome);
  if (!matchedBand) return { outcome };

  const existingLabel = outcome.label?.trim();
  const bandLabel = matchedBand.label.trim();
  if (!existingLabel || !bandLabel) {
    return { outcome, matchedBand };
  }
  if (
    existingLabel === bandLabel ||
    existingLabel.endsWith(` — ${bandLabel}`) ||
    existingLabel.endsWith(` - ${bandLabel}`)
  ) {
    return { outcome, matchedBand };
  }
  return {
    outcome: {
      ...outcome,
      label: `${existingLabel} — ${bandLabel}`,
    },
    matchedBand,
  };
}
