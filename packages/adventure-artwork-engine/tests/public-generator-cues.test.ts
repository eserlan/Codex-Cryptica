import { describe, expect, it } from "vitest";
import {
  capitalisedNameTokens,
  extractRoleCandidateEntries,
  sanitizePublicGeneratorCues,
} from "../src/public-generator-cues";

describe("sanitizePublicGeneratorCues (#5977)", () => {
  it("normalizes curated structured options into open kebab-case cues", () => {
    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Human", "Farmer", "Custom Note!"],
      }),
    ).toEqual(["human", "farmer"]);

    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Tiefling", "Smuggler"],
        visualCues: ["scarred", "tavern"],
      }),
    ).toEqual(["tiefling", "smuggler", "scarred", "tavern"]);

    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Large", "Undead", "Void Stalker"],
      }),
    ).toEqual(["large", "undead", "void-stalker"]);
  });

  it("scrubs userText, title tokens, blocked names, capitalised prose names, digits, and meta labels", () => {
    const cues = sanitizePublicGeneratorCues({
      curatedFields: ["Human", "Guard", "Secret", "Alaric"],
      visualCues: ["table-card", "scarred", "guard-12", "korvath"],
      title: "Alaric Vance",
      blockedNames: ["Vance"],
      userText: ["Secret underground contact"],
      generatedText: [
        "Guard at the gate. Later Korvath arrived from Portcrest.",
      ],
    });
    expect(cues).toEqual(["human", "guard", "scarred"]);
  });

  it("rejects negative / invalid inputs safely and caps at 16 cues", () => {
    expect(
      sanitizePublicGeneratorCues({
        curatedFields: [null, undefined, 42, "", "   ", "bad_token!"],
      }),
    ).toEqual([]);

    const many = Array.from(
      { length: 24 },
      (_, i) => `role-${String.fromCharCode(97 + i)}`,
    );
    expect(sanitizePublicGeneratorCues({ curatedFields: many }).length).toBe(
      16,
    );
  });

  it("extracts bounded role candidates while protecting sentence-interior proper names", () => {
    expect(capitalisedNameTokens("Brave Knight met Alaric at dawn.")).toEqual([
      "knight",
      "alaric",
    ]);
    expect(
      extractRoleCandidateEntries({
        roles: ["Forensic Accountant", "Alaric"],
        generatedText: ["Met Alaric in town."],
        userText: ["secret"],
      }),
    ).toEqual([{ word: "forensic-accountant", source: "role" }]);
  });
});
