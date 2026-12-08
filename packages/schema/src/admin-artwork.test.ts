import { describe, expect, it } from "vitest";
import {
  ARTWORK_ID_PATTERN,
  ArtworkGenerateRequestSchema,
  CurationReviewsSchema,
  artworkOrientationForId,
} from "./admin-artwork";

describe("admin artwork contract", () => {
  it("accepts review maps keyed by proposal key", () => {
    expect(
      CurationReviewsSchema.parse({
        "npc:fantasy:official:human+official": "approved",
      }),
    ).toEqual({ "npc:fantasy:official:human+official": "approved" });
    expect(
      CurationReviewsSchema.safeParse({ "Bad Key": "approved" }).success,
    ).toBe(false);
    expect(CurationReviewsSchema.safeParse({ key: "maybe" }).success).toBe(
      false,
    );
  });

  it("checks catalogue ids and their orientation", () => {
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle-02")).toBe(true);
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle")).toBe(false);
    expect(ARTWORK_ID_PATTERN.test("portrait-fantasy-castle-02")).toBe(false);
    expect(artworkOrientationForId("npc-fantasy-smith-01")).toBe("portrait");
    expect(artworkOrientationForId("monster-fantasy-wolf-01")).toBe("portrait");
    expect(artworkOrientationForId("atmo-fantasy-fog-01")).toBe("landscape");
  });

  it("bounds generation requests", () => {
    const valid = {
      prompt: " p ",
      orientation: "portrait",
      quality: "high",
      proposalKey: "k",
    };
    expect(ArtworkGenerateRequestSchema.parse(valid).prompt).toBe("p");
    for (const bad of [
      { ...valid, prompt: "x".repeat(4001) },
      { ...valid, orientation: "square" },
      { ...valid, quality: "low" },
      { ...valid, extra: true },
    ]) {
      expect(ArtworkGenerateRequestSchema.safeParse(bad).success).toBe(false);
    }
  });
});
