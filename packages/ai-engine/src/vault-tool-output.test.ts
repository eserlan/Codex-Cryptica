import { describe, expect, it } from "vitest";
import {
  buildExcerptInfo,
  pushUniqueText,
  truncateBounded,
} from "./vault-tool-output";
import { makeEntity } from "./vault-tools.test-fixtures";

describe("vault tool output bounds", () => {
  it("trims and deduplicates GM-only text without adding empty values", () => {
    const texts: string[] = [];
    for (const text of [undefined, " ", " Secret ", "Secret", "Another"])
      pushUniqueText(texts, text);
    expect(texts).toEqual(["Secret", "Another"]);
  });

  it("keeps short text intact and bounds long text with an ellipsis", () => {
    expect(truncateBounded("short", 5)).toBe("short");
    expect(truncateBounded("long text", 5)).toBe("long…");
    expect(truncateBounded("x", 0)).toBe("…");
  });

  it("uses visible content first and only falls back to private lore when permitted", () => {
    const entity = makeEntity({ content: " Body ", lore: " Secret " });
    expect(buildExcerptInfo(entity, false)).toEqual({
      excerpt: "Body",
      fromLore: false,
    });
    entity.content = " ";
    expect(buildExcerptInfo(entity, false)).toEqual({
      excerpt: "Secret",
      fromLore: true,
    });
    expect(buildExcerptInfo(entity, true)).toEqual({
      excerpt: "",
      fromLore: false,
    });
    entity.content = "a".repeat(300);
    expect(buildExcerptInfo(entity, false)).toEqual({
      excerpt: `${"a".repeat(239)}…`,
      fromLore: false,
    });
  });
});
