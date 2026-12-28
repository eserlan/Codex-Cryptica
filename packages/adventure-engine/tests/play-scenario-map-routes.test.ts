import { describe, expect, it } from "vitest";
import {
  collectRawEdges,
  parseTravelConditions,
} from "../src/play-scenario-map-routes";
import { buildLocationLookups } from "../src/play-scenario-map-locations";
import type { ParsedScenarioExtension } from "../src/play-scenario-map-types";
import { mapPackage } from "./fixtures/play-scenario-map";

describe("scenario map route collection", () => {
  it("parses travel, lock and shortcut conditions in order", () => {
    expect(
      parseTravelConditions([" ", "Gated by: Brass Key", "Travel: 0.5 hours"]),
    ).toEqual({
      status: "locked",
      gatedBy: "Brass Key",
      cost: 0.5,
      unit: "hours",
    });
    expect(
      parseTravelConditions([
        "Locked route: needs Key",
        "Closed shortcut until Belfry",
        "Closed shortcut",
      ]),
    ).toEqual({ status: "closed-shortcut", gatedBy: "Key", opensAt: "Belfry" });
    expect(parseTravelConditions(["Locked route"])).toEqual({
      status: "locked",
    });
    expect(
      parseTravelConditions(["Unknown", "Travel: 0 hours", "Travel: -2 hours"]),
    ).toEqual({ status: "open" });
    expect(parseTravelConditions(undefined)).toEqual({ status: "open" });
  });

  it("merges reciprocal fallback edges, preserving the first cost and any lock", () => {
    const pkg = mapPackage();
    pkg.locations[1]!.connections![0]!.travelConditions = [
      "Gated by: Key",
      "Travel: 2 days",
    ];
    pkg.locations[0]!.connections!.push(
      { targetLocationId: "a" },
      { targetLocationId: "missing" },
    );
    expect(
      collectRawEdges(pkg, {}, buildLocationLookups(pkg), false)[0],
    ).toMatchObject({
      from: "a",
      to: "b",
      twoWay: true,
      status: "locked",
      gatedBy: "Key",
      cost: 1,
      unit: "hours",
    });
    expect(
      collectRawEdges(pkg, {}, buildLocationLookups(pkg), false),
    ).toHaveLength(2);
  });

  it("prefers the first route-summary entry over fallback and rejects unresolved/self endpoints", () => {
    const pkg = mapPackage();
    const ext: ParsedScenarioExtension = {
      clockSpec: { unit: "watches" },
      routeSummary: {
        entries: [
          {
            fromLocationId: "missing",
            from: "Ash Pier",
            to: "Belfry",
            twoWay: false,
            status: "alternate-open",
            cost: 2,
          },
          { from: "Belfry", to: "Ash Pier", twoWay: true, status: "locked" },
          { from: "Missing", to: "Belfry", twoWay: true, status: "open" },
          { from: "Belfry", to: "Belfry", twoWay: true, status: "open" },
        ],
      },
    };
    expect(
      collectRawEdges(pkg, ext, buildLocationLookups(pkg), false)[0],
    ).toMatchObject({
      from: "a",
      to: "b",
      twoWay: false,
      status: "alternate-open",
      cost: 2,
      unit: "watches",
    });
    expect(
      collectRawEdges(pkg, ext, buildLocationLookups(pkg), false),
    ).toHaveLength(2);
  });

  it("reorients a two-way summary route away from hidden connections and suppresses hidden fallback", () => {
    const pkg = mapPackage();
    pkg.locations[0]!.fieldVisibility = { connections: "gm-only" };
    const ext: ParsedScenarioExtension = {
      routeSummary: {
        entries: [
          {
            fromLocationId: "a",
            toLocationId: "b",
            twoWay: true,
            status: "open",
          },
        ],
      },
    };
    expect(
      collectRawEdges(pkg, ext, buildLocationLookups(pkg), false)[0],
    ).toMatchObject({ from: "b", to: "a", twoWay: false });
    ext.routeSummary!.entries[0]!.twoWay = false;
    expect(
      collectRawEdges(pkg, ext, buildLocationLookups(pkg), false)[0],
    ).toMatchObject({ from: "b", to: "a", twoWay: false });
    expect(
      collectRawEdges(pkg, ext, buildLocationLookups(pkg), true)[0],
    ).toMatchObject({ from: "a", to: "b", twoWay: false });
    pkg.locations[1]!.fieldVisibility = { connections: "gm-only" };
    expect(collectRawEdges(pkg, ext, buildLocationLookups(pkg), false)).toEqual(
      [],
    );
  });
});
