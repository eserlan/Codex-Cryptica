import { describe, expect, it } from "vitest";
import {
  cleanText,
  positiveFinite,
  readScenarioExtension,
} from "../src/play-scenario-map-extension";
import { mapPackage } from "./fixtures/play-scenario-map";

const extension = (value: unknown) => {
  const pkg = mapPackage();
  pkg.extensions = {
    "com.codexcryptica.scenario": value,
  } as typeof pkg.extensions;
  return readScenarioExtension(pkg);
};

describe("scenario map extension parsing", () => {
  it("cleans metadata, defaults unknown statuses and discards invalid entries/costs", () => {
    const parsed = extension({
      clockSpec: {
        mode: "time",
        local: false,
        hasTravelTimes: true,
        unit: " hours ",
      },
      routeSummary: {
        shapeLabel: " Loop ",
        entries: [
          null,
          [],
          "route",
          {
            fromLocationId: " a ",
            to: " Belfry ",
            status: "unknown",
            cost: -1,
            twoWay: "yes",
            pastLockCost: Infinity,
          },
          { cost: 0.5, twoWay: true, status: "locked", gatedBy: " key " },
        ],
      },
    });
    expect(parsed.shapeLabel).toBe("Loop");
    expect(parsed.clockSpec).toEqual({
      mode: "time",
      local: false,
      hasTravelTimes: true,
      unit: "hours",
    });
    expect(parsed.routeSummary!.entries).toHaveLength(2);
    expect(parsed.routeSummary!.entries[0]).toMatchObject({
      fromLocationId: "a",
      to: "Belfry",
      status: "open",
      cost: undefined,
      pastLockCost: undefined,
      twoWay: false,
    });
    expect(parsed.routeSummary!.entries[1]).toMatchObject({
      cost: 0.5,
      twoWay: true,
      gatedBy: "key",
    });
  });

  it("ignores malformed extensions, clocks and summaries", () => {
    for (const raw of [null, [], "scenario", false])
      expect(extension(raw)).toEqual({});
    expect(readScenarioExtension(mapPackage())).toEqual({});
    expect(extension({ clockSpec: [], routeSummary: false })).toEqual({
      clockSpec: undefined,
      routeSummary: undefined,
      shapeLabel: undefined,
    });
    expect(
      extension({
        shapeLabel: " Shape ",
        clockSpec: { mode: "bad", local: "true", hasTravelTimes: 1 },
        routeSummary: { entries: false },
      }),
    ).toMatchObject({
      shapeLabel: "Shape",
      clockSpec: {
        mode: undefined,
        local: undefined,
        hasTravelTimes: undefined,
      },
      routeSummary: { entries: [] },
    });
  });

  it("accepts only nonblank text and positive finite numbers", () => {
    for (const raw of [null, 4, " "]) expect(cleanText(raw)).toBeUndefined();
    for (const raw of [0, -1, NaN, Infinity, "1"])
      expect(positiveFinite(raw)).toBeUndefined();
    expect(cleanText(" key ")).toBe("key");
    expect(positiveFinite(0.25)).toBe(0.25);
  });
});
