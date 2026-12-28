import { describe, expect, it } from "vitest";
import {
  buildFinalEdge,
  collectFoundClueTexts,
  resolveTravelPolicy,
} from "../src/play-scenario-map-edges";
import { buildLocationLookups } from "../src/play-scenario-map-locations";
import type { RawEdgeCandidate } from "../src/play-scenario-map-types";
import { mapPackage, mapSession } from "./fixtures/play-scenario-map";

const route: RawEdgeCandidate = {
  from: "a",
  to: "b",
  twoWay: true,
  status: "locked",
  cost: 0.25,
  unit: "hours",
  pastLockCost: 0.5,
  gatedBy: "Brass Key",
};
const project = (
  edge: RawEdgeCandidate = route,
  revealAllGmSpoilers = false,
  normalizedClueTexts: string[] = [],
  visitedLocationIds = new Set<string>(),
) =>
  buildFinalEdge({
    edge,
    index: 3,
    allowCost: true,
    lookups: buildLocationLookups(mapPackage()),
    revealAllGmSpoilers,
    normalizedClueTexts,
    visitedLocationIds,
  });

describe("scenario map edge metadata", () => {
  it("applies explicit clock/summary policy before inferring travel costs", () => {
    expect(resolveTravelPolicy({}, [route])).toEqual({
      allowCost: true,
      unit: "hours",
    });
    expect(resolveTravelPolicy({}, [{ ...route, cost: undefined }])).toEqual({
      allowCost: false,
    });
    for (const clockSpec of [
      { mode: "events" as const },
      { local: true },
      { hasTravelTimes: false },
    ]) {
      expect(
        resolveTravelPolicy(
          { clockSpec, routeSummary: { hasTravelTimes: true, entries: [] } },
          [route],
        ),
      ).toEqual({ allowCost: false });
    }
    expect(
      resolveTravelPolicy({ routeSummary: { entries: [] } }, [route]),
    ).toEqual({ allowCost: false });
    expect(
      resolveTravelPolicy(
        {
          clockSpec: { unit: "days" },
          routeSummary: { hasTravelTimes: true, unit: "watches", entries: [] },
        },
        [route],
      ),
    ).toEqual({ allowCost: true, unit: "days" });
  });

  it("shows only matched clue gates and keeps past-lock costs GM-only", () => {
    expect(project()).toMatchObject({
      id: "edge-3",
      costBadge: "0.25 hours",
      costLabel: "a quarter of an hour",
    });
    expect(project().gatedBy).toBeUndefined();
    expect(project().pastLockCostLabel).toBeUndefined();
    expect(project(route, false, ["a brass key found"]).gatedBy).toBe(
      "Brass Key",
    );
    expect(
      project({ ...route, gatedBy: "Key" }, false, ["key"]).gatedBy,
    ).toBeUndefined();
    expect(project(route, true)).toMatchObject({
      gatedBy: "Brass Key",
      pastLockCostLabel: "half an hour",
    });
    expect(project({ ...route, status: "open" }, true).gatedBy).toBeUndefined();
  });

  it("reveals shortcut destinations only when visited; suppresses invalid/disallowed costs", () => {
    const shortcut = {
      ...route,
      status: "closed-shortcut" as const,
      opensAt: "Belfry",
    };
    expect(project(shortcut).opensAt).toBeUndefined();
    expect(project(shortcut, false, [], new Set(["b"])).opensAt).toBe("Belfry");
    expect(project(shortcut, true).opensAt).toBe("Belfry");
    expect(project({ ...route, cost: -1 }).cost).toBeUndefined();
    expect(project({ ...route, cost: 1 }).costBadge).toBe("1 hour");
    expect(project({ ...route, unit: undefined }).cost).toBeUndefined();
    const edge = buildFinalEdge({
      edge: route,
      index: 0,
      allowCost: false,
      revealAllGmSpoilers: true,
      normalizedClueTexts: [],
      visitedLocationIds: new Set(),
      lookups: buildLocationLookups(mapPackage()),
    });
    expect(edge.costLabel).toBeUndefined();
    expect(edge.pastLockCostLabel).toBeUndefined();
  });

  it("collects only confirmed, player-visible clue text", () => {
    const pkg = mapPackage({
      clues: [
        {
          id: "key",
          text: " Bráss Key! ",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "secret",
          text: "Secret Key",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
    });
    const session = mapSession({
      packageProgress: {
        sceneId: "sa",
        events: ["key", "secret"].map((recordId) => ({
          id: recordId,
          recordId,
          turnId: "t",
          kind: "clue",
          from: "unvisited",
          to: "resolved",
          certainty: "confirmed",
          note: "found",
        })),
      },
    });
    expect(collectFoundClueTexts(pkg, session)).toEqual(["brass key"]);
    expect(collectFoundClueTexts(pkg, undefined)).toEqual([]);
  });
});
