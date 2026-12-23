import { describe, expect, it } from "vitest";
import {
  NAME_LIST_ITEM_PATTERN,
  NAME_LIST_MAX_ITEMS,
  NAME_LIST_MAX_LENGTH,
  NameListValueSchema,
  RuntimeConfigSettingSchema,
  RuntimeConfigValueSchema,
  validateNameList,
} from "./admin-runtime-config";

describe("NameListValueSchema and validateNameList", () => {
  it("accepts empty lists and valid ASCII names including spaces, hyphens, and apostrophes", () => {
    const validLists = [
      [],
      ["Bram"],
      ["Bram", "Oakhill-West", "D'Arcy", "High Harbor"],
      ["A"],
    ];
    for (const list of validLists) {
      expect(NameListValueSchema.safeParse(list).success).toBe(true);
      expect(RuntimeConfigValueSchema.safeParse(list).success).toBe(true);
      expect(validateNameList(list)).toEqual({ ok: true, value: list });
    }
  });

  it("accepts the maximum 40 names of 40 characters each", () => {
    const maxList = Array.from({ length: NAME_LIST_MAX_ITEMS }, (_, i) => {
      const suffix =
        String.fromCharCode(65 + Math.floor(i / 26)) +
        String.fromCharCode(65 + (i % 26));
      return `${"A".repeat(NAME_LIST_MAX_LENGTH - suffix.length)}${suffix}`;
    });
    expect(maxList).toHaveLength(40);
    expect(maxList.every((name) => name.length === 40)).toBe(true);
    expect(NameListValueSchema.safeParse(maxList).success).toBe(true);
    expect(validateNameList(maxList)).toEqual({ ok: true, value: maxList });
  });

  it("rejects non-arrays, non-string elements, and oversized lists", () => {
    expect(validateNameList("Bram")).toEqual({
      ok: false,
      message: "Names must be sent as a list.",
    });
    expect(validateNameList([123])).toEqual({
      ok: false,
      message: "Each name must be text.",
    });

    const tooMany = Array.from(
      { length: NAME_LIST_MAX_ITEMS + 1 },
      (_, i) =>
        `Name${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`,
    );
    expect(NameListValueSchema.safeParse(tooMany).success).toBe(false);
    expect(validateNameList(tooMany).ok).toBe(false);
  });

  it.each([
    [""],
    ["  "],
    [" Rusk"],
    ["Rusk "],
    ["-Rusk"],
    ["Rusk-"],
    ["'Rusk"],
    ["Rusk'"],
    ["Rusk  Pell"],
    ["Rusk--Pell"],
    ["D''Arcy"],
    ["Rusk -Pell"],
    ["Pell\nRusk"],
    ["Pell\rRusk"],
    ["Pell\tRusk"],
    ["Pell\u0000"],
    ["Rusk1"],
    ["Rusk, Pell"],
    ["<Rusk>"],
    ["Élodie"],
    ["Søren"],
    ["A".repeat(NAME_LIST_MAX_LENGTH + 1)],
  ])("rejects invalid name %j in both schema and validator", (badName) => {
    expect(NameListValueSchema.safeParse([badName]).success).toBe(false);
    const result = validateNameList([badName]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message.length).toBeGreaterThan(0);
    }
  });

  it("rejects case-insensitive duplicates in both schema and validator", () => {
    expect(NameListValueSchema.safeParse(["Pell", "pell"]).success).toBe(false);
    expect(NameListValueSchema.safeParse(["D'Arcy", "d'arcy"]).success).toBe(
      false,
    );
    expect(validateNameList(["Pell", "pell"])).toEqual({
      ok: false,
      message: "Duplicate name: pell.",
    });
  });

  it("exposes the expected ASCII-only item pattern", () => {
    expect(NAME_LIST_ITEM_PATTERN.test("Oakhill-West")).toBe(true);
    expect(NAME_LIST_ITEM_PATTERN.test("D'Arcy")).toBe(true);
    expect(NAME_LIST_ITEM_PATTERN.test("High Harbor")).toBe(true);
    expect(NAME_LIST_ITEM_PATTERN.test("Pell\nRusk")).toBe(false);
  });
});

describe("RuntimeConfigSettingSchema", () => {
  it("accepts a nameList setting definition and rejects invalid defaults", () => {
    const valid = {
      kind: "variables",
      name: "extraAvoidedNames",
      type: "nameList",
      description: "Extra names the generators should avoid.",
      default: [],
      maxItems: 40,
      maxLength: 40,
    };
    expect(RuntimeConfigSettingSchema.safeParse(valid).success).toBe(true);
    expect(
      RuntimeConfigSettingSchema.safeParse({
        ...valid,
        default: ["Bad\nName"],
      }).success,
    ).toBe(false);
    expect(
      RuntimeConfigSettingSchema.safeParse({
        ...valid,
        extra: true,
      }).success,
    ).toBe(false);
  });
});
