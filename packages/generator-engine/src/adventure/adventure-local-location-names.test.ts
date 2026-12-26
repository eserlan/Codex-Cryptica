import { describe, expect, it } from "vitest";
import { normName, sameName } from "../adventure-name";
import { BANNED_NAMES, isTitleBanned } from "../naming-policy";
import {
  ADVENTURE_LOCATION_TYPES_BY_GENRE,
  PRESSURE_TYPES,
} from "../public-adventure-constants";
import { buildLocalLocationName } from "./adventure-local-location-names";
import { stripAuthoringParentheticals } from "./adventure-local-stage-planner";
import { ADVENTURE_GENRE_TABLES } from "./genres";

function seededRng(seed = 1): () => number {
  let a = (seed + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("buildLocalLocationName", () => {
  it("generates coherent, non-banned, sameName-distinct names for every locationType across all 17 genres", () => {
    for (const genre of Object.keys(ADVENTURE_GENRE_TABLES)) {
      const seeds = ADVENTURE_LOCATION_TYPES_BY_GENRE[genre]!;
      const usedNames = new Set<string>();
      const usedPrefixes = new Set<string>();
      const rng = seededRng(42);
      const generated: string[] = [];

      for (let i = 0; i < seeds.length; i++) {
        const name = buildLocalLocationName(
          seeds[i]!,
          genre,
          i,
          usedNames,
          usedPrefixes,
          rng,
        );
        expect(name).toBeTruthy();
        expect(isTitleBanned(name, BANNED_NAMES)).toBe(false);
        expect(name).not.toMatch(/\b(?:A|At|With|In|Of)$/i);
        expect(name).not.toMatch(/^Sector\s+\d+$/i);
        for (const prev of generated) {
          expect(normName(prev)).not.toBe(normName(name));
          expect(sameName(prev, name)).toBe(false);
        }
        generated.push(name);
      }
    }
  });

  it("pairs site nouns coherently with key genre seeds", () => {
    const cases: Array<[string, string, RegExp]> = [
      [
        "a traveller's inn sitting at a crossroads no one admits to",
        "Fantasy",
        /^The .+ Inn$/,
      ],
      [
        "a bustling dwarven vault-city built inside an active volcano",
        "Fantasy",
        /Hold$/,
      ],
      [
        "a corporate arcology whose lowest floors are off the official floor plan",
        "Cyberpunk / Corporate",
        /Arcology$/,
      ],
      [
        "a data haven in a building that technically doesn't exist",
        "Cyberpunk",
        /Arcade$/,
      ],
      [
        "an observatory whose instruments have tracked the same object for centuries",
        "Cosmic Horror",
        /Observatory$/,
      ],
      [
        "a university archive with a floor omitted from the building plans",
        "Horror",
        /Archive$/,
      ],
      [
        "a ghost town saloon where outlaws and lawmen hold unwritten truces",
        "Western / Frontier",
        /^The .+ Saloon$/,
      ],
      [
        "an isolated assay office sitting atop an un-mapped silver vein",
        "Western / Frontier",
        /^The .+ Assay Office$/,
      ],
      [
        "a boarding house used by every expedition into the nearby hills",
        "Cosmic Horror",
        /^The .+ Boarding House$/,
      ],
    ];

    for (const [seed, genre, expected] of cases) {
      const name = buildLocalLocationName(
        seed,
        genre,
        0,
        new Set<string>(),
        new Set<string>(),
        seededRng(7),
      );
      expect(name).toMatch(expected);
    }
  });

  it("supports aliases and unknown genre fallback without throwing", () => {
    for (const genre of ["Sci-Fi", "Cyberpunk", "Horror", "UnknownGenre_XYZ"]) {
      const name = buildLocalLocationName(
        "an unmapped outpost in the outer rim",
        genre,
        0,
        new Set<string>(),
        new Set<string>(),
        seededRng(11),
      );
      expect(name).toBeTruthy();
      expect(isTitleBanned(name, BANNED_NAMES)).toBe(false);
    }
  });

  it("handles empty or unrecognized seeds and pool exhaustion cleanly under sameName", () => {
    const usedNames = new Set<string>();
    const usedPrefixes = new Set<string>();
    const rng = seededRng(99);
    const names: string[] = [];

    // 25 draws exceeds the 16-prefix register capacity and exercises overflow qualifiers + numeric disambiguation.
    for (let i = 0; i < 25; i++) {
      const seed = i % 2 === 0 ? "" : "mysterious place with no known noun";
      const name = buildLocalLocationName(
        seed,
        "Fantasy",
        i,
        usedNames,
        usedPrefixes,
        rng,
      );
      expect(name).toBeTruthy();
      expect(name).not.toMatch(/^Sector\s+\d+$/i);
      expect(isTitleBanned(name, BANNED_NAMES)).toBe(false);
      for (const prev of names) {
        expect(sameName(prev, name)).toBe(false);
      }
      names.push(name);
    }
    expect(names).toHaveLength(25);
  });

  it("is deterministic for identical seeds and varies across distinct seeds", () => {
    const seed =
      "a coastal town where every street map loses one block after sundown";
    const run = (rngSeed: number) =>
      buildLocalLocationName(
        seed,
        "Cosmic Horror",
        0,
        new Set<string>(),
        new Set<string>(),
        seededRng(rngSeed),
      );

    expect(run(42)).toBe(run(42));
    const distinct = new Set(Array.from({ length: 12 }, (_, i) => run(i + 1)));
    expect(distinct.size).toBeGreaterThan(1);
  });
});

describe("stripAuthoringParentheticals", () => {
  it("strips authoring definitions from every PRESSURE_TYPES entry while preserving core labels", () => {
    for (const raw of PRESSURE_TYPES) {
      const stripped = stripAuthoringParentheticals(raw);
      expect(stripped).not.toContain("(");
      expect(stripped).not.toContain(")");
      expect(stripped).toBe(raw.split("(")[0]!.trim());
    }
    expect(stripAuthoringParentheticals(PRESSURE_TYPES[0]!)).toBe(
      "Countdown / Deadline",
    );
    expect(stripAuthoringParentheticals(PRESSURE_TYPES[8]!)).toBe(
      "Opportunity Window",
    );
  });

  it("handles nested parentheses, clean labels, whitespace collapse, and all-parenthetical fallback", () => {
    expect(
      stripAuthoringParentheticals(
        "Escalating Crisis (stage 1 (minor) worsens into (major) collapse)",
      ),
    ).toBe("Escalating Crisis");
    expect(stripAuthoringParentheticals("  Rival   Race  ")).toBe("Rival Race");
    expect(
      stripAuthoringParentheticals("   (entirely inside parentheses)   "),
    ).toBe("(entirely inside parentheses)");
  });
});
