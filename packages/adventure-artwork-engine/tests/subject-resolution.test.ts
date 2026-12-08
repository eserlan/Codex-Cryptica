import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  isArtworkDemandOutcome,
  resolveSubjectArtwork,
  type ArtworkSubjectCues,
} from "../src/subject-resolution";

describe("subject artwork resolution", () => {
  const projection: ArtworkSubjectCues = {
    subject: { kind: "place", id: "local-id" },
    type: "location",
    genre: "fantasy",
    primaryCues: ["forest"],
  };
  it("keeps the candidate separate from effective selection and preserves local identity", () => {
    const result = resolveSubjectArtwork(
      projection,
      seedArtwork,
      (candidate, subjectKey) => {
        expect(candidate?.type).toBe("location");
        expect(subjectKey).toBe("place:local-id");
        return { selection: { kind: "vault" }, reason: "vault-image" };
      },
    );
    expect(result.candidate).not.toBeNull();
    expect(result).toMatchObject({
      projection,
      subjectKey: "place:local-id",
      selection: { kind: "vault" },
      reason: "vault-image",
    });
    expect(
      resolveSubjectArtwork(projection, seedArtwork, () => ({
        selection: null,
        reason: "dismissed",
      })).candidate,
    ).toEqual(result.candidate);
  });
  it("does not invent a candidate on an empty catalogue", () => {
    expect(
      resolveSubjectArtwork(projection, [], (candidate) => ({
        selection: candidate,
        reason: "no-match",
      })),
    ).toMatchObject({ candidate: null, selection: null, reason: "no-match" });
  });
  it("distinguishes insufficient visual detail from a catalogue gap without losing custom images", () => {
    const unnamed = { ...projection, primaryCues: [] };
    expect(
      resolveSubjectArtwork(unnamed, seedArtwork, () => ({
        selection: null,
        reason: "no-match",
      })).reason,
    ).toBe("insufficient-cues");
    expect(
      resolveSubjectArtwork(unnamed, seedArtwork, () => ({
        selection: { kind: "vault" },
        reason: "vault-image",
      })).reason,
    ).toBe("vault-image");
  });
  it("only treats genuine selection or no-match as demand outcomes", () => {
    for (const reason of [
      "catalogue",
      "no-match",
      "vault-image",
      "snapshot",
      "saved-automatic",
      "saved-override",
    ] as const) {
      expect(isArtworkDemandOutcome(reason)).toBe(true);
    }
    for (const reason of [
      "insufficient-cues",
      "disabled",
      "dismissed",
      "missing-source",
      "invalid-source",
      "invalid-association",
      "saved-asset-unavailable",
    ] as const) {
      expect(isArtworkDemandOutcome(reason)).toBe(false);
    }
  });
});
