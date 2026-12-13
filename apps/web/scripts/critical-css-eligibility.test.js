import { describe, expect, it } from "vitest";
import { isCriticalCssCandidate } from "./critical-css-eligibility.mjs";

describe("isCriticalCssCandidate", () => {
  it("accepts a normal prerendered page", () => {
    expect(
      isCriticalCssCandidate(
        '<!doctype html><html><head><link rel="stylesheet" href="/a.css"></head><body></body></html>',
      ),
    ).toBe(true);
  });

  it("accepts a head with attributes, in any case", () => {
    expect(isCriticalCssCandidate('<HEAD lang="en"></HEAD>')).toBe(true);
  });

  it("rejects the redirect stubs SvelteKit prerenders", () => {
    expect(
      isCriticalCssCandidate(
        '<script>location.href="/vs/kanka-alternative";</script><meta http-equiv="refresh" content="0;url=/vs/kanka-alternative">',
      ),
    ).toBe(false);
  });

  it("rejects empty input and lookalike tags", () => {
    expect(isCriticalCssCandidate("")).toBe(false);
    expect(isCriticalCssCandidate("<header>not a head</header>")).toBe(false);
  });
});
