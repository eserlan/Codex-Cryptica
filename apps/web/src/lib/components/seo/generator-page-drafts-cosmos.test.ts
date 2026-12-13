// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cosmicDrafts } from "./generator-page-drafts-cosmos";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("star-system and constellation drafts", () => {
  it("retains structured celestial data for both diagram types", () => {
    expectDraftCatalogue(cosmicDrafts, ["star-system", "constellation"]);
    const system = cosmicDrafts["star-system"];
    expect(system.starType).toBe("K");
    expect(system.bodies.map((body) => body.name)).toEqual([
      "Pell",
      "Cinder Belt",
      "Harrow",
      "White Lock",
    ]);
    expect(system.bodies[3]).toMatchObject({
      parentName: "Harrow",
      type: "Frozen Moon",
    });
    expect(cosmicDrafts.constellation.pattern).toBeDefined();
    expect(cosmicDrafts.constellation.interpretations).toHaveLength(1);
  });

  it("does not turn the moon's parent orbit into a stellar distance", () => {
    expect(cosmicDrafts["star-system"].bodies[3]).not.toHaveProperty(
      "distanceAU",
    );
    expect(cosmicDrafts.constellation.content).not.toContain("## Omens");
    expect(cosmicDrafts.constellation.lore).toContain("## Omens");
  });
});
