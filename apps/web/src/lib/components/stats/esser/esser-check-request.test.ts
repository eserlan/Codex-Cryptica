import { describe, expect, it } from "vitest";
import {
  buildEsserCheckRequest,
  parseEsserEntry,
  type EsserCheckForm,
} from "./esser-check-request";

const form = (overrides: Partial<EsserCheckForm> = {}): EsserCheckForm => ({
  mode: "standard",
  label: "Stealth + Agility",
  bonus: 5,
  typedRoll: "",
  opponentKind: "roll",
  opponentBonus: "",
  opponentTyped: "",
  opponentTotal: "",
  ...overrides,
});

describe("esser-check-request (#5839)", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["12", 12],
    [" +3 ", 3],
    ["2.5", 2.5],
  ])("parses %j as %j", (text, value) => {
    expect(parseEsserEntry(text)).toBe(value);
  });

  it("passes a non-number through so the service can reject it", () => {
    expect(parseEsserEntry("abc")).toBeNaN();
  });

  it("builds a standard request with an app roll when blank", () => {
    expect(buildEsserCheckRequest(form())).toEqual({
      mode: "standard",
      label: "Stealth + Agility",
      actor: { bonus: 5, typedRoll: null },
    });
  });

  it("builds an opposed request with a rolling opponent (blank bonus is 0)", () => {
    expect(
      buildEsserCheckRequest(
        form({ mode: "opposed", typedRoll: "7", opponentTyped: "11" }),
      ),
    ).toEqual({
      mode: "opposed",
      label: "Stealth + Agility",
      actor: { bonus: 5, typedRoll: 7 },
      opponent: { bonus: 0, typedRoll: 11 },
    });
  });

  it("treats a blank opponent total as invalid, not zero", () => {
    const request = buildEsserCheckRequest(
      form({ mode: "opposed", opponentKind: "total" }),
    );
    expect(request.mode === "opposed" && request.opponent).toEqual({
      total: Number.NaN,
    });
  });
});
