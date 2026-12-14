import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { it, expect } from "vitest";
import { generatorDemand } from "@codex/adventure-artwork-engine";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { GENERATOR_SLUGS } from "./generator-slugs";
import {
  captureGenerator,
  capturePublicNpcIdentity,
} from "./generator-artwork-subjects";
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

it("projects local-only approved NPC identity handoffs for eligible public routes without altering captureGenerator or leaking PII", () => {
  for (const excludedSlug of [
    "settlement",
    "creature",
    "faction-roster",
    "personality",
    "origin-generator",
    "names",
    "fantasy-names",
    "adventure-generator",
  ] as const) {
    expect(
      capturePublicNpcIdentity(excludedSlug, forms as never, "Fantasy"),
    ).toBeUndefined();
  }

  const captureIdentity = capturePublicNpcIdentity(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Modern Conspiracy",
        background: "Forensic Accountant",
        nationality: "Filipino",
        location: "Manila",
        campaignContext: "corporate audit whistleblower",
      },
      curatedSelections: {
        npc: { background: true, nationality: true },
      },
    } as never,
    "Modern Conspiracy",
  )!;
  expect(captureIdentity).toBeDefined();

  const apoloniaOutput = {
    ...npcOut({
      title: "Apolonia Dizon",
      summary: "Raised in Manila, Apolonia audits offshore ledgers.",
      content:
        "Apolonia Dizon is a Filipino corporate forensic accountant from Manila.",
      visualCues: ["female", "adult"],
    }),
  };

  const projection = captureIdentity(apoloniaOutput)!;
  expect(projection.handoffs).toHaveLength(1);
  expect(projection.handoffs[0]!).toEqual({
    protocolVersion: 1,
    origin: "public-npc",
    nationality: { status: "explicit", values: ["filipino"] },
    culturalHeritage: { status: "unspecified", values: [] },
    visualAppearance: {
      complexion: { status: "unspecified", value: null },
      hairColour: { status: "unspecified", values: [] },
      hairTexture: { status: "unspecified", value: null },
    },
    fantasyAncestry: { status: "explicit", value: "human" },
    age: { status: "explicit", value: "adult" },
    genderPresentation: { status: "explicit", value: "female" },
    specificRole: { status: "unspecified", value: null },
    roleCandidates: [{ word: "forensic-accountant", source: "role" }],
    hasExcludedLocationContext: true,
  });
  expect(JSON.stringify(projection)).not.toMatch(
    /apolonia|dizon|manila|whistleblower/i,
  );

  // captureGenerator remains identical for existing telemetry callers.
  const legacyBatch = captureGenerator(
    "npc",
    {
      ...forms,
      npc: { theme: "Modern Conspiracy", role: "Guard", ancestry: "Elf" },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Modern Conspiracy",
  )!(apoloniaOutput)!;
  expect(Object.keys(legacyBatch).sort()).toEqual([
    "candidateBatches",
    "candidateEntries",
    "candidateType",
    "candidates",
    "genre",
    "subjects",
  ]);
});

it("extracts structured NPC slices for one-shot and business while dropping roleplay prose, names, and custom userText", () => {
  const oneShotIdentity = capturePublicNpcIdentity(
    "one-shot-adventure-generator",
    {
      ...forms,
      oneShot: { genre: "Fantasy", premise: "korean spy" },
    } as never,
    "Fantasy",
  )!;
  const oneShotProjection = oneShotIdentity({
    ...result,
    title: "Storm over Oakhaven",
    content: "They met two figures at the docks.",
    oneShot: {
      npcs: [
        {
          id: "n1",
          name: "Sora Kim",
          role: "Auditor",
          motivation: "Survive",
          knows: "Secret ledger",
          reaction: "Guarded",
          cues: "Japanese noble with pale complexion and braided silver hair",
          npcIdentity: {
            nationality: "Korean",
            culturalHeritage: ["Filipino", "Irish"],
            visualAppearance: {
              complexion: "olive",
              hairColour: ["black"],
              hairTexture: "wavy",
            },
          },
        },
      ],
    },
  } as unknown as GeneratorOutput)!;

  expect(oneShotProjection.handoffs).toHaveLength(1);
  // "Korean" was in userText ("korean spy") so it is blocked; prose in `cues` is ignored.
  expect(oneShotProjection.handoffs[0]!.nationality).toEqual({
    status: "unspecified",
    values: [],
  });
  expect(oneShotProjection.handoffs[0]!.culturalHeritage).toEqual({
    status: "explicit",
    values: ["filipino", "irish"],
  });
  expect(oneShotProjection.handoffs[0]!.visualAppearance).toEqual({
    complexion: { status: "explicit", value: "olive" },
    hairColour: { status: "explicit", values: ["black"] },
    hairTexture: { status: "explicit", value: "wavy" },
  });
  expect(oneShotProjection.handoffs[0]!.roleCandidates).toEqual([
    { word: "auditor", source: "role" },
  ]);
  expect(JSON.stringify(oneShotProjection)).not.toMatch(
    /sora|kim|japanese|braided|silver/i,
  );

  const bizIdentity = capturePublicNpcIdentity(
    "business",
    {
      ...forms,
      business: { genre: "Modern Conspiracy", location: "Manila" },
    } as never,
    "Modern Conspiracy",
  )!;
  const bizProjection = bizIdentity({
    ...result,
    title: "Dizon Holdings",
    content: "Corporate office.",
    business: {
      identity: { name: "Dizon Holdings", type: "Office" },
      leadership: {
        name: "Apolonia Dizon",
        role: "Forensic Accountant",
        trait: "Japanese-trained, curly red hair",
        npcIdentity: {
          nationality: "Filipino",
        },
      },
      staff: [{ name: "Marco", role: "Guard" }],
    },
  } as unknown as GeneratorOutput)!;

  expect(bizProjection.handoffs).toHaveLength(2);
  expect(bizProjection.handoffs[0]!.nationality).toEqual({
    status: "explicit",
    values: ["filipino"],
  });
  expect(bizProjection.handoffs[0]!.roleCandidates).toEqual([
    { word: "forensic-accountant", source: "role" },
  ]);
  expect(bizProjection.handoffs[0]!.hasExcludedLocationContext).toBe(true);
  expect(bizProjection.handoffs[1]!.specificRole).toEqual({
    status: "explicit",
    value: "guard",
  });
  expect(JSON.stringify(bizProjection)).not.toMatch(
    /apolonia|dizon|manila|marco|japanese|curly/i,
  );

  const dndIdentity = capturePublicNpcIdentity(
    "dnd-npc",
    {
      ...forms,
      npc: { ...forms.npc, location: "Manila" },
      dndNpc: {
        role: "Guard",
        race: "Elf",
        culturalHeritage: ["Celtic", "Nordic"],
      },
      curatedSelections: {
        dndNpc: { role: true, race: true, culturalHeritage: true },
      },
    } as never,
    "Fantasy",
  )!;
  const dndProjection = dndIdentity(npcOut())!;
  expect(dndProjection.handoffs[0]!.hasExcludedLocationContext).toBe(false);
  expect(dndProjection.handoffs[0]!.fantasyAncestry).toEqual({
    status: "explicit",
    value: "elf",
  });
  expect(dndProjection.handoffs[0]!.culturalHeritage).toEqual({
    status: "explicit",
    values: ["celtic", "nordic"],
  });
  expect(dndProjection.handoffs[0]!.nationality).toEqual({
    status: "unspecified",
    values: [],
  });

  const bbegIdentity = capturePublicNpcIdentity(
    "bbeg-generator",
    {
      ...forms,
      villain: { archetype: "Crime Lord", nationality: "Italian" },
      curatedSelections: {
        villain: { archetype: true, nationality: false },
      },
    } as never,
    "Modern Conspiracy",
  )!;
  const bbegProjection = bbegIdentity(npcOut())!;
  expect(bbegProjection.handoffs[0]!.roleCandidates).toEqual([
    { word: "crime-lord", source: "role" },
  ]);
  // Custom Own option nationality must stay blocked.
  expect(bbegProjection.handoffs[0]!.nationality).toEqual({
    status: "unspecified",
    values: [],
  });
});

it("attaches canonical NpcIdentityDemand onto eligible NPC subjects in captureGenerator without changing return keys", () => {
  const npcBatch = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Modern Conspiracy",
        role: "Guard",
        nationality: "Filipino",
        location: "Manila",
        campaignContext: "Secret Korean contact",
      },
      curatedSelections: { npc: { role: true, nationality: true } },
    } as never,
    "Modern Conspiracy",
  )!({
    ...result,
    title: "Apolonia Dizon",
    content: "Guards the archive.",
    npcIdentity: {
      culturalHeritage: ["Irish", "Korean"],
      visualAppearance: {
        complexion: "olive",
        hairColour: ["white", "black"],
        hairTexture: "coily",
      },
    },
  } as unknown as GeneratorOutput)!;

  expect(Object.keys(npcBatch).sort()).toEqual([
    "candidateBatches",
    "candidateEntries",
    "candidateType",
    "candidates",
    "genre",
    "subjects",
  ]);
  // Korean was echoed from userText ("Secret Korean contact") so it stays omitted.
  expect(npcBatch.subjects[0]!.npcIdentity).toEqual({
    version: 1,
    nationality: { status: "explicit", values: ["filipino"] },
    culturalHeritage: { status: "explicit", values: ["irish"] },
    complexion: { status: "explicit", value: "olive" },
    hairColour: { status: "explicit", values: ["black", "white"] },
    hairTexture: { status: "explicit", value: "coily" },
  });

  const bizBatch = captureGenerator(
    "business",
    {
      ...forms,
      business: { genre: "Fantasy", location: "Oakhaven" },
    } as never,
    "Fantasy",
  )!({
    ...result,
    title: "Guild",
    content: "Guildhall",
    business: {
      identity: { name: "Iron Guild", type: "Tavern" },
      leadership: {
        name: "Sora",
        role: "Guard",
        npcIdentity: { nationality: "Japanese" },
      },
    },
  } as unknown as GeneratorOutput)!;
  expect(bizBatch.subjects[0]!.type).toBe("location");
  expect(bizBatch.subjects[0]!.npcIdentity).toBeUndefined();
  expect(bizBatch.subjects[1]!.type).toBe("npc");
  expect(bizBatch.subjects[1]!.npcIdentity?.nationality).toEqual({
    status: "explicit",
    values: ["japanese"],
  });

  const oneShotBatch = captureGenerator(
    "one-shot-adventure-generator",
    {
      ...forms,
      oneShot: { genre: "Fantasy" },
    } as never,
    "Fantasy",
  )!({
    ...result,
    title: "Dockside",
    content: "Harbour watch",
    oneShot: {
      npcs: [
        { role: "Guard", npcIdentity: { nationality: "Kenyan" } },
        { role: "Merchant" },
      ],
    },
  } as unknown as GeneratorOutput)!;
  expect(oneShotBatch.subjects[0]!.npcIdentity?.nationality).toEqual({
    status: "explicit",
    values: ["kenyan"],
  });
  expect(oneShotBatch.subjects[1]!.npcIdentity?.nationality).toEqual({
    status: "unspecified",
    values: [],
  });
});

it("handles Svelte-style Proxy objects in curatedSelections without throwing DataCloneError", () => {
  const proxiedSelections = new Proxy(
    {
      npc: new Proxy({ role: true, ancestry: true }, {}),
      dndNpc: new Proxy({ role: false, race: false }, {}),
    },
    {},
  );
  const project = captureGenerator(
    "npc",
    {
      ...forms,
      npc: new Proxy(
        { theme: "Fantasy", role: "Guard", ancestry: "Half-Elf" },
        {},
      ),
      curatedSelections: proxiedSelections,
    } as never,
    "Fantasy",
  );
  expect(project).toBeTypeOf("function");
  const batch = project!({
    ...result,
    title: "Neri",
    content: "A soft-spoken half-elf guard.",
    labels: ["guard"],
    visualCues: ["woman", "adult", "half-elf", "guard"],
  });
  expect(batch?.subjects).toHaveLength(1);
});
