import { describe, it, expect, beforeEach } from "vitest";
import { SearchEngine } from "../src";

/**
 * Regression tests for the FlexSearch resolution settings.
 * resolution 6 on title/aliases/keywords must still surface results for
 * exact matches, prefix matches, and common partial substrings.
 * If these fail after a resolution change, search quality has regressed.
 */

describe("SearchEngine – resolution 6 recall", () => {
  let engine: SearchEngine;

  beforeEach(async () => {
    engine = new SearchEngine();
    await engine.clear();
  });

  it("finds exact title match", async () => {
    await engine.add({
      id: "a",
      title: "Aria Dawnwhisper",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    const results = await engine.search("Aria Dawnwhisper");
    expect(results.map((r) => r.id)).toContain("a");
  });

  it("finds title by single word", async () => {
    await engine.add({
      id: "a",
      title: "Aria Dawnwhisper",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    const results = await engine.search("Dawnwhisper");
    expect(results.map((r) => r.id)).toContain("a");
  });

  it("finds title by prefix substring (tokenize:full)", async () => {
    await engine.add({
      id: "a",
      title: "Aria Dawnwhisper",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    const results = await engine.search("Dawn");
    expect(results.map((r) => r.id)).toContain("a");
  });

  it("finds alias match", async () => {
    await engine.add({
      id: "a",
      title: "Aria",
      aliases: "The Silver Mage",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    const results = await engine.search("Silver");
    expect(results.map((r) => r.id)).toContain("a");
  });

  it("finds keyword match", async () => {
    await engine.add({
      id: "a",
      title: "Aria",
      keywords: "sorcerer arcane",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    const results = await engine.search("arcane");
    expect(results.map((r) => r.id)).toContain("a");
  });

  it("ranks title match above content match", async () => {
    await engine.add({
      id: "title-hit",
      title: "Dragon",
      content: "",
      path: "a.md",
      updatedAt: 0,
    });
    await engine.add({
      id: "content-hit",
      title: "The Ancient One",
      content: "Legends tell of a dragon beneath the mountain.",
      path: "b.md",
      updatedAt: 0,
    });
    const results = await engine.search("dragon");
    const ids = results.map((r) => r.id);
    expect(ids).toContain("title-hit");
    expect(ids).toContain("content-hit");
    expect(ids.indexOf("title-hit")).toBeLessThan(ids.indexOf("content-hit"));
  });

  it("handles a large batch of documents without recall regression", async () => {
    for (let i = 0; i < 200; i++) {
      await engine.add({
        id: `e${i}`,
        title: `Entity Number ${i}`,
        content: "",
        path: `e${i}.md`,
        updatedAt: 0,
      });
    }
    const results = await engine.search("Entity Number 99");
    expect(results.map((r) => r.id)).toContain("e99");
  });

  it("ranks exact title in a natural-language query ahead of stop-word noise under tight limits (#5530)", async () => {
    for (let i = 0; i < 15; i++) {
      await engine.add({
        id: `noise-${i}`,
        title: `The Curious Mishap of Tinker ${i} of Osealyamar`,
        content: "A long unrelated chronicle of old travels.",
        path: `noise-${i}.md`,
        updatedAt: 0,
      });
    }
    await engine.add({
      id: "pagen",
      title: "Pagen",
      content: "A northern kingdom whose royal seat is Szentvar.",
      path: "pagen.md",
      updatedAt: 0,
    });

    const results = await engine.search(
      "Capital of Pagen is? Old weigh-house",
      { limit: 5 },
    );
    expect(results[0]?.id).toBe("pagen");
    expect(results.length).toBeLessThanOrEqual(5);
  });

  it("falls back safely when a query contains only stop words (#5530)", async () => {
    await engine.add({
      id: "doc-1",
      title: "The Old Bridge",
      content: "Crossing of the river.",
      path: "doc-1.md",
      updatedAt: 0,
    });
    const results = await engine.search("the of");
    expect(results.map((r) => r.id)).toContain("doc-1");
  });

  it("boosts exact aliases and ranks alias and keyword token coverage (#5530)", async () => {
    await engine.addBatch([
      {
        id: "exact-alias",
        title: "A Wizard",
        aliases: "Silver Mage",
        keywords: "sorcerer arcane",
        content: "",
        path: "exact-alias.md",
        updatedAt: 0,
      },
      {
        id: "partial-alias",
        title: "An Adept",
        aliases: "Silver",
        keywords: "sorcerer",
        content: "",
        path: "partial-alias.md",
        updatedAt: 0,
      },
    ]);

    const aliasResults = await engine.search("find Silver Mage");
    expect(aliasResults[0]?.id).toBe("exact-alias");
    expect(aliasResults[0]?.score).toBeGreaterThan(2.7);
    expect(aliasResults[0]?.score).toBeGreaterThan(aliasResults[1]?.score ?? 0);

    const keywordResults = await engine.search("sorcerer arcane mage");
    const keywordScores = new Map(
      keywordResults.map((result) => [result.id, result.score]),
    );
    expect(keywordScores.has("exact-alias")).toBe(true);
    expect(keywordScores.has("partial-alias")).toBe(true);
    expect(keywordScores.get("exact-alias")!).toBeGreaterThan(
      keywordScores.get("partial-alias")! + 0.02,
    );
  });
});
