import { describe, expect, it } from "vitest";
import {
  CAST_NAME_CROSS_SLOT_MIN,
  CAST_NAME_EDIT_MIN_LENGTH,
  CAST_NAME_PREFIX_MIN,
  CAST_NAME_VOWEL_PREFIX_MIN,
  MAX_SIMILAR_NAME_CAST,
  MAX_SIMILAR_NAME_WARNINGS,
  castNameEntries,
  findSimilarCastNamePairs,
  similarCastNameProblems,
} from "./adventure-cast-names";

describe("adventure-cast-names", () => {
  it("exports expected thresholds", () => {
    expect(CAST_NAME_PREFIX_MIN).toBe(3);
    expect(CAST_NAME_VOWEL_PREFIX_MIN).toBe(2);
    expect(CAST_NAME_EDIT_MIN_LENGTH).toBe(3);
    expect(CAST_NAME_CROSS_SLOT_MIN).toBe(3);
    expect(MAX_SIMILAR_NAME_WARNINGS).toBe(6);
    expect(MAX_SIMILAR_NAME_CAST).toBe(24);
  });

  describe("detects all six issue #6273 examples", () => {
    it.each([
      ["Nara Vey", "Veyra Sol", "cross-slot"],
      ["Veyra Sol", "Sola Neri", "cross-slot"],
      ["Sera Venn", "Maela Fenn", "edit-distance"],
      ["Tomas Zuniga", "Tomasca Vela", "given-prefix"],
      ["Wilem Sorrell", "Willa Quen", "given-prefix"],
      ["Ysabet", "Ysella Varga", "given-prefix"],
    ] as const)("%s / %s -> %s", (a, b, kind) => {
      const matches = findSimilarCastNamePairs([a, b]);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({ a, b, kind });
      const problems = similarCastNameProblems([a, b]);
      expect(problems).toHaveLength(1);
      expect(problems[0]!.startsWith("cast names ")).toBe(true);
      expect(problems[0]).not.toContain("uses banned");
      expect(problems[0]).not.toContain("reuses names");
    });
  });

  describe("detects additional confusable pairs", () => {
    it.each([
      ["Mara", "Mira", "edit-distance"],
      ["Bram", "Bran", "given-prefix"],
      ["Tomas Reed", "Tomas Bell", "same-given"],
      ["Corin", "Corina", "given-prefix"],
      ["Taro Nori", "Norin Vex", "cross-slot"],
      ["Dario Kel", "Kellan Vex", "cross-slot"],
      ["Tomas Zuniga", "Tomasca Zuniga", "given-prefix"],
      ["Tomás Zuniga", "Tomasca Vela", "given-prefix"],
      ["Lim", "Kim", "edit-distance"],
      ["Sera Sorrel", "Maela Sorren", "edit-distance"],
    ] as const)("%s / %s -> %s", (a, b, kind) => {
      const matches = findSimilarCastNamePairs([a, b]);
      expect(matches).toHaveLength(1);
      expect(matches[0]?.kind).toBe(kind);
    });

    it("detects vowel-initial VC prefix collisions", () => {
      expect(
        findSimilarCastNamePairs(["Isabet", "Isella Varga"])[0]?.kind,
      ).toBe("given-prefix");
      expect(
        findSimilarCastNamePairs(["Oren Pell", "Orla Rook"])[0]?.kind,
      ).toBe("given-prefix");
      expect(
        findSimilarCastNamePairs(["Alden Hale", "Alaric Venn"])[0]?.kind,
      ).toBe("given-prefix");
    });
  });

  describe("allows shared family surnames and ordinary distinct casts", () => {
    it.each([
      ["Maren Voss", "Dorian Voss"],
      ["Tomas Zuniga", "Beatriz Zuniga"],
      ["Oren Pell", "Hana Pell"],
      ["Sera Venn", "Aldric Venn"],
    ])("allows exact shared surname: %s / %s", (a, b) => {
      expect(findSimilarCastNamePairs([a, b])).toEqual([]);
      expect(similarCastNameProblems([a, b])).toEqual([]);
    });

    it("allows existing repo fixtures and ordinary distinct casts", () => {
      expect(
        findSimilarCastNamePairs(["Oren Pell", "Mira Tallow", "Sera Rook"]),
      ).toEqual([]);
      expect(findSimilarCastNamePairs(["Aldric Venn", "Sera Osel"])).toEqual(
        [],
      );
      expect(
        findSimilarCastNamePairs([
          "Ilye Senn",
          "Vika Sorn",
          "Pavo Chen",
          "Omi Dey",
        ]),
      ).toEqual([]);
      expect(
        findSimilarCastNamePairs([
          "Tomas Ward",
          "Toby Reed",
          "Nadia Cruz",
          "Nora Bell",
        ]),
      ).toEqual([]);
      expect(
        findSimilarCastNamePairs([
          "Maren Holm",
          "Mila Crane",
          "Kira Sato",
          "Koen Vos",
        ]),
      ).toEqual([]);
      expect(
        findSimilarCastNamePairs([
          "Dara Flint",
          "Dina Crow",
          "Rhea Frost",
          "Rohan Gill",
        ]),
      ).toEqual([]);
    });

    it("does not trigger given-prefix on unrelated shared surname prefixes", () => {
      expect(
        findSimilarCastNamePairs(["Maren Blackstone", "Dorian Blackwater"]),
      ).toEqual([]);
    });
  });

  describe("edge cases, honorifics, particles, factions, and sparing", () => {
    it("strips honorifics and internal particles before comparing", () => {
      expect(
        findSimilarCastNamePairs([
          "Captain Tomas Zuniga",
          "Magistrate Beatriz Vela",
          "Sister Nora Bell",
        ]),
      ).toEqual([]);
      expect(
        findSimilarCastNamePairs([
          "Tomas de la Cruz",
          "Willa de la Torre",
          "Bram van Dijk",
          "Mira van Pelt",
        ]),
      ).toEqual([]);
      expect(
        findSimilarCastNamePairs([
          "Captain Tomas Zuniga",
          "Brother Tomasca Vela",
        ])[0]?.kind,
      ).toBe("given-prefix");
    });

    it("ignores entries classified as factions while still checking person names with faction tokens", () => {
      expect(
        findSimilarCastNamePairs([
          { name: "Weir Mill Guild", role: "Smugglers' guild" },
          { name: "Mill Watch", type: "faction" },
          { name: "Venn's Riders", isFaction: true },
          { name: "Sera Venn", slot: "f1" },
          { name: "Sera Venn", role: "Harbor clerk" },
        ]),
      ).toEqual([]);

      const personCollision = similarCastNameProblems([
        { name: "Mara Church", role: "Village herbalist" },
        { name: "Mira Bell", role: "Church archivist" },
      ]);
      expect(personCollision).toHaveLength(1);
      expect(personCollision[0]).toContain('"Mara Church" and "Mira Bell"');

      const personRoleLeadership = similarCastNameProblems([
        { name: "Aldric Venn", role: "Council faction leader" },
        { name: "Alden Rook", role: "Mill guildmaster" },
      ]);
      expect(personRoleLeadership).toHaveLength(1);
      expect(personRoleLeadership[0]).toContain(
        '"Aldric Venn" and "Alden Rook"',
      );
    });

    it("skips exact duplicates (handled as hard errors elsewhere)", () => {
      expect(findSimilarCastNamePairs(["Sera Venn", "Sera Venn"])).toEqual([]);
      expect(findSimilarCastNamePairs(["Tomas", "Tomas"])).toEqual([]);
    });

    it("spares pairs when both names are fixed or user-supplied", () => {
      expect(
        similarCastNameProblems(["Tomas Zuniga", "Tomasca Vela"], {
          keep: ["Tomas Zuniga", "Tomasca Vela"],
        }),
      ).toEqual([]);
      expect(
        similarCastNameProblems(["Ysabet", "Ysella Varga"], {
          userText: "Ysabet is missing and Ysella Varga knows why.",
        }),
      ).toEqual([]);
    });

    it("targets only the unfixed name when one of the pair is fixed", () => {
      const [fromKeep] = similarCastNameProblems(
        ["Tomas Zuniga", "Tomasca Vela"],
        { keep: ["Tomas Zuniga"] },
      );
      expect(fromKeep).toContain('rename "Tomasca Vela" (keep "Tomas Zuniga")');

      const [fromKeepReverse] = similarCastNameProblems(
        ["Tomas Zuniga", "Tomasca Vela"],
        { keep: ["Tomasca Vela"] },
      );
      expect(fromKeepReverse).toContain(
        'rename "Tomas Zuniga" (keep "Tomasca Vela")',
      );

      const [fromUserText] = similarCastNameProblems(
        ["Ysabet", "Ysella Varga"],
        { userText: "Ysabet is missing." },
      );
      expect(fromUserText).toContain('rename "Ysella Varga" (keep "Ysabet")');
    });

    it("matches userText case-sensitively on whole words only", () => {
      const [flagged] = similarCastNameProblems(
        ["Grace Varga", "Gracen Pell"],
        { userText: "She moved with grace and poise." },
      );
      expect(flagged).toContain(
        "rename one of them so they have different first syllables and sounds",
      );
    });

    it("handles non-Latin scripts safely without ASCII vowel-prefix false positives", () => {
      expect(findSimilarCastNamePairs(["Аня Ворон", "Антон Сокол"])).toEqual(
        [],
      );
      expect(
        findSimilarCastNamePairs(["Антон Ворон", "Антонина Сокол"])[0]?.kind,
      ).toBe("given-prefix");
    });

    it("caps emitted warnings at MAX_SIMILAR_NAME_WARNINGS", () => {
      const many = [
        "Tomas A",
        "Tomas B",
        "Tomas C",
        "Tomas D",
        "Tomas E",
        "Tomas F",
      ];
      expect(similarCastNameProblems(many).length).toBe(
        MAX_SIMILAR_NAME_WARNINGS,
      );
    });

    it("bounds oversized cast inputs on the warning path", () => {
      const colliding = Array.from({ length: 400 }, (_, i) => `Tomas N${i}`);
      expect(similarCastNameProblems(colliding)).toHaveLength(
        MAX_SIMILAR_NAME_WARNINGS,
      );

      const consonants = "bcdfghjklmnpqrstvwxz";
      const distinct = Array.from({ length: 400 }, (_, i) => {
        const a = i % 20;
        const b = Math.floor(i / 20) % 20;
        const given = `${consonants[a]}o${consonants[b]}u${consonants[(a + b) % 20]}a${consonants[(a * 7 + b * 3) % 20]}`;
        const surname = `${consonants[(a + 5) % 20]}e${consonants[(b + 9) % 20]}i${consonants[(a * 3 + b * 2) % 20]}o${consonants[(a + b * 7) % 20]}`;
        return `${given} ${surname}`;
      });
      expect(similarCastNameProblems(distinct)).toEqual([]);
    });

    it("extracts bare strings, array names, and faction metadata in castNameEntries", () => {
      expect(
        castNameEntries([
          "  Tomas Zuniga  ",
          "   ",
          { name: ["Tomasca", " ", "Vela"], role: "Harbor clerk" },
          { name: "Mill Watch", type: "faction" },
          { name: "Venn's Riders", isFaction: true },
          null,
          42,
        ]),
      ).toEqual([
        { name: "Tomas Zuniga" },
        {
          name: "Tomasca Vela",
          role: "Harbor clerk",
          kind: "",
          type: "",
          slot: "",
        },
        {
          name: "Mill Watch",
          role: "",
          kind: "",
          type: "faction",
          slot: "",
        },
        {
          name: "Venn's Riders",
          role: "",
          kind: "",
          type: "",
          slot: "",
          isFaction: true,
        },
      ]);
      expect(
        similarCastNameProblems(
          castNameEntries(["Tomas Zuniga", "Tomasca Vela"]),
        ),
      ).toHaveLength(1);
    });

    it("handles empty, single, and malformed inputs without throwing", () => {
      expect(findSimilarCastNamePairs([])).toEqual([]);
      expect(findSimilarCastNamePairs([""])).toEqual([]);
      expect(findSimilarCastNamePairs(["Oren Pell"])).toEqual([]);
      expect(
        similarCastNameProblems([
          undefined as unknown as string,
          null as unknown as string,
          123 as unknown as string,
          "   ",
        ]),
      ).toEqual([]);
    });
  });
});
