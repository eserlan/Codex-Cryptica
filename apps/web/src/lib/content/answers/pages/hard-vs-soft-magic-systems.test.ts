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

  it("makes the one-current-per-tide limit clear in both versions", () => {
    expect(intro).toContain("At falling tide");
    expect(intro).toContain("Its rule is fixed in both versions");
    expect(intro).toContain(
      "three strikes at falling tide open that current for one song",
    );
    expect(intro).toContain("the bell opens only once each falling tide");
    expect(intro).toContain(
      "Further strikes before the next falling tide produce no current",
    );
    expect(intro).toContain("It moves water, not boats");
    expect(intro).toContain("a crew member waits at the bell");
    expect(intro).toContain(
      "While the water is still, boats outside the reef cannot tell which gap is safe",
    );
    expect(intro).toContain("the running current marks the route");
    expect(intro).toContain("the ringer loses their voice until sunrise");
    expect(intro).toContain("the trigger is automatic");
    expect(intro).toContain(
      "the usual navigation procedure decides which boats reach the breakwater before the current closes",
    );
    expect(hardVersion).toContain(
      "An earlier scene gives readers or players the full rule, including the once-per-tide limit",
    );
    expect(hardVersion).toContain("shows which gap the current enters");
    expect(hardVersion).toContain("line up there before the bell rings");
    expect(hardVersion).toContain(
      "the fleet clears the shoal before the current closes",
    );
    expect(softVersion).toContain(
      "a current led a lost fleet home, and she was silent until sunrise",
    );
    expect(softVersion).toContain("with a seaworthy skiff ready to scout");
    expect(softVersion).toContain(
      "Once the current opens, the skiff can see which gap it marks",
    );
    expect(softVersion).toContain(
      "the fleet waits for its signal before committing to a route",
    );
    expect(softVersion).toContain(
      "waiting has used enough of the one-song opening that the trailing boat cannot cross before it closes",
    );
    expect(softVersion).toContain(
      "After it closes, the crew strike the bell three times again; it stays silent",
    );
    expect(softVersion).toContain("they cannot count on another opening");
    expect(softVersion).toContain("anchor in the reef's lee and ride it out");
    expect(softVersion).toContain(
      "ask the scouting skiff to return through the shoal with a towline",
    );
    expect(softVersion).toContain(
      "The GM explains what the table's navigation procedure will decide and what failure might cost",
    );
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
    const nextStep = hardVsSoftMagicSystems.sections.find(
      (section) =>
        section.kind === "prose" &&
        section.heading ===
          "A hybrid can be hard in one way and soft in another",
    );
    const onwardText =
      nextStep?.kind === "prose" ? nextStep.paragraphs.join(" ") : "";
    expect(onwardText).toContain("If you are starting a system");
    expect(onwardText).toContain("/answers/how-do-you-create-a-magic-system");
    expect(onwardText).toContain("/answers/how-do-you-evaluate-a-magic-system");
    expect(onwardText).toContain(
      "/resources/magic-system-evaluation-worksheet",
    );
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
    expect(hardVsSoftMagicSystems.discovery?.relatedIntents).toContain(
      "resource-magic-system-evaluation-worksheet",
    );
  });
});
