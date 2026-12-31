import { describe, expect, it, vi } from "vitest";
import { generateLocalDraft } from "./campaign-local-generation";

const draftOf = (output: any) => ({ title: output.title });

function makeGenerator(titles: string[]) {
  let i = 0;
  return {
    generate: vi.fn(() => ({
      title: titles[Math.min(i++, titles.length - 1)],
    })),
    mapOutputToDraft: vi.fn(draftOf),
  } as any;
}

const req = (generatorId = "npc") => ({ generatorId }) as any;

describe("generateLocalDraft", () => {
  it("returns the first title when it is free", () => {
    const generator = makeGenerator(["Mara"]);
    expect(generateLocalDraft(generator, req(), new Set())).toEqual({
      title: "Mara",
    });
    expect(generator.generate).toHaveBeenCalledTimes(1);
  });

  it("regenerates while the title is already taken", () => {
    const generator = makeGenerator(["Mara", "Mara", "Orin"]);
    const draft = generateLocalDraft(generator, req(), new Set(["mara"]));
    expect(draft.title).toBe("Orin");
  });

  it("gives up after five more tries and keeps the last title", () => {
    const generator = makeGenerator(["Mara"]);
    const draft = generateLocalDraft(generator, req(), new Set(["mara"]));
    expect(draft.title).toBe("Mara");
    expect(generator.generate).toHaveBeenCalledTimes(6);
  });

  it("disambiguates a one-shot title when all six local attempts are banned", () => {
    const generator = {
      generate: vi.fn(() => ({
        title: "Moonlit Seal: A Classic Fantasy One-Shot",
        summary: "Summary",
        lore: "Old lore",
        labels: ["one-shot"],
      })),
      mapOutputToDraft: vi.fn(draftOf),
    } as any;
    const draft = generateLocalDraft(
      generator,
      req("one-shot"),
      new Set(["Moonlit Seal: A Classic Fantasy One-Shot"]),
    );
    expect(generator.generate).toHaveBeenCalledTimes(6);
    expect(draft.title).not.toBe("Moonlit Seal: A Classic Fantasy One-Shot");
    expect(draft.title.toLowerCase()).not.toContain("moonlit seal");
  });

  it("throws a clear error instead of returning a colliding title when all bounded one-shot candidates are banned", () => {
    const collidingTitle = "Moonlit Seal: A Classic Fantasy One-Shot";
    const generator = {
      generate: vi.fn(() => ({
        title: collidingTitle,
        summary: "Summary",
        lore: "Old lore",
        labels: ["one-shot"],
      })),
      mapOutputToDraft: vi.fn(draftOf),
    } as any;
    const allFallbacksBanned = new Set([
      collidingTitle,
      "An Uncharted Venture",
      "The Eleventh Hour",
      "Across the Quiet Frontier",
      "Matters Left Unsettled",
      "A Turn of Fortune",
      "The Unspoken Bargain",
      "Adventure Case",
    ]);

    expect(() =>
      generateLocalDraft(generator, req("one-shot"), allFallbacksBanned),
    ).toThrow(/Unable to generate a unique one-shot title/);
  });

  it("explains a language generator failure in plain words", () => {
    const generator = {
      generate: () => {
        throw new Error("boom");
      },
    } as any;
    expect(() =>
      generateLocalDraft(generator, req("language"), new Set()),
    ).toThrow(/could not produce a valid profile/);
  });

  it("rethrows other generator failures unchanged", () => {
    const failure = new Error("boom");
    const generator = {
      generate: () => {
        throw failure;
      },
    } as any;
    expect(() => generateLocalDraft(generator, req(), new Set())).toThrow(
      failure,
    );
  });
});
