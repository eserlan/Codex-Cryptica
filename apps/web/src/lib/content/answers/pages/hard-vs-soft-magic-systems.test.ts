import { describe, expect, it } from "vitest";
import { hardVsSoftMagicSystems } from "./hard-vs-soft-magic-systems";

const comparison = hardVsSoftMagicSystems.sections.find(
  (section) => section.kind === "table",
);
const example = hardVsSoftMagicSystems.sections.find(
  (section) => section.kind === "example",
);
if (example?.kind !== "example") {
  throw new Error("Expected a harbour rescue example");
}
const intro = example.paragraphs.join(" ");
const exampleItems = example.items ?? [];
const hardVersion =
  exampleItems.find((item) => item.term === "Hard version")?.text ?? "";
const softVersion =
  exampleItems.find((item) => item.term === "Soft version")?.text ?? "";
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

  it("keeps the bell trigger fixed while advance knowledge changes the crews' plans", () => {
    expect(intro).toContain("At falling tide");
    expect(intro).toContain("Its rule is fixed in both versions");
    expect(intro).toContain(
      "three strikes at falling tide open a narrow current towards the breakwater for one song",
    );
    expect(intro).toContain("It moves water, not boats");
    expect(intro).toContain("the ringer loses their voice until sunrise");
    expect(intro).toContain("the trigger is automatic");
    expect(intro).toContain(
      "the usual navigation procedure decides which boats reach the breakwater before the current closes",
    );
    expect(hardVersion).toContain(
      "An earlier scene gives readers or players the full rule",
    );
    expect(hardVersion).toContain("stage at its entrance");
    expect(hardVersion).toContain("put the slow heavy boat first");
    expect(hardVersion).toContain(
      "the fleet clears the shoal before the current closes",
    );
    expect(softVersion).toContain(
      "a current led a lost fleet home, and she was silent until sunrise",
    );
    expect(softVersion).toContain(
      "They put rowers at the oars, queue just outside the shoal and choose a seaworthy skiff to scout",
    );
    expect(softVersion).toContain(
      "the players choose to repeat the widow's three strikes",
    );
    expect(softVersion).toContain(
      "the one-song opening closes while the last heavy boat is still at the reef",
    );
    expect(softVersion).toContain(
      "a limit they could not infer from the folklore",
    );
    expect(softVersion).not.toContain("no rowing order prepared");
  });

  it("keeps the decision checklist and relevant next steps available", () => {
    const items = checklist?.kind === "checklist" ? checklist.items : [];

    expect(items).toHaveLength(4);
    expect(
      items.some((item) =>
        item.includes("If magic can resolve the central conflict"),
      ),
    ).toBe(true);
    expect(items.at(-1)).toContain("choose one upcoming scene");
    expect(items.at(-1)).toContain("one effect the audience can plan around");
    expect(items.at(-1)).toContain("one uncertainty that will shape a choice");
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
    expect(hardVsSoftMagicSystems.discovery?.clusters).toContain(
      "magic-systems",
    );
    expect(hardVsSoftMagicSystems.discovery?.relatedIntents).toContain(
      "topic-magic-systems",
    );
  });
});
