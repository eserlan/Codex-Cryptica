import { describe, expect, it } from "vitest";
import baselineFile from "./quality-baseline.json";
import {
  METRICS,
  MIN_TARGET,
  QUALITY_SURFACES,
  compareMeasures,
  mergeBaseline,
  qualityKey,
  qualityKeys,
  renderQualityTable,
  type Baseline,
  type Measures,
} from "./quality";

const measures = (over: Partial<Measures> = {}): Measures => ({
  smallTargets: 5,
  smallText: 3,
  capsControls: 2,
  contrast: 1,
  otherViolations: 0,
  cutText: 1,
  coveredControls: 0,
  coveredNodes: 0,
  sideScroll: 0,
  ...over,
});

const key = qualityKey("table", 360, "fantasy");

describe("quality measures (#5522)", () => {
  it("covers entity views and Settings at both widths in all three themes", () => {
    const keys = qualityKeys();
    for (const id of ["entity-panel", "entity-full", "settings"]) {
      expect(keys.filter((k) => k.startsWith(`${id}@`))).toHaveLength(6);
    }
    expect(keys).toHaveLength(QUALITY_SURFACES.length * 6);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("requires a proof that each surface opened", () => {
    for (const surface of QUALITY_SURFACES) {
      expect(surface.proof.length).toBeGreaterThan(0);
      // Something every page has proves nothing.
      expect(["main", "body"]).not.toContain(surface.proof);
    }
  });

  it("sets the agreed minimum target sizes", () => {
    expect(MIN_TARGET).toEqual({ 360: 44, 1440: 24 });
  });

  it("passes when a measure is equal", () => {
    const result = compareMeasures(
      { [key]: measures() },
      { [key]: measures() },
    );
    expect(result).toEqual({ worse: [], better: [] });
  });

  it("reports a measure that got worse", () => {
    const result = compareMeasures(
      { [key]: measures() },
      { [key]: measures({ contrast: 4 }) },
    );
    expect(result.worse).toEqual([`${key} contrast: 1 -> 4`]);
  });

  it("reports an improvement without failing it", () => {
    const result = compareMeasures(
      { [key]: measures() },
      { [key]: measures({ smallText: 0 }) },
    );
    expect(result.worse).toEqual([]);
    expect(result.better).toEqual([`${key} smallText: 3 -> 0`]);
  });

  it("fails a surface that has no baseline", () => {
    const result = compareMeasures({}, { [key]: measures() });
    expect(result.worse).toEqual([`${key}: not in the baseline`]);
  });

  it("merges an update into the baseline, keys sorted", () => {
    const other = qualityKey("graph", 1440, "scifi");
    const merged = mergeBaseline(
      { commit: "old", measures: { [key]: measures() } },
      { [other]: measures({ contrast: 0 }) },
      "new",
    );
    expect(merged.commit).toBe("new");
    expect(Object.keys(merged.measures)).toEqual([other, key].sort());
  });

  it("renders one row per key with every metric", () => {
    const table = renderQualityTable({ [key]: measures() });
    for (const metric of METRICS) expect(table).toContain(metric);
    expect(table).toContain(`| ${key} | 5 | 3 |`);
  });

  it("has a committed baseline for every surface, width and theme", () => {
    const baseline = baselineFile as Baseline;
    expect(baseline.commit).toMatch(/^[0-9a-f]{7,40}$/);
    expect(Object.keys(baseline.measures).sort()).toEqual(qualityKeys().sort());
    for (const entry of Object.values(baseline.measures)) {
      expect(Object.keys(entry).sort()).toEqual([...METRICS].sort());
    }
  });
});
