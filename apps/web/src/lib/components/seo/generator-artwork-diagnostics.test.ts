import { describe, expect, it } from "vitest";
import {
  createRunSkipDiagnostic,
  extractRawCueSnapshot,
  formatDiagnosticForCopy,
  formatPostSummary,
  formatSchemaIssues,
  type ArtworkSubjectDiagnostic,
} from "./generator-artwork-diagnostics";

function makeSubject(
  overrides: Partial<ArtworkSubjectDiagnostic> = {},
): ArtworkSubjectDiagnostic {
  return {
    type: "npc",
    survivingCues: ["guard"],
    survivingDemographicCues: [],
    survivingFeatureCues: [],
    survivingSettingCues: [],
    survivingMoodCues: [],
    survivingTimeCues: [],
    postStatus: "skipped",
    postReason: "exact match",
    ...overrides,
  };
}

describe("generator-artwork-diagnostics", () => {
  it("extracts raw visualCues, visualCueGroups, and coverLocation while ignoring malformed values", () => {
    expect(extractRawCueSnapshot(null)).toEqual({});
    expect(extractRawCueSnapshot("invalid")).toEqual({});
    expect(extractRawCueSnapshot([])).toEqual({});

    expect(
      extractRawCueSnapshot({
        visualCues: ["nomad", 123, "alley"],
        visualCueGroups: {
          primary: ["nomad", null],
          demographics: ["female"],
          unknown: ["ignored"],
        },
        coverLocation: "   ",
      }),
    ).toEqual({
      visualCues: ["nomad", "alley"],
      visualCueGroups: {
        primary: ["nomad"],
        demographics: ["female"],
      },
    });

    expect(
      extractRawCueSnapshot({
        visualCues: ["harbour"],
        coverLocation: "Weir Mill",
      }),
    ).toEqual({
      visualCues: ["harbour"],
      coverLocation: "Weir Mill",
    });
  });

  it("formats Zod schema issues cleanly including root fallback", () => {
    expect(formatSchemaIssues([])).toBe("unknown validation issue");
    expect(
      formatSchemaIssues([
        { path: ["requestedCues", 0], message: "Cue must be kebab-case" },
        { path: [], message: "Invalid payload" },
      ]),
    ).toBe("requestedCues.0: Cue must be kebab-case; payload: Invalid payload");
  });

  it("summarizes single and multi-subject POST outcomes accurately", () => {
    expect(formatPostSummary([])).toEqual({
      postStatus: "skipped",
      postReason: "no surviving primary cues",
    });

    expect(
      formatPostSummary([
        makeSubject({
          postStatus: "sent",
          postReason: "POST sent (HTTP 200, attempt 1)",
          httpStatus: 200,
          attempts: 1,
        }),
      ]),
    ).toEqual({
      postStatus: "sent",
      postReason: "POST sent (HTTP 200, attempt 1)",
      httpStatus: 200,
      attempts: 1,
    });

    expect(
      formatPostSummary([
        makeSubject({ postStatus: "skipped", postReason: "exact match" }),
        makeSubject({
          type: "location",
          postStatus: "failed",
          postReason: "POST failed (HTTP 503, attempt 3)",
          httpStatus: 503,
          attempts: 3,
        }),
      ]),
    ).toEqual({
      postStatus: "failed",
      postReason: "exact match; POST failed (HTTP 503, attempt 3)",
      httpStatus: 503,
      attempts: 3,
    });

    expect(
      formatPostSummary([
        makeSubject({ postStatus: "skipped", postReason: "reason-1" }),
        makeSubject({ postStatus: "skipped", postReason: "reason-2" }),
        makeSubject({ postStatus: "skipped", postReason: "reason-3" }),
      ]),
    ).toEqual({
      postStatus: "skipped",
      postReason: "reason-1; reason-2 (+1 more)",
    });
  });

  it("creates run-skip diagnostics with defaults", () => {
    expect(
      createRunSkipDiagnostic({
        slug: "quest",
        theme: "Classic Fantasy",
        reason: "no adapter for slug",
      }),
    ).toEqual({
      slug: "quest",
      theme: "Classic Fantasy",
      genre: null,
      raw: {},
      subjects: [],
      postStatus: "skipped",
      postReason: "no adapter for slug",
    });
  });

  it("formats full, skipped, and multi-subject diagnostics for clipboard copy", () => {
    const full = formatDiagnosticForCopy({
      slug: "npc",
      theme: "Cyberpunk / Corporate",
      genre: "cyberpunk",
      raw: {
        visualCues: ["nomad", "female", "culvert"],
        visualCueGroups: {
          primary: ["nomad"],
          demographics: ["female"],
          setting: ["culvert"],
        },
        coverLocation: "Weir Mill",
      },
      subjects: [
        makeSubject({
          survivingCues: ["nomad"],
          survivingDemographicCues: ["female"],
          survivingFeatureCues: ["oil-stained"],
          survivingSettingCues: ["culvert"],
          survivingMoodCues: ["tense"],
          survivingTimeCues: ["night"],
          outcome: "partial",
          matchedAssetId: "npc-cyberpunk-nomad-01",
          requestedCues: ["nomad"],
          demographicCues: ["female"],
          featureCues: ["oil-stained"],
          settingCues: ["culvert"],
          moodCues: ["tense"],
          timeCues: ["night"],
          identityHints: { nationality: ["filipino"], complexion: "warm-tan" },
          postStatus: "sent",
          postReason: "POST sent (HTTP 200, attempt 1)",
          httpStatus: 200,
          attempts: 1,
        }),
      ],
      postStatus: "sent",
      postReason: "POST sent (HTTP 200, attempt 1)",
      httpStatus: 200,
      attempts: 1,
    });

    expect(full).toContain("- slug: npc");
    expect(full).toContain("- theme: Cyberpunk / Corporate");
    expect(full).toContain("- genre: cyberpunk");
    expect(full).toContain("- visualCues: nomad, female, culvert");
    expect(full).toContain("  - primary: nomad");
    expect(full).toContain("  - demographics: female");
    expect(full).toContain("  - setting: culvert");
    expect(full).toContain("- coverLocation: Weir Mill");
    expect(full).toContain("  - cues: nomad");
    expect(full).toContain("  - featureCues: oil-stained");
    expect(full).toContain(
      "- Subject #1 (npc): outcome=partial | matchedAssetId=npc-cyberpunk-nomad-01",
    );
    expect(full).toContain("  - requestedCues: nomad");
    expect(full).toContain("  - moodCues: tense");
    expect(full).toContain("  - timeCues: night");
    expect(full).toContain(
      "  - identityHints: nationality: filipino, complexion: warm-tan",
    );
    expect(full).toContain("- status: sent");
    expect(full).toContain("- HTTP: 200");
    expect(full).toContain("- attempts: 1");
    expect(full).toContain("- reason: POST sent (HTTP 200, attempt 1)");

    const skipped = formatDiagnosticForCopy(
      createRunSkipDiagnostic({
        slug: "faction-roster",
        theme: "Classic Fantasy",
        reason: "automatic skipped",
      }),
    );
    expect(skipped).toContain("- genre: none");
    expect(skipped).toContain("- visualCueGroups: None");
    expect(skipped).toContain("- No projected subjects.");
    expect(skipped).toContain("- Matcher did not run (automatic skipped).");
    expect(skipped).toContain("- status: skipped");
    expect(skipped).toContain("- reason: automatic skipped");

    const multi = formatDiagnosticForCopy({
      slug: "adventure",
      theme: "Classic Fantasy",
      genre: "fantasy",
      raw: {},
      subjects: [
        makeSubject({
          type: "npc",
          outcome: "exact",
          matchedAssetId: "npc-1",
          postStatus: "skipped",
          postReason: "exact match",
        }),
        makeSubject({
          type: "location",
          outcome: "missing",
          matchedAssetId: null,
          postStatus: "failed",
          postReason: "POST failed (HTTP 503, attempt 3)",
        }),
      ],
      postStatus: "failed",
      postReason: "exact match; POST failed (HTTP 503, attempt 3)",
      httpStatus: 503,
      attempts: 3,
    });
    expect(multi).toContain(
      "- Subject #2 (location): outcome=missing | matchedAssetId=null",
    );
    expect(multi).toContain("- #1 (npc): skipped — exact match");
    expect(multi).toContain(
      "- #2 (location): failed — POST failed (HTTP 503, attempt 3)",
    );
  });
});
