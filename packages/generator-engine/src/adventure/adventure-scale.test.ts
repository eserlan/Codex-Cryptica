import { describe, expect, it } from "vitest";
import {
  ADVENTURE_SCALE_PROFILES,
  buildActFraming,
  buildPremiseAmbitionDirectives,
  clampSentenceBoundary,
  isAssetCentricPremise,
  resolveAdventureScaleProfile,
  withoutRepeatedActInLine,
  withoutRepeatedActLabel,
} from "./adventure-scale";

describe("resolveAdventureScaleProfile", () => {
  it("resolves distinct profiles for One-Shot, Short Arc, and Campaign Arc", () => {
    const oneShot = resolveAdventureScaleProfile("One-Shot (Single Session)");
    const shortArc = resolveAdventureScaleProfile("Short Arc (2-3 Sessions)");
    const campaign = resolveAdventureScaleProfile(
      "Campaign Arc (4-6 Sessions)",
    );

    expect(oneShot.id).toBe("one-shot");
    expect(shortArc.id).toBe("short-arc");
    expect(campaign.id).toBe("campaign-arc");

    expect(oneShot.keyLocations.target).toBe(3);
    expect(shortArc.keyLocations.target).toBe(4);
    expect(campaign.keyLocations.target).toBe(5);

    expect(oneShot.npcs.target).toBe(3);
    expect(shortArc.npcs.target).toBe(4);
    expect(campaign.npcs.target).toBe(6);

    expect(oneShot.threats.target).toBe(2);
    expect(shortArc.threats.target).toBe(3);
    expect(campaign.threats.target).toBe(4);

    expect(oneShot.discoveries.target).toBe(3);
    expect(shortArc.discoveries.target).toBe(4);
    expect(campaign.discoveries.target).toBe(5);

    expect(oneShot.escalationBeats.target).toBe(3);
    expect(shortArc.escalationBeats.target).toBe(3);
    expect(campaign.escalationBeats.target).toBe(4);

    // One beat per act and a single climax at every scale (#6080).
    for (const profile of [oneShot, shortArc, campaign]) {
      expect(profile.escalationBeats).toEqual({
        target: profile.acts.length,
        min: profile.acts.length,
        max: profile.acts.length,
      });
      expect(profile.climaxSetPieces).toEqual({ target: 1, min: 1, max: 1 });
    }

    expect(oneShot.minDistinctAgendas).toBe(2);
    expect(shortArc.minDistinctAgendas).toBe(3);
    expect(campaign.minDistinctAgendas).toBe(3);
  });

  it("defaults to Short Arc when scale is omitted or unknown, now the picker offers no one-shot", () => {
    expect(resolveAdventureScaleProfile()).toEqual(
      ADVENTURE_SCALE_PROFILES["short-arc"],
    );
    expect(resolveAdventureScaleProfile("Unknown Scale")).toEqual(
      ADVENTURE_SCALE_PROFILES["short-arc"],
    );
  });

  it("still resolves older one-shot labels to the one-shot profile", () => {
    for (const label of [
      "One-Shot (Single Session)",
      "One-Shot (1 Session)",
      "one shot",
      "a single session",
    ]) {
      expect(resolveAdventureScaleProfile(label).id).toBe("one-shot");
    }
  });

  it("treats unrelated custom scales containing single as Short Arc", () => {
    expect(resolveAdventureScaleProfile("Single-location arc").id).toBe(
      "short-arc",
    );
  });
});

describe("isAssetCentricPremise", () => {
  it("returns true for asset-centric archetypes", () => {
    expect(isAssetCentricPremise("Heist & Theft")).toBe(true);
    expect(isAssetCentricPremise("Rescue & Recovery")).toBe(true);
    expect(isAssetCentricPremise("Escort & Delivery")).toBe(true);
  });

  it("returns false for non-asset archetypes without custody keywords", () => {
    expect(isAssetCentricPremise("Investigation & Mystery")).toBe(false);
    expect(isAssetCentricPremise("Rebellion & Uprising")).toBe(false);
    expect(
      isAssetCentricPremise(
        "Diplomatic Mission",
        "Broker a truce between two warring houses before the eclipse.",
      ),
    ).toBe(false);
  });

  it("returns true when a non-asset archetype seed includes custody keywords", () => {
    expect(
      isAssetCentricPremise(
        "Investigation & Mystery",
        "A stolen corporate neural key surfaces at Dock Nine",
      ),
    ).toBe(true);
    expect(
      isAssetCentricPremise(
        "Survival & Escape",
        "Smuggle the hostage envoy past the orbital blockade",
      ),
    ).toBe(true);
  });
});

describe("buildPremiseAmbitionDirectives & buildActFraming", () => {
  it("includes anti-mundane-paperwork guardrail unless seed asks for paperwork", () => {
    const campaign = resolveAdventureScaleProfile(
      "Campaign Arc (4-6 Sessions)",
    );
    const directives = buildPremiseAmbitionDirectives(campaign, {
      genre: "Classic Fantasy",
      archetype: "Rebellion & Uprising",
    });
    expect(directives).toContain("World-Tilting Epic Arc");
    expect(directives.toLowerCase()).toContain("ledger");
    expect(directives.toLowerCase()).toContain("mundane");

    const seededDirectives = buildPremiseAmbitionDirectives(campaign, {
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      seed: "Audit the guild's duplicate toll manifests before the magistrate arrives.",
    });
    expect(seededDirectives).not.toContain("Do NOT default to mundane");
  });

  it("frames acts differently between short-arc and campaign-arc", () => {
    expect(
      buildActFraming(resolveAdventureScaleProfile("Short Arc")),
    ).toContain("Act I");
    expect(
      buildActFraming(resolveAdventureScaleProfile("Campaign Arc")),
    ).toContain("Act IV");
  });
});

describe("clampSentenceBoundary", () => {
  it("bounds text to maxChars on a sentence boundary", () => {
    const text =
      "First urgent sentence ends here. Second sentence builds tension quickly. " +
      "A".repeat(500) +
      ".";
    const clamped = clampSentenceBoundary(text, 550);
    expect(clamped.length).toBeLessThanOrEqual(550);
    expect(clamped).toContain("Second sentence builds tension quickly.");
  });

  it("does not end on a title or an initial", () => {
    const first = "Orlov is using the emergency to trap residents inside.";
    for (const name of ["Dr. Sera Anik", "Capt. Vane", "J. Vale", "St. Orm"]) {
      const text = `${first} You are in the hospital when ${name} begs you for help before the gates seal.`;
      expect(clampSentenceBoundary(text, 105)).toBe(first);
    }
  });

  it("keeps a sentence that really ends within the limit", () => {
    const cases = [
      ["Was it Dr. Anik who ran? She did", "Was it Dr. Anik who ran?"],
      ["He said “run.” Then the lights failed", "He said “run.”"],
      [
        "The gate opens at 5.5 bells. Then it shuts",
        "The gate opens at 5.5 bells.",
      ],
    ] as const;
    for (const [text, kept] of cases) {
      expect(clampSentenceBoundary(text, kept.length + 3)).toBe(kept);
    }
  });

  it("marks the cut when no sentence ends in range", () => {
    const clamped = clampSentenceBoundary(`Dr. ${"word ".repeat(40)}`, 60);
    expect(clamped.endsWith("…")).toBe(true);
    expect(clamped.length).toBeLessThanOrEqual(60);
  });
});

describe("withoutRepeatedActLabel (#6350)", () => {
  it.each([
    // phase, trigger, expected phase, expected trigger
    [
      "Act I: Act I: The Wet Petition",
      "Rain.",
      "Act I: The Wet Petition",
      "Rain.",
    ],
    ["Act II - Act 2: The Ford", "Rain.", "Act II - The Ford", "Rain."],
    ["Act I", "Act I: The Wet Petition", "Act I", "The Wet Petition"],
    [
      "Act I: The Wet Petition",
      "Act I: The Wet Petition. At the mill, it rains.",
      "Act I: The Wet Petition",
      "At the mill, it rains.",
    ],
    [
      "Act I: The Wet Petition",
      "Act I: The Wet Petition is read aloud.",
      "Act I: The Wet Petition",
      "The Wet Petition is read aloud.",
    ],
    ["Act I: The Ford", "Act I: The Ford.", "Act I: The Ford", ""],
    ["Act I: The Ford", "Act I: The Ford", "Act I: The Ford", ""],
    ["Act I: The Ford", "Act I:", "Act I: The Ford", ""],
    ["Act I: The Ford", "The Ford.", "Act I: The Ford", ""],
    ["Act I: The Ford", "The Ford: it rains.", "Act I: The Ford", "it rains."],
  ])("prints %s / %s once", (phase, trigger, named, scene) =>
    expect(withoutRepeatedActLabel({ phase, trigger })).toEqual({
      phase: named,
      trigger: scene,
    }),
  );

  it.each([
    ["Act I: The Wet Petition", "Act I ends when the bell rings."],
    ["Act I", "Act II: The Ford"],
    ["Act I: The Ford", "The Ford floods."],
    ["Act I: The Ford", "The Fording begins."],
    ["Act I: Act II: The Ford", "Rain."],
    ["Flashpoint", "Act I: The Ford"],
  ])("leaves %s / %s alone", (phase, trigger) =>
    expect(withoutRepeatedActLabel({ phase, trigger })).toEqual({
      phase,
      trigger,
    }),
  );
});

describe("withoutRepeatedActInLine (#6350)", () => {
  it.each([
    ["Act I: Act I: The Ford", "Act I: The Ford"],
    ["**Act I**: Act I: The Ford", "**Act I**: The Ford"],
    ["**Act I:** Act I: The Ford", "**Act I**: The Ford"],
    ["**Act I: The Ford**: Act I: The Ford.", "**Act I: The Ford**"],
  ])("prints %s once", (line, expected) =>
    expect(withoutRepeatedActInLine(line)).toBe(expected),
  );

  it.each([
    "**Act I:** The Ford floods.",
    "**Act I**: Act II: The Ford",
    "The Ford floods.",
    "**Act I**",
  ])("leaves %s alone", (line) =>
    expect(withoutRepeatedActInLine(line)).toBe(line),
  );
});
