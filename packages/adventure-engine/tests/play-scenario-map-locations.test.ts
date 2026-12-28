import { describe, expect, it } from "vitest";
import {
  buildLocationLookups,
  canSeeSceneLocation,
  resolveNameToId,
  normalizeMatchText,
} from "../src/play-scenario-map-locations";
import { mapPackage } from "./fixtures/play-scenario-map";

describe("scenario map location lookup", () => {
  it("matches exact/normalised names while keeping GM names out of the visible lookup", () => {
    const pkg = mapPackage();
    pkg.locations[1]!.name = "Bélfry!";
    const lookups = buildLocationLookups(pkg);
    expect(resolveNameToId(" ASH   PIER ", lookups.visibleNameMap)).toBe("a");
    expect(resolveNameToId("belfry", lookups.visibleNameMap)).toBe("b");
    expect(resolveNameToId("Cove", lookups.visibleNameMap)).toBeUndefined();
    expect(resolveNameToId("Cove", lookups.allNameMap)).toBe("c");
    expect(resolveNameToId(undefined, lookups.allNameMap)).toBeUndefined();
    expect(normalizeMatchText(" Bráss Tide-Key! ")).toBe("brass tide key");
  });

  it("does not guess ambiguous normalised names; exact names still work", () => {
    const pkg = mapPackage();
    pkg.locations[0]!.name = "Old-Pier";
    pkg.locations[1]!.name = "Old Pier!";
    const lookups = buildLocationLookups(pkg);
    expect(resolveNameToId("old pier", lookups.allNameMap)).toBeUndefined();
    expect(resolveNameToId("Old-Pier", lookups.allNameMap)).toBe("a");
  });

  it("redacts scene locations when scene, link or location name is GM-only", () => {
    const pkg = mapPackage();
    const scene = pkg.scenes[0]!;
    expect(canSeeSceneLocation(scene, buildLocationLookups(pkg), false)).toBe(
      "a",
    );
    for (const patch of [
      { visibility: "gm-only" as const },
      { fieldVisibility: { locationId: "gm-only" as const } },
    ]) {
      expect(
        canSeeSceneLocation(
          { ...scene, ...patch },
          buildLocationLookups(pkg),
          false,
        ),
      ).toBeUndefined();
      expect(
        canSeeSceneLocation(
          { ...scene, ...patch },
          buildLocationLookups(pkg),
          true,
        ),
      ).toBe("a");
    }
    pkg.locations[0]!.fieldVisibility = { name: "gm-only" };
    expect(
      canSeeSceneLocation(scene, buildLocationLookups(pkg), false),
    ).toBeUndefined();
    expect(
      canSeeSceneLocation(
        { ...scene, locationId: "missing" },
        buildLocationLookups(pkg),
        true,
      ),
    ).toBeUndefined();
    expect(
      canSeeSceneLocation(undefined, buildLocationLookups(pkg), true),
    ).toBeUndefined();
  });
});
