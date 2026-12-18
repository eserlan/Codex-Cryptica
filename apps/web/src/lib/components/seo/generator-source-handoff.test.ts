import { describe, expect, it } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import {
  getGeneratorHandoffLayout,
  getInhabitedPlaceHandoffLayout,
  getSourceHandoffEntityType,
  usesPrivateSummaryHandoff,
  usesSourceHandoff,
} from "./generator-source-handoff";

const data: GeneratorOutput = {
  type: "note",
  title: "Source",
  content: "Unheaded prose",
  lore: "GM notes",
  status: "active",
  labels: [],
};
const reading = { content: "Reading prose", lore: "Reading reference" };

describe("source handoff policies", () => {
  it.each([
    "npc",
    "rpg-npc-generator",
    "dnd-npc",
    "dnd-npc-generator",
    "bbeg-generator",
  ])("recognises character source route %s", (route) => {
    expect(getSourceHandoffEntityType(route)).toBe("character");
    expect(usesSourceHandoff(route)).toBe(true);
    expect(getGeneratorHandoffLayout(data, reading, route)).toEqual({
      content: data.content,
      lore: data.lore,
    });
  });

  it("recognises faction aliases and rejects unknown routes", () => {
    for (const route of ["faction", "faction-generator"]) {
      expect(getSourceHandoffEntityType(route)).toBe("faction");
      expect(usesSourceHandoff(route)).toBe(true);
    }
    expect(getSourceHandoffEntityType()).toBeUndefined();
    expect(usesSourceHandoff("invented")).toBe(false);
    expect(getGeneratorHandoffLayout(data, reading, "invented")).toBe(reading);
    expect(getInhabitedPlaceHandoffLayout(data, reading)).toBe(reading);
  });

  it.each(["heist", "magic-system"])(
    "preserves source fields for %s",
    (route) => {
      // Exercise the runtime fallback for legacy output without a lore field.
      const legacyOutput = {
        ...data,
        lore: undefined,
      } as unknown as GeneratorOutput;
      expect(getGeneratorHandoffLayout(legacyOutput, reading, route)).toEqual({
        content: data.content,
        lore: "",
      });
    },
  );

  it("preserves distinct headingless faction policies", () => {
    expect(getGeneratorHandoffLayout(data, reading, "vampire-clan")).toEqual({
      content: data.content,
      lore: data.lore,
    });
    expect(
      getGeneratorHandoffLayout(data, reading, "dark-fantasy-faction"),
    ).toEqual({ content: "", lore: "Unheaded prose\n\nGM notes" });
    expect(getGeneratorHandoffLayout(data, reading, "faction")).toEqual({
      content: "",
      lore: "GM notes",
    });
  });

  it("keeps unknown and nested faction headings private", () => {
    const source = {
      ...data,
      content:
        "## What They Control\nThe docks.\n\n## What They Want\nPower.\n#### Secret\nA pact.\n\n## Surprise\nDanger.",
    };
    const layout = getGeneratorHandoffLayout(source, reading, "faction");
    expect(layout.content).toBe("## What They Control\nThe docks.");
    expect(layout.lore).toContain("#### Secret\nA pact.");
    expect(layout.lore).toContain("## Surprise\nDanger.");
  });

  it("keeps nested setext faction headings private", () => {
    const source = {
      ...data,
      content: "## What They Control\nThe docks.\nSecret\n---\nA pact.",
    };
    expect(getGeneratorHandoffLayout(source, reading, "faction")).toEqual({
      content: "",
      lore: `${source.content}\n\nGM notes`,
    });
  });

  it.each(["social-hub", "tavern", "kingdom"])(
    "partitions only explicitly public source sections for %s",
    (route) => {
      const publicHeading = route === "kingdom" ? "The Realm" : "The Place";
      const source = {
        ...data,
        summary: "Private summary",
        content: `## ${publicHeading}\nVisible.\n\n## Trouble\nSecret.`,
      };
      const layout =
        route === "social-hub"
          ? getGeneratorHandoffLayout(source, reading, route)
          : getInhabitedPlaceHandoffLayout(source, reading, route);
      expect(layout.content).toBe(`## ${publicHeading}\nVisible.`);
      expect(layout.lore).toContain("## Trouble\nSecret.");
      expect(layout.lore.startsWith("Private summary")).toBe(
        route === "social-hub",
      );
      const headingless =
        route === "social-hub"
          ? getGeneratorHandoffLayout(data, reading, route)
          : getInhabitedPlaceHandoffLayout(data, reading, route);
      expect(headingless).toEqual({
        content: "",
        lore: "Unheaded prose\n\nGM notes",
      });
    },
  );

  it("preserves settlement source and private summary routes", () => {
    expect(getInhabitedPlaceHandoffLayout(data, reading, "settlement")).toEqual(
      { content: data.content, lore: data.lore },
    );
    expect(
      getGeneratorHandoffLayout(
        { ...data, summary: "Summary" },
        reading,
        "urban-fantasy-faction",
      ),
    ).toEqual({ content: "", lore: "Summary\n\nUnheaded prose\n\nGM notes" });
    for (const route of [
      "urban-fantasy-faction",
      "social-hub",
      "plot-twist-generator",
    ])
      expect(usesPrivateSummaryHandoff(route)).toBe(true);
    expect(usesPrivateSummaryHandoff()).toBe(false);
  });

  it("keeps lore-only output private before applying route policies", () => {
    expect(
      getGeneratorHandoffLayout(
        { ...data, content: " ", summary: " " },
        reading,
        "social-hub",
      ),
    ).toEqual({ content: "", lore: "GM notes" });
  });

  it("routes NPC body secrets without rewriting source lore", () => {
    const secret = "- **Knowledge & Secrets**: Hidden heir.";
    const source = {
      ...data,
      content: `## Profile\n- **Name**: Vale\n${secret}`,
      lore: "Original GM notes",
    };
    const layout = getGeneratorHandoffLayout(source, reading, "npc");
    expect(layout.content).not.toContain("Hidden heir");
    expect(layout.lore).toBe(
      `Original GM notes\n\n### GM-Only Secrets\n${secret}`,
    );
    expect(
      getGeneratorHandoffLayout({ ...source, lore: secret }, reading, "npc")
        .lore,
    ).toBe(secret);
  });
});
