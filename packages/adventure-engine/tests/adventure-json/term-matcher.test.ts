import { describe, expect, it } from "vitest";
import {
  createBoundaryMatcher,
  createSubstringMatcher,
  isFreeTextMatchableId,
} from "../../src/adventure-json/term-matcher";

describe("createBoundaryMatcher", () => {
  it("matches overlapping suffix terms only at word boundaries", () => {
    const matcher = createBoundaryMatcher(["secret", "top-secret"]);

    expect(matcher("A top-secret note")).toBe(true);
    expect(matcher("A secret note")).toBe(true);
    expect(matcher("secretive")).toBe(false);
    expect(matcher("sub-top-secret-file")).toBe(false);
  });

  it("handles a 1 MiB term without building a million-node trie", () => {
    const hugeId = `id-${"a".repeat(1_000_000)}`;
    const matcher = createBoundaryMatcher([hugeId, "other-id"]);

    expect(matcher("short text")).toBe(false);
    expect(matcher("mentions other-id here")).toBe(true);
    expect(matcher(`mentions ${hugeId} here`)).toBe(true);
    expect(matcher(`mentions x${hugeId} here`)).toBe(false);
  });

  it("excludes short and allowlisted common plain words from free-text matching while matching uncommon alphabetic IDs", () => {
    for (const id of ["", "a", "id", "hall", "Gate", "road", "the"]) {
      expect(isFreeTextMatchableId(id)).toBe(false);
    }
    for (const id of ["s2", "42", "hidden-actor", "vornak", "Xylarion"]) {
      expect(isFreeTextMatchableId(id)).toBe(true);
    }
  });

  it("uses locale-independent casing even when default locale lowercasing applies Turkish dotted-I rules", () => {
    const original = String.prototype.toLocaleLowerCase;
    String.prototype.toLocaleLowerCase = function (this: string) {
      return original.call(this, "tr-TR");
    };
    try {
      expect(isFreeTextMatchableId("CITY")).toBe(false);
      expect(isFreeTextMatchableId("Izmir")).toBe(true);

      const matchUpperTerm = createBoundaryMatcher(["Izmir"]);
      expect(matchUpperTerm("The road to izmir is closed.")).toBe(true);

      const matchLowerTerm = createBoundaryMatcher(["izmir"]);
      expect(matchLowerTerm("Shadows over Izmir deepen.")).toBe(true);
    } finally {
      String.prototype.toLocaleLowerCase = original;
    }
  });
});

describe("createSubstringMatcher", () => {
  it("matches case-insensitive substrings, handles empty terms, and supports terms > 256 chars", () => {
    expect(createSubstringMatcher([])("anything")).toBe(false);

    const longTerm = `long-secret-${"z".repeat(300)}`;
    const matcher = createSubstringMatcher(["Hidden Dagger", longTerm]);

    expect(matcher("She concealed the hidden dagger inside her cloak.")).toBe(
      true,
    );
    expect(matcher("Prefixhidden daggerSuffix")).toBe(true);
    expect(matcher(`Contains ${longTerm.toUpperCase()} verbatim`)).toBe(true);
    expect(matcher("Only ordinary harbor chatter here.")).toBe(false);
  });
});
