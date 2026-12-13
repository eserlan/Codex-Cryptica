import { describe, expect, it } from "vitest";
import { hardVsSoftMagicSystems } from "./hard-vs-soft-magic-systems";

const comparison = hardVsSoftMagicSystems.sections.find(
  (section) => section.kind === "table",
);
const example = hardVsSoftMagicSystems.sections.find(
  (section) => section.kind === "example",
);
const checklist = hardVsSoftMagicSystems.sections.find(
  (section) => section.kind === "checklist",
);

describe("hard-vs-soft-magic-systems editorial consistency (#5675)", () => {
  it("compares predictability, mystery, conflict and narrative role without ranking styles", () => {
    expect(hardVsSoftMagicSystems.shortAnswer).toContain(
      "Neither is inherently better",
    );
    expect(comparison?.kind === "table" ? comparison.headers : []).toEqual([
      "Design question",
      "Harder magic",
      "Softer magic",
    ]);
    expect(
      comparison?.kind === "table" ? comparison.rows.map((row) => row[0]) : [],
    ).toEqual([
      "What can the audience plan around?",
      "Where does tension come from?",
      "Can it resolve the central conflict?",
      "What story role does it support?",
      "Where can it disappoint?",
    ]);

    const definition = hardVsSoftMagicSystems.sections.find(
      (section) => section.kind === "prose",
    );
    expect(
      definition?.kind === "prose" ? definition.paragraphs.join(" ") : "",
    ).toContain(
      "A creator can keep private rules for a soft system and still make it consistent.",
    );
  });

  it("shows the same harbour danger resolved through known rules and uncertain choice", () => {
    const intro =
      example?.kind === "example" ? example.paragraphs.join(" ") : "";
    const items = example?.kind === "example" ? (example.items ?? []) : [];
    const hardVersion =
      items.find((item) => item.term === "Hard version")?.text ?? "";
    const softVersion =
      items.find((item) => item.term === "Soft version")?.text ?? "";

    expect(intro).toContain("In both versions");
    expect(intro).toContain(
      "Only what the audience knows about the bell changes.",
    );
    expect(hardVersion).toContain("three strikes open a narrow current");
    expect(hardVersion).toContain(
      "the last heavy boat misses the fading current",
    );
    expect(softVersion).toContain("neither the result nor the price is known");
    expect(softVersion).toContain("The crews could try the shoal under oar");
    expect(softVersion).toContain("The player chooses to ring");
    expect(softVersion).toContain("their dreams have stopped");
  });

  it("keeps the decision checklist and relevant next steps available", () => {
    const items = checklist?.kind === "checklist" ? checklist.items : [];

    expect(items).toHaveLength(4);
    expect(
      items.some((item) =>
        item.includes("If magic can resolve the central conflict"),
      ),
    ).toBe(true);
    expect(hardVsSoftMagicSystems.relatedAnswers).toEqual(
      expect.arrayContaining([
        "how-do-you-create-a-magic-system",
        "how-does-magic-change-society-in-a-fantasy-world",
      ]),
    );
    expect(hardVsSoftMagicSystems.relatedTopics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: "/topics/magic-systems" }),
      ]),
    );
  });
});
