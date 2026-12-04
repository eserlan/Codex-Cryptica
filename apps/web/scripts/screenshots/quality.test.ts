import fs from "node:fs";
import path from "node:path";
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

  it("runs on pull requests that change any file the measurement loads", () => {
    const repo = path.resolve(__dirname, "../../../..");
    const workflow = fs.readFileSync(
      path.join(repo, ".github/workflows/quality-measures.yml"),
      "utf8",
    );
    const watched = [...workflow.matchAll(/^\s+- "([^"]+)"$/gm)].map(
      (match) => match[1],
    );
    const isWatched = (file: string) =>
      watched.some((entry) =>
        entry.endsWith("*")
          ? file.startsWith(entry.slice(0, -1))
          : file === entry,
      );

    const loaded = new Set<string>();
    const follow = (file: string) => {
      if (loaded.has(file)) return;
      loaded.add(file);
      const source = fs.readFileSync(file, "utf8");
      // Named, side-effect and dynamic imports of a relative file.
      const imports = /\b(?:from|import)\s*\(?\s*"(\.[^"]+)"/g;
      for (const match of source.matchAll(imports)) {
        const target = path.resolve(path.dirname(file), match[1]);
        follow(fs.existsSync(`${target}.ts`) ? `${target}.ts` : target);
      }
    };
    follow(path.join(repo, "apps/web/tests/screenshots/quality.spec.ts"));

    const unwatched = [...loaded]
      .map((file) => path.relative(repo, file).replaceAll("\\", "/"))
      .filter((file) => !isWatched(file));
    expect(loaded.size).toBeGreaterThan(1);
    expect(unwatched).toEqual([]);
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
