import { describe, expect, it } from "vitest";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
import { getCachedPackageMatcher } from "./solo-player-package-guard.js";
import { playerSession } from "./solo-player-test-fixtures.js";

describe("package guard", () => {
  it("normalizes missing legacy collections without mutating the package and reuses matchers", () => {
    const pkg = {
      secrets: [
        { id: "secret", text: "Hidden bell chamber", visibility: "gm-only" },
      ],
    } as unknown as AdventureJsonV1;
    const session = playerSession();
    const first = getCachedPackageMatcher(pkg, session);
    expect(first.packageMatcher?.("Hidden bell chamber")).toBe(true);
    expect(first.packageMatcher?.("The quay is quiet")).toBe(false);
    expect(getCachedPackageMatcher(pkg, session).packageMatcher).toBe(
      first.packageMatcher,
    );
    expect(pkg).not.toHaveProperty("locations");
  });
  it("retains supplied collections and tolerates null legacy collections", () => {
    const pkg = {
      locations: [
        {
          id: "quay",
          name: "Stone Quay",
          visibility: "player-visible",
          gmNotes: "Hidden pier cache",
        },
      ],
      actors: null,
      secrets: [],
    } as unknown as AdventureJsonV1;
    const matcher = getCachedPackageMatcher(
      pkg,
      playerSession(),
    ).packageMatcher;
    expect(matcher?.("Hidden pier cache")).toBe(true);
    expect(matcher?.("Stone Quay")).toBe(false);
    expect(pkg.actors).toBeNull();
  });
  it("has no package matcher for emergent sessions", () => {
    expect(getCachedPackageMatcher(null, playerSession())).toMatchObject({
      packageMatcher: null,
      packageSecretTexts: {},
      packageGuardKey: "",
    });
  });
});
