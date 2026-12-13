import { describe, expect, it } from "vitest";
import {
  buildMagicSystemImportDrafts,
  buildMagicSystemSavePlan,
  generateMagicSystemLocal,
} from "./public-magic-system";

describe("public-magic-system-save", () => {
  it("flags existing vault title collisions and configures source links in save plans", () => {
    const out = generateMagicSystemLocal(
      {
        genre: "Classic Fantasy",
        designApproach: "Hard (Explicit Rules & Limits)",
      },
      () => 0,
    );
    const doc = out.magicSystem!;
    const existingTitles = new Map<string, string>([
      [doc.title.trim().toLowerCase(), "sys-1"],
      [doc.institution.title.trim().toLowerCase(), "fac-1"],
    ]);

    const plan = buildMagicSystemSavePlan(doc, {
      existingTitles,
      source: { entityId: "loc-9", entityType: "location" },
    });

    expect(plan.system.collision).toBe("sys-1");
    expect(plan.institution.collision).toBe("fac-1");
    expect(plan.resource.collision).toBeUndefined();
    expect(plan.source).toMatchObject({
      entityId: "loc-9",
      ticked: true,
    });
  });

  it("builds a three-entity ImportDraft batch with secrecy boundaries preserved", () => {
    const out = generateMagicSystemLocal(
      {
        genre: "Cyberpunk / Corporate",
        designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
      },
      () => 0,
    );
    const doc = out.magicSystem!;
    const drafts = buildMagicSystemImportDrafts(doc);

    expect(drafts).toHaveLength(3);
    const [systemDraft, institutionDraft, resourceDraft] = drafts;

    expect(systemDraft.type).toBe("note");
    expect(systemDraft.kind).toBe("magic-system");
    expect(systemDraft.relationships).toEqual([
      {
        title: doc.institution.title,
        type: doc.institution.relationshipLabel,
        label: doc.institution.relationshipLabel,
      },
      {
        title: doc.resource.title,
        type: doc.resource.relationshipLabel,
        label: doc.resource.relationshipLabel,
      },
    ]);

    expect(institutionDraft.type).toBe("faction");
    expect(institutionDraft.content).not.toContain(doc.institution.secret);
    expect(institutionDraft.lore).toContain(doc.institution.secret);

    expect(["item", "note"]).toContain(resourceDraft.type);
    expect(resourceDraft.content).not.toContain(doc.resource.gmSecret);
    expect(resourceDraft.lore).toContain(doc.resource.gmSecret);
  });
});
