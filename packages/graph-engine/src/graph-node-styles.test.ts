import { describe, expect, it } from "vitest";
import { THEMES, deriveEntityTypeTone } from "schema";
import { getBaseNodeStyles, getCategoryStyles } from "./graph-node-styles";

describe("graph node styles", () => {
  const category = {
    id: "npc",
    label: "Character",
    color: "#60a5fa",
    icon: "user",
  };

  it("formats past labels and tolerates absent labels", () => {
    const label = getBaseNodeStyles(THEMES.scifi)[0].style.label;
    const node = (value: unknown, past = false) => ({
      data: (key: string) => (key === "label" ? value : past),
    });
    expect(label(node("Hero", true))).toBe("Hero*");
    expect(label(node(42))).toBe("42");
    expect(label(node(null, true))).toBe("");
    expect(label(node(undefined))).toBe("");
  });

  it("retains degree sizing independently of the theme shape", () => {
    const styles = getBaseNodeStyles(THEMES.fantasy);
    expect(styles[0].style.shape).toBe("polygon");
    expect(
      styles.slice(-3).map(({ style }) => [style.width, style.height]),
    ).toEqual([
      [40, 40],
      [60, 60],
      [96, 96],
    ]);
  });

  it("only adds rotated variants for the blood texture", () => {
    const variants = getBaseNodeStyles(THEMES.horror).filter(({ selector }) =>
      selector.includes("textureVariant"),
    );
    expect(variants.map(({ style }) => style["background-image"])).toEqual([
      "url('/themes/blood-90.svg')",
      "url('/themes/blood-180.svg')",
      "url('/themes/blood-270.svg')",
    ]);
    expect(
      getBaseNodeStyles(THEMES.scifi).some(({ selector }) =>
        selector.includes("textureVariant"),
      ),
    ).toBe(false);
  });

  it("derives opaque category fills from the active theme", () => {
    const [style] = getCategoryStyles(THEMES.fantasy, [category]);
    expect(style.style["background-color"]).toBe(
      deriveEntityTypeTone(category.color, THEMES.fantasy.tokens).fill,
    );
    expect(style.style["background-opacity"]).toBe(1);
    expect(style.style["border-width"]).toBe(
      THEMES.fantasy.graph.nodeBorderWidth + 1,
    );
  });

  it("falls back to category colours for an unparseable theme", () => {
    const broken = {
      ...THEMES.scifi,
      tokens: {
        ...THEMES.scifi.tokens,
        background: "var(--unknown)",
        surface: "var(--unknown)",
      },
    };
    const [style] = getCategoryStyles(broken, [category]);
    expect(style.style["background-color"]).toBe(category.color);
    expect(style.style["border-color"]).toBe(category.color);
    expect(getCategoryStyles(broken, [])).toEqual([]);
  });
});
