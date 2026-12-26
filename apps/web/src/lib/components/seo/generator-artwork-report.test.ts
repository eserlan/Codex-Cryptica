import { expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  browserReporter,
  GeneratorArtworkReporter,
  getReportingBlockReasons,
  reportingAllowed,
} from "./generator-artwork-report";
import type { ArtworkCueDiagnostic } from "./generator-artwork-diagnostics";
import { featureFlags } from "#lib/stores/feature-flags.svelte";
import {
  captureGenerator,
  type PublicGeneratorBatch,
} from "./generator-artwork-subjects";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";

const fakeBusiness = {
  title: "Secret Name",
  content: "secret prompt",
  labels: ["Secret Name"],
  business: { identity: { type: "tavern" }, leadership: { role: "auditor" } },
} as unknown as GeneratorOutput;

const businessProject = captureGenerator(
  "business",
  { business: { genre: "Fantasy" } } as never,
  "Cyberpunk",
)!;

const npcOutput = {
  title: "Mara Venn",
  summary: "Guards the gate.",
  lore: "",
  content: "Mara Venn watches the gate.",
  labels: [],
} as unknown as GeneratorOutput;

function setup(assets = seedArtwork) {
  const post = vi.fn(async (_url: string, _opts: RequestInit) =>
    Response.json({ ok: true, key: "gap-1" }),
  );
  const enabled = vi.fn(async () => true);
  const catalogue = vi.fn(async () => assets);
  const wait = vi.fn(async () => {});
  const reporter = new GeneratorArtworkReporter({
    post,
    enabled,
    catalogue,
    wait,
    url: () => "https://worker.test",
  });
  const controller = new AbortController();
  const send = (
    run = {},
    batch: PublicGeneratorBatch = businessProject(fakeBusiness)!,
  ) => reporter.report(run, batch, controller.signal);
  return { send, reporter, controller, enabled, catalogue, post, wait };
}

it("posts ONLY gaps (missing/fallback/partial) to /api/artwork-gaps and skips exact matches", async () => {
  const { send, post } = setup();
  const exactNpc = captureGenerator(
    "npc",
    {
      npc: { theme: "Fantasy", role: "Guard", ancestry: "Human" },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Fantasy",
  )!(npcOutput)!;

  await send({}, exactNpc);
  expect(post).not.toHaveBeenCalled();

  const missingFarmer = captureGenerator(
    "npc",
    {
      npc: { theme: "Fantasy", role: "Farmer", ancestry: "Human" },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Fantasy",
  )!(npcOutput)!;

  const key = {};
  await Promise.all([send(key, missingFarmer), send(key, missingFarmer)]);
  expect(post).toHaveBeenCalledTimes(1);
  const [url, init] = post.mock.calls[0]!;
  expect(url).toBe("https://worker.test/api/artwork-gaps");
  expect(init).toMatchObject({
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  expect(JSON.parse(String(init.body))).toEqual({
    genre: "fantasy",
    type: "npc",
    requestedCues: ["farmer", "human"],
    demographicCues: [],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    matchedAssetId: null,
    outcome: "missing",
  });
  expect(init.body).not.toMatch(/mara|venn/i);
});

it("includes bounded identityHints on NPC partial/missing reports", async () => {
  const { reporter, post, controller } = setup();
  const apoloniaProject = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Contemporary",
        role: "Guard",
        nationality: "Filipino",
      },
      curatedSelections: { npc: { role: true, nationality: true } },
    } as never,
    "Contemporary",
  )!;
  const batch = apoloniaProject(npcOutput)!;
  await reporter.report({}, batch, controller.signal);
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(post.mock.calls[0]![1].body))).toEqual({
    genre: "contemporary",
    type: "npc",
    requestedCues: ["guard"],
    demographicCues: [],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    matchedAssetId: "npc-contemporary-guard-01",
    outcome: "partial",
    identityHints: { nationality: ["filipino"] },
  });
});

it("drops disabled, unavailable, unknown genre, empty cues, and aborted requests", async () => {
  const { send, reporter, enabled, catalogue, post, controller, wait } = setup(
    [],
  );
  enabled.mockResolvedValueOnce(false);
  await send();
  catalogue.mockRejectedValueOnce(Error("offline"));
  await send();
  await send(
    {},
    {
      genre: "Unknown Custom",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
  );
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: [], demographicCues: [] }],
    },
    controller.signal,
  );
  expect(post).not.toHaveBeenCalled();

  post
    .mockRejectedValueOnce(Error("lost"))
    .mockResolvedValueOnce(new Response(null, { status: 400 }));
  await send();
  expect(wait).not.toHaveBeenCalled();
  controller.abort();
  await send();
  expect(post).toHaveBeenCalledTimes(2);
});

it("retries only 429/503 responses and stops if disabled before retry", async () => {
  const { send, enabled, post, wait } = setup([]);
  post.mockImplementation(async () =>
    Response.json({ retryable: true }, { status: 503 }),
  );
  await send();
  expect(post).toHaveBeenCalledTimes(6);
  expect(wait).toHaveBeenCalledTimes(4);
  wait.mockImplementation(async () => {
    enabled.mockResolvedValue(false);
  });
  await send();
  expect(post).toHaveBeenCalledTimes(8);
});

it("suppresses reporting under Global Privacy Control, webdriver, offline, or non-allowlisted origins", () => {
  expect(
    reportingAllowed(
      { onLine: true, webdriver: false, globalPrivacyControl: false },
      "https://codexcryptica.com",
    ),
  ).toBe(true);
  expect(
    reportingAllowed(
      { onLine: true, webdriver: false, globalPrivacyControl: true },
      "https://codexcryptica.com",
    ),
  ).toBe(false);
  expect(
    reportingAllowed(
      { onLine: true, webdriver: true, globalPrivacyControl: false },
      "https://codexcryptica.com",
    ),
  ).toBe(false);
  expect(
    reportingAllowed(
      { onLine: false, webdriver: false, globalPrivacyControl: false },
      "https://codexcryptica.com",
    ),
  ).toBe(false);
  expect(
    reportingAllowed(
      { onLine: true, webdriver: false, globalPrivacyControl: false },
      "https://evil.example",
    ),
  ).toBe(false);
});

it("resolves runtime aliases before reporting gaps so mapped synonyms count as matched (#5991)", async () => {
  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => seedArtwork,
    aliases: async () => ({ watchman: "guard" }),
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        { type: "npc", cues: ["watchman", "human"], demographicCues: [] },
      ],
    },
    new AbortController().signal,
  );
  expect(post).not.toHaveBeenCalled();
});

it("classifies monster matches missing preferred or setting cues as partial and keeps runtime aliases without collapsing anatomy (#6002)", async () => {
  const mirageAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    id: "monster-fantasy-mirage-01",
    type: "monster" as const,
    genres: ["fantasy" as const],
    primaryCues: [
      "chimera",
      "large",
      "quadruped",
      "three-heads-total",
      "lioness-main-head",
      "ibex-shoulder-head",
      "serpent-headed-tail",
      "feline-forebody",
      "split-hind-hooves",
      "pale-feathered-spine",
      "amber-fur",
    ],
    settingCues: ["badlands"],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    featureCues: undefined,
    excludes: [],
  };

  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [mirageAsset],
    aliases: async () => ({ "arid-desert": "desert" }),
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "monster",
          cues: [
            "chimera",
            "large",
            "quadruped",
            "three-heads-total",
            "lioness-main-head",
            "ibex-shoulder-head",
            "serpent-headed-tail",
            "feline-forebody",
            "split-hind-hooves",
            "pale-feathered-spine",
            "arid-desert",
            "tawny-fur",
            "heat-shimmer",
          ],
          demographicCues: [],
        },
      ],
    },
    new AbortController().signal,
  );

  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toMatchObject({
    type: "monster",
    genre: "fantasy",
    matchedAssetId: "monster-fantasy-mirage-01",
    outcome: "partial",
  });
  expect(body.requestedCues).toContain("desert");
  expect(body.requestedCues).toContain("three-heads-total");
});

it("keeps categorized NPC feature/setting/mood/time cues out of requestedCues while forwarding them for matching", async () => {
  const nomadAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    id: "npc-cyberpunk-nomad-01",
    genres: ["cyberpunk" as const],
    primaryCues: ["nomad"],
    demographicCues: ["male", "adult"],
    featureCues: ["oil-stained"],
    settingCues: ["culvert"],
    moodCues: ["tense"],
    timeCues: ["night"],
  };

  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [nomadAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  const batch = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Nomad",
        background: "Nomad Convoy Kid",
      },
      curatedSelections: { npc: { role: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!({
    title: "Toma Zoric",
    summary: "A Nomad.",
    content: "Toma Zoric is a Nomad in a culvert.",
    labels: ["nomad"],
    visualCues: [
      "nomad",
      "male",
      "adult",
      "oil-stained",
      "culvert",
      "tense",
      "night",
    ],
    visualCueGroups: {
      primary: ["nomad"],
      demographics: ["male", "adult"],
      features: ["oil-stained"],
      setting: ["culvert"],
      mood: ["tense"],
      time: ["night"],
    },
  } as unknown as GeneratorOutput)!;

  await reporter.report({}, batch, new AbortController().signal);
  // Exact match on nomadAsset (primary, demographic, setting, mood, time all match)
  expect(post).not.toHaveBeenCalled();

  // NPC matching genre, primary, demographics, and identity classifies as "exact"
  // even when scene-level setting/mood/time cues differ from the asset.
  const mismatchedContextBatch = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Nomad",
        background: "Nomad Convoy Kid",
      },
      curatedSelections: { npc: { role: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!({
    title: "Toma Zoric",
    summary: "A Nomad.",
    content: "Toma Zoric is a Nomad in an alley.",
    labels: ["nomad"],
    visualCues: [
      "nomad",
      "male",
      "adult",
      "oil-stained",
      "alley",
      "ominous",
      "rain",
    ],
    visualCueGroups: {
      primary: ["nomad"],
      demographics: ["male", "adult"],
      features: ["oil-stained"],
      setting: ["alley"],
      mood: ["ominous"],
      time: ["rain"],
    },
  } as unknown as GeneratorOutput)!;

  await reporter.report(
    {},
    mismatchedContextBatch,
    new AbortController().signal,
  );
  expect(post).not.toHaveBeenCalled();

  // NPC missing a requested primary cue still classifies as "partial" with full categorized cues.
  const missingPrimaryBatch = captureGenerator(
    "npc",
    {
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Nomad",
        background: "Nomad Convoy Kid",
      },
      curatedSelections: { npc: { role: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!({
    title: "Toma Zoric",
    summary: "A Nomad hacker.",
    content: "Toma Zoric is a Nomad hacker in an alley.",
    labels: ["nomad"],
    visualCues: ["nomad", "hacker", "male", "adult", "oil-stained", "alley"],
    visualCueGroups: {
      primary: ["nomad", "hacker"],
      demographics: ["male", "adult"],
      features: ["oil-stained"],
      setting: ["alley"],
    },
  } as unknown as GeneratorOutput)!;

  await reporter.report({}, missingPrimaryBatch, new AbortController().signal);
  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toEqual({
    genre: "cyberpunk",
    type: "npc",
    requestedCues: ["nomad", "hacker"],
    demographicCues: ["male", "adult"],
    featureCues: ["oil-stained"],
    settingCues: ["alley"],
    moodCues: [],
    timeCues: [],
    matchedAssetId: "npc-cyberpunk-nomad-01",
    outcome: "partial",
  });
});

it("treats omitted human ancestry on human-tagged NPC assets as exact while still reporting missing demographicCues and location setting gaps as partial", async () => {
  const humanNomadAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    id: "npc-cyberpunk-human-nomad-01",
    genres: ["cyberpunk" as const],
    primaryCues: ["human", "nomad"],
    demographicCues: ["male"],
    featureCues: [],
    settingCues: ["culvert"],
    moodCues: [],
    timeCues: [],
  };
  const tavernAsset = {
    ...seedArtwork.find((a) => a.type === "location")!,
    id: "loc-cyberpunk-tavern-01",
    type: "location" as const,
    genres: ["cyberpunk" as const],
    primaryCues: ["tavern"],
    demographicCues: [],
    featureCues: undefined,
    settingCues: ["interior"],
    moodCues: ["quiet"],
    timeCues: ["night"],
  };

  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [humanNomadAsset, tavernAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  // Omitting "human" from primary on a "human"-tagged asset with matching demographics -> exact (no POST)
  await reporter.report(
    {},
    {
      genre: "Cyberpunk / Corporate",
      subjects: [
        {
          type: "npc",
          cues: ["nomad"],
          demographicCues: ["male"],
          settingCues: ["alley"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).not.toHaveBeenCalled();

  // Requesting an unconfirmed demographic cue ("adult") still reports "partial"
  await reporter.report(
    {},
    {
      genre: "Cyberpunk / Corporate",
      subjects: [
        {
          type: "npc",
          cues: ["nomad"],
          demographicCues: ["male", "adult"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(post.mock.calls[0]![1].body))).toMatchObject({
    type: "npc",
    matchedAssetId: "npc-cyberpunk-human-nomad-01",
    outcome: "partial",
    demographicCues: ["male", "adult"],
  });

  // Location subjects still honour evidence.coverage !== "complete" on setting mismatches
  await reporter.report(
    {},
    {
      genre: "Cyberpunk / Corporate",
      subjects: [
        {
          type: "location",
          cues: ["tavern"],
          demographicCues: [],
          settingCues: ["exterior"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(post.mock.calls[1]![1].body))).toMatchObject({
    type: "location",
    matchedAssetId: "loc-cyberpunk-tavern-01",
    outcome: "partial",
    settingCues: ["exterior"],
  });
});

it("normalizes aliases, deduplicates categorized NPC cues, truncates >8 features, and partitions location cues safely", async () => {
  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [],
    aliases: async () => ({
      "wire-specs": "wire-glasses",
      "back-alley": "alley",
    }),
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  await reporter.report(
    {},
    {
      genre: "Cyberpunk / Corporate",
      subjects: [
        {
          type: "npc",
          cues: ["corporate-agent"],
          demographicCues: ["female", "adult"],
          featureCues: [
            "corporate-agent",
            "wire-specs",
            "scarred",
            "hooded",
            "bearded",
            "chrome-jaw",
            "red-gloves",
            "ink-stained",
            "silver-ring",
            "torn-sleeve",
          ],
          settingCues: ["back-alley", "scarred"],
          moodCues: ["neon-lit"],
          timeCues: ["night"],
        },
        {
          type: "location",
          cues: ["tavern", "interior", "ominous", "night"],
          demographicCues: [],
        },
        {
          type: "location",
          cues: ["urban", "night"],
          demographicCues: [],
        },
      ],
    },
    new AbortController().signal,
  );

  expect(post).toHaveBeenCalledTimes(3);
  const npcBody = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(npcBody).toEqual({
    genre: "cyberpunk",
    type: "npc",
    requestedCues: ["corporate-agent"],
    demographicCues: ["female", "adult"],
    featureCues: [
      "wire-glasses",
      "scarred",
      "hooded",
      "bearded",
      "chrome-jaw",
      "red-gloves",
      "ink-stained",
      "silver-ring",
    ],
    settingCues: ["alley"],
    moodCues: ["neon-lit"],
    timeCues: ["night"],
    matchedAssetId: null,
    outcome: "missing",
  });

  const tavernBody = JSON.parse(String(post.mock.calls[1]![1].body));
  expect(tavernBody).toEqual({
    genre: "cyberpunk",
    type: "location",
    requestedCues: ["tavern"],
    demographicCues: [],
    featureCues: [],
    settingCues: ["interior"],
    moodCues: ["ominous"],
    timeCues: ["night"],
    matchedAssetId: null,
    outcome: "missing",
  });

  const urbanNightBody = JSON.parse(String(post.mock.calls[2]![1].body));
  expect(urbanNightBody).toEqual({
    genre: "cyberpunk",
    type: "location",
    requestedCues: ["urban", "night"],
    demographicCues: [],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    matchedAssetId: null,
    outcome: "missing",
  });
});

it("caps categorized cues before matching so an unpersisted 5th cue does not trigger a partial gap report", async () => {
  const nomadAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    id: "npc-cyberpunk-nomad-4settings",
    genres: ["cyberpunk" as const],
    primaryCues: ["nomad"],
    demographicCues: [],
    featureCues: [],
    settingCues: ["alley", "culvert", "market", "neon-street"],
    moodCues: [],
    timeCues: [],
  };
  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [nomadAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  await reporter.report(
    {},
    {
      genre: "Cyberpunk / Corporate",
      subjects: [
        {
          type: "npc",
          cues: ["nomad"],
          demographicCues: [],
          settingCues: ["alley", "culvert", "market", "neon-street", "rooftop"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).not.toHaveBeenCalled();
});

it("merges grouped location subject cues ahead of fallback partitioning, deduplicates, and caps at 8", async () => {
  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "location",
          cues: ["tavern", "interior", "ominous", "night"],
          demographicCues: [],
          settingCues: [
            "cellar",
            "tavern",
            "alley",
            "courtyard",
            "dock",
            "harbour",
            "attic",
            "stable",
            "bridge",
            "chapel",
          ],
          moodCues: ["tense", "eerie"],
          timeCues: ["dusk"],
        },
      ],
    },
    new AbortController().signal,
  );

  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toEqual({
    genre: "fantasy",
    type: "location",
    requestedCues: ["tavern"],
    demographicCues: [],
    featureCues: [],
    settingCues: [
      "cellar",
      "alley",
      "courtyard",
      "dock",
      "harbour",
      "attic",
      "stable",
      "bridge",
    ],
    moodCues: ["tense", "eerie", "ominous"],
    timeCues: ["dusk", "night"],
    matchedAssetId: null,
    outcome: "missing",
  });
});

it("classifies unmatched open NPC cues like warforged as partial (never exact) against guard/paladin assets", async () => {
  const { reporter, post, controller } = setup(seedArtwork);
  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["paladin", "warforged", "clockwork-driven", "honor-bound"],
          demographicCues: ["female"],
        },
      ],
    },
    controller.signal,
  );

  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toMatchObject({
    genre: "fantasy",
    type: "npc",
    requestedCues: ["paladin", "warforged", "clockwork-driven", "honor-bound"],
    demographicCues: ["female"],
    matchedAssetId: "npc-fantasy-guard-02",
    outcome: "partial",
  });
  expect(body.outcome).not.toBe("exact");
});

it("never classifies as exact when any requestedCue is absent from matchedAsset.primaryCues", async () => {
  const guardAsset = {
    ...seedArtwork.find((a) => a.id === "npc-fantasy-guard-02")!,
    primaryCues: ["paladin"],
    featureCues: ["scarred"],
  };
  const { reporter, post, controller } = setup([guardAsset]);

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["paladin", "scarred"],
          demographicCues: ["female"],
        },
      ],
    },
    controller.signal,
  );

  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toMatchObject({
    matchedAssetId: "npc-fantasy-guard-02",
    outcome: "partial",
    requestedCues: ["paladin", "scarred"],
  });
});

it("applies static ARTWORK_ALIASES in resolveEffectiveCues even when deps.aliases is omitted", async () => {
  const innkeeperAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    id: "npc-fantasy-innkeeper-01",
    genres: ["fantasy" as const],
    primaryCues: ["innkeeper", "human"],
    demographicCues: [],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
  };
  const { reporter, post, controller } = setup([innkeeperAsset]);

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["barkeep", "human"],
          demographicCues: [],
        },
      ],
    },
    controller.signal,
  );
  // Static alias barkeep -> innkeeper matches innkeeperAsset exactly
  expect(post).not.toHaveBeenCalled();

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["barkeep", "warforged"],
          demographicCues: [],
        },
      ],
    },
    controller.signal,
  );
  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body.requestedCues).toEqual(["innkeeper", "warforged"]);
});

it("handles >16 cues truncation, >64-char cue drop, and aborted AbortSignal safely", async () => {
  const { reporter, post } = setup([]);
  const tooManyCues = Array.from({ length: 20 }, (_, i) => `trait-${i}`);
  const oversizedCue = "x".repeat(65);

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: [oversizedCue, ...tooManyCues],
          demographicCues: [],
        },
      ],
    },
    new AbortController().signal,
  );

  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body.requestedCues).toHaveLength(16);
  expect(body.requestedCues).not.toContain(oversizedCue);

  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [
        {
          type: "npc",
          cues: [oversizedCue],
          demographicCues: [],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(1);

  const aborted = new AbortController();
  aborted.abort();
  await reporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [{ type: "npc", cues: ["warforged"], demographicCues: [] }],
    },
    aborted.signal,
  );
  expect(post).toHaveBeenCalledTimes(1);
});

it("keeps zero overhead when inspectEnabled is false and emits full diagnostic snapshots when enabled", async () => {
  const onDiagnostic = vi.fn<(s: ArtworkCueDiagnostic) => void>();
  const catalogue = vi.fn(async () => seedArtwork);
  const post = vi.fn(async () => new Response(null, { status: 204 }));
  const disabledReporter = new GeneratorArtworkReporter({
    enabled: async () => false,
    catalogue,
    post,
    url: () => "https://worker.test",
    wait: async () => {},
    inspectEnabled: () => false,
    onDiagnostic,
  });

  await disabledReporter.report(
    {},
    {
      genre: "Classic Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(catalogue).not.toHaveBeenCalled();
  expect(onDiagnostic).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();

  const enabledReporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue,
    post,
    url: () => "https://worker.test",
    wait: async () => {},
    inspectEnabled: () => true,
    onDiagnostic,
  });

  // Exact match
  await enabledReporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        { type: "npc", cues: ["guard", "human"], demographicCues: [] },
      ],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Fantasy", raw: { visualCues: ["guard", "human"] } },
  );
  expect(post).not.toHaveBeenCalled();
  expect(onDiagnostic).toHaveBeenLastCalledWith(
    expect.objectContaining({
      slug: "npc",
      postStatus: "skipped",
      postReason: "exact match",
      subjects: [
        expect.objectContaining({
          outcome: "exact",
          matchedAssetId: "npc-fantasy-human-fighter-01",
          postReason: "exact match",
        }),
      ],
    }),
  );

  // Successful 204 POST
  await enabledReporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        { type: "npc", cues: ["farmer", "human"], demographicCues: [] },
      ],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Fantasy", raw: { visualCues: ["farmer", "human"] } },
  );
  expect(onDiagnostic).toHaveBeenLastCalledWith(
    expect.objectContaining({
      postStatus: "sent",
      postReason: "POST sent (HTTP 204, attempt 1)",
      httpStatus: 204,
      attempts: 1,
    }),
  );
});

it("runs read-only matcher when telemetry is disabled, surfaces schema validation issues, and records run/HTTP/network skips and errors", async () => {
  const snapshots: ArtworkCueDiagnostic[] = [];
  let telemetryOn = false;
  const disabledReason = "artworkDemandTelemetry disabled";
  const post = vi.fn(async () => Response.json({}, { status: 429 }));
  const catalogue = vi.fn(async () => seedArtwork);
  const aliases = vi.fn(async () => undefined);
  const wait = vi.fn(async () => {});
  const enabled = vi.fn(async () => telemetryOn);

  const reporter = new GeneratorArtworkReporter({
    enabled,
    catalogue,
    aliases,
    post,
    url: () => "https://worker.test",
    wait,
    inspectEnabled: () => true,
    onDiagnostic: (s) => snapshots.push(s),
    resolveDisabledReason: () => disabledReason,
  });

  // 1. Telemetry disabled -> read-only match runs, zero POST
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        { type: "npc", cues: ["farmer", "human"], demographicCues: [] },
      ],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Fantasy", raw: { visualCues: ["farmer"] } },
  );
  expect(post).not.toHaveBeenCalled();
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "artworkDemandTelemetry disabled",
    subjects: [
      expect.objectContaining({
        outcome: "missing",
        requestedCues: ["farmer", "human"],
        postReason: "artworkDemandTelemetry disabled",
      }),
    ],
  });

  // 2. No surviving primary cues
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: [], demographicCues: [] }],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Fantasy", raw: {} },
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "no surviving primary cues",
  });

  // 3. Duplicate run & aborted
  telemetryOn = true;
  const dupKey = {};
  await reporter.report(
    dupKey,
    {
      genre: "Unknown Custom",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Unknown Custom", raw: {} },
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "unsupported genre (Unknown Custom)",
  });

  await reporter.report(
    dupKey,
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
    { slug: "npc", theme: "Fantasy", raw: {} },
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "duplicate run",
  });

  const aborted = new AbortController();
  aborted.abort();
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    aborted.signal,
    { slug: "npc", theme: "Fantasy", raw: {} },
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "aborted",
  });

  // 4. Catalogue null & throw
  catalogue.mockResolvedValueOnce(null as never);
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)?.postReason).toBe("catalogue unavailable");

  catalogue.mockRejectedValueOnce(new Error("offline"));
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)?.postReason).toBe("catalogue unavailable");

  // 5. Schema validation failure (monster invalid cue falls through to safeParse)
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        { type: "monster", cues: ["INVALID CUE!"], demographicCues: [] },
      ],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)?.postStatus).toBe("skipped");
  expect(snapshots.at(-1)?.postReason).toMatch(
    /^schema validation failed: requestedCues\.0:/,
  );

  // 6. 429 retry exhaustion
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "failed",
    postReason: "POST failed (HTTP 429, attempt 3)",
    httpStatus: 429,
    attempts: 3,
  });

  // 7. Network error & re-check disabled before attempt 2
  post.mockRejectedValueOnce(new Error("lost"));
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "failed",
    postReason: "POST failed (network error: lost, attempt 1)",
    attempts: 1,
  });

  post.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  wait.mockImplementationOnce(async () => {
    telemetryOn = false;
  });
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "skipped",
    postReason: "re-check disabled before attempt 2",
  });

  // 8. Unexpected error in aliases
  telemetryOn = true;
  aliases.mockRejectedValueOnce(new Error("bad json"));
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [{ type: "npc", cues: ["farmer"], demographicCues: [] }],
    },
    new AbortController().signal,
  );
  expect(snapshots.at(-1)).toMatchObject({
    postStatus: "failed",
    postReason: "unexpected error: bad json",
  });
});

it("reports specific reportingAllowed block reasons and surfaces refresh failure in browserReporter", async () => {
  expect(
    getReportingBlockReasons(
      { onLine: false, webdriver: true, globalPrivacyControl: true },
      "http://localhost:5173",
    ),
  ).toEqual([
    "origin not allowed (http://localhost:5173)",
    "offline",
    "webdriver",
    "GPC",
  ]);

  featureFlags.setOverride("artworkCueInspector", true);
  vi.stubGlobal("location", { origin: "https://staging.codexcryptica.com" });
  vi.stubGlobal("navigator", { onLine: true, webdriver: false });
  const refreshSpy = vi
    .spyOn(featureFlags, "refresh")
    .mockResolvedValueOnce(false);
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  const snapshots: ArtworkCueDiagnostic[] = [];
  try {
    const reporter = browserReporter({
      onDiagnostic: (s) => snapshots.push(s),
    });
    await reporter.report(
      {},
      {
        genre: "Fantasy",
        subjects: [
          { type: "npc", cues: ["guard", "human"], demographicCues: [] },
        ],
      },
      new AbortController().signal,
      { slug: "npc", theme: "Fantasy", raw: { visualCues: ["guard"] } },
    );
    expect(snapshots.at(-1)).toMatchObject({
      postStatus: "skipped",
      postReason: "feature flags refresh failed",
    });
  } finally {
    refreshSpy.mockRestore();
    featureFlags.clearOverride("artworkCueInspector");
    vi.unstubAllGlobals();
  }
});

it("reports unrequested non-human NPC portraits as partial while keeping requested ancestry and omitted human as exact", async () => {
  const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
  const orcNobleAsset = {
    ...structuredClone(baseNpc),
    id: "npc-fantasy-noble-official-orc-01",
    genres: ["fantasy" as const],
    primaryCues: ["noble", "official", "orc"],
    demographicCues: ["female", "adult"],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
  };
  const elfScholarAsset = {
    ...structuredClone(baseNpc),
    id: "npc-fantasy-scholar-elf-01",
    genres: ["fantasy" as const],
    primaryCues: ["scholar", "elf"],
    demographicCues: ["female", "adult"],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
  };
  const humanNobleAsset = {
    ...structuredClone(baseNpc),
    id: "npc-fantasy-human-noble-01",
    genres: ["fantasy" as const],
    primaryCues: ["human", "noble"],
    demographicCues: ["female", "adult"],
    featureCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
  };

  const post = vi.fn(async () => Response.json({ ok: true, key: "gap-1" }));
  const reporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [orcNobleAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });

  // 1. Role-only ["noble"] matching orc portrait -> POSTs "partial"
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["noble"],
          demographicCues: ["female", "adult"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(post.mock.calls[0]![1].body))).toMatchObject({
    type: "npc",
    requestedCues: ["noble"],
    demographicCues: ["female", "adult"],
    matchedAssetId: "npc-fantasy-noble-official-orc-01",
    outcome: "partial",
  });

  // 2. Explicitly requesting ["orc", "noble"] against the same orc portrait -> exact (no POST)
  await reporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["orc", "noble"],
          demographicCues: ["female", "adult"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(1);

  // 3. Second non-human ancestry ("elf") unrequested against role-only ["scholar"] -> POSTs "partial"
  const elfReporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [elfScholarAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });
  await elfReporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["scholar"],
          demographicCues: ["female", "adult"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(post.mock.calls[1]![1].body))).toMatchObject({
    type: "npc",
    requestedCues: ["scholar"],
    matchedAssetId: "npc-fantasy-scholar-elf-01",
    outcome: "partial",
  });

  // 4. Omitting "human" against a "human"-tagged noble portrait -> exact (no POST)
  const humanReporter = new GeneratorArtworkReporter({
    enabled: async () => true,
    catalogue: async () => [humanNobleAsset],
    post,
    url: () => "https://worker.test",
    wait: async () => {},
  });
  await humanReporter.report(
    {},
    {
      genre: "Fantasy",
      subjects: [
        {
          type: "npc",
          cues: ["noble"],
          demographicCues: ["female", "adult"],
        },
      ],
    },
    new AbortController().signal,
  );
  expect(post).toHaveBeenCalledTimes(2);
});
