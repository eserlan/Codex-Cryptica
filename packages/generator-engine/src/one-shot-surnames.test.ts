import { describe, expect, it } from "vitest";
import {
  buildOneShotPrompt,
  checkPlayability,
  generateOneShotLocal,
  resolveOneShot,
} from "./public-one-shot";
import { SURNAME_RULE } from "./one-shot-rules";
import { corePrompt, structurePrompt } from "./one-shot-stage-prompts";
import { checkSurnames } from "./one-shot-surnames";
import type { OneShotAdventure } from "./one-shot-types";

function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** A local one-shot whose first two people have these names and roles. */
function cast(
  first: { name: string; role?: string; backstory?: string },
  second: { name: string; role?: string; backstory?: string },
): OneShotAdventure {
  const a = structuredClone(generateOneShotLocal({}, seeded()).oneShot!);
  a.npcs = [first, second].map((n, i) => ({ ...a.npcs[i], role: "", ...n }));
  return a;
}

describe("shared surnames (#6298)", () => {
  it("flags two unrelated people with one surname", () => {
    const a = cast({ name: "Edrin Vale" }, { name: "Tovin Vale" });
    expect(checkSurnames(a)).toEqual([
      expect.objectContaining({
        area: "npc",
        id: a.npcs[1].id,
        message: expect.stringContaining(
          "Edrin Vale and Tovin Vale share a surname",
        ),
      }),
    ]);
    expect(checkPlayability(a).map((g) => g.message)).toContainEqual(
      expect.stringContaining("share a surname"),
    );
  });

  it("sees through a title, an alias and an accent", () => {
    for (const [one, two] of [
      ["Captain Edrin Vale", "Tovin Vale"],
      ["Sella Marr, posing as Elian Voss", "Pell Marr"],
      ["Ines Valé", "Tovin Vale"],
    ]) {
      expect(checkSurnames(cast({ name: one }, { name: two }))).toHaveLength(1);
    }
  });

  it("accepts family when a role, a profile or the story says so", () => {
    const pell = { name: "Pell Marr" };
    const sella = { name: "Sella Marr" };
    expect(
      checkSurnames(cast(sella, { ...pell, role: "Sella's brother" })),
    ).toEqual([]);
    expect(
      checkSurnames(
        cast({ ...sella, backstory: "She wants her brother Pell back." }, pell),
      ),
    ).toEqual([]);
    const told = cast(sella, pell);
    told.briefing.secret = "Sella and Pell are siblings.";
    expect(checkSurnames(told)).toEqual([]);
    told.briefing.secret = "The Marr family has kept the lock for a century.";
    expect(checkSurnames(told)).toEqual([]);
  });

  it("does not take a title or somebody else's family as a relationship", () => {
    const a = cast(
      { name: "Edrin Vale", backstory: "He fears Brother Tovin Vale." },
      { name: "Tovin Vale", backstory: "He misses his sister in the city." },
    );
    expect(checkSurnames(a)).toHaveLength(1);
  });

  it("ignores titles, single names, places and different surnames", () => {
    for (const [one, two] of [
      ["Prior Maelin", "Prior Edda"],
      ["Brother Aric", "Brother Tomas"],
      ["Meret", "Meret Vale"],
      ["Anna of Greyford", "Tom of Greyford"],
      ["Edrin Vale", "Mara Quill"],
    ]) {
      expect(checkSurnames(cast({ name: one }, { name: two }))).toEqual([]);
    }
  });

  it("is a rule wherever people are named", () => {
    const r = resolveOneShot({}, seeded());
    for (const { userMessage } of [
      corePrompt(r),
      structurePrompt(r, {}),
      buildOneShotPrompt(r),
    ]) {
      expect(userMessage).toContain(SURNAME_RULE);
    }
  });
});
