import { expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "./generator-artwork-report";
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

  const missingBatch = captureGenerator(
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
    visualCues: ["nomad", "male", "adult", "oil-stained", "alley"],
    visualCueGroups: {
      primary: ["nomad"],
      demographics: ["male", "adult"],
      features: ["oil-stained"],
      setting: ["alley"],
    },
  } as unknown as GeneratorOutput)!;

  await reporter.report({}, missingBatch, new AbortController().signal);
  expect(post).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(post.mock.calls[0]![1].body));
  expect(body).toEqual({
    genre: "cyberpunk",
    type: "npc",
    requestedCues: ["nomad"],
    demographicCues: ["male", "adult"],
    featureCues: ["oil-stained"],
    settingCues: ["alley"],
    moodCues: [],
    timeCues: [],
    matchedAssetId: "npc-cyberpunk-nomad-01",
    outcome: "partial",
  });
});

it("normalizes aliases, deduplicates categorized NPC cues, truncates >4 features, and partitions location cues safely", async () => {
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
            "tattoos",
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
    featureCues: ["wire-glasses", "scarred", "hooded", "bearded"],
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
