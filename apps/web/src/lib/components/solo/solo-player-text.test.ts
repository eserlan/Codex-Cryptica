import { describe, expect, it, vi } from "vitest";
import {
  createTextGuardFromMatchers,
  createTokenMatcher,
  isExplicitlyPlayerVisible,
  setBoundedMapEntry,
  safeTextValues,
} from "./solo-player-text.js";

describe("player text guards", () => {
  it("trims safe text, blocks either hidden source and caches repeated checks", () => {
    const sessionMatcher = vi.fn((text: string) => text.includes("secret"));
    const guard = createTextGuardFromMatchers(
      (text) => text.includes("private"),
      sessionMatcher,
    );
    expect(guard.safeText(" hello ")).toBe("hello");
    expect(guard.safeText("hello")).toBe("hello");
    expect(sessionMatcher).toHaveBeenCalledTimes(1);
    for (const text of ["secret", "private", " ", null, 42])
      expect(guard.safeText(text)).toBeNull();
  });
  it("matches whole unicode tokens and literal punctuation", () => {
    const mentions = createTokenMatcher("élise visits a+b and harbor");
    expect(mentions("Élise")).toBe(true);
    expect(mentions("a+b")).toBe(true);
    expect(mentions("harbor")).toBe(true);
    for (const text of ["lise", "harb", " "])
      expect(mentions(text)).toBe(false);
  });
  it("refreshes bounded entries and evicts the oldest", () => {
    const map = new Map<string, number>();
    setBoundedMapEntry(map, "a", 1, 2);
    setBoundedMapEntry(map, "b", 2, 2);
    setBoundedMapEntry(map, "a", 3, 2);
    setBoundedMapEntry(map, "c", 4, 2);
    expect([...map]).toEqual([
      ["a", 3],
      ["c", 4],
    ]);
  });
  it("filters text lists while preserving safe order and trimming values", () => {
    const guard = createTextGuardFromMatchers(null, (text) =>
      text.includes("hidden"),
    );
    expect(
      safeTextValues([" first ", "hidden", null, " ", "second", 3], guard),
    ).toEqual(["first", "second"]);
    expect(safeTextValues([], guard)).toEqual([]);
  });
  it("requires explicit player visibility", () => {
    expect(isExplicitlyPlayerVisible("player-visible")).toBe(true);
    for (const value of [undefined, null, "gm-only", "unknown"])
      expect(isExplicitlyPlayerVisible(value)).toBe(false);
  });
});
