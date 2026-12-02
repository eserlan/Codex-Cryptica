import { describe, expect, it } from "vitest";
import { THEMES } from "schema";
import { getGraphStyle } from "./graph-style";
import { getGraphStyle as publicGetGraphStyle } from "./transformer";

describe("graph stylesheet composition", () => {
  const category = {
    id: "npc",
    label: "Character",
    color: "#60a5fa",
    icon: "user",
  };

  it("preserves the transformer export and override precedence", () => {
    expect(publicGetGraphStyle).toBe(getGraphStyle);
    const selectors = getGraphStyle(THEMES.fantasy, [category], true).map(
      ({ selector }) => selector,
    );
    const ordered = [
      "node",
      ".selected-source",
      "edge",
      ".dimmed",
      'node[type="npc"]',
      "node[isImportant]",
      "node[isRevealed]",
      "node[isPendingLayout], edge[isPendingLayout]",
      "node:selected",
      "edge:selected",
    ];
    const indexes = ordered.map((selector) => selectors.indexOf(selector));
    expect(indexes.every((index) => index >= 0)).toBe(true);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it("contains no resolved-image rules when images are disabled", () => {
    const styles = getGraphStyle(THEMES.fantasy, [category], false);
    expect(
      styles.some(({ selector }) => selector.includes("resolvedImage")),
    ).toBe(false);
    expect(styles.at(-1)?.selector).toBe("edge:selected");
  });
});
