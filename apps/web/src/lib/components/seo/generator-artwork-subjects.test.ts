import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { it, expect } from "vitest";
import { generatorDemand } from "@codex/adventure-artwork-engine";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { GENERATOR_SLUGS } from "./generator-slugs";
import { captureGenerator } from "./generator-artwork-subjects";
import {
  isStreamableSlug,
  showsStagedProgress,
} from "./generator-page-generation";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
const forms = {
  npc: { theme: "Cyberpunk / Corporate", role: "Bartender" },
  dndNpc: { role: "Guard" },
  settlement: { genre: "Fantasy", size: "Village" },
  creature: { genre: "Classic Fantasy", category: "Natural Beast" },
  socialHub: { genre: "Fantasy", venueType: "Inn" },
  ship: { genre: "Sci-Fi" },
  dungeon: { genre: "Fantasy", purpose: "Temple & Shrine" },
  villain: { archetype: "Guard" },
  oneShot: { genre: "Fantasy" },
  business: { genre: "Fantasy" },
};
const result = {
  title: "Secret",
  content: "secret",
  labels: [],
  business: { identity: { type: "Inn" }, leadership: { role: "owner" } },
  oneShot: { npcs: [{ role: "Guard" }, { role: "Guard" }] },
} as unknown as GeneratorOutput;
it("audits every route against its live completion path and exercises every adapter", async () => {
  const matrix = readFileSync(
    new NodeURL(
      "../../../../../../docs/adventure-artwork-generators.md",
      import.meta.url,
    ),
    "utf8",
  );
  const rows = matrix
    .split("\n")
    .filter((l) => /^\| [a-z]/.test(l))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  expect(rows.map((r) => r[1])).toEqual([...GENERATOR_SLUGS]);
  const ready = await readyArtworkCatalogue([]);
  for (const [index, slug] of GENERATOR_SLUGS.entries()) {
    const row = rows[index];
    if (slug === "random") {
      expect(row[4]).toBe("Skip");
      continue;
    }
    expect(row[3]).toBe(
      showsStagedProgress(slug)
        ? "Staged"
        : isStreamableSlug(slug)
          ? "Streaming"
          : "Final",
    );
    const project = captureGenerator(slug, forms, "Fantasy");
    expect(row[4], slug).toBe(project ? "Assess" : "Skip");
    if (!project) continue;
    expect(project({ ...result, content: "" })).toBeUndefined();
    const batch = project(result)!;
    const observations = generatorDemand(ready, batch.genre, batch.subjects);
    expect(observations, slug).toHaveLength(1);
    expect(JSON.stringify(observations)).not.toContain("Secret");
  }
});
it("captures semantic options before the form changes and excludes absent structured cast", () => {
  const input = { ...forms, npc: { ...forms.npc } };
  const project = captureGenerator("npc", input, "Sci-Fi")!;
  input.npc.theme = "Modern";
  expect(project(result)?.genre).toBe("Cyberpunk / Corporate");
  expect(
    captureGenerator("one-shot-adventure-generator", forms, "Fantasy")!({
      ...result,
      oneShot: undefined,
    })?.subjects,
  ).toEqual([]);
});
it("uses the model's visual cues for the portrait and reviewed demand only", async () => {
  const ready = await readyArtworkCatalogue(seedArtwork);
  const input = { ...forms, dndNpc: { role: "Noble", race: "Human" } };
  const observe = (visualCues?: string[]) => {
    const batch = captureGenerator("dnd-npc", input, "Fantasy")!({
      ...result,
      title: "Lady Vess",
      labels: ["noble"],
      visualCues,
    })!;
    expect(batch.subjects[0]!.display?.subject.labels).toEqual(
      expect.arrayContaining(visualCues ?? []),
    );
    return generatorDemand(ready, batch.genre, batch.subjects)[0]!;
  };
  const female = observe(["female", "elderly", "silver-haired", "Vess"]);
  expect(female.demographicCues).toEqual(
    expect.arrayContaining(["female", "aged"]),
  );
  // Words outside the reviewed vocabulary, such as names, never leave the page.
  expect(JSON.stringify(female)).not.toMatch(/vess|silver/i);
  expect(observe().demographicCues).toEqual([]);
});

const npcForms = { npc: { theme: "Fantasy", role: "Guard" } } as never;
const npcOut = (extra: Partial<GeneratorOutput> = {}) =>
  ({
    title: "Mara Venn",
    summary: "A guard.",
    lore: "",
    content: "Mara Venn guards the gate.",
    labels: [],
    ...extra,
  }) as unknown as GeneratorOutput;

it("collects candidates only from the model's visual cues", () => {
  const capture = captureGenerator("npc", npcForms, "Fantasy")!;
  expect(
    capture(npcOut({ visualCues: ["female", "scarred", "long hair"] }))
      ?.candidates,
  ).toEqual(["scarred", "long-hair"]);
  // A word that only appears in labels or prose is never a candidate.
  expect(
    capture(npcOut({ labels: ["scarred"], content: "A scarred guard." }))
      ?.candidates,
  ).toEqual([]);
});

it("drops cue words that match the title or text the visitor typed", () => {
  const typed = captureGenerator(
    "npc",
    {
      npc: { theme: "Fantasy", role: "Guard", campaignContext: "scarred" },
    } as never,
    "Fantasy",
  )!;
  expect(
    typed(npcOut({ visualCues: ["scarred", "hooded", "mara"] }))?.candidates,
  ).toEqual(["hooded"]);
});

it("handles omitted ancestry on human-only themes cleanly and keeps custom background out of demand and candidates", async () => {
  const emptyReady = await readyArtworkCatalogue([]);
  const seedReady = await readyArtworkCatalogue(seedArtwork);
  const capture = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Modern Conspiracy",
        role: "Guard",
        ancestry: "Elf",
        background: "bearded weathered whistleblower",
      },
    } as never,
    "Modern Conspiracy",
  )!;
  const batch = capture(
    npcOut({
      labels: ["guard", "elderly"],
      visualCues: ["bearded", "hooded"],
    }),
  )!;
  // Stale ancestry from another theme is ignored on human-only themes, and
  // custom background text never leaks into fields, knownCues or candidates.
  expect(batch.subjects[0]!.fields).not.toContain("Elf");
  expect(batch.subjects[0]!.fields).not.toContain(
    "bearded weathered whistleblower",
  );
  expect(batch.candidates).toEqual(["hooded"]);
  const demand = generatorDemand(emptyReady, batch.genre, batch.subjects);
  expect(demand).toHaveLength(1);
  expect(demand[0]!.knownCues).toContain("guard");
  expect(demand[0]!.knownCues).not.toContain("elf");
  expect(demand[0]!.knownCues).not.toContain("bearded");
  expect(JSON.stringify(demand)).not.toContain("whistleblower");
  const seedDemand = generatorDemand(seedReady, batch.genre, batch.subjects);
  expect(JSON.stringify(seedDemand)).not.toContain("whistleblower");
});

it("extracts tagged structured roles from one-shot and business outputs while preserving location type for visual cues", () => {
  const oneShot = captureGenerator(
    "one-shot-adventure-generator",
    {
      ...forms,
      oneShot: { genre: "Fantasy", premise: "avoiding tax collector" },
    } as never,
    "Fantasy",
  )!;
  const oneShotBatch = oneShot({
    ...result,
    oneShot: {
      npcs: [{ role: "Guard" }, { role: "Auditor" }, { role: "Executive" }],
    },
    visualCues: ["scarred", "hooded", "tapping-teeth"],
  } as unknown as GeneratorOutput)!;
  expect(oneShotBatch.candidateType).toBe("npc");
  expect(oneShotBatch.candidateEntries).toEqual([
    { word: "auditor", source: "role" },
    { word: "executive", source: "role" },
    { word: "scarred", source: "visual-cue" },
    { word: "hooded", source: "visual-cue" },
  ]);
  expect(oneShotBatch.candidateBatches).toEqual([
    {
      type: "npc",
      entries: [
        { word: "auditor", source: "role" },
        { word: "executive", source: "role" },
        { word: "scarred", source: "visual-cue" },
        { word: "hooded", source: "visual-cue" },
      ],
    },
  ]);

  const biz = captureGenerator(
    "business",
    { ...forms, business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const bizRoleBatch = biz({
    ...result,
    business: {
      identity: { type: "Guildhall" },
      leadership: { role: "Auditor" },
      staff: [{ role: "Guard" }, { role: "Steward" }],
    },
    visualCues: ["obsidian"],
  } as unknown as GeneratorOutput)!;
  expect(bizRoleBatch.candidateType).toBe("npc");
  expect(bizRoleBatch.candidateEntries[0]).toEqual({
    word: "auditor",
    source: "role",
  });
  expect(bizRoleBatch.candidateBatches).toEqual([
    {
      type: "npc",
      entries: [
        { word: "auditor", source: "role" },
        { word: "steward", source: "role" },
      ],
    },
    {
      type: "location",
      entries: [{ word: "obsidian", source: "visual-cue" }],
    },
  ]);

  const bizCueOnly = biz({
    ...result,
    business: {
      identity: { type: "Inn" },
      leadership: { role: "Guard" },
    },
    visualCues: ["obsidian"],
  } as unknown as GeneratorOutput)!;
  expect(bizCueOnly.candidateType).toBe("location");
  expect(bizCueOnly.candidateEntries).toEqual([
    { word: "obsidian", source: "visual-cue" },
  ]);
  expect(bizCueOnly.candidateBatches).toEqual([
    {
      type: "location",
      entries: [{ word: "obsidian", source: "visual-cue" }],
    },
  ]);
});

it("captures curated NPC/D&D/BBEG dropdown selections while blocking custom Own option and campaignContext", () => {
  const curatedNpc = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Netrunner",
        ancestry: "Synthetic Android",
      },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!;
  expect(curatedNpc(npcOut())?.candidateEntries).toEqual([
    { word: "netrunner", source: "role" },
    { word: "synthetic-android", source: "ancestry" },
  ]);

  const customMatchingBuiltIn = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Netrunner",
        ancestry: "Synthetic Android",
      },
      curatedSelections: { npc: { role: false, ancestry: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!;
  expect(
    customMatchingBuiltIn(npcOut({ visualCues: ["netrunner", "hooded"] }))
      ?.candidateEntries,
  ).toEqual([
    { word: "synthetic-android", source: "ancestry" },
    { word: "hooded", source: "visual-cue" },
  ]);

  const unconfirmedProvenance = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Netrunner",
        ancestry: "Synthetic Android",
      },
    } as never,
    "Cyberpunk / Corporate",
  )!;
  expect(
    unconfirmedProvenance(npcOut({ visualCues: ["netrunner", "hooded"] }))
      ?.candidateEntries,
  ).toEqual([{ word: "hooded", source: "visual-cue" }]);

  const customNpc = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Shadow Auditor",
        ancestry: "Starborn",
      },
      curatedSelections: { npc: { role: false, ancestry: false } },
    } as never,
    "Cyberpunk / Corporate",
  )!;
  expect(
    customNpc(npcOut({ visualCues: ["shadow-auditor", "starborn", "hooded"] }))
      ?.candidateEntries,
  ).toEqual([{ word: "hooded", source: "visual-cue" }]);

  const dndCurated = captureGenerator(
    "dnd-npc",
    {
      ...forms,
      dndNpc: { role: "Guard", race: "Aasimar", campaignContext: "aasimar" },
      curatedSelections: { dndNpc: { role: true, race: true } },
    } as never,
    "Fantasy",
  )!;
  expect(dndCurated(npcOut())?.candidateEntries).toEqual([]);

  const dndUncapturedContext = captureGenerator(
    "dnd-npc",
    {
      ...forms,
      dndNpc: { role: "Guard", race: "Aasimar" },
      curatedSelections: { dndNpc: { role: true, race: true } },
    } as never,
    "Fantasy",
  )!;
  expect(dndUncapturedContext(npcOut())?.candidateEntries).toEqual([
    { word: "aasimar", source: "ancestry" },
  ]);

  const villainCurated = captureGenerator(
    "bbeg-generator",
    {
      ...forms,
      villain: { archetype: "Crime Lord" },
      curatedSelections: { villain: { archetype: true } },
    } as never,
    "Fantasy",
  )!;
  expect(villainCurated(npcOut())?.candidateEntries).toEqual([
    { word: "crime-lord", source: "role" },
  ]);

  const villainRandom = captureGenerator(
    "bbeg-generator",
    {
      ...forms,
      villain: { archetype: "Random" },
    } as never,
    "Fantasy",
  )!;
  expect(villainRandom(npcOut())?.candidateEntries).toEqual([]);
});

it("drops generated character names leaked into one-shot and business model roles", () => {
  const oneShot = captureGenerator(
    "one-shot-adventure-generator",
    { ...forms, oneShot: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const oneShotBatch = oneShot({
    ...result,
    title: "Shadow over Valen",
    content: "They met Kestrel by the docks.\n### Mira — auditor",
    oneShot: {
      npcs: [
        { name: "Mira Vance", role: "Mira" },
        { name: "Dorian", role: "Kestrel" },
        { name: "Valen", role: "Valen" },
        { name: "Thorne", role: "auditor" },
      ],
    },
    visualCues: ["scarred"],
  } as unknown as GeneratorOutput)!;
  expect(oneShotBatch.candidateEntries).toEqual([
    { word: "auditor", source: "role" },
    { word: "scarred", source: "visual-cue" },
  ]);

  const biz = captureGenerator(
    "business",
    { ...forms, business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const bizBatch = biz({
    ...result,
    content: "They asked Orin for credit.\n**Mira** (executive)",
    business: {
      identity: { name: "Sable Ledger", type: "Guildhall" },
      leadership: { name: "Mira", role: "Mira" },
      staff: [
        { name: "Orin", role: "Orin" },
        { name: "Vance", role: "executive" },
      ],
      relationships: [{ name: "Corvus", role: "broker" }],
    },
  } as unknown as GeneratorOutput)!;
  expect(bizBatch.candidateEntries).toEqual([
    { word: "executive", source: "role" },
  ]);
});
