import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  ARTWORK_MATCHER_VERSION,
  MAX_RELEASED_DEMAND_VERSIONS,
  RELEASED_DEMAND_VERSIONS,
  acceptedDemandVersions,
  acceptedMatcherVersions,
  isAcceptedDemandVersion,
  validateDemandCatalogue,
  withReleasedDemandVersion,
} from "../src/demand-telemetry";

const pair = (matcherVersion: number, c = "a") => ({
  matcherVersion,
  catalogueVersion: c.repeat(64),
});

describe("released demand versions", () => {
  it("lists well-formed, unique pairs that are not newer than this matcher", () => {
    expect(RELEASED_DEMAND_VERSIONS.length).toBeLessThanOrEqual(
      MAX_RELEASED_DEMAND_VERSIONS,
    );
    const keys = RELEASED_DEMAND_VERSIONS.map(
      (p) => `${p.matcherVersion}:${p.catalogueVersion}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of RELEASED_DEMAND_VERSIONS) {
      expect(Number.isSafeInteger(p.matcherVersion)).toBe(true);
      expect(p.matcherVersion).toBeGreaterThan(0);
      expect(p.matcherVersion).toBeLessThanOrEqual(ARTWORK_MATCHER_VERSION);
      expect(p.catalogueVersion).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("accepts the current pair and released pairs, never a mix of the two", () => {
    const accepted = acceptedDemandVersions(pair(10, "c"), [pair(8, "b")]);
    expect(isAcceptedDemandVersion(accepted, pair(10, "c"))).toBe(true);
    expect(isAcceptedDemandVersion(accepted, pair(8, "b"))).toBe(true);
    expect(isAcceptedDemandVersion(accepted, pair(8, "c"))).toBe(false);
    expect(isAcceptedDemandVersion(accepted, pair(10, "b"))).toBe(false);
    expect(isAcceptedDemandVersion(accepted, pair(9, "b"))).toBe(false);
  });

  it("keeps the newest pairs and does not duplicate a recorded one", () => {
    let list = [pair(5), pair(6), pair(7)];
    list = withReleasedDemandVersion(list, pair(8));
    expect(list.map((p) => p.matcherVersion)).toEqual([6, 7, 8]);
    expect(withReleasedDemandVersion(list, pair(8))).toEqual(list);
  });

  it("records production's pair against the real seed catalogue", async () => {
    const ready = await validateDemandCatalogue(seedArtwork);
    expect(ready.status).toBe("ready");
    const accepted = acceptedDemandVersions({
      matcherVersion: ARTWORK_MATCHER_VERSION,
      catalogueVersion: ready.catalogueVersion,
    });
    expect(accepted.size).toBeGreaterThan(1);
  });

  it("collects accepted matcher versions for #5924 full-catalogue admission", () => {
    const matchers = acceptedMatcherVersions(ARTWORK_MATCHER_VERSION, [
      pair(8, "b"),
      pair(10, "c"),
    ]);
    expect(matchers.has(ARTWORK_MATCHER_VERSION)).toBe(true);
    expect(matchers.has(8)).toBe(true);
    expect(matchers.has(10)).toBe(true);
    expect(matchers.has(9)).toBe(false);
  });
});
