import { describe, expect, it } from "vitest";
import { collectSessionNames, collectSessionTraits } from "./session-diversity";

describe("collectSessionTraits", () => {
  it("extracts virtue/vice pairs from rendered faction sections newest first", () => {
    const pairs = collectSessionTraits([
      {
        content: "### the Choir\n\nDevotion, but Fanaticism.\n\n**Goal:** x.",
      },
      {
        content: "### the Cell\n\nCuriosity, but Hubris.\n\n**Goal:** y.",
      },
    ]);

    expect(pairs).toEqual([
      "Curiosity, but Hubris",
      "Devotion, but Fanaticism",
    ]);
  });

  it("caps the list at 12 by default and respects custom limits", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      content: `### f${i}\n\nV${i}, but W${i}.\n\n**Goal:** g.`,
    }));

    expect(collectSessionTraits(many)).toHaveLength(12);
    expect(collectSessionTraits(many, 3)).toEqual([
      "V39, but W39",
      "V38, but W38",
      "V37, but W37",
    ]);
    expect(collectSessionTraits(many, 0)).toEqual([]);
  });

  it("ignores empty, missing, or malformed entity content without throwing", () => {
    expect(collectSessionTraits([])).toEqual([]);
    expect(
      collectSessionTraits([
        {},
        { content: undefined },
        { content: "no factions here" },
        { content: "### Heading\n\nNot a virtue vice pair." },
        { content: "### Heading\n\nCuriosity, but .\n" },
      ]),
    ).toEqual([]);
  });

  it("deduplicates repeated virtue/vice pairs across entities", () => {
    const pairs = collectSessionTraits([
      { content: "### First\n\nDevotion, but Fanaticism.\n" },
      { content: "### Second\n\nDevotion, but Fanaticism.\n" },
    ]);

    expect(pairs).toEqual(["Devotion, but Fanaticism"]);
  });
});

describe("collectSessionNames", () => {
  it("gathers titles and faction names newest first with leading articles stripped", () => {
    const names = collectSessionNames([
      { title: "First Delve", content: "### the Iron Pact\n\na, but b." },
      { title: "Second Delve", content: "### The Ashen Choir\n\na, but b." },
    ]);

    expect(names).toEqual([
      "Ashen Choir",
      "Second Delve",
      "Iron Pact",
      "First Delve",
    ]);
  });

  it("caps the list at 24 by default and respects custom limits", () => {
    const entities = Array.from({ length: 50 }, (_, i) => ({
      title: `Delve ${i}`,
      content: "",
    }));

    expect(collectSessionNames(entities)).toHaveLength(24);
    expect(collectSessionNames(entities, 2)).toEqual(["Delve 49", "Delve 48"]);
    expect(collectSessionNames(entities, 0)).toEqual([]);
  });

  it("ignores empty, whitespace-only, and malformed inputs", () => {
    expect(collectSessionNames([])).toEqual([]);
    expect(
      collectSessionNames([
        {},
        { title: "   ", content: undefined },
        { title: undefined, content: "### The \n\na, but b." },
        { content: "### Heading without trait line\n\nPlain prose." },
      ]),
    ).toEqual([]);
  });
});
