import { describe, expect, it } from "vitest";
import {
  angleKey,
  freshAngles,
  loadAdventureAngles,
  wordAngle,
} from "./adventure-angle-draw";
import { ADVENTURE_ANGLES } from "./adventure-angles";
import { ADVENTURE_GENRE_TABLES } from "./genres";
import { drawAdventureVariety } from "./adventure-variety";

const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const genres = Object.entries(ADVENTURE_ANGLES);
const draw = (genre: string, usedAngles: string[], seed: number, extra = {}) =>
  drawAdventureVariety(
    {
      genre,
      tone: "Grim",
      angles: ADVENTURE_ANGLES[genre],
      usedAngles,
      ...extra,
    },
    seeded(seed * 7919),
  );

describe("loading", () => {
  it("has ideas for every genre", async () => {
    expect(Object.keys((await loadAdventureAngles())!)).toEqual(
      Object.keys(ADVENTURE_GENRE_TABLES),
    );
  });

  it("goes without an idea when they cannot be fetched", async () => {
    const angles = await loadAdventureAngles(() =>
      Promise.reject(new Error("offline")),
    );
    expect(angles).toBeUndefined();
    const variety = drawAdventureVariety(
      { genre: "Fantasy", tone: "Grim", angles: angles?.["Fantasy"] },
      seeded(7919),
    );
    expect(variety.angle).toBeUndefined();
    expect(variety.initials.length).toBeGreaterThan(0);
  });
});

describe("slots", () => {
  const troll = "{a troll|a ghost|an ogre} is {mayor|judge}, and nobody agrees";

  it("fills every slot, and remembers the idea rather than the words", () => {
    const drawn = Array.from({ length: 40 }, (_, i) =>
      wordAngle(troll, seeded((i + 1) * 7919)),
    );
    expect(new Set(drawn.map((d) => d.text)).size).toBe(6);
    expect(new Set(drawn.map((d) => d.key))).toEqual(
      new Set(["a troll is mayor, and nobody agrees"]),
    );
    for (const d of drawn) expect(d.text).not.toMatch(/[{}|]/);
  });

  it("adds one twist, and remembers the idea as it was without it", () => {
    const drawn = Array.from({ length: 40 }, (_, i) =>
      wordAngle(`${troll}{+she is lying|he is ill}`, seeded((i + 1) * 7919)),
    );
    expect(new Set(drawn.map((d) => d.text)).size).toBe(12);
    for (const d of drawn) {
      expect(d.text).toMatch(/agrees; (?:she is lying|he is ill)$/);
      expect(d.key).toBe(angleKey(troll));
    }
  });

  it("keeps a used cyberpunk idea used now that it has twists", () => {
    const angles = ADVENTURE_ANGLES["Cyberpunk / Corporate"]!;
    const printer =
      "a community kitchen's cheap protein printer has begun producing food nobody has a recipe for";
    const left = freshAngles(angles, [printer]);
    expect(left).toHaveLength(angles.length - 1);
    expect(left.join()).not.toContain("protein printer");
    for (const angle of angles) expect(angle).toMatch(/\{\+(?:[^|{}]+\|){3}/);
  });

  it("leaves an angle without slots as it is", () => {
    const plain = "a well has run dry";
    expect(wordAngle(plain, seeded(3))).toEqual({ text: plain, key: plain });
  });

  it.each(genres)("%s ideas are well formed and distinct", (_g, angles) => {
    expect(new Set(angles.map(angleKey)).size).toBe(angles.length);
    for (const angle of angles) {
      expect(angle.replace(/\{[^{}]+\}/g, "")).not.toMatch(/[{}|]/);
      for (const [, options] of angle.matchAll(/\{([^{}]+)\}/g)) {
        const words = options!.split("|");
        expect(words.length).toBeGreaterThan(1);
        expect(new Set(words).size).toBe(words.length);
        for (const word of words) expect(word).toBe(word.trim());
        expect(words).not.toContain("");
      }
    }
  });
});

it.each(genres)("%s slots fit the a or an before them", (_g, angles) => {
  const wrong = angles.flatMap((angle) =>
    [...angle.matchAll(/\b(an?) \{([^{}]+)\}/gi)].flatMap(([, article, all]) =>
      all!.split("|").filter((word) => {
        const vowel = /^[aeiou]/i.test(word) && !/^(?:uni|one|use)/i.test(word);
        return vowel !== (article!.toLowerCase() === "an");
      }),
    ),
  );
  expect(wrong).toEqual([]);
});

describe("no repeats", () => {
  it.each(genres)("%s uses every idea before one returns", (genre, angles) => {
    const used: string[] = [];
    for (let i = 0; i < angles.length; i++)
      used.unshift(draw(genre, used, i + 1).angleKey!);
    expect(new Set(used).size).toBe(angles.length);
  });

  it("then brings back one of the longest unused", () => {
    const angles = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(freshAngles(angles, [...angles].reverse())).toEqual(["a", "b"]);
  });

  it("ignores ideas from other genres and ones no longer listed", () => {
    expect(freshAngles(["a", "b"], ["x", "b", "y"])).toEqual(["a"]);
  });

  it("gives no idea to remember when the user brings their own situation", () => {
    const variety = draw("Western / Frontier", [], 1, {
      seed: "The well ran red.",
    });
    expect(variety.angle).toBeUndefined();
    expect(variety.angleKey).toBeUndefined();
  });
});
