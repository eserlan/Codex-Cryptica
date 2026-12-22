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
      curatedFields: ["Human", "Guard", "Alaric"],
      visualCues: ["table-card", "secret", "scarred", "guard-12", "korvath"],
      title: "Alaric Vance",
      blockedNames: ["Vance"],
      userText: ["Secret underground contact"],
      generatedText: [
        "Guard at the gate. Later Korvath arrived from Portcrest.",
      ],
    });
    expect(cues).toEqual(["human", "guard", "scarred"]);
  });

  it("preserves curatedFields despite userText or capitalised prose and keeps known artwork cues in visualCues", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Nomad", "Rogue", "Half-Elf"],
        visualCues: ["rogue", "guard", "tavern", "korvath", "scarred"],
        title: "Toma Zoric",
        userText: ["Nomad Convoy Kid", "secret contact"],
        generatedText: [
          "Toma Zoric is a Nomad and a Rogue who met a Guard in the Tavern near Korvath.",
        ],
      }),
    ).toEqual(["nomad", "rogue", "half-elf", "guard", "tavern", "scarred"]);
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

  it("normalises monster multi-word anatomy, preserves curatedFields across markdown headings, enforces priority budgeting, and blocks compound proper names (#6002)", () => {
    const cues = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: [
        "Magical Beast / Chimera",
        "Large / Steed-sized",
        "Deserts & Arid Badlands",
      ],
      visualCues: [
        "monster-generator",
        "creature-generator",
        "ominous",
        "night",
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
        "three-heads-total",
        "lioness main head",
        "ibex shoulder head",
        "serpent headed tail",
        "feline-forebody",
        "Split Hind Hooves",
        "pale-feathered-spine",
        "Alaric-horned-chimera",
        "3-heads",
        "quiet",
        "dusk",
        "mysterious",
        "extra-preferred-aura",
      ],
      title: "Mirage Cantor",
      blockedNames: ["Alaric"],
      userText: ["oasis-secret"],
      generatedText: [
        "### At a Glance\n- **Classification**: Magical Beast / Chimera\n- **Habitat**: Deserts & Arid Badlands\n### Appearance & Anatomy\nA desert chimera.",
      ],
      limit: 16,
    });

    // Curated "chimera", "large", and "desert" survive markdown headings
    expect(cues).toContain("chimera");
    expect(cues).toContain("large");
    expect(cues).toContain("desert");
    // Safe multi-word phrases normalize to kebab-case
    expect(cues).toContain("lioness-main-head");
    expect(cues).toContain("ibex-shoulder-head");
    expect(cues).toContain("serpent-headed-tail");
    expect(cues).toContain("split-hind-hooves");
    expect(cues).toContain("pale-feathered-spine");
    // Meta labels, blocked compound tokens, and digits are scrubbed
    expect(cues).not.toContain("monster-generator");
    expect(cues).not.toContain("creature-generator");
    expect(cues).not.toContain("alaric-horned-chimera");
    expect(cues).not.toContain("3-heads");
    // Budgeted to 16 with required anatomy + setting + preferred ahead of optional mood/time
    expect(cues).toHaveLength(16);
    expect(cues.indexOf("three-heads-total")).toBeLessThan(
      cues.indexOf("tawny-fur"),
    );
    expect(cues.indexOf("pale-feathered-spine")).toBeLessThan(
      cues.indexOf("ominous"),
    );
    expect(cues).not.toContain("night");
    expect(cues).not.toContain("quiet");
    expect(cues).not.toContain("dusk");

    const withOptionalRoom = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: ["Magical Beast / Chimera"],
      visualCues: ["ominous", "pale-feathered-spine", "tawny-fur"],
    });
    expect(withOptionalRoom).toEqual([
      "chimera",
      "pale-feathered-spine",
      "tawny-fur",
      "ominous",
    ]);
  });

  it("preserves explicit conflicting monster cues rather than silently dropping one", () => {
    const cues = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: ["Magical Beast / Chimera"],
      visualCues: ["two-heads-total", "three-heads-total", "quadruped"],
    });
    expect(cues).toEqual([
      "chimera",
      "two-heads-total",
      "three-heads-total",
      "quadruped",
    ]);
  });

  it("normalizes 2-word cues with allowSpaceToKebab while scrubbing blocked names and suppresses non-curated compound sub-tokens for non-monsters", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["wire glasses", "alley wall", "neon lit", "Toma Zoric"],
        title: "Toma Zoric",
        allowSpaceToKebab: true,
      }),
    ).toEqual(["wire-glasses", "alley-wall", "neon-lit"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Corporate Agent", "Corporate Clone"],
        visualCues: [
          "corporate agent",
          "agent",
          "corporate-clone",
          "clone",
          "corporate",
        ],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["corporate-agent", "corporate-clone"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Half-Elf"],
        visualCues: ["elf", "half-elf"],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["half-elf"]);

    // Curated fields themselves stay intact even if one is a segment of another
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Half-Elf", "Elf"],
        visualCues: ["elf"],
      }),
    ).toEqual(["half-elf", "elf"]);

    // Monster cues must never suppress relational sub-tokens
    expect(
      sanitizePublicGeneratorCues({
        type: "monster",
        curatedFields: ["Wolf"],
        visualCues: ["dire-wolf", "wolf"],
      }),
    ).toEqual(["wolf", "dire-wolf"]);
  });

  it("rejects unmapped multi-word non-monster visualCues unless allowSpaceToKebab is enabled while keeping space-separated aliases", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Void Stalker"],
        visualCues: ["old road", "wire glasses", "Tavern Keeper", "scarred"],
      }),
    ).toEqual(["void-stalker", "innkeeper", "scarred"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["old road", "wire glasses", "Tavern Keeper", "scarred"],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["old-road", "wire-glasses", "innkeeper", "scarred"]);
  });
});
