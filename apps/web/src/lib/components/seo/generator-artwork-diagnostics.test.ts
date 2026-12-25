import { describe, expect, it } from "vitest";
import {
  createRunSkipDiagnostic,
  extractRawCueSnapshot,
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
});
