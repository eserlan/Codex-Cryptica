import { describe, expect, it } from "vitest";
import {
  IDENTITY_DEMAND_RETENTION_DAYS,
  IDENTITY_DEMAND_THRESHOLDS,
  NPC_IDENTITY_DEMAND_VERSION,
  classifyObservationCoverage,
  parseNpcIdentityDemand,
  roleCueFromKnownCues,
  toIdentityFacetRows,
  toNpcIdentityDemand,
  type NpcIdentityDemand,
} from "../src/vocabulary/identity-demand";
import { NpcIdentityExtractor } from "../src/npc-identity";
import { collectArtworkDemandPayloads } from "../src/demand-payload";
import { readyArtworkCatalogue } from "../src/demand-telemetry";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  withArtworkVocabulary,
} from "../src/vocabulary";

function baseDemand(
  overrides: Partial<NpcIdentityDemand> = {},
): NpcIdentityDemand {
  return {
    version: NPC_IDENTITY_DEMAND_VERSION,
    nationality: { status: "unspecified", values: [] },
    culturalHeritage: { status: "unspecified", values: [] },
    complexion: { status: "unspecified", value: null },
    hairColour: { status: "unspecified", values: [] },
    hairTexture: { status: "unspecified", value: null },
    ...overrides,
  };
}

describe("demand-identity contract", () => {
  it("projects an approved #5959 handoff into canonical NpcIdentityDemand without origin or prose", () => {
    const extractor = new NpcIdentityExtractor();
    const record = extractor.extract({
      origin: "public-business",
      structuredOutput: {
        nationality: ["Korean", "Filipino"],
        culturalHeritage: ["Irish", "Arab"],
        visualAppearance: {
          complexion: "olive",
          hairColour: ["white", "black"],
          hairTexture: "coily",
        },
        fantasyAncestry: "Human",
        age: "adult",
        genderPresentation: "female",
        specificRole: "auditor",
      },
      names: ["Apolonia Dizon"],
      upbringingOrLocations: ["Manila"],
    })!;
    const handoff = extractor.toHandoff(record)!;
    const wire = toNpcIdentityDemand(handoff)!;

    expect(wire).toEqual({
      version: 1,
      nationality: { status: "explicit", values: ["filipino", "korean"] },
      culturalHeritage: { status: "explicit", values: ["arab", "irish"] },
      complexion: { status: "explicit", value: "olive" },
      hairColour: { status: "explicit", values: ["black", "white"] },
      hairTexture: { status: "explicit", value: "coily" },
    });
    expect(JSON.stringify(wire)).not.toMatch(
      /business|apolonia|manila|auditor/i,
    );
    expect(IDENTITY_DEMAND_THRESHOLDS).toEqual({
      minObservations: 5,
      minDays: 2,
    });
    expect(IDENTITY_DEMAND_RETENTION_DAYS).toBe(180);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["array", []],
    ["empty object", {}],
    ["wrong version", { ...baseDemand(), version: 2 }],
    ["extra root key", { ...baseDemand(), origin: "public-npc" }],
    [
      "prototype pollution key",
      JSON.parse(
        `{"version":1,"nationality":{"status":"unspecified","values":[]},"culturalHeritage":{"status":"unspecified","values":[]},"complexion":{"status":"unspecified","value":null},"hairColour":{"status":"unspecified","values":[]},"hairTexture":{"status":"unspecified","value":null},"__proto__":{"polluted":true}}`,
      ),
    ],
    ["missing facet", { version: 1, nationality: baseDemand().nationality }],
    [
      "unknown nationality term",
      baseDemand({
        nationality: { status: "explicit", values: ["vulcan"] },
      }),
    ],
    [
      "fantasy ancestry smuggled into culturalHeritage",
      baseDemand({
        culturalHeritage: { status: "explicit", values: ["elf"] },
      }),
    ],
    [
      "non-canonical uppercase term",
      baseDemand({
        complexion: { status: "explicit", value: "Olive" },
      }),
    ],
    [
      "duplicate multi-value entries",
      baseDemand({
        nationality: { status: "explicit", values: ["irish", "irish"] },
      }),
    ],
    [
      "over-limit multi-value entries (>3)",
      baseDemand({
        hairColour: {
          status: "explicit",
          values: ["black", "brown", "red", "white"],
        },
      }),
    ],
    [
      "empty values for explicit multi-value",
      baseDemand({
        nationality: { status: "explicit", values: [] },
      }),
    ],
    [
      "non-empty values for unspecified multi-value",
      baseDemand({
        nationality: { status: "unspecified", values: ["irish"] },
      }),
    ],
    [
      "null value for explicit single-value",
      baseDemand({
        complexion: { status: "explicit", value: null },
      }),
    ],
    [
      "non-null value for ambiguous single-value",
      baseDemand({
        hairTexture: { status: "ambiguous", value: "wavy" },
      }),
    ],
    [
      "extra key inside facet",
      {
        ...baseDemand(),
        complexion: { status: "unspecified", value: null, raw: "secret" },
      },
    ],
    [
      "invalid facet status",
      {
        ...baseDemand(),
        complexion: { status: "inferred", value: null },
      },
    ],
  ])("rejects invalid identity payload: %s", (_label, badInput) => {
    expect(parseNpcIdentityDemand(badInput)).toBeNull();
  });

  it("canonicalises explicit multi-value arrays into sorted order", () => {
    const parsed = parseNpcIdentityDemand(
      baseDemand({
        nationality: { status: "explicit", values: ["mexican", "filipino"] },
      }),
    );
    expect(parsed?.nationality.values).toEqual(["filipino", "mexican"]);
  });

  it("derives unambiguous role cues under active vocabulary and falls back cleanly", () => {
    expect(roleCueFromKnownCues(["human", "guard", "night"])).toBe("guard");
    expect(roleCueFromKnownCues(["human", "traveller"])).toBe("traveller");
    expect(roleCueFromKnownCues(["human", "traveller", "smith"])).toBe("smith");
    expect(roleCueFromKnownCues(["smith", "merchant"])).toBe("");
    expect(roleCueFromKnownCues(["human", "city"])).toBe("");

    const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
    doc.entries.push({
      word: "navigator",
      facets: ["specific-role"],
      synonyms: [],
    });
    const compiled = compileArtworkVocabulary(doc);
    withArtworkVocabulary(compiled, () => {
      expect(roleCueFromKnownCues(["human", "navigator"])).toBe("navigator");
    });
  });

  it("classifies observation coverage and expands non-unspecified facet rows", () => {
    const explicitObs = parseNpcIdentityDemand(
      baseDemand({
        nationality: { status: "explicit", values: ["irish", "filipino"] },
        hairColour: { status: "ambiguous", values: [] },
        hairTexture: { status: "contradictory", value: null },
      }),
    )!;
    expect(classifyObservationCoverage(explicitObs)).toBe("explicit");
    expect(toIdentityFacetRows(explicitObs)).toEqual([
      { facet: "nationality", resolution: "explicit", value: "filipino" },
      { facet: "nationality", resolution: "explicit", value: "irish" },
      { facet: "hairColour", resolution: "ambiguous", value: "" },
      { facet: "hairTexture", resolution: "contradictory", value: "" },
    ]);

    expect(
      classifyObservationCoverage(
        baseDemand({
          nationality: { status: "ambiguous", values: [] },
          hairTexture: { status: "contradictory", value: null },
        }),
      ),
    ).toBe("contradictory");
    expect(
      classifyObservationCoverage(
        baseDemand({
          nationality: { status: "ambiguous", values: [] },
        }),
      ),
    ).toBe("ambiguous");
    expect(classifyObservationCoverage(baseDemand())).toBe("unspecified");
    expect(toIdentityFacetRows(baseDemand())).toEqual([]);
  });

  it("attaches npcIdentity in collectArtworkDemandPayloads only for not-observed npc slots", async () => {
    const catalogue = await readyArtworkCatalogue([]);
    const npcIdentity = baseDemand({
      complexion: { status: "explicit", value: "tan" },
    });
    const payloads = collectArtworkDemandPayloads(
      {
        genre: "fantasy",
        place: {
          cues: ["tavern"],
          match: null,
          npcIdentity,
          assessment: {
            outcome: "catalogue-gap",
            gap: "catalogue-gap",
            candidateQuality: "none",
            selectionSource: "none",
            selectedAssetType: null,
            displayStatus: "not-observed",
          },
        },
        npcs: [
          {
            cues: ["guard"],
            match: null,
            npcIdentity,
            assessment: {
              outcome: "catalogue-gap",
              gap: "catalogue-gap",
              candidateQuality: "none",
              selectionSource: "none",
              selectedAssetType: null,
              displayStatus: "not-observed",
            },
          },
        ],
      },
      catalogue,
    );
    expect(payloads).toHaveLength(2);
    expect(payloads[0]?.npcIdentity).toBeUndefined();
    expect(payloads[1]?.npcIdentity).toEqual(npcIdentity);
  });
});
