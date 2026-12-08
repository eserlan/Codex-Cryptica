import { describe, expect, it } from "vitest";
import { SearchEngine } from "../src/index";
import type { SearchEntry } from "schema";

function makeEntry(
  id: string,
  title: string,
  overrides: Partial<SearchEntry> = {},
): SearchEntry {
  return {
    id,
    title,
    type: "location",
    path: `${id}.md`,
    content: "",
    ...overrides,
  };
}

describe("SearchEngine BM25 / IDF retrieval (#5648)", () => {
  it('ranks "Kingdom of Rosintas" #1 on "Tell me of Rosintas" despite many "me"/"tell" substring titles', async () => {
    const engine = new SearchEngine();
    await engine.clear();

    const noisyTitles = [
      "Aranymez",
      "Elemental",
      "Emeavism",
      "Emeric",
      "Emese",
      "Experiment",
      "Foretellings",
      "Mementos",
      "Meridian",
      "Metropolis",
      "Sovereign Tome",
      "Telescope",
      "Telluric",
      "Tempest",
      "Timekeeper",
    ];

    const docs: SearchEntry[] = [
      ...noisyTitles.map((title, i) =>
        makeEntry(`noise-${i}`, title, {
          content: `Notes about ${title} in the eastern marches.`,
        }),
      ),
      makeEntry("rosintas", "Kingdom of Rosintas", {
        content: "A coastal realm known for its amber fleets and silver mines.",
      }),
      makeEntry("rosintas-harbor", "Rosintas Harbor", {
        content: "The main port of the Kingdom of Rosintas.",
      }),
    ];

    await engine.addBatch(docs);

    const results = await engine.search("Tell me of Rosintas", { limit: 8 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("rosintas");
    expect(results.slice(0, 2).map((r) => r.id)).toContain("rosintas-harbor");

    // Noisy 2-char substring-only titles must not outrank Rosintas
    const rosintasIndex = results.findIndex((r) => r.id === "rosintas");
    expect(rosintasIndex).toBe(0);
  });

  it("ranks rare non-English / diacritic proper nouns above high-frequency words", async () => {
    const engine = new SearchEngine();
    await engine.clear();

    const docs: SearchEntry[] = [];
    for (let i = 0; i < 12; i++) {
      docs.push(
        makeEntry(`common-${i}`, `Chronicle Entry ${i}`, {
          content: "The old chronicle records many battles and treaties.",
        }),
      );
    }
    docs.push(
      makeEntry("kiraly", "Király Tamas VII", {
        type: "character",
        content: "The reigning monarch of Pagen.",
      }),
    );

    await engine.addBatch(docs);

    const results = await engine.search("chronicle Kiraly", { limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("kiraly");
  });

  it("returns [] for filler-only or unmatched queries instead of noisy 2-char substrings", async () => {
    const engine = new SearchEngine();
    await engine.clear();

    await engine.addBatch([
      makeEntry("aranymez", "Aranymez", { content: "A golden meadow." }),
      makeEntry("emese", "Emese", { content: "A scholar of the tower." }),
      makeEntry("foretellings", "Foretellings", {
        content: "Prophecies of the third age.",
      }),
    ]);

    expect(await engine.search("tell me of", { limit: 8 })).toEqual([]);
    expect(await engine.search("Really?", { limit: 8 })).toEqual([]);
    expect(await engine.search("   ", { limit: 8 })).toEqual([]);
  });

  it("handles 0-doc and 1-doc vaults safely without NaN or zero scores", async () => {
    const engine = new SearchEngine();
    await engine.clear();

    expect(await engine.search("Rosintas")).toEqual([]);

    await engine.add(
      makeEntry("solo", "Kingdom of Rosintas", {
        content: "The only record in this vault.",
      }),
    );
    const singleResults = await engine.search("Tell me of Rosintas");
    expect(singleResults).toHaveLength(1);
    expect(singleResults[0].id).toBe("solo");
    expect(Number.isFinite(singleResults[0].score)).toBe(true);
    expect(singleResults[0].score).toBeGreaterThan(0);
  });

  it("updates corpus stats accurately on remove and clear", async () => {
    const engine = new SearchEngine();
    await engine.clear();

    await engine.add(makeEntry("a", "Rosintas", { content: "Kingdom" }));
    await engine.add(makeEntry("b", "Aranymez", { content: "Meadow" }));
    await engine.remove("a");

    expect(await engine.search("Rosintas")).toEqual([]);
    const remaining = await engine.search("Aranymez");
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe("b");
  });

  it("preserves rare-term IDF ranking after exportIndex and importIndex", async () => {
    const engine = new SearchEngine();
    await engine.clear();

    const entries: SearchEntry[] = [];
    for (let i = 0; i < 8; i++) {
      entries.push(
        makeEntry(`chronicle-${i}`, `Chronicle ${i}`, {
          content: "A common chronicle entry.",
        }),
      );
    }
    entries.push(
      makeEntry("rare-lore", "Hidden Archive", {
        content: "Mentions the ancient Rosintas treaty in passing.",
      }),
    );
    await engine.addBatch(entries);

    const exported = await engine.exportIndex();

    const restored = new SearchEngine();
    await restored.importIndex(exported);

    const results = await restored.search("Chronicle Rosintas", { limit: 3 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("rare-lore");
  });

  it("returns matching records for two-token prefix queries while typing", async () => {
    const engine = new SearchEngine();
    await engine.clear();
    await engine.addBatch([
      makeEntry("rosintas", "Kingdom of Rosintas", {
        content: "Coastal realm.",
      }),
      makeEntry("other", "Unrelated Tavern", {
        content: "A quiet inn.",
      }),
    ]);

    const results = await engine.search("Kingd Rosin", { limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("rosintas");

    // Cross-field prefix match (title + alias) is also preserved
    await engine.add(
      makeEntry("ember", "Emberleaf", {
        aliases: "Silverwarden",
        content: "A secret society.",
      }),
    );
    const crossField = await engine.search("Emberl Silverw", { limit: 5 });
    expect(crossField.length).toBeGreaterThan(0);
    expect(crossField[0].id).toBe("ember");

    // 2-char whole token in title + 3-char prefix in alias
    await engine.add(
      makeEntry("io-temple", "Io", {
        aliases: "Rosintas",
        content: "Moon shrine.",
      }),
    );
    const shortAndPrefix = await engine.search("Io Rosin", { limit: 5 });
    expect(shortAndPrefix.length).toBeGreaterThan(0);
    expect(shortAndPrefix[0].id).toBe("io-temple");
  });
});
