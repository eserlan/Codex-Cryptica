import { describe, expect, it, vi } from "vitest";
import type { StatSheetField } from "schema";
import { esserSheetActions } from "./esser-sheet-actions";

const fields = (value: number, max = 3): StatSheetField[] => [
  { id: "strikes", label: "Strikes taken", type: "counter", value, max },
  { id: "skills", label: "Skills", type: "item-table", rows: [] },
];

describe("esserSheetActions (#5839)", () => {
  it("is null for non-ESSER sheets", () => {
    expect(esserSheetActions("builtin-tov-character", fields(0), vi.fn())).toBe(
      null,
    );
    expect(esserSheetActions(null, fields(0), vi.fn())).toBe(null);
  });

  it("applies one strike to the sheet's counter", () => {
    const update = vi.fn();
    const actions = esserSheetActions(
      "builtin-esser-character",
      fields(2),
      update,
    )!;
    expect(actions.applyStrike()).toEqual({
      value: 3,
      out: true,
      clamped: false,
    });
    expect(update).toHaveBeenCalledWith("strikes", 3);
  });

  it("does not write when already out", () => {
    const update = vi.fn();
    const actions = esserSheetActions(
      "builtin-esser-npc",
      fields(2, 2),
      update,
    )!;
    expect(actions.applyStrike()).toMatchObject({ clamped: true, out: true });
    expect(update).not.toHaveBeenCalled();
  });

  it("returns null when the sheet has no strikes counter", () => {
    const update = vi.fn();
    const actions = esserSheetActions("builtin-esser-character", [], update)!;
    expect(actions.applyStrike()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("recognises the skills table only", () => {
    const actions = esserSheetActions("builtin-esser-character", [], vi.fn())!;
    expect(actions.isSkillsField({ id: "skills", type: "item-table" })).toBe(
      true,
    );
    expect(actions.isSkillsField({ id: "gear", type: "item-table" })).toBe(
      false,
    );
    expect(actions.isSkillsField({ id: "skills", type: "text" })).toBe(false);
  });
});
