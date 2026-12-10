import { describe, expect, it } from "vitest";
import {
  boundEntityAliases,
  buildExcerptInfo,
  pushUniqueText,
  toToolEntitySummary,
  truncateBounded,
} from "./vault-tool-output";
import { createVaultToolHandleRegistry } from "./vault-tool-handles";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault tool output bounds", () => {
  it("shares bounded result metadata and lossless ID handles across handlers", () => {
    const entity = makeEntity({
      id: "id".repeat(200),
      title: "t".repeat(300),
      type: "y".repeat(100),
    });
    const idHandles = createVaultToolHandleRegistry();
    const summary = toToolEntitySummary(entity, {
      vault: makeVault([entity]),
      idHandles,
    });
    expect(summary.title).toBe(`${"t".repeat(239)}…`);
    expect(summary.type).toBe(`${"y".repeat(79)}…`);
    expect(summary.id.length).toBeLessThanOrEqual(256);
    expect(idHandles.resolveId(summary.id)).toBe(entity.id);
  });

  it("caps alias count and width without mutating the source array", () => {
    const entity = makeEntity({ aliases: Array(20).fill("a".repeat(200)) });
    expect(boundEntityAliases(entity)).toEqual(
      Array(16).fill(`${"a".repeat(119)}…`),
    );
    expect(entity.aliases).toHaveLength(20);
    expect(entity.aliases[0]).toHaveLength(200);
    expect(boundEntityAliases(makeEntity({ aliases: undefined }))).toEqual([]);
  });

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
