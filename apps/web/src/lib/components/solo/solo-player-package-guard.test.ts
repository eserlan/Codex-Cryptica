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
  it("has no package matcher for emergent sessions", () => {
    expect(getCachedPackageMatcher(null, playerSession())).toMatchObject({
      packageMatcher: null,
      packageSecretTexts: {},
      packageGuardKey: "",
    });
  });
});
