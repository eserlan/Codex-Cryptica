import { describe, expect, it } from "vitest";
import {
  ROUTE_CLUSTER_ASSET_PATH,
  lookupPathCluster,
  parseRouteClusterAsset,
  serialiseRouteClusterMap,
} from "./route-cluster-asset";
import type { PathClusterMetadata } from "./route-path";

const sample = (): Map<string, PathClusterMetadata> =>
  new Map([
    [
      "/answers/how-do-you-run-a-heist",
      { primaryContentCluster: "heist", contentClusters: ["heist", "crime"] },
    ],
    [
      "/generators/rumour",
      { primaryContentCluster: null, contentClusters: [] },
    ],
  ]);

describe("route cluster asset", () => {
  it("uses the internal asset path", () => {
    expect(ROUTE_CLUSTER_ASSET_PATH).toBe("/_internal/route-clusters.json");
  });

  it("round-trips a map through serialise and parse", () => {
    const text = serialiseRouteClusterMap(sample());
    expect(parseRouteClusterAsset(JSON.parse(text))).toEqual(sample());
  });

  it("serialises deterministically regardless of insertion order", () => {
    const reversed = new Map([...sample()].reverse());
    expect(serialiseRouteClusterMap(reversed)).toBe(
      serialiseRouteClusterMap(sample()),
    );
  });

  it.each([
    ["null", null],
    ["a string", "x"],
    ["an array", []],
    ["a wrong version", { version: 2, routes: {} }],
    ["missing routes", { version: 1 }],
    ["routes as array", { version: 1, routes: [] }],
    [
      "non-string primary",
      {
        version: 1,
        routes: { "/a": { primaryContentCluster: 3, contentClusters: [] } },
      },
    ],
    [
      "non-array clusters",
      {
        version: 1,
        routes: {
          "/a": { primaryContentCluster: null, contentClusters: "x" },
        },
      },
    ],
    [
      "non-string cluster entry",
      {
        version: 1,
        routes: { "/a": { primaryContentCluster: null, contentClusters: [1] } },
      },
    ],
    [
      "one bad entry poisoning the file",
      {
        version: 1,
        routes: {
          "/ok": { primaryContentCluster: null, contentClusters: [] },
          "/bad": null,
        },
      },
    ],
  ])("rejects %s", (_name, raw) => {
    expect(parseRouteClusterAsset(raw)).toBeNull();
  });

  it("normalises query, hash, case and trailing slash on lookup", () => {
    const map = sample();
    const expected = map.get("/answers/how-do-you-run-a-heist");
    expect(
      lookupPathCluster(
        map,
        "https://codexcryptica.com/Answers/How-Do-You-Run-A-Heist/?ref=x#top",
      ),
    ).toEqual(expected);
    expect(lookupPathCluster(map, "/answers/how-do-you-run-a-heist/")).toEqual(
      expected,
    );
  });

  it("returns empty metadata for unknown paths", () => {
    expect(lookupPathCluster(sample(), "/nope")).toEqual({
      primaryContentCluster: null,
      contentClusters: [],
    });
  });
});
