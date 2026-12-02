import { describe, expect, it } from "vitest";
import { THEMES } from "schema";
import { CONNECTION_COLORS } from "./defaults";
import { getEdgeStyles } from "./graph-edge-styles";

describe("graph edge styles", () => {
  it("keeps default relationships legible with horizontal labels", () => {
    const base = getEdgeStyles(THEMES.scifi)[0];
    expect(base.selector).toBe("edge");
    expect(base.style).toMatchObject({
      opacity: 0.6,
      "text-rotation": "none",
      "line-color": THEMES.scifi.graph.edgeColor,
    });
  });

  it("keeps semantic connection colours in their original order", () => {
    const styles = getEdgeStyles(THEMES.scifi).slice(1);
    expect(styles.map(({ selector }) => selector)).toEqual([
      'edge[connectionType="friendly"]',
      'edge[connectionType="enemy"]',
      'edge[connectionType="neutral"]',
    ]);
    for (const [index, type] of (
      ["friendly", "enemy", "neutral"] as const
    ).entries()) {
      expect(styles[index].style).toEqual({
        "line-color": CONNECTION_COLORS[type],
        "target-arrow-color": CONNECTION_COLORS[type],
      });
    }
  });

  it("limits the decorative dashed treatment to fantasy", () => {
    expect(getEdgeStyles(THEMES.fantasy)[0].style).toMatchObject({
      "line-dash-pattern": [13, 4, 2, 5],
      width: THEMES.fantasy.graph.edgeWidth + 1,
      opacity: 0.44,
    });
    expect(
      getEdgeStyles(THEMES.scifi)[0].style["line-dash-pattern"],
    ).toBeUndefined();
  });
});
