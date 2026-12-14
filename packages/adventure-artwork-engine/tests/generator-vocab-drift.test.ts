import { describe, expect, test } from "bun:test";
import {
  auditGeneratorVocab,
  formatGeneratorVocabDriftReport,
} from "../src/generator-vocab-drift";
import { BUNDLED_ARTWORK_VOCABULARY } from "../src/vocabulary/bundled";
import { compileArtworkVocabulary } from "../src/vocabulary/compile";

describe("auditGeneratorVocab", () => {
  test("classifies covered, promotable, and alias-needed entries with suggested facets", () => {
    const report = auditGeneratorVocab({
      roles: {
        Fantasy: ["Merchant", "Street Fixer", "Comp/Con Handler"],
      },
      ancestries: {
        Fantasy: ["Elf", "Aasimar", "Human (United Earth)"],
      },
      extraRoles: {
        "npcConfig.roles": ["Merchant", "Netrunner"],
      },
    });

    expect(report.totalUnique).toBe(7);
    expect(report.covered.map((item) => item.normalized)).toEqual([
      "elf",
      "merchant",
    ]);
    expect(report.promotable).toEqual([
      {
        raw: "Aasimar",
        normalized: "aasimar",
        kind: "ancestry",
        suggestedFacet: "ancestry",
        status: "promotable",
        locations: ["ancestries[Fantasy]"],
        acknowledged: false,
      },
      {
        raw: "Netrunner",
        normalized: "netrunner",
        kind: "role",
        suggestedFacet: "specific-role",
        status: "promotable",
        locations: ["npcConfig.roles"],
        acknowledged: false,
      },
      {
        raw: "Street Fixer",
        normalized: "street-fixer",
        kind: "role",
        suggestedFacet: "specific-role",
        status: "promotable",
        locations: ["roles[Fantasy]"],
        acknowledged: false,
      },
    ]);
    expect(report.aliasNeeded).toEqual([
      {
        raw: "Human (United Earth)",
        normalized: "human-(united-earth)",
        kind: "ancestry",
        suggestedFacet: "ancestry",
        status: "alias-needed",
        locations: ["ancestries[Fantasy]"],
        acknowledged: false,
      },
      {
        raw: "Comp/Con Handler",
        normalized: "comp/con-handler",
        kind: "role",
        suggestedFacet: "specific-role",
        status: "alias-needed",
        locations: ["roles[Fantasy]"],
        acknowledged: false,
      },
    ]);
    expect(report.unacknowledgedMissing).toHaveLength(5);
    expect(report.staleAcknowledged).toEqual([]);
  });

  test("tracks baseline acknowledgements and flags stale acknowledged keys", () => {
    const report = auditGeneratorVocab(
      {
        roles: { Fantasy: ["Merchant", "Netrunner"] },
        ancestries: { Fantasy: ["Elf"] },
      },
      {
        acknowledged: ["role:netrunner", "role:merchant", "ancestry:ghost"],
      },
    );

    expect(report.missing.map((item) => item.normalized)).toEqual([
      "netrunner",
    ]);
    expect(report.unacknowledgedMissing).toEqual([]);
    expect(report.staleAcknowledged).toEqual([
      "ancestry:ghost",
      "role:merchant",
    ]);
  });

  test("evaluates against a supplied custom vocabulary without leaking global state", () => {
    const customDoc = {
      ...BUNDLED_ARTWORK_VOCABULARY,
      entries: [
        ...BUNDLED_ARTWORK_VOCABULARY.entries,
        {
          word: "netrunner",
          facets: ["specific-role"] as const,
          synonyms: [],
        },
      ],
    };
    const customVocab = compileArtworkVocabulary(customDoc);

    const customReport = auditGeneratorVocab(
      {
        roles: { Cyberpunk: ["Netrunner"] },
        ancestries: {},
      },
      { vocabulary: customVocab },
    );
    expect(customReport.missing).toEqual([]);

    const defaultReport = auditGeneratorVocab({
      roles: { Cyberpunk: ["Netrunner"] },
      ancestries: {},
    });
    expect(defaultReport.missing.map((item) => item.normalized)).toEqual([
      "netrunner",
    ]);
  });

  test("formats human-readable report including promotable, alias-needed, and stale entries", () => {
    const report = auditGeneratorVocab(
      {
        roles: { Cyberpunk: ["Netrunner", "Comp/Con Handler"] },
        ancestries: { Fantasy: ["Elf"] },
      },
      { acknowledged: ["ancestry:elf"] },
    );
    const formatted = formatGeneratorVocabDriftReport(report);
    expect(formatted).toContain("1/3 unique role/ancestry entries covered");
    expect(formatted).toContain("Promotable");
    expect(formatted).toContain("netrunner (facet: specific-role");
    expect(formatted).toContain("Alias-needed");
    expect(formatted).toContain('"Comp/Con Handler"');
    expect(formatted).toContain("Stale acknowledged baseline keys");
    expect(formatted).toContain("ancestry:elf");
  });
});
