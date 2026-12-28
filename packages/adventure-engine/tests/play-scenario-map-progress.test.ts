import { describe, expect, it } from "vitest";
import { buildLocationLookups } from "../src/play-scenario-map-locations";
import { resolveVisitedAndCurrent } from "../src/play-scenario-map-progress";
import type { PackageProgressEvent } from "../src/types";
import { mapPackage, mapSession } from "./fixtures/play-scenario-map";

function event(
  id: string,
  recordId: string,
  patch: Partial<PackageProgressEvent> = {},
): PackageProgressEvent {
  return {
    id,
    recordId,
    turnId: "t",
    kind: "scene",
    from: "unvisited",
    to: "resolved",
    certainty: "confirmed",
    note: "visited",
    ...patch,
  };
}

describe("scenario map visited/current progress", () => {
  it("uses confirmed, unsuperseded scene events and prioritises the active scene", () => {
    const lookups = buildLocationLookups(mapPackage());
    const session = mapSession({
      packageProgress: {
        sceneId: "sb",
        events: [
          event("old", "sa"),
          event("new", "sa", { to: "unvisited", supersedes: "old" }),
          event("guess", "sa", { certainty: "claimed" }),
        ],
      },
      places: [{ id: "p", name: "Ash Pier" }],
      currentPlaceId: "p",
    });
    const state = resolveVisitedAndCurrent(session, lookups, false);
    expect([...state.visitedLocationIds]).toEqual(["b", "a"]);
    expect(state.currentLocationId).toBe("b");
    session.places = [];
    expect([
      ...resolveVisitedAndCurrent(session, lookups, false).visitedLocationIds,
    ]).toEqual(["b"]);
  });

  it("supports legacy records only when there is no event log", () => {
    const lookups = buildLocationLookups(mapPackage());
    const packageProgress = {
      sceneId: "missing",
      records: [
        { id: "sa", kind: "scene" as const, status: "altered" as const },
      ],
    };
    expect(
      resolveVisitedAndCurrent(mapSession({ packageProgress }), lookups, false)
        .currentLocationId,
    ).toBe("a");
    expect(
      resolveVisitedAndCurrent(
        mapSession({ packageProgress: { ...packageProgress, events: [] } }),
        lookups,
        false,
      ).visitedLocationIds.size,
    ).toBe(0);
    expect(
      resolveVisitedAndCurrent(null, lookups, false).currentLocationId,
    ).toBeUndefined();
  });

  it("falls back through current place, visible location and last visit without guessing hidden names", () => {
    const pkg = mapPackage();
    const lookups = buildLocationLookups(pkg);
    const session = mapSession({
      packageProgress: undefined,
      places: [
        { id: "p", name: "Ash Pier" },
        { id: "secret", name: "Cove" },
      ],
      currentPlaceId: "secret",
      visibleState: {
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        relationships: [],
        location: { id: "location", text: "Belfry", source: "canonical" },
      },
    });
    expect(
      resolveVisitedAndCurrent(session, lookups, false).currentLocationId,
    ).toBe("b");
    expect(
      resolveVisitedAndCurrent(session, lookups, true).currentLocationId,
    ).toBe("c");
    session.places![1]!.sourceRecordId = "c";
    expect(
      resolveVisitedAndCurrent(session, lookups, false).currentLocationId,
    ).toBe("c");
    pkg.locations[2]!.fieldVisibility = { name: "gm-only" };
    expect(
      resolveVisitedAndCurrent(session, buildLocationLookups(pkg), false)
        .currentLocationId,
    ).toBe("b");
    session.visibleState.location = undefined;
    expect(
      resolveVisitedAndCurrent(session, buildLocationLookups(pkg), false)
        .currentLocationId,
    ).toBe("a");
  });
});
