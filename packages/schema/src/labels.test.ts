import { describe, expect, it } from "bun:test";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
  normalizeEntityLabels,
} from "./labels";

describe("normalizeEntityLabel", () => {
  it("trims whitespace and lowercases valid labels", () => {
    expect(normalizeEntityLabel("Publishing")).toBe("publishing");
    expect(normalizeEntityLabel("  World-Building  ")).toBe("world-building");
    expect(normalizeEntityLabel("\tAct 1\t")).toBe("act 1");
  });

  it("preserves internal spaces and hyphens", () => {
    expect(normalizeEntityLabel("  Main   Quest  ")).toBe("main   quest");
    expect(normalizeEntityLabel("player-visible-tag")).toBe(
      "player-visible-tag",
    );
  });

  it("accepts labels up to MAX_ENTITY_LABEL_CHARS and rejects longer ones", () => {
    expect(MAX_ENTITY_LABEL_CHARS).toBe(64);
    const exact = "a".repeat(64);
    const paddedExact = `  ${exact}  `;
    const tooLong = "a".repeat(65);

    expect(normalizeEntityLabel(exact)).toBe(exact);
    expect(normalizeEntityLabel(paddedExact)).toBe(exact);
    expect(normalizeEntityLabel(tooLong)).toBeNull();
  });

  it("rejects non-strings, empty-after-trim strings, and control characters", () => {
    for (const invalid of [
      null,
      undefined,
      123,
      true,
      {},
      [],
      "",
      "   ",
      "\t\n",
      "line\nbreak",
      "carriage\rreturn",
      "null\0byte",
      "trailing\0",
    ]) {
      expect(normalizeEntityLabel(invalid)).toBeNull();
    }
  });
});

describe("normalizeEntityLabels", () => {
  it("normalises, filters invalid entries, and deduplicates case-insensitively in first-seen order", () => {
    expect(
      normalizeEntityLabels([
        "  Publishing ",
        "Worldbuilding",
        "publishing",
        "",
        "   ",
        null,
        42,
        "bad\nlabel",
        "x".repeat(65),
        "WORLDBUILDING",
        "Act 1",
      ]),
    ).toEqual(["publishing", "worldbuilding", "act 1"]);
  });

  it("returns an empty array for nullish or non-array inputs", () => {
    expect(normalizeEntityLabels(undefined)).toEqual([]);
    expect(normalizeEntityLabels(null)).toEqual([]);
    expect(normalizeEntityLabels([] as const)).toEqual([]);
    expect(
      normalizeEntityLabels("not-an-array" as unknown as string[]),
    ).toEqual([]);
  });
});
