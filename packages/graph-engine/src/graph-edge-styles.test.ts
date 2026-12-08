import { describe, expect, it } from "vitest";
import { THEMES } from "schema";
import { CONNECTION_COLORS } from "./defaults";
import { getEdgeStyles } from "./graph-edge-styles";

describe("graph edge styles", () => {
  it("hides edge labels by default and reveals them on focused, selected, or hovered edges", () => {
    const styles = getEdgeStyles(THEMES.scifi);
    const base = styles[0];
    expect(base.selector).toBe("edge");
    expect(base.style).toMatchObject({
      opacity: 0.6,
      label: "",
      "text-rotation": "none",
      "line-color": THEMES.scifi.graph.edgeColor,
    });
    const revealed = styles.find(
      ({ selector }) =>
        selector === "edge.neighborhood, edge:selected, edge.hovered",
    );
    expect(revealed?.style).toEqual({ label: "data(label)" });
  });

  it("keeps semantic connection colours in their original order", () => {
    const styles = getEdgeStyles(THEMES.scifi).filter(({ selector }) =>
      selector.startsWith("edge[connectionType="),
    );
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
