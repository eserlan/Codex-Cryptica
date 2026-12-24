import { describe, expect, it } from "bun:test";
import { buildAdventurePrompt } from "../public-adventure";
import {
  NAME_BAN_PROMPT,
  OVERUSED_SURNAMES,
  bannedNamesIn,
} from "../naming-policy";
import { ADVENTURE_ANGLES } from "./adventure-angles";
import { ADVENTURE_GENRE_TABLES } from "./genres";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { castMessage, situationMessage } from "./adventure-staged-prompts";
import { angleKey } from "./adventure-angle-draw";
import {
  NAME_INITIAL_COUNT,
  adventureVarietyBlock,
  drawAdventureVariety,
} from "./adventure-variety";
import { clocksFor, toneEffect } from "./adventure-variety-tables";
import { runFillStage } from "./adventure-structure-fill";

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const SCALE = "Short Arc (2-3 Sessions)";
const build = (extra: object = {}, seed = 7) => {
  const options = {
    genre: "Western",
    scale: SCALE,
    angles: ADVENTURE_ANGLES,
    ...extra,
  };
  const prompt = buildAdventurePrompt(options, seeded(seed));
  const profile = resolveAdventureScaleProfile(SCALE);
  return { prompt, first: situationMessage(prompt, "", options, profile) };
};

const draw = (extra: { tone?: string; seed?: string }, seed: number) =>
  drawAdventureVariety(
    {
      genre: "Western",
      tone: "Grim",
      angles: ADVENTURE_ANGLES["Western / Frontier"],
      ...extra,
    },
    seeded(seed),
  );

describe("tone", () => {
  it("changes the plot for every tone a genre offers", () => {
    const placed = Object.values(ADVENTURE_GENRE_TABLES)
      .flatMap((t) => t.tones)
      .map((tone) => [tone, toneEffect(tone)] as const);
    expect(placed.filter(([, e]) => !e).map(([tone]) => tone)).toEqual([]);
    expect(new Set(placed.map(([, e]) => e)).size).toBeGreaterThanOrEqual(8);
  });

  it("tells different tones apart, and leaves an unknown one alone", () => {
    const effects = ["Tense", "Grim", "Whimsical", "Heroic"].map(toneEffect);
    expect(new Set(effects).size).toBe(4);
    expect(draw({ tone: "Beige" }, 1).tone).toBeUndefined();
    expect(adventureVarietyBlock(draw({ tone: "Beige" }, 1))).not.toContain(
      "What the tone does",
    );
  });

  it("reaches both routes without assuming opposition is always a person", () => {
    const { prompt, first } = build({ tone: "Whimsical" });
    const { stakes, opposition } = toneEffect("Whimsical")!;
    expect(first).toContain(stakes);
    expect(prompt.userMessage).toContain(stakes);
    expect(first).toContain(
      `If a person or faction opposes the party, they are ${opposition}.`,
    );
    expect(first).not.toContain(`The opposition is ${opposition}.`);
  });
});

describe("clock kinds", () => {
  it("vary, and suit the genre", () => {
    const kinds = Array.from(
      { length: 60 },
      (_, i) => draw({}, (i + 1) * 7919).clock,
    );
    expect(new Set(kinds).size).toBeGreaterThanOrEqual(8);
    const western = clocksFor(ADVENTURE_GENRE_TABLES["Western / Frontier"]!);
    const cyber = clocksFor(ADVENTURE_GENRE_TABLES["Cyberpunk / Corporate"]!);
    expect(western.join()).not.toContain("bandwidth");
    expect(cyber.join()).toContain("bandwidth");
  });

  it("give way to a deadline the user states", () => {
    const seed = "The dam will break within three days.";
    expect(draw({ seed }, 1).clock).toBeUndefined();
    expect(build({ seed }).first).not.toContain(
      "If the pressure needs a clock",
    );
    expect(draw({ seed: "A well ran red." }, 1).clock).toBeDefined();
    expect(
      draw({ seed: "A well ran red. No deadline." }, 1).clock,
    ).toBeUndefined();
  });
});

describe("story angles", () => {
  it.each(Object.entries(ADVENTURE_GENRE_TABLES))(
    "%s has at least ten different ones, with no overused props",
    (genre, { hint }) => {
      const angles = ADVENTURE_ANGLES[genre]!;
      expect(new Set(angles).size).toBe(angles.length);
      expect(angles.length).toBeGreaterThanOrEqual(10);
      for (const text of [...angles, hint])
        expect(text).not.toMatch(/\b(?:bells?|tides?|ledgers?)\b/i);
    },
  );

  it("differ between draws, and are the same for the same draw", () => {
    const angle = (seed: number) => draw({}, seed * 7919).angle;
    const drawn = Array.from({ length: 60 }, (_, i) => angle(i + 1));
    expect(new Set(drawn).size).toBeGreaterThanOrEqual(8);
    expect(angle(3)).toBe(angle(3));
  });

  it("reach both the first stage and the one-pass prompt", () => {
    const { prompt, first } = build();
    const { angle } = prompt.variety!;
    expect(ADVENTURE_ANGLES["Western / Frontier"]!.map(angleKey)).toContain(
      prompt.variety!.angleKey!,
    );
    expect(first).toContain(angle!);
    expect(prompt.userMessage).toContain(angle!);
    // Later stages build on the premise, so they must not be offered it again.
    expect(prompt.briefing).not.toContain(angle!);
  });

  it("give way to the user's own situation", () => {
    const { prompt, first } = build({ seed: "The well at Dry Fork ran red." });
    expect(prompt.variety!.angle).toBeUndefined();
    expect(first).not.toContain("Story angle");
    expect(prompt.userMessage).not.toContain("Story angle");
    // A blank seed is no situation.
    expect(build({ seed: "  " }).prompt.variety!.angle).toBeDefined();
  });

  it("come second to special instructions and campaign context", () => {
    const { first } = build({
      instruction: "Set it on a riverboat.",
      campaignContext: "The Territory of Sallow.",
    });
    expect(first).toContain("Set it on a riverboat.");
    expect(first).toContain("The Territory of Sallow.");
    expect(first).toContain(
      "special instructions and campaign context come first",
    );
  });
});

describe("names", () => {
  it("are steered towards a few different initials each time without banning repeats", () => {
    const initials = draw({ seed: "A well ran red." }, 5).initials;
    expect(new Set(initials).size).toBe(NAME_INITIAL_COUNT);
    const block = adventureVarietyBlock({ initials });
    expect(block).toContain(initials.join(", "));
    expect(block).not.toContain("No two people or places share an initial");
  });

  it("pass the selected initials to Stage 2 cast prompts without repeating the story angle", () => {
    const { prompt } = build();
    const profile = resolveAdventureScaleProfile(SCALE);
    const stage2 = castMessage(
      prompt,
      "",
      { title: "Dry Fork" },
      { locations: 4, npcs: 4 },
      profile,
    );
    expect(stage2).toContain(prompt.variety!.initials.join(", "));
    expect(stage2).not.toContain("Story angle");
    expect(stage2).not.toContain(prompt.variety!.angle!);
    expect(stage2).not.toContain("neither names nor rules out");
  });

  it("avoid the overused surnames in the prompt, without rejecting them", () => {
    for (const name of OVERUSED_SURNAMES) {
      expect(NAME_BAN_PROMPT).toContain(name);
      // A user's own character may well be called this.
      expect(bannedNamesIn([`Orla ${name}`])).toEqual([]);
    }
  });
});

describe("clock examples", () => {
  it("never suggest a bell or a tide", async () => {
    const { prompt, first } = build();
    let structure = "";
    await runFillStage({
      briefing: "",
      contextPrefix: "",
      situation: {},
      profile: resolveAdventureScaleProfile(SCALE),
      rng: seeded(3),
      minPlaces: 0,
      complete: async (_system: string, message: string) => {
        structure ||= message;
        return "{}";
      },
    } as never).catch(() => {});
    expect(structure).toContain("STRUCTURE STAGE");
    for (const text of [
      prompt.systemInstruction,
      first.replace(/One could be:.*/, ""),
      structure,
    ])
      expect(text).not.toMatch(/\b(?:bells?|tides?|bell-?keeper)\b/i);
  });
});

describe("threat cause (#6260)", () => {
  it("draws direct and hidden deterministically after initials without changing earlier draws", () => {
    const drawn = Array.from(
      { length: 40 },
      (_, i) => draw({}, (i + 1) * 7919).threatCause,
    );
    expect(new Set(drawn)).toEqual(new Set(["direct", "hidden"]));
    expect(draw({}, 7).threatCause).toBe(draw({}, 7).threatCause);

    const sample = draw({ seed: "A well ran red." }, 5);
    const sameNoCause = draw({ seed: "A well ran red." }, 5);
    expect(sample.angle).toBe(sameNoCause.angle);
    expect(sample.clock).toBe(sameNoCause.clock);
    expect(sample.initials).toEqual(sameNoCause.initials);
  });

  it("emits user-seed-first threatCause guidance only when threatCause is present", () => {
    const directBlock = adventureVarietyBlock({
      initials: ["A", "B", "C", "D", "E"],
      threatCause: "direct",
    });
    expect(directBlock).toContain(
      "If the user's situation neither names nor rules out a person behind the threat, let the threat itself be the real problem",
    );
    expect(directBlock).toContain(
      "Leave 'villain' and 'villainMotive' empty unless the situation puts a person in charge.",
    );

    const hiddenBlock = adventureVarietyBlock({
      initials: ["A", "B", "C", "D", "E"],
      threatCause: "hidden",
    });
    expect(hiddenBlock).toContain(
      "If the user's situation neither names nor rules out a person behind the threat, a hidden person or faction may be driving or exploiting it — or it may still stand on its own.",
    );

    const stage2Block = adventureVarietyBlock({
      initials: ["A", "B", "C", "D", "E"],
    });
    expect(stage2Block).not.toContain("neither names nor rules out");
  });
});
