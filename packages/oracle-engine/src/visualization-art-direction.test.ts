import { describe, expect, it } from "vitest";
import {
  extractArtDirectionFromText,
  resolveArtDirection,
  type VisualEntityLike,
} from "./visualization-art-direction";

const subject: VisualEntityLike = { id: "knight", title: "Knight" };

describe("visualization art direction", () => {
  it.each(["Art Direction", "Default Art Style", "Visual Direction"])(
    "reads a %s block without including the next section",
    (heading) => {
      expect(
        extractArtDirectionFromText(
          `Notes\n\n### ${heading}\n  ink and silver  \n\n## History\nOther text`,
        ),
      ).toBe("ink and silver");
    },
  );

  it("stops at a divider and ignores prose without a heading", () => {
    expect(
      extractArtDirectionFromText("## Art Direction\nink\n---\nNotes"),
    ).toBe("ink");
    expect(extractArtDirectionFromText("Art Direction: ink")).toBeUndefined();
    expect(extractArtDirectionFromText()).toBeUndefined();
  });

  it("prefers the explicit look, then content, then lore", () => {
    const entity = {
      ...subject,
      artDirection: "explicit",
      content: "## Art Direction\ncontent",
      lore: "## Visual Direction\nlore",
    };
    expect(resolveArtDirection(entity, undefined)).toEqual({
      text: "explicit",
      inherited: false,
    });
    expect(
      resolveArtDirection({ ...entity, artDirection: "" }, undefined).text,
    ).toBe("content");
    expect(
      resolveArtDirection(
        { ...entity, artDirection: "", content: "" },
        undefined,
      ).text,
    ).toBe("lore");
  });

  it("prefers the nearest parent look over a connected faction", () => {
    const entities = {
      order: { id: "order", title: "Order", parent: "world" },
      world: { id: "world", title: "World", artDirection: "ancestor look" },
      faction: {
        id: "faction",
        title: "Faction",
        type: "faction",
        artDirection: "linked look",
      },
    };
    expect(
      resolveArtDirection(
        { ...subject, parent: "order", connections: [{ target: "faction" }] },
        entities,
      ),
    ).toEqual({ text: "ancestor look", inherited: true });
  });

  it("limits inheritance to four ancestors", () => {
    const entities: Record<string, VisualEntityLike> = {};
    for (let depth = 1; depth <= 5; depth++) {
      entities[String(depth)] = {
        id: String(depth),
        title: `Ancestor ${depth}`,
        parent: String(depth + 1),
      };
    }
    entities["5"].artDirection = "too far";
    expect(resolveArtDirection({ ...subject, parent: "1" }, entities)).toEqual({
      inherited: false,
    });
    entities["4"].artDirection = "in range";
    expect(
      resolveArtDirection({ ...subject, parent: "1" }, entities).text,
    ).toBe("in range");
  });

  it("handles missing parents and cycles before considering connections", () => {
    const entity = {
      ...subject,
      parent: "knight",
      connections: [{ target: "knight" }, { target: "culture" }],
    };
    expect(
      resolveArtDirection(entity, {
        knight: entity,
        culture: {
          id: "culture",
          title: "Culture",
          type: "CULTURE",
          artDirection: "woven bronze",
        },
      }),
    ).toEqual({ text: "woven bronze", inherited: true });
    expect(resolveArtDirection({ ...subject, parent: "missing" }, {})).toEqual({
      inherited: false,
    });
  });

  it.each(["faction", "organization", "organisation", "culture", "world"])(
    "inherits a connected %s look",
    (type) => {
      expect(
        resolveArtDirection(
          { ...subject, connections: [{ target: "linked" }] },
          {
            linked: { id: "linked", title: "Linked", type, artDirection: type },
          },
        ),
      ).toEqual({ text: type, inherited: true });
    },
  );

  it("ignores missing, unstyled and arbitrary linked entities", () => {
    expect(
      resolveArtDirection(
        {
          ...subject,
          connections: [
            { target: "missing" },
            { target: "unstyled" },
            { target: "character" },
          ],
        },
        {
          unstyled: { id: "unstyled", title: "Unstyled", type: "world" },
          character: {
            id: "character",
            title: "Character",
            type: "character",
            artDirection: "not shared",
          },
        },
      ),
    ).toEqual({ inherited: false });
    expect(resolveArtDirection(subject, undefined)).toEqual({
      inherited: false,
    });
  });
});
