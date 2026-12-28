import { describe, expect, it } from "vitest";
import {
  buildGmNodes,
  buildPlayerSafeNodes,
  collectFrontierLocationIds,
  resolveEntryLocationId,
} from "../src/play-scenario-map-nodes";
import { buildLocationLookups } from "../src/play-scenario-map-locations";
import type {
  PlayScenarioMapEdge,
  RawEdgeCandidate,
} from "../src/play-scenario-map-types";
import { mapPackage } from "./fixtures/play-scenario-map";

const raw: RawEdgeCandidate = {
  from: "a",
  to: "b",
  twoWay: false,
  status: "locked",
  gatedBy: "Key",
};
const edge: PlayScenarioMapEdge = { id: "edge", ...raw };

describe("scenario map nodes", () => {
  it("adds only one-hop visible frontier in the allowed direction", () => {
    const pkg = mapPackage();
    const lookups = buildLocationLookups(pkg);
    const routes = [
      raw,
      { ...raw, from: "b", to: "c" },
      { ...raw, to: "missing" },
    ];
    expect([
      ...collectFrontierLocationIds(routes, new Set(["a"]), lookups),
    ]).toEqual(["b"]);
    expect([
      ...collectFrontierLocationIds(routes, new Set(["b"]), lookups),
    ]).toEqual([]);
    expect([
      ...collectFrontierLocationIds(
        [{ ...raw, twoWay: true }],
        new Set(["b"]),
        lookups,
      ),
    ]).toEqual(["a"]);
    pkg.locations[0]!.fieldVisibility = { connections: "gm-only" };
    expect([
      ...collectFrontierLocationIds(
        routes,
        new Set(["a"]),
        buildLocationLookups(pkg),
      ),
    ]).toEqual([]);
  });

  it("selects a visited entry before frontier, then falls back to current/visited locations", () => {
    const pkg = mapPackage();
    const lookups = buildLocationLookups(pkg);
    const ext = { routeSummary: { entryPlace: "Belfry", entries: [] } };
    expect(
      resolveEntryLocationId(
        pkg,
        ext,
        lookups,
        new Set(["a", "b"]),
        new Set(["a"]),
        "a",
        false,
      ),
    ).toBe("a");
    expect(
      resolveEntryLocationId(
        pkg,
        ext,
        lookups,
        new Set(["a", "b"]),
        new Set(["a"]),
        "a",
        true,
      ),
    ).toBe("b");
    pkg.scenes = [];
    expect(
      resolveEntryLocationId(
        pkg,
        {},
        lookups,
        new Set(["b"]),
        new Set(),
        "b",
        false,
      ),
    ).toBe("b");
    expect(
      resolveEntryLocationId(
        pkg,
        {},
        lookups,
        new Set(["a"]),
        new Set(["a"]),
        undefined,
        false,
      ),
    ).toBe("a");
    expect(
      resolveEntryLocationId(
        pkg,
        {},
        lookups,
        new Set(),
        new Set(),
        undefined,
        false,
      ),
    ).toBeUndefined();
  });

  it("shares node metadata while preserving player and GM disclosure rules", () => {
    const pkg = mapPackage();
    const context = {
      pkg,
      includedIds: new Set(["a", "b"]),
      visitedLocationIds: new Set(["a"]),
      currentLocationId: "a",
      entryLocationId: "a",
      edges: [edge, { ...edge, id: "duplicate" }],
      locationById: buildLocationLookups(pkg).locationById,
    };
    const player = buildPlayerSafeNodes(context);
    expect(player).toHaveLength(2);
    expect(player[0]).toMatchObject({
      isEntry: true,
      isCurrent: true,
      playState: "visited",
      connectsTo: ["Belfry"],
    });
    expect(player[1]).toMatchObject({
      playState: "frontier",
      isLocked: true,
      gatedBy: "Key",
      connectsTo: [],
      isCrucible: false,
    });
    const gm = buildGmNodes(context, "b");
    expect(gm[1]).toMatchObject({ tier: "crucible", isCrucible: true });
    expect(gm[1]!.playState).toBeUndefined();
    expect(gm[2]!.isGmOnly).toBe(true);
    expect(
      buildPlayerSafeNodes({
        ...context,
        edges: [edge, { ...edge, status: "open" }],
      })[1]!.isLocked,
    ).toBeUndefined();
    expect(
      buildPlayerSafeNodes({
        ...context,
        visitedLocationIds: new Set(["b"]),
      })[1]!.isLocked,
    ).toBeUndefined();
  });
});
