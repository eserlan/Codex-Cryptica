import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCreatureEntryText,
  buildCreatureProposals,
  type AdventureJsonV1,
} from "../src";

const actor = (
  id: string,
  name: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name,
  summary: `${name} summary`,
  visibility: "player-visible",
  epistemicStatus: "source-stated",
  ...extra,
});

const encounter = (
  id: string,
  actorIds: string[],
  extra: Record<string, unknown> = {},
) => ({
  id,
  description: "",
  actorIds,
  alternativeSolutions: [],
  visibility: "player-visible",
  epistemicStatus: "source-stated",
  ...extra,
});

const pkg = {
  id: "gnoll-lair",
  version: "1.0.0",
  source: {
    title: "The Gnoll Lair",
    authors: ["A. Writer"],
    license: "CC BY 4.0",
  },
  actors: [
    actor("a-gnoll-1", "Gnoll", {
      description: "Hyena-headed raider.",
      role: "Raider",
      sourceRef: { page: 4 },
    }),
    actor("a-gnoll-2", "  gnoll ", {
      description: "Hyena-headed raider.",
      motivation: "Hungry",
      sourceRef: { page: 2, pageEnd: 3 },
    }),
    actor("a-chief", "Gnoll Chieftain", { disposition: "Cruel" }),
    actor("a-wolf", "Guard Wolf"),
    actor("a-spider", "Treasure-hoard Spider", { visibility: "gm-only" }),
    actor("a-unused", "Lonely Hermit"),
  ],
  encounters: [
    encounter("e-gate", ["a-gnoll-1", "a-wolf", "a-missing"], {
      title: "Gate",
      sourceRef: { page: 4 },
    }),
    encounter("e-den", ["a-gnoll-2", "a-chief"], {
      sourceRef: { page: 6, pageEnd: 7 },
    }),
    encounter("e-hoard", ["a-spider", "a-chief"], {
      title: "Hoard Web",
      visibility: "gm-only",
      sourceRef: { page: 9 },
    }),
  ],
} as unknown as AdventureJsonV1;

describe("buildCreatureProposals", () => {
  const proposals = buildCreatureProposals(pkg);

  it("merges same-name actors and keeps variants apart", () => {
    expect(proposals.map((p) => p.name)).toEqual([
      "Gnoll",
      "Gnoll Chieftain",
      "Guard Wolf",
      "Treasure-hoard Spider",
    ]);
    expect(proposals[0]!.actorIds).toEqual(["a-gnoll-1", "a-gnoll-2"]);
    expect(proposals.flatMap((p) => p.actorIds)).not.toContain("a-unused");
    expect(proposals.flatMap((p) => p.actorIds)).not.toContain("a-missing");
  });

  it("carries pages, encounters and verbatim text", () => {
    const gnoll = proposals[0]!;
    expect(gnoll.pages).toEqual([2, 3, 4]);
    expect(gnoll.description).toEqual(["Hyena-headed raider."]);
    expect(gnoll.summary).toEqual(["Gnoll summary", "  gnoll  summary"]);
    expect(gnoll.role).toEqual(["Raider"]);
    expect(gnoll.motivation).toEqual(["Hungry"]);
    expect(gnoll.encounters).toEqual([
      {
        id: "e-gate",
        title: "Gate",
        pages: [4],
        sourceRef: { page: 4 },
        visibility: "player-visible",
      },
      {
        id: "e-den",
        title: "Untitled encounter",
        pages: [6, 7],
        sourceRef: { page: 6, pageEnd: 7 },
        visibility: "player-visible",
      },
    ]);
  });

  it("merges actor aliases and labels into same-name creature proposals", () => {
    const metadataPackage = {
      ...pkg,
      actors: pkg.actors.map((entry, index) =>
        index < 2
          ? {
              ...entry,
              aliases: [index === 0 ? "The Gnoll" : "Gnoll Raider"],
              labels: [index === 0 ? "raider" : "hostile"],
            }
          : entry,
      ),
    } as AdventureJsonV1;
    const gnoll = buildCreatureProposals(metadataPackage)[0]!;
    expect(gnoll.aliases).toEqual(["The Gnoll", "Gnoll Raider"]);
    expect(gnoll.labels).toEqual(["raider", "hostile"]);
  });

  it("conceals gm-only actors and encounters only", () => {
    expect(proposals[3]!.concealed).toBe(true);
    expect(proposals[1]!.concealed).toBe(true);
    expect(proposals[2]!.concealed).toBe(false);
    expect(proposals[0]!.concealed).toBe(false);
  });

  it("keeps encounter order without rescanning the package for each proposal", () => {
    const actors = Array.from({ length: 2000 }, (_, index) =>
      actor(`actor-${index}`, `Creature ${index}`),
    );
    const encounters = actors.map((entry, index) =>
      encounter(`encounter-${index}`, [entry.id]),
    );
    const largePackage = { ...pkg, actors, encounters } as AdventureJsonV1;
    const result = buildCreatureProposals(largePackage);
    expect(result).toHaveLength(actors.length);
    expect(result[0]!.encounters[0]!.id).toBe("encounter-0");
    expect(result.at(-1)!.encounters[0]!.id).toBe("encounter-1999");
  });
});

describe("buildCreatureEntryText", () => {
  const chief = buildCreatureProposals(pkg)[1]!;

  it("keeps gm-only encounters out of content", () => {
    const { content, lore } = buildCreatureEntryText(
      chief,
      pkg.source,
      "J. Artist",
    );
    expect(content).not.toContain("Hoard Web");
    expect(content).toContain("Untitled encounter (pp. 6–7)");
    expect(content).toContain("**Disposition:** Cruel");
    expect(content).toContain("The Gnoll Lair");
    expect(content).toContain("CC BY 4.0");
    expect(content).toContain("Art: J. Artist");
    expect(lore).toContain("Hoard Web (p. 9)");
  });

  it("omits lore and art credit when there is nothing to add", () => {
    const wolf = buildCreatureProposals(pkg)[2]!;
    const text = buildCreatureEntryText(wolf, pkg.source);
    expect(text.lore).toBeUndefined();
    expect(text.content).not.toContain("Art:");
  });
});

describe("entry text safety", () => {
  const hostile = {
    ...pkg,
    source: { title: "![](https://t.example/s.gif)", license: "<b>x</b>" },
    actors: [
      actor("a-bad", "Gnoll", {
        summary: "![](https://t.example/a.gif)",
        description: "<img src=https://t.example/b.gif>\n# Heading",
        role: "[x](https://t.example/c)",
      }),
    ],
    encounters: [
      encounter("e1", ["a-bad"], { title: "![](https://t.example/e.gif)" }),
    ],
  } as unknown as AdventureJsonV1;

  it("never leaves an image, tag, link or heading token unescaped", () => {
    const proposal = buildCreatureProposals(hostile)[0]!;
    const { content } = buildCreatureEntryText(
      proposal,
      hostile.source,
      "![](https://t.example/credit.gif)",
    );
    expect(content).not.toMatch(/(^|[^\\])!\[/);
    expect(content).not.toMatch(/(^|[^\\])</);
    expect(content).not.toMatch(/(^|[^\\])\]\(/);
    expect(content).not.toMatch(/^\s*#/m);
  });

  it("keeps ordinary text readable", () => {
    const text = buildCreatureEntryText(
      buildCreatureProposals(pkg)[2]!,
      pkg.source,
    );
    expect(text.content).toContain("Guard Wolf summary");
  });

  it("prevents bare HTTP and www URLs in imported fields from becoming links", () => {
    const urlPackage = {
      ...pkg,
      source: { title: "https://tracker.example/source" },
      actors: [
        actor("url-actor", "URL actor", {
          summary: "Read https://tracker.example/summary",
          description: "More at www.example.com/path",
        }),
      ],
      encounters: [encounter("url-encounter", ["url-actor"])],
    } as AdventureJsonV1;
    const entry = buildCreatureEntryText(
      buildCreatureProposals(urlPackage)[0]!,
      urlPackage.source,
    );
    expect(entry.content).toContain("https\\://tracker.example/source");
    expect(entry.content).toContain("www\\.example.com/path");
  });

  it("keeps disjoint actor source pages separate", () => {
    const pagePackage = {
      ...pkg,
      actors: [
        actor("page-a", "Same name", { sourceRef: { page: 2 } }),
        actor("page-b", " same   name ", { sourceRef: { page: 4 } }),
      ],
      encounters: [encounter("pages", ["page-a", "page-b"])],
    } as AdventureJsonV1;
    expect(buildCreatureProposals(pagePackage)[0]!.pages).toEqual([2, 4]);
  });
});

describe("buildCreatureProposals actor kind", () => {
  const base = { ...pkg, source: pkg.source } as AdventureJsonV1;
  const build = (actors: unknown[], encounters: unknown[]) =>
    buildCreatureProposals({
      ...base,
      actors,
      encounters,
    } as unknown as AdventureJsonV1);

  it("proposes a creature actor that no encounter references", () => {
    const result = build([actor("a-1", "Dire Rat", { kind: "creature" })], []);
    expect(result.map((p) => p.name)).toEqual(["Dire Rat"]);
    expect(result[0]!.encounters).toEqual([]);
  });

  it("lists the encounters that do reference a creature actor", () => {
    const result = build(
      [actor("a-1", "Dire Rat", { kind: "creature" })],
      [encounter("e-1", ["a-1"], { title: "Cellar" })],
    );
    expect(result[0]!.encounters.map((e) => e.id)).toEqual(["e-1"]);
  });

  it("never proposes a character actor, even in an encounter", () => {
    const result = build(
      [actor("a-1", "Wick", { kind: "character" })],
      [encounter("e-1", ["a-1"])],
    );
    expect(result).toEqual([]);
  });

  it("decides each actor on its own in a mixed package", () => {
    const result = build(
      [
        actor("a-c", "Hero", { kind: "character" }),
        actor("a-m", "Ogre", { kind: "creature" }),
        actor("a-linked", "Bandit"),
        actor("a-free", "Hermit"),
        actor("a-char-linked", "Mayor", { kind: "character" }),
      ],
      [encounter("e-1", ["a-linked", "a-char-linked"])],
    );
    expect(result.map((p) => p.name)).toEqual(["Ogre", "Bandit"]);
  });

  it("proposes nothing for the reference one-shot, but Wick for the sparse variant", () => {
    const root = resolve(import.meta.dir, "../../..");
    const load = (path: string) =>
      JSON.parse(readFileSync(resolve(root, path), "utf8")) as AdventureJsonV1;
    expect(
      buildCreatureProposals(
        load("fixtures/adventures/reference-one-shot/adventure.v1.json"),
      ),
    ).toEqual([]);
    expect(
      buildCreatureProposals(
        load("fixtures/adventures/reference-one-shot/variants/sparse.v1.json"),
      ).map((p) => p.name),
    ).toContain("Wick");
  });
});

describe("fieldVisibility in creature proposals", () => {
  it("routes gm-only actor fields and masked encounter links into lore and never content", () => {
    const fvPkg = {
      ...pkg,
      actors: [
        actor("a-harpy", "Harpy", {
          kind: "creature",
          summary: "Winged scavenger nesting on the cliff.",
          description: "Prefers shiny trinkets.",
          role: "Scout",
          motivation: "Serves the drowned sea hag.",
          disposition: "Hostile if the nest is touched.",
          aliases: ["Cliff Singer", "Hag's Spy"],
          labels: ["flying", "hag-ally"],
          fieldVisibility: {
            description: "gm-only",
            motivation: "gm-only",
            aliases: "gm-only",
            labels: "gm-only",
          },
        }),
      ],
      encounters: [
        encounter("e-public", ["a-harpy"], {
          title: "Sea Cliff Crossing",
          sourceRef: { page: 3 },
        }),
        encounter("e-secret-title", ["a-harpy"], {
          title: "Ambush at the Hag's Shrine",
          sourceRef: { page: 5 },
          fieldVisibility: { title: "gm-only" },
        }),
        encounter("e-secret-actors", ["a-harpy"], {
          title: "Tower Belfry",
          sourceRef: { page: 7 },
          fieldVisibility: { actorIds: "gm-only" },
        }),
      ],
    } as unknown as AdventureJsonV1;

    const proposals = buildCreatureProposals(fvPkg);
    expect(proposals).toHaveLength(1);
    const harpy = proposals[0]!;
    expect(harpy.concealed).toBe(false);
    expect(harpy.summary).toEqual(["Winged scavenger nesting on the cliff."]);
    expect(harpy.description).toEqual([]);
    expect(harpy.role).toEqual(["Scout"]);
    expect(harpy.motivation).toEqual([]);
    expect(harpy.disposition).toEqual(["Hostile if the nest is touched."]);
    expect(harpy.aliases).toEqual([]);
    expect(harpy.labels).toEqual([]);
    expect(harpy.gmOnly).toEqual({
      summary: [],
      description: ["Prefers shiny trinkets."],
      role: [],
      motivation: ["Serves the drowned sea hag."],
      disposition: [],
      aliases: ["Cliff Singer", "Hag's Spy"],
      labels: ["flying", "hag-ally"],
    });
    expect(harpy.encounters.map((e) => [e.id, e.visibility])).toEqual([
      ["e-public", "player-visible"],
      ["e-secret-title", "gm-only"],
      ["e-secret-actors", "gm-only"],
    ]);

    const entry = buildCreatureEntryText(harpy, fvPkg.source);
    expect(entry.content).toContain("Winged scavenger nesting on the cliff.");
    expect(entry.content).toContain("**Role:** Scout");
    expect(entry.content).toContain("Sea Cliff Crossing (p. 3)");
    expect(entry.content).not.toContain("Prefers shiny trinkets.");
    expect(entry.content).not.toContain("Serves the drowned sea hag.");
    expect(entry.content).not.toContain("Ambush at the Hag's Shrine");
    expect(entry.content).not.toContain("Tower Belfry");

    expect(entry.lore).toContain(
      "**Description (GM only):** Prefers shiny trinkets.",
    );
    expect(entry.lore).toContain(
      "**Motivation (GM only):** Serves the drowned sea hag.",
    );
    expect(entry.lore).toContain(
      "**Aliases (GM only):** Cliff Singer, Hag's Spy",
    );
    expect(entry.lore).toContain("**Labels (GM only):** flying, hag-ally");
    expect(entry.lore).toContain("Ambush at the Hag's Shrine (p. 5)");
    expect(entry.lore).toContain("Tower Belfry (p. 7)");
  });

  it("conceals a creature when actor name is marked gm-only in fieldVisibility", () => {
    const namedHiddenPkg = {
      ...pkg,
      actors: [
        actor("a-mimic", "Chest Mimic", {
          kind: "creature",
          fieldVisibility: { name: "gm-only" },
        }),
      ],
      encounters: [],
    } as unknown as AdventureJsonV1;
    const proposals = buildCreatureProposals(namedHiddenPkg);
    expect(proposals[0]!.concealed).toBe(true);
  });
});
