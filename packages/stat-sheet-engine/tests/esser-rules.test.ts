import { describe, expect, it } from "vitest";
import {
  ESSER_MANIFEST,
  ESSER_RULES_REFERENCE,
  ESSER_RULES_VERSION,
  applyStrike,
  esserBandForTotal,
  esserOutcomeForMargin,
  isEsserOut,
  recoverStrike,
  resetStrikes,
  resolveOpposedCheck,
  resolveStandardCheck,
} from "../src";

describe("ESSER standard checks (#5838)", () => {
  it.each([
    [1, "failure"],
    [9, "failure"],
    [10, "cost"],
    [14, "cost"],
    [15, "full"],
    [19, "full"],
    [20, "epic"],
    [26, "epic"],
  ] as const)("total %i is %s", (total, band) => {
    expect(esserBandForTotal(total)).toBe(band);
  });

  it("adds the roll and one bonus and labels the band", () => {
    const result = resolveStandardCheck({ roll: 8, bonus: 2 });
    expect(result).toMatchObject({
      ok: true,
      total: 10,
      band: "cost",
      label: "Success with Cost",
    });
  });

  it("keeps a natural 20 with a big bonus as Epic", () => {
    expect(resolveStandardCheck({ roll: 20, bonus: 6 })).toMatchObject({
      ok: true,
      total: 26,
      band: "epic",
    });
  });

  it.each([
    [{ roll: 0, bonus: 0 }],
    [{ roll: 21, bonus: 0 }],
    [{ roll: 3.5, bonus: 0 }],
    [{ roll: Number.NaN, bonus: 0 }],
    [{ roll: 10, bonus: 1.5 }],
    [{ roll: 10, bonus: Number.POSITIVE_INFINITY }],
  ])("rejects invalid input %j without a band", (input) => {
    const result = resolveStandardCheck(input);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty("band");
  });
});

describe("ESSER opposed checks (#5838)", () => {
  it.each([
    [5, "decisive"],
    [12, "decisive"],
    [4, "partial"],
    [1, "partial"],
    [0, "stalemate"],
    [-1, "turned"],
    [-9, "turned"],
  ] as const)("margin %i is %s", (margin, outcome) => {
    expect(esserOutcomeForMargin(margin)).toBe(outcome);
  });

  it("returns both totals and the signed margin", () => {
    const result = resolveOpposedCheck(
      { roll: 14, bonus: 3 },
      { roll: 9, bonus: 3 },
    );
    expect(result).toMatchObject({
      ok: true,
      actorTotal: 17,
      opponentTotal: 12,
      margin: 5,
      outcome: "decisive",
      mayInflictStrike: true,
      strikeRisk: false,
    });
  });

  it("a tie is a stalemate with no strike risk", () => {
    const result = resolveOpposedCheck(
      { roll: 10, bonus: 2 },
      { roll: 8, bonus: 4 },
    );
    expect(result).toMatchObject({
      ok: true,
      margin: 0,
      outcome: "stalemate",
      strikeRisk: false,
      mayInflictStrike: false,
    });
  });

  it("a loss only risks a strike", () => {
    const result = resolveOpposedCheck({ roll: 3, bonus: 1 }, { total: 11 });
    expect(result).toMatchObject({
      ok: true,
      actorTotal: 4,
      opponentTotal: 11,
      margin: -7,
      outcome: "turned",
      strikeRisk: true,
      mayInflictStrike: false,
    });
    expect(result).not.toHaveProperty("strikes");
  });

  it("accepts a manually entered opponent total", () => {
    const result = resolveOpposedCheck({ roll: 12, bonus: 2 }, { total: 12 });
    expect(result).toMatchObject({ ok: true, margin: 2, outcome: "partial" });
  });

  it("rejects an invalid actor roll, opponent roll or manual total", () => {
    expect(resolveOpposedCheck({ roll: 25, bonus: 0 }, { total: 10 }).ok).toBe(
      false,
    );
    expect(
      resolveOpposedCheck({ roll: 10, bonus: 0 }, { roll: 0, bonus: 2 }).ok,
    ).toBe(false);
    expect(
      resolveOpposedCheck({ roll: 10, bonus: 0 }, { total: Number.NaN }).ok,
    ).toBe(false);
  });
});

describe("ESSER strikes (#5838)", () => {
  it("takes a strike and goes out at capacity", () => {
    expect(applyStrike(0, 3)).toEqual({ value: 1, out: false, clamped: false });
    expect(applyStrike(2, 3)).toEqual({ value: 3, out: true, clamped: false });
    expect(applyStrike(0, 1)).toEqual({ value: 1, out: true, clamped: false });
  });

  it("refuses to go past capacity and says why", () => {
    const result = applyStrike(3, 3);
    expect(result).toMatchObject({ value: 3, out: true, clamped: true });
    expect(result.reason).toMatch(/already out/i);
  });

  it("recovers one strike and stops at zero", () => {
    expect(recoverStrike(3, 3)).toEqual({
      value: 2,
      out: false,
      clamped: false,
    });
    const atZero = recoverStrike(0, 3);
    expect(atZero).toMatchObject({ value: 0, out: false, clamped: true });
    expect(atZero.reason).toBeDefined();
  });

  it("recovers from above a lowered capacity back below it", () => {
    expect(recoverStrike(5, 3)).toEqual({
      value: 2,
      out: false,
      clamped: false,
    });
  });

  it("supports a Boss with more than 3 strikes", () => {
    expect(applyStrike(3, 4)).toEqual({ value: 4, out: true, clamped: false });
  });

  it("resets to zero at the end of an adventure", () => {
    expect(resetStrikes()).toEqual({ value: 0, out: false, clamped: false });
  });

  it("reports invalid counts or capacity instead of changing them", () => {
    expect(applyStrike(-1, 3)).toMatchObject({ value: 0, clamped: true });
    expect(applyStrike(1.5, 3)).toMatchObject({ value: 0, clamped: true });
    expect(applyStrike(1, 0)).toMatchObject({
      value: 1,
      out: false,
      clamped: true,
    });
    expect(recoverStrike(2, Number.NaN).clamped).toBe(true);
  });

  it("isEsserOut is true only at or above capacity", () => {
    expect(isEsserOut(2, 3)).toBe(false);
    expect(isEsserOut(3, 3)).toBe(true);
    expect(isEsserOut(0, 0)).toBe(false);
  });
});

describe("ESSER rules provenance", () => {
  it("pins version 2.0 to the canonical site", () => {
    expect(ESSER_RULES_VERSION).toBe("2.0");
    expect(ESSER_MANIFEST.websiteUrl).toBe("https://esser.pages.dev/");
    expect(ESSER_RULES_REFERENCE.source).toContain("2.0");
  });

  it("the reference carries no D&D-style mechanics", () => {
    const text = Object.values(ESSER_RULES_REFERENCE).join(" ");
    expect(text).not.toMatch(
      /\b(HP|hit points|AC|armou?r class|CR|DC|spell slot|initiative)\b/i,
    );
  });
});
