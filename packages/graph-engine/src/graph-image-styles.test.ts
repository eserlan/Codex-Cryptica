import cytoscape from "cytoscape";
import { describe, expect, it } from "vitest";
import { THEMES } from "schema";
import { getImageStyles, getPortraitStyle } from "./graph-image-styles";

describe("graph image styles", () => {
  it("uses image focus for portraits and centres missing focus", () => {
    const style = getPortraitStyle();
    const node = (focus?: string) => ({ data: () => focus });
    expect(style["background-position-x"](node("right"))).toBe("100%");
    expect(style["background-position-y"](node("top"))).toBe("0%");
    expect(style["background-position-x"](node())).toBe("50%");
    expect(style["background-position-y"](node("invalid"))).toBe("50%");
  });

  it("only targets resolved images and preserves connectivity sizing", () => {
    const [portrait] = getImageStyles(THEMES.scifi);
    expect(portrait.selector).toContain("[resolvedImage != 'none']");
    expect(portrait.style["background-image-crossorigin"]).toBe("null");
    expect(portrait.style.width).toBeUndefined();
    expect(portrait.style.height).toBeUndefined();
  });

  it.each([
    ["fantasy", "64%", "44%"],
    ["scifi", "72%", "50%"],
  ] as const)("fits silhouettes inside %s nodes", (theme, size, y) => {
    const [, silhouette] = getImageStyles(THEMES[theme]);
    expect(silhouette.style).toMatchObject({
      "background-fit": "none",
      "background-width": size,
      "background-height": size,
      "background-position-y": y,
      "background-opacity": 1,
    });
  });
});

it("crops illustrations like photos and only scales glyphs", () => {
  const graph = cytoscape({
    headless: true,
    elements: [
      "data:image/svg+xml,a",
      "https://assets.codexcryptica.com/adventure-artwork/x.webp",
    ].map((resolvedImage, i) => ({
      data: { isSilhouette: true, id: String(i), resolvedImage },
    })),
  });
  const [photo, glyph] = getImageStyles(THEMES.fantasy);
  expect(graph.nodes(photo.selector).length).toBe(2);
  expect(graph.nodes(glyph.selector).map((n) => n.id())).toEqual(["0"]);
  graph.destroy();
});
