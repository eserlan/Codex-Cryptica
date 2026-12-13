import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildRouteClusterMap } from "../src/lib/seo/crawler-observability/cluster-mapping";
import { parseRouteClusterAsset } from "../src/lib/seo/crawler-observability/route-cluster-asset";
import { emitRouteClusterMap } from "./emit-route-cluster-map";

const dirs: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "route-clusters-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const assetFile = (outDir: string) =>
  path.join(outDir, "_internal", "route-clusters.json");

describe("emitRouteClusterMap", () => {
  it("writes a file whose contents equal the registry map", () => {
    const outDir = tmp();
    const { count } = emitRouteClusterMap(outDir);

    const parsed = parseRouteClusterAsset(
      JSON.parse(readFileSync(assetFile(outDir), "utf8")),
    );
    expect(parsed).toEqual(buildRouteClusterMap());
    expect(count).toBe(buildRouteClusterMap().size);
    expect(count).toBeGreaterThan(0);
  });

  it("is byte-identical across runs", () => {
    const a = tmp();
    const b = tmp();
    emitRouteClusterMap(a);
    emitRouteClusterMap(b);
    expect(readFileSync(assetFile(a))).toEqual(readFileSync(assetFile(b)));
  });

  it("refuses to write an empty map", () => {
    const outDir = tmp();
    expect(() => emitRouteClusterMap(outDir, () => new Map())).toThrow(
      /empty/i,
    );
    expect(() => readFileSync(assetFile(outDir))).toThrow();
  });
});
