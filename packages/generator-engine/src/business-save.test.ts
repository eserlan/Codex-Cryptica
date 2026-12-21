import { describe, expect, it } from "vitest";
import {
  buildBusinessSavePlan,
  buildBusinessImportDrafts,
} from "./business-save";
import { renderBusinessContent } from "./business-state";
import { businessGeneratorOutput } from "./business-output";
import { generateBusinessLocal } from "./business-local";
import { seeded } from "./business-test-helpers";
import type { BusinessDocument, BusinessRelationship } from "./business-state";

function doc(
  over: Partial<BusinessDocument> = {},
  seed = 31,
): BusinessDocument {
  const base = generateBusinessLocal(
    {
      genre: "Classic Fantasy",
      businessType: "Blacksmith",
      scale: "established",
    },
    seeded(seed),
  );
  return { ...base, ...over };
}

function rel(
  name: string,
  partyKind: BusinessRelationship["partyKind"] = "organisation",
): BusinessRelationship {
  return {
    id: `rel-${name}`,
    name,
    kind: "competitor",
    label: "competes with",
    reason: "Rival.",
    partyKind,
  };
}

describe("buildBusinessSavePlan", () => {
  it("makes one Faction for the business, carrying its text", () => {
    const d = doc();
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });
    expect(plan.business.type).toBe("faction");
    expect(plan.business.title).toBe(d.identity.name);
    expect(plan.business.content).toContain("## Identity");
    expect(plan.business.labels).toContain("business");
  });

  it("ticks every person and links the owner with owned by and staff with employs", () => {
    const d = doc({
      staff: [
        {
          id: "staff-1",
          name: "Tal Doran",
          role: "apprentice",
          goal: "g",
          trait: "t",
        },
      ],
    });
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });
    const owner = plan.people.find((p) => p.personId === "lead");
    const staff = plan.people.find((p) => p.personId === "staff-1");
    expect(owner).toMatchObject({ link: "owned by", ticked: true });
    expect(staff).toMatchObject({ link: "employs", ticked: true });
  });

  it("strips images from generated person and outside-party drafts", () => {
    const d = doc({
      leadership: {
        ...doc().leadership,
        trait: "Keeps watch ![tracking](https://example.invalid/pixel.png)",
      },
      relationships: [
        {
          ...rel("Unknown Guild", "organisation"),
          reason: 'Watches trade <img src="https://example.invalid/pixel.png">',
        },
      ],
    });
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });

    expect(plan.people[0]?.draft.content).toContain("Keeps watch tracking");
    expect(plan.people[0]?.draft.content).not.toContain("https://");
    expect(plan.parties[0]?.choice).toMatchObject({
      kind: "create",
      draft: { content: "Watches trade " },
    });
  });

  it("links a manager with employs and never owned by when the players own it", () => {
    const d = doc({
      options: { ...doc().options, playersOwn: true },
      leadership: { ...doc().leadership, role: "manager" },
    });
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });
    expect(plan.people.find((p) => p.personId === "lead")?.link).toBe(
      "employs",
    );
    expect(plan.people.some((p) => p.link === "owned by")).toBe(false);
  });

  it("matches an outside party whose name is already in the vault, ticked", () => {
    const d = doc({ relationships: [rel("The Crown Dispatch Company")] });
    const plan = buildBusinessSavePlan(d, {
      existingTitles: new Map([["the crown dispatch company", "ent-crown"]]),
    });
    expect(plan.parties[0].choice).toEqual({
      kind: "match",
      entityId: "ent-crown",
      ticked: true,
    });
  });

  it("offers an unmatched organisation as a new Faction, unticked", () => {
    const d = doc({ relationships: [rel("Unknown Guild", "organisation")] });
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });
    expect(plan.parties[0].choice).toMatchObject({
      kind: "create",
      entityType: "faction",
      ticked: false,
    });
  });

  it("offers an unmatched individual as a new Character, unticked", () => {
    const d = doc({ relationships: [rel("Lady Vex", "individual")] });
    const plan = buildBusinessSavePlan(d, { existingTitles: new Map() });
    expect(plan.parties[0].choice).toMatchObject({
      kind: "create",
      entityType: "character",
      ticked: false,
    });
  });

  it("flags a name that already exists in the vault as a collision", () => {
    const d = doc();
    const plan = buildBusinessSavePlan(d, {
      existingTitles: new Map([[d.identity.name.toLowerCase(), "ent-same"]]),
    });
    expect(plan.business.collision).toBe("ent-same");
  });

  it("offers source link labels by entity type and defaults to the first", () => {
    const d = doc();
    expect(
      buildBusinessSavePlan(d, {
        existingTitles: new Map(),
        source: { entityId: "e1", entityType: "location" },
      }).source,
    ).toMatchObject({
      entityId: "e1",
      labelOptions: ["located in"],
      label: "located in",
      ticked: true,
    });
    expect(
      buildBusinessSavePlan(d, {
        existingTitles: new Map(),
        source: { entityId: "e2", entityType: "character" },
      }).source?.label,
    ).toBe("owned by");
    const faction = buildBusinessSavePlan(d, {
      existingTitles: new Map(),
      source: { entityId: "e3", entityType: "faction" },
    }).source;
    expect(faction?.labelOptions).toEqual(["protected by", "contracted by"]);
  });

  it("leaves out no source when the business was not launched from an entity", () => {
    expect(
      buildBusinessSavePlan(doc(), { existingTitles: new Map() }).source,
    ).toBeUndefined();
  });
});

describe("buildBusinessImportDrafts (public handoff)", () => {
  it("returns the business and the ticked people, with relationships, and no outside parties", () => {
    const d = doc({ relationships: [rel("Unknown Guild")] });
    const drafts = buildBusinessImportDrafts(d) as Array<{
      type: string;
      title: string;
      relationships?: unknown[];
    }>;
    expect(drafts.map((x) => x.type)).toEqual(
      expect.arrayContaining(["faction", "character"]),
    );
    const business = drafts.find((x) => x.type === "faction");
    expect(business?.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: d.leadership.name, type: "owned by" }),
      ]),
    );
    expect(drafts.some((x) => x.title === "Unknown Guild")).toBe(false);
  });

  it("keeps the explicit secret in GM lore without changing the business preview or exposing image URLs", () => {
    const d = doc({
      secret:
        "The licence is forged. ![tracking](https://example.invalid/pixel.png)",
    });
    const drafts = buildBusinessImportDrafts(d) as Array<{
      type: string;
      content: string;
      lore?: string;
    }>;
    const business = drafts.find((draft) => draft.type === "faction")!;
    expect(business.content).toContain("Suppliers and Dependencies");
    expect(business.content).not.toContain("The licence is forged.");
    expect(business.content).not.toContain("## Secret");
    expect(business.lore).toBe("## Secret\nThe licence is forged. tracking");
  });

  it("leaves out people who are not ticked", () => {
    const d = doc();
    const drafts = buildBusinessImportDrafts(d, []) as Array<{ type: string }>;
    expect(drafts.filter((x) => x.type === "character")).toHaveLength(0);
  });

  it("strips images from public handoff Character drafts", () => {
    const d = doc({
      leadership: {
        ...doc().leadership,
        trait: "Keeps watch ![tracking](https://example.invalid/pixel.png)",
      },
    });
    const drafts = buildBusinessImportDrafts(d) as Array<{
      type: string;
      content: string;
    }>;

    const character = drafts.find((draft) => draft.type === "character");
    expect(character?.content).toContain("Keeps watch tracking");
    expect(character?.content).not.toContain("https://");
  });
});

describe("buildBusinessImportDrafts with refined text (#5772)", () => {
  type Draft = {
    type: string;
    title: string;
    content: string;
    lore?: string;
    labels: string[];
    relationships?: unknown[];
  };
  const businessOf = (drafts: unknown[]) =>
    (drafts as Draft[]).find((x) => x.type === "faction")!;

  it("saves the refined title, content, lore and labels, with the secret in lore", () => {
    const d = doc();
    const drafts = buildBusinessImportDrafts(d, undefined, {
      title: "The Ember & Anvil",
      content:
        "## Identity\nA refined forge.\n\n## Secret\nThe owner fences relics.\n\n## Hooks\n- Find the relic.",
      lore: "Refinement note for the GM.",
      labels: ["business", "smithy"],
    });
    const business = businessOf(drafts);
    expect(business.title).toBe("The Ember & Anvil");
    expect(business.content).toContain("A refined forge.");
    expect(business.content).toContain("Find the relic.");
    expect(business.content).not.toContain("fences relics");
    expect(business.content).not.toContain("## Secret");
    expect(business.lore).toContain("The owner fences relics.");
    expect(business.lore).toContain("Refinement note for the GM.");
    expect(business.labels).toEqual([
      "business",
      "business-generator",
      "smithy",
    ]);
    // The people stay as generated and linked.
    expect(drafts.filter((x) => (x as Draft).type === "character").length).toBe(
      1 + d.staff.length,
    );
    expect(business.relationships).toHaveLength(1 + d.staff.length);
  });

  it("keeps the generated secret GM-only when the refinement drops it", () => {
    const d = doc({ secret: "The licence is forged." });
    const business = businessOf(
      buildBusinessImportDrafts(d, undefined, {
        title: d.identity.name,
        content: "## Identity\nShorter refined text.",
      }),
    );
    expect(business.content).toBe("## Identity\nShorter refined text.");
    expect(business.lore).toBe("## Secret\nThe licence is forged.");
  });

  it("saves lore-only and label-only refinements", () => {
    const d = doc();
    const original = {
      title: d.identity.name,
      content: renderBusinessContent(d),
      lore: "",
      labels: businessGeneratorOutput(d).labels,
    };

    const loreOnly = businessOf(
      buildBusinessImportDrafts(d, undefined, {
        ...original,
        lore: "Accepted GM note.",
      }),
    );
    expect(loreOnly.lore).toContain("Accepted GM note.");

    const labelsOnly = businessOf(
      buildBusinessImportDrafts(d, undefined, {
        ...original,
        labels: [...original.labels, "smithy"],
      }),
    );
    expect(labelsOnly.labels).toContain("smithy");
  });

  it("preserves the generated secret when a refined Secret section has no body", () => {
    const d = doc({ secret: "The licence is forged." });
    const business = businessOf(
      buildBusinessImportDrafts(d, undefined, {
        title: d.identity.name,
        content: "## Identity\nUpdated text.\n\n## Secret",
      }),
    );
    expect(business.lore).toBe("## Secret\nThe licence is forged.");
  });

  it("saves the generated document when the shown text is unrefined", () => {
    const d = doc();
    // Exactly what the page shows before any refinement, genre label included.
    const { title, content, lore, labels } = businessGeneratorOutput(d);
    const shown = { title, content: content ?? "", lore, labels };
    expect(buildBusinessImportDrafts(d, undefined, shown)).toEqual(
      buildBusinessImportDrafts(d),
    );
  });
});
