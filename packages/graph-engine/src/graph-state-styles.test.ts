import { describe, expect, it } from "vitest";
import { THEMES } from "schema";
import {
  getFocusStyles,
  getImportantStyles,
  getRevealedStyles,
  getSelectionStyles,
  getSourceSelectionStyle,
} from "./graph-state-styles";

describe("graph state styles", () => {
  it("dims background nodes and edges and blanks their labels", () => {
    const styles = getFocusStyles();
    const dimmed = styles.find(({ selector }) => selector === ".dimmed")?.style;
    expect(dimmed).toMatchObject({
      opacity: 0.08,
      events: "no",
    });
    expect(dimmed?.["text-opacity"]).toBeUndefined();
    expect(
      styles.find(({ selector }) => selector === "node.dimmed")?.style.label,
    ).toBe("");
    expect(
      styles.find(({ selector }) => selector === "edge.dimmed")?.style.label,
    ).toBe("");
    expect(getSourceSelectionStyle(THEMES.scifi).style["border-color"]).toBe(
      "#facc15",
    );
  });

  it("keeps importance and revealed borders within fantasy shields", () => {
    expect(getImportantStyles(THEMES.fantasy)[0].style["border-width"]).toBe(
      THEMES.fantasy.graph.nodeBorderWidth + 5,
    );
    expect(getRevealedStyles(THEMES.fantasy, false)).toEqual([
      {
        selector: "node[isRevealed]",
        style: {
          "border-width": THEMES.fantasy.graph.nodeBorderWidth + 2,
          "background-clip": "node",
          "overlay-opacity": 0,
        },
      },
    ]);
  });

  it("omits portrait overrides when images are disabled", () => {
    expect(getRevealedStyles(THEMES.scifi, false)).toHaveLength(1);
    const styles = getRevealedStyles(THEMES.scifi, true);
    expect(styles).toHaveLength(3);
    const portrait = styles[2].style;
    expect(portrait["background-position-x"]({ data: () => "left" })).toBe(
      "0%",
    );
    expect(portrait["border-width"]).toBe(
      THEMES.scifi.graph.nodeBorderWidth + 10,
    );
  });

  it("hides pending nodes and edges before applying final selection rules", () => {
    const styles = getSelectionStyles(THEMES.fantasy);
    expect(styles[0].selector).toBe(
      "node[isPendingLayout], edge[isPendingLayout]",
    );
    expect(styles[0].style).toEqual({ opacity: 0, events: "no" });
    expect(styles[1].selector).toBe(".pending-layout");
    expect(styles.at(-2)?.style["underlay-opacity"]).toBe(0);
    expect(styles.at(-1)?.selector).toBe("edge:selected");
    expect(
      getSelectionStyles(THEMES.scifi).at(-2)?.style["underlay-opacity"],
    ).toBe(0.3);
  });

  it("uses theme-aware text and outline tokens for selected nodes", () => {
    for (const theme of [THEMES.scifi, THEMES.fantasy]) {
      const selectedNode = getSelectionStyles(theme).find(
        ({ selector }) => selector === "node:selected",
      );
      expect(selectedNode?.style.color).toBe(theme.tokens.text);
      expect(selectedNode?.style["text-outline-color"]).toBe(
        theme.tokens.background,
      );
    }
  });
});
