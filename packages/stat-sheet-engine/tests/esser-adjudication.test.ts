import { describe, expect, it } from "vitest";
import type { StatSheetField } from "schema";
import {
  ESSER_RULES_VERSION,
  applyEsserSheetStrike,
  buildEsserGmContext,
  isValidEsserAiOpponentBonus,
  readEsserStrikeState,
  resolveEsserAiActorBonus,
} from "../src";

const num = (id: string, value: number): StatSheetField => ({
  id,
  label: id,
  type: "number",
  value,
});

function sheet(strikes = 0): StatSheetField[] {
  return [
    num("might", 2),
    num("agility", 1),
    num("mind", 1),
    num("charm", 0),
    {
      id: "skills",
      label: "Skills",
      type: "item-table",
      rows: [
        { skill: "Athletics", tier: 2, attribute: "might", alias: "" },
        { skill: "Interface", tier: 3, attribute: "", alias: "Netrunning" },
      ],
    } as StatSheetField,
    {
      id: "strikes",
      label: "Strikes",
      type: "counter",
      value: strikes,
      max: 3,
    } as StatSheetField,
  ];
}

describe("resolveEsserAiActorBonus", () => {
  it("adds attribute and skill tier", () => {
    const r = resolveEsserAiActorBonus(sheet(), {
      attribute: "Might",
      skill: "athletics",
    });
    expect(r).toMatchObject({
      ok: true,
      bonus: 4,
      tier: 2,
      skillMatched: true,
    });
  });

  it("treats a skill the sheet lacks as untrained, +0", () => {
    const r = resolveEsserAiActorBonus(sheet(), {
      attribute: "agility",
      skill: "Archery",
    });
    expect(r).toMatchObject({
      ok: true,
      bonus: 1,
      tier: 0,
      skillMatched: false,
    });
  });

  it("uses Mind for Interface and scales by mastery, via a genre alias", () => {
    const r = resolveEsserAiActorBonus(sheet(), {
      attribute: "charm",
      skill: "Netrunning",
    });
    expect(r).toMatchObject({
      ok: true,
      attribute: "mind",
      bonus: 4,
      skillLabel: "Netrunning",
    });
  });

  it("rejects an unknown attribute", () => {
    expect(
      resolveEsserAiActorBonus(sheet(), { attribute: "Strength" }),
    ).toMatchObject({ ok: false });
  });
});

describe("opponent bonus guard", () => {
  it.each([0, 3, 8])("accepts %i", (n) =>
    expect(isValidEsserAiOpponentBonus(n)).toBe(true),
  );
  it.each([-1, 9, 2.5, "3", NaN, undefined])("rejects %s", (n) =>
    expect(isValidEsserAiOpponentBonus(n)).toBe(false),
  );
});

describe("strike helpers", () => {
  it("reads strike state and reports out at capacity", () => {
    expect(readEsserStrikeState(sheet(1))).toMatchObject({
      taken: 1,
      capacity: 3,
      out: false,
    });
    expect(readEsserStrikeState(sheet(3)).out).toBe(true);
    expect(readEsserStrikeState([]).present).toBe(false);
  });

  it("applies and recovers one strike, clamping at the limits", () => {
    const hit = applyEsserSheetStrike(sheet(2), "strike");
    expect(hit).toMatchObject({ ok: true, change: { value: 3, out: true } });
    const already = applyEsserSheetStrike(sheet(3), "strike");
    expect(already).toMatchObject({ ok: true, change: { clamped: true } });
    const rest = applyEsserSheetStrike(sheet(1), "recover");
    expect(rest).toMatchObject({ ok: true, change: { value: 0 } });
    expect(applyEsserSheetStrike(sheet(0), "recover")).toMatchObject({
      change: { clamped: true, value: 0 },
    });
  });

  it("fails without a strikes counter", () => {
    expect(applyEsserSheetStrike([], "strike")).toMatchObject({ ok: false });
  });
});

describe("buildEsserGmContext", () => {
  const text = buildEsserGmContext({
    characterName: "Mara",
    fields: sheet(1),
    npcStrikes: { Warden: 2, Nobody: 0 },
  });

  it("is versioned, compact and carries sheet state", () => {
    expect(text).toContain(`v${ESSER_RULES_VERSION}`);
    expect(text).toContain("Mara");
    expect(text).toContain("Might +2");
    expect(text).toContain("Netrunning (Master +3)");
    expect(text).toContain("Strikes taken 1 of 3");
    expect(text).toContain("Warden: 2");
    expect(text).not.toContain("Nobody");
    expect(text.length).toBeLessThan(3000);
  });

  it("states the tie and no-fabrication rules", () => {
    expect(text).toMatch(/tie \(Stalemate\) never causes a Strike/i);
    expect(text).toMatch(/never roll/i);
  });

  it("leaks no D&D numbers as game terms", () => {
    const withoutBan = text.replace(/Use only ESSER terms:[^\n]*/, "");
    expect(withoutBan).not.toMatch(
      /hit points|armou?r class|\bAC\b|\bDC\b|challenge rating|spell slot/i,
    );
  });
});

describe("cross-genre aliases", () => {
  it.each(["Netrunning", "Sorcery", "Psionics"])(
    "keeps Interface on Mind as %s, with no D&D terms",
    (alias) => {
      const fields = [
        num("mind", 2),
        num("charm", 3),
        {
          id: "skills",
          label: "Skills",
          type: "item-table",
          rows: [{ skill: "Interface", tier: 2, attribute: "", alias }],
        } as StatSheetField,
      ];
      const bonus = resolveEsserAiActorBonus(fields, {
        attribute: "Charm",
        skill: alias,
      });
      expect(bonus).toMatchObject({ ok: true, attribute: "mind", bonus: 4 });
      const context = buildEsserGmContext({ characterName: "X", fields });
      expect(context).toContain(`${alias} (Expert +2)`);
    },
  );
});
