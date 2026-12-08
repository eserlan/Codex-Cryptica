import { describe, expect, it } from "vitest";
import { projectCreatureSubject, normalizeCreatureCue } from "../src";

describe("creature visual subjects", () => {
  it.each([
    ["A wolf watches", ["wolf"]],
    ["Three giant spiders approach", ["spider", "giant"]],
    ["A translucent ooze quivers", ["ooze"]],
    ["A skeleton rattles", ["skeleton"]],
    ["A dragon circles overhead", ["dragon"]],
    ["Fang, a huge wolf", ["wolf", "huge"]],
    ["An enormous troll", ["troll", "huge"]],
  ])("recognises a leading subject: %s", (text, cues) => {
    expect(projectCreatureSubject([{ text }])).toEqual({
      kind: "monster",
      cues,
    });
  });

  it.each([
    "An orc scholar",
    "Goblin merchant",
    "A wolf hunter",
    "A dragon slayer",
    "A guard mentions a wolf",
    "A guard says a wolf is not here",
    "A dragon's keeper",
    "A skeleton of a dragon",
    "A wolf-shaped statue",
  ])("does not infer creature identity from a reference or NPC: %s", (text) => {
    expect(projectCreatureSubject([{ text }])).toEqual({ kind: "npc" });
  });

  it.each([
    "No wolf is here",
    "A rumour of a dragon",
    "A spider is not present",
    "A dragon has left",
    "A skeleton is unseen",
    "A wolf might be nearby",
    "A dragon is rumoured to live here",
    "Reportedly a wolf is here",
  ])(
    "does not count absent or unobserved subjects even with a tag: %s",
    (text) => {
      expect(
        projectCreatureSubject([
          { text, cues: ["creature"], visualSubject: "monster" },
        ]),
      ).toEqual({ kind: "absent" });
    },
  );

  it("reports an unknown explicitly visible creature as a bounded generic subject, never a private name", () => {
    expect(
      projectCreatureSubject(
        [
          {
            text: "A Nameless-Veil watches",
            visualSubject: "monster",
            cues: ["Nameless-Veil", "huge", "cave"],
          },
        ],
        { type: "creature", labels: ["dragon"] },
      ),
    ).toEqual({
      kind: "monster",
      cues: ["creature", "huge", "cave"],
    });
    expect(
      projectCreatureSubject(
        [
          {
            text: "An orc scholar",
            visualSubject: "npc",
            cues: ["orc", "scholar"],
          },
        ],
        { type: "creature" },
      ),
    ).toEqual({ kind: "npc" });
    expect(normalizeCreatureCue("GIANT SPIDERS")).toEqual(["spider", "giant"]);
    expect(normalizeCreatureCue("giant secret-name")).toEqual([]);
    expect(normalizeCreatureCue("not a wolf")).toEqual([]);
  });
});
