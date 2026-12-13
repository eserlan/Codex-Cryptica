import { ESSER_MANIFEST } from "./esser-manifest";

/**
 * ESSER v2.0 rules kernel (#5838): pure, deterministic functions shared by
 * the sheet, generators and AI GM. Nothing here rolls dice or changes a
 * sheet; callers pass the roll in and apply any result themselves.
 */

export type EsserResult<T> = ({ ok: true } & T) | { ok: false; reason: string };

// ── Standard checks ─────────────────────────────────────────────────────

export type EsserCheckBand = "failure" | "cost" | "full" | "epic";

export const ESSER_CHECK_BANDS: Readonly<
  Record<EsserCheckBand, { label: string; summary: string }>
> = {
  failure: {
    label: "Failure",
    summary: "It goes wrong: a new complication emerges.",
  },
  cost: {
    label: "Success with Cost",
    summary: "You succeed, but pay a price.",
  },
  full: {
    label: "Full Success",
    summary: "Clean, effective, no complications.",
  },
  epic: {
    label: "Epic Success",
    summary: "Dramatic and better than expected.",
  },
};

/** Lowest total for each band above Failure. */
export const ESSER_CHECK_THRESHOLDS = { cost: 10, full: 15, epic: 20 } as const;

export function esserBandForTotal(total: number): EsserCheckBand {
  if (total >= ESSER_CHECK_THRESHOLDS.epic) return "epic";
  if (total >= ESSER_CHECK_THRESHOLDS.full) return "full";
  if (total >= ESSER_CHECK_THRESHOLDS.cost) return "cost";
  return "failure";
}

/**
 * A side of a check: the d20 result plus one bonus. For a character the
 * bonus is attribute + skill (untrained skill is +0); for an NPC it is the
 * single combined bonus, never added to anything else.
 */
export interface EsserRollInput {
  roll: number;
  bonus: number;
}

function rollError(input: EsserRollInput, who: string): string | null {
  if (!Number.isInteger(input.roll) || input.roll < 1 || input.roll > 20) {
    return `${who} roll must be a whole number from 1 to 20.`;
  }
  if (!Number.isSafeInteger(input.bonus)) {
    return `${who} bonus must be a whole number.`;
  }
  return null;
}

export interface EsserStandardCheck {
  roll: number;
  bonus: number;
  total: number;
  band: EsserCheckBand;
  label: string;
  summary: string;
}

export function resolveStandardCheck(
  input: EsserRollInput,
): EsserResult<EsserStandardCheck> {
  const error = rollError(input, "The");
  if (error) return { ok: false, reason: error };
  const total = input.roll + input.bonus;
  const band = esserBandForTotal(total);
  return {
    ok: true,
    roll: input.roll,
    bonus: input.bonus,
    total,
    band,
    ...ESSER_CHECK_BANDS[band],
  };
}

// ── Opposed checks ──────────────────────────────────────────────────────

export type EsserOpposedOutcome =
  | "decisive"
  | "partial"
  | "stalemate"
  | "turned";

export const ESSER_OPPOSED_OUTCOMES: Readonly<
  Record<EsserOpposedOutcome, { label: string; summary: string }>
> = {
  decisive: {
    label: "Decisive",
    summary: "Inflict 1 Strike or achieve a strong effect.",
  },
  partial: {
    label: "Partial",
    summary: "Gain position, impose disadvantage, or create an edge.",
  },
  stalemate: {
    label: "Stalemate",
    summary: "No Strike. Minor shift in position or tension.",
  },
  turned: {
    label: "Turned",
    summary: "Risk 1 Strike: counter, stumble, or concede position.",
  },
};

/** Winning margin at or above which an opposed check is Decisive. */
export const ESSER_DECISIVE_MARGIN = 5 as const;

export function esserOutcomeForMargin(margin: number): EsserOpposedOutcome {
  if (margin >= ESSER_DECISIVE_MARGIN) return "decisive";
  if (margin > 0) return "partial";
  if (margin === 0) return "stalemate";
  return "turned";
}

/** The opponent either rolls, or the GM enters their total directly. */
export type EsserOpponentInput = EsserRollInput | { total: number };

export interface EsserOpposedCheck {
  actorTotal: number;
  opponentTotal: number;
  /** Actor total minus opponent total. */
  margin: number;
  outcome: EsserOpposedOutcome;
  label: string;
  summary: string;
  /**
   * True only on a loss. A loss risks a Strike; it never applies one. The
   * GM decides, so nothing here changes a Strike count.
   */
  strikeRisk: boolean;
  /** True on a Decisive win: the actor may inflict a Strike instead. */
  mayInflictStrike: boolean;
}

export function resolveOpposedCheck(
  actor: EsserRollInput,
  opponent: EsserOpponentInput,
): EsserResult<EsserOpposedCheck> {
  const actorError = rollError(actor, "Your");
  if (actorError) return { ok: false, reason: actorError };

  let opponentTotal: number;
  if ("total" in opponent) {
    if (!Number.isSafeInteger(opponent.total)) {
      return {
        ok: false,
        reason: "The opponent's total must be a whole number.",
      };
    }
    opponentTotal = opponent.total;
  } else {
    const opponentError = rollError(opponent, "The opponent's");
    if (opponentError) return { ok: false, reason: opponentError };
    opponentTotal = opponent.roll + opponent.bonus;
  }

  const actorTotal = actor.roll + actor.bonus;
  const margin = actorTotal - opponentTotal;
  const outcome = esserOutcomeForMargin(margin);
  return {
    ok: true,
    actorTotal,
    opponentTotal,
    margin,
    outcome,
    ...ESSER_OPPOSED_OUTCOMES[outcome],
    strikeRisk: outcome === "turned",
    mayInflictStrike: outcome === "decisive",
  };
}

// ── Strikes ─────────────────────────────────────────────────────────────

/** Every player character has 3 Strikes; adversaries vary by tier. */
export const ESSER_CHARACTER_STRIKES = 3 as const;

export interface EsserStrikeChange {
  /** Strikes taken after the change. Counts up from 0. */
  value: number;
  /** True once Strikes taken reach capacity: the character is out. */
  out: boolean;
  /** True when the request was not applied in full. */
  clamped: boolean;
  /** Plain-language explanation when `clamped` is true. */
  reason?: string;
}

function strikeInputError(current: number, capacity: number): string | null {
  if (!Number.isInteger(capacity) || capacity < 1) {
    return "Strike capacity must be a whole number of at least 1.";
  }
  if (!Number.isInteger(current) || current < 0) {
    return "Strikes taken must be a whole number of 0 or more.";
  }
  return null;
}

function invalidStrikes(
  current: number,
  capacity: number,
  reason: string,
): EsserStrikeChange {
  const safe = Number.isInteger(current) && current > 0 ? current : 0;
  return {
    value: safe,
    out: Number.isInteger(capacity) && capacity >= 1 && safe >= capacity,
    clamped: true,
    reason,
  };
}

export function isEsserOut(current: number, capacity: number): boolean {
  return capacity >= 1 && current >= capacity;
}

/** Takes one Strike. Explicit GM action only; never called by a roll. */
export function applyStrike(
  current: number,
  capacity: number,
): EsserStrikeChange {
  const error = strikeInputError(current, capacity);
  if (error) return invalidStrikes(current, capacity, error);
  if (current >= capacity) {
    return {
      value: capacity,
      out: true,
      clamped: true,
      reason: `Already out: ${capacity} of ${capacity} Strikes taken.`,
    };
  }
  const value = current + 1;
  return { value, out: value >= capacity, clamped: false };
}

/** Removes one Strike, for example after a rest. The GM decides when. */
export function recoverStrike(
  current: number,
  capacity: number,
): EsserStrikeChange {
  const error = strikeInputError(current, capacity);
  if (error) return invalidStrikes(current, capacity, error);
  if (current === 0) {
    return {
      value: 0,
      out: false,
      clamped: true,
      reason: "No Strikes to recover.",
    };
  }
  const value = Math.min(current, capacity) - 1;
  return { value, out: isEsserOut(value, capacity), clamped: false };
}

/** Clears every Strike at the end of an adventure. */
export function resetStrikes(): EsserStrikeChange {
  return { value: 0, out: false, clamped: false };
}

// ── Reference ───────────────────────────────────────────────────────────

/** Compact rules summary for in-app reference and AI context (#5841). */
export const ESSER_RULES_REFERENCE = {
  check:
    "Roll d20 + skill + attribute. 9 or less: Failure. 10-14: Success with Cost. 15-19: Full Success. 20+: Epic Success.",
  opposed:
    "Both sides roll d20 + skill + attribute. Win by 5+: Decisive, inflict 1 Strike or a strong effect. Win by 1-4: Partial, gain position. Tie: Stalemate, no Strike. Lose: Turned, risk 1 Strike.",
  strikes:
    "Characters have 3 Strikes. Reach capacity and you're out. Rest removes 1 Strike; reset fully at the end of an adventure.",
  skills:
    "Master +3 (1), Expert +2 (2), Skilled +1 (3), untrained +0. Any skill pairs with whichever attribute fits the action.",
  gear: "Gear grants permission and fictional positioning, not bonuses.",
  interface:
    "Interface (magic, hacking, psionics) is rolled with Mind; its tier sets the scale of the effect.",
  adversaries:
    "NPCs roll d20 + one combined bonus. Minion 1 Strike +0-2, Tough 2 +2-4, Elite 3 +4-5, Boss 3+ +5-6.",
  note: "Codex Cryptica never takes or recovers a Strike for you. Losing a check risks a Strike; the GM decides.",
  source: `${ESSER_MANIFEST.shortName} ${ESSER_MANIFEST.version} (${ESSER_MANIFEST.websiteUrl})`,
} as const;
