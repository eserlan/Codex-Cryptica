import cytoscape, { type Core } from "cytoscape";
import { getGraphStyles } from "graph-engine";
import { EMPHASIS, type LabNode } from "graph-lab-engine";
import { DEFAULT_CATEGORIES, THEMES, type StylingTemplate } from "schema";
import { describe, expect, it } from "vitest";
import { createLook, SHIELD } from "./look";

const { faded, normal, second, near, selected } = EMPHASIS;
const CLASSES: Record<number, string> = {
  [faded]: "dimmed",
  [normal]: "",
  [second]: "secondary-neighborhood",
  [near]: "neighborhood",
  [selected]: "neighborhood",
};
const LEVELS = [faded, normal, second, near, selected];
const LINK_TYPES = ["ally", "friendly", "enemy", "neutral"];

const node = (id: string, extra: Partial<LabNode> = {}): LabNode => ({
  id,
  label: id,
  type: "character",
  ...extra,
});
const NODES = [
  node("plain"),
  node("place", { type: "location" }),
  node("uncategorised", { type: "no-such-type" }),
  node("quicknote", { type: "quicknote" }),
  node("important", { isImportant: true }),
  node("revealed", { isRevealed: true }),
  node("important-revealed", { isImportant: true, isRevealed: true }),
  node("draft", { status: "draft" }),
  node("important-draft", { status: "draft", isImportant: true }),
  node("chat", { isChatEnabled: true }),
  node("chat-draft", { isChatEnabled: true, status: "draft" }),
];

/** The main graph's own stylesheet, applied without drawing anything. */
function mainGraph(theme: StylingTemplate, hasPicture: boolean): Core {
  return cytoscape({
    headless: true,
    styleEnabled: true,
    style: getGraphStyles(theme, DEFAULT_CATEGORIES, true, false, true),
    elements: [
      ...LEVELS.flatMap((level) =>
        NODES.map((data) => ({
          data: {
            ...data,
            id: `${data.id}-${level}`,
            weight: 5,
            ...(hasPicture ? { resolvedImage: "https://x.test/a.png" } : {}),
          },
          classes: CLASSES[level],
          selected: level === selected,
        })),
      ),
      ...LEVELS.flatMap((level) =>
        LINK_TYPES.map((type) => ({
          data: {
            id: `${type}-${level}`,
            source: `plain-${normal}`,
            target: `place-${normal}`,
            connectionType: type,
          },
          classes: CLASSES[level],
        })),
      ),
    ],
  });
}

const themes = Object.entries<StylingTemplate>(THEMES);
const probe = document.createElement("i");
/** Colours as the browser writes them, whatever notation they came in. */
const rgb = (colour: string) => {
  probe.style.color = "";
  probe.style.color = colour;
  return probe.style.color.replace(/\s/g, "");
};

describe("createLook", () => {
  it.each(themes)("gives nodes the main graph's look in %s", (_id, theme) => {
    const look = createLook(theme, DEFAULT_CATEGORIES);
    for (const hasPicture of [false, true]) {
      const cy = mainGraph(theme, hasPicture);
      for (const level of LEVELS) {
        for (const data of NODES) {
          const real = cy.$id(`${data.id}-${level}`);
          const mine = look.node(data, level, hasPicture);
          const glows = Number(real.style("underlay-opacity")) > 0;
          const number = (name: string) => Number(real.numericStyle(name));
          expect(
            {
              ...mine,
              fill: rgb(mine.fill),
              border: rgb(mine.border),
              glow: glows ? rgb(mine.glow) : null,
              labelBox: mine.labelBox && rgb(mine.labelBox),
              glowReach: glows ? mine.glowReach : null,
              glowShape: glows ? mine.glowShape : null,
            },
            `${data.id}, level ${level}, picture ${hasPicture}`,
          ).toEqual({
            fill: rgb(real.style("background-color")),
            fillOpacity: number("background-opacity"),
            border: rgb(real.style("border-color")),
            borderOpacity: number("border-opacity"),
            borderWidth: number("border-width"),
            borderStyle: real.style("border-style"),
            glow: glows ? rgb(real.style("underlay-color")) : null,
            glowOpacity: number("underlay-opacity"),
            glowReach: glows ? number("underlay-padding") : null,
            glowShape: !glows
              ? null
              : real.style("underlay-shape") === "ellipse"
                ? "circle"
                : "square",
            opacity: number("opacity"),
            labelOpacity: number("text-opacity"),
            labelSize: number("font-size"),
            bold: real.style("font-weight") === "bold",
            labelBox:
              number("text-border-width") > 0
                ? rgb(real.style("text-border-color"))
                : null,
            labelHalo: number("text-outline-width") > 0,
          });
        }
      }
      cy.destroy();
    }
  });

  it.each(themes)("gives edges the main graph's look in %s", (_id, theme) => {
    const look = createLook(theme, DEFAULT_CATEGORIES);
    const cy = mainGraph(theme, false);
    // An edge is never selected itself in the lab.
    for (const level of LEVELS.filter((level) => level !== selected)) {
      for (const type of LINK_TYPES) {
        const real = cy.$id(`${type}-${level}`);
        const { colour, opacity } = look.edge(type, level);
        expect([rgb(colour), opacity]).toEqual([
          rgb(real.style("line-color")),
          Number(real.numericStyle("opacity")),
        ]);
        expect(real.style("target-arrow-color")).toBe(real.style("line-color"));
      }
    }
    const edge = cy.edges().first();
    const pattern = edge.style("line-dash-pattern");
    const style = edge.style("line-style");
    expect(look.edgeWidth).toBe(Number(edge.numericStyle("width")));
    expect(look.arrowScale).toBe(Number(edge.numericStyle("arrow-scale")));
    expect(look.edgeHalo).toBe(Number(edge.numericStyle("underlay-opacity")));
    expect(look.dash.join(" ")).toBe(
      style === "solid"
        ? ""
        : style === "dotted"
          ? "1 1"
          : String(pattern).replace(/px/g, ""),
    );
    cy.destroy();
  });

  it.each(themes)("knows the shape of a node in %s", (_id, theme) => {
    const cy = mainGraph(theme, false);
    const real = cy.nodes().first();
    if (createLook(theme, []).shield) {
      expect(real.style("shape")).toBe("polygon");
      expect(
        String(real.style("shape-polygon-points")).split(" ").map(Number),
      ).toEqual(SHIELD);
    } else {
      expect(real.style("shape")).toBe("ellipse");
    }
    cy.destroy();
  });

  it("uses the theme's texture, and copes without one", () => {
    const [, theme] = themes[0];
    const withTexture = (texture?: string) =>
      createLook({ ...theme, tokens: { ...theme.tokens, texture } }, []);
    expect(withTexture("rust.svg").texture(2)).toBe("/themes/rust.svg");
    expect(withTexture("blood.svg").texture(2)).toBe("/themes/blood-180.svg");
    expect(withTexture(undefined).texture(0)).toBeNull();
  });
});
