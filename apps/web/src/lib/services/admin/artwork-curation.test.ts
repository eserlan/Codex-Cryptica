import { describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { ARTWORK_MATCHER_VERSION } from "@codex/adventure-artwork-engine/demand";
import {
  buildArtworkBacklog,
  legacyUnknownIdentityContext,
  readyArtworkCatalogue,
  representativeIdentityContext,
  requestedIdentityContext,
  type ArtProposal,
  type DemandOpportunity,
  type IdentityDemandGap,
} from "@codex/adventure-artwork-engine/curation";
import { NpcIdentityCandidateSchema } from "schema";
import {
  formatIdentityContextLines,
  identityGapToProposal,
} from "./artwork-identity-curation";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  type ArtworkVocabularyFacet,
} from "@codex/adventure-artwork-engine/vocabulary";
import type { EnvironmentState } from "./artwork-vocabulary";
import {
  ArtworkCurationService,
  GENERATE_CLIENT_TIMEOUT_MS,
  IDENTITY_CLIENT_TIMEOUT_MS,
  base64ToBlob,
  checkCatalogueEntry,
  housePrompt,
  loadVocabularyTarget,
  nextFreeId,
  opportunityToProposal,
  orientationFor,
  planNpcHousePrompt,
  catalogueEntry,
  resolveVocabularyTarget,
  type PublishedVariant,
} from "./artwork-curation";
import {
  clearStoredStudioIdentity,
  defaultIdentityReview,
  identityContextDigest,
  readStoredStudioIdentity,
  toIntendedIdentityProvenance,
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
  writeStoredStudioIdentity,
} from "./artwork-studio-identity";
import { AdminConsoleError } from "./admin-console";
import {
  formatAdminFailure,
  formatGenerationFailure,
} from "./artwork-studio-errors";
import {
  coverCrop,
  encodeVariants,
  encodeWithinBudget,
  WebpUnsupportedError,
} from "./webp-variants";

const proposal = (overrides: Partial<ArtProposal> = {}): ArtProposal => ({
  key: "npc:fantasy:smith:smith:female",
  type: "npc",
  genre: "fantasy",
  archetype: "smith",
  action: "generate",
  review: "approved",
  unmetObservations: 9,
  coverableObservations: 9,
  remainingObservations: 0,
  distinctSignatures: 2,
  lastSeenAt: "2026-12-01T10:00:00.000Z",
  requiredPrimary: ["smith"],
  requiredDemographic: ["female"],
  optionalCues: [],
  evidenceSignatures: [],
  existingArchetypeAssetIds: [],
  variantSearchLimited: false,
  brief: { prompt: "x", rationale: "y" },
  ...overrides,
});

const published = (
  variant: "preview" | "display",
  width: number,
  height: number,
): PublishedVariant => ({
  key: `adventure-artwork/npc-fantasy-smith-01-${variant}-abcdef123456.webp`,
  url: `https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-smith-01-${variant}-abcdef123456.webp`,
  sha256: "abcdef123456".padEnd(64, "0"),
  bytes: 20_000,
  width,
  height,
  existed: false,
});

describe("house prompt", () => {
  it("uses the diversity-driven portrait format for NPCs without bust boilerplate", () => {
    const npcPrompt = housePrompt(proposal());
    expect(npcPrompt).toContain(
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: female smith",
    );
    expect(npcPrompt).toContain(
      "cohesive fantasy palette. No text, watermarks, borders or UI.",
    );
    expect(npcPrompt).not.toContain("expressive bust or half-body");

    const planned0 = planNpcHousePrompt(proposal(), {
      catalogue: seedArtwork,
      variantIndex: 0,
    });
    const planned1 = planNpcHousePrompt(proposal(), {
      catalogue: seedArtwork,
      variantIndex: 1,
    });
    expect(planned0.prompt).toBe(
      housePrompt(proposal(), { catalogue: seedArtwork, variantIndex: 0 }),
    );
    expect(planned1.plan.composition).not.toEqual(planned0.plan.composition);
    expect(planned1.prompt).not.toBe(planned0.prompt);
  });

  it("uses full-body creature framing for monsters instead of NPC bust copy", () => {
    const prompt = housePrompt(
      proposal({
        type: "monster",
        archetype: "dragon",
        requiredPrimary: ["dragon"],
        requiredDemographic: [],
        optionalCues: ["cave"],
      }),
    );
    expect(prompt).toBe(
      "Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette: dragon, cave. Atmospheric lighting, cohesive fantasy palette. No text, watermarks, borders or UI.",
    );
    expect(prompt).not.toContain("expressive bust or half-body");
    expect(orientationFor("monster")).toBe("portrait");
  });

  it("uses the 16:9 format for places and adds the common context", () => {
    const prompt = housePrompt(
      proposal({
        type: "location",
        genre: "science-fiction",
        requiredPrimary: ["space-station"],
        requiredDemographic: [],
        optionalCues: ["night", "ominous"],
      }),
    );
    expect(prompt).toBe(
      "Painterly tabletop RPG environment illustration, wide 16:9 scene: space station, night, ominous. Atmospheric lighting, cohesive science fiction palette. No text, watermarks, borders or UI.",
    );
  });
});

describe("nextFreeId", () => {
  it("takes the first free number and the catalogue prefix", () => {
    const taken = new Set(["npc-fantasy-smith-01", "npc-fantasy-smith-02"]);
    expect(nextFreeId(proposal(), taken)).toBe("npc-fantasy-smith-03");
    expect(
      nextFreeId(
        proposal({ type: "atmosphere", archetype: "fog+night" }),
        new Set(),
      ),
    ).toBe("atmo-fantasy-fog-night-01");
  });

  it("gives up rather than reuse an id", () => {
    const all = new Set(
      Array.from(
        { length: 99 },
        (_, i) => `npc-fantasy-smith-${String(i + 1).padStart(2, "0")}`,
      ),
    );
    expect(() => nextFreeId(proposal(), all)).toThrow("No free artwork id");
  });
});

describe("seed entry", () => {
  const entryFor = (id = "npc-fantasy-smith-01") =>
    catalogueEntry({
      proposal: proposal(),
      id,
      alt: " Broad-shouldered smith at a glowing anvil. ",
      prompt: "the prompt",
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });

  it("builds an entry the catalogue accepts", () => {
    const entry = entryFor();
    expect(checkCatalogueEntry(entry, seedArtwork)).toBeNull();
    expect(entry).toMatchObject({
      alt: "Broad-shouldered smith at a glowing anvil.",
      demographicCues: ["female"],
      provenance: { model: "gpt-image-2", prompt: "the prompt" },
    });
  });

  it("reports a clash with an existing catalogue id", () => {
    const existing = seedArtwork[0].id;
    expect(checkCatalogueEntry(entryFor(existing), seedArtwork)).toMatch(/./);
  });

  it("reports an entry the catalogue would reject", () => {
    const entry = { ...entryFor(), alt: "" };
    expect(checkCatalogueEntry(entry, [])).not.toBeNull();
  });

  it("preserves NPC featureCues (capped at 4) and omits featureCues when empty or non-NPC", () => {
    const vocab = customVocabulary([
      { word: "scarred", facets: ["feature"] },
      { word: "bearded", facets: ["feature"] },
      { word: "tattooed", facets: ["feature"] },
      { word: "eyepatch", facets: ["feature"] },
      { word: "freckled", facets: ["feature"] },
    ]);
    const npcEntry = catalogueEntry({
      proposal: proposal({
        optionalCues: [
          "town",
          "scarred",
          "bearded",
          "scarred",
          "tattooed",
          "eyepatch",
          "freckled",
          "night",
        ],
      }),
      id: "npc-fantasy-smith-01",
      alt: "Scarred smith.",
      prompt: "the prompt",
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
      vocabulary: vocab,
    });
    expect(npcEntry.featureCues).toEqual([
      "scarred",
      "bearded",
      "tattooed",
      "eyepatch",
    ]);
    expect(npcEntry.settingCues).toEqual(["town"]);
    expect(npcEntry.timeCues).toEqual(["night"]);
    expect(checkCatalogueEntry(npcEntry, seedArtwork, vocab)).toBeNull();

    expect(entryFor().featureCues).toBeUndefined();

    const monsterEntry = catalogueEntry({
      proposal: proposal({
        type: "monster",
        archetype: "dragon",
        requiredPrimary: ["dragon"],
        requiredDemographic: [],
        optionalCues: ["cave", "scarred"],
      }),
      id: "monster-fantasy-dragon-01",
      alt: "Cave dragon.",
      prompt: "the prompt",
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
      vocabulary: vocab,
    });
    expect(monsterEntry.featureCues).toBeUndefined();
    expect(monsterEntry.settingCues).toEqual(["cave"]);
  });

  it("writes provenance.intendedComposition for NPC entries and omits it for non-NPCs", () => {
    const intendedComposition = {
      pose: "side-tinkering",
      framing: "three-quarter",
      cameraAngle: "low-angle",
      expression: "weary-steely",
      age: "middle-aged",
      physique: "broad-stocky",
      genderPresentation: "female",
      lightingMood: "warm-ambient",
    };
    const npcEntry = catalogueEntry({
      proposal: proposal(),
      id: "npc-fantasy-smith-01",
      alt: "Smith at forge.",
      prompt: "the prompt",
      intendedComposition,
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(npcEntry.provenance.intendedComposition).toEqual(
      intendedComposition,
    );
    expect(checkCatalogueEntry(npcEntry, seedArtwork)).toBeNull();

    const monsterEntry = catalogueEntry({
      proposal: proposal({
        type: "monster",
        archetype: "dragon",
        requiredPrimary: ["dragon"],
        requiredDemographic: [],
      }),
      id: "monster-fantasy-dragon-01",
      alt: "Cave dragon.",
      prompt: "the prompt",
      intendedComposition,
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(monsterEntry.provenance.intendedComposition).toBeUndefined();
    expect(checkCatalogueEntry(monsterEntry, seedArtwork)).toBeNull();
  });

  it("formats Studio generation and admin failure fallbacks cleanly", () => {
    expect(
      formatGenerationFailure(
        new AdminConsoleError("Timed out", 504, { code: "UPSTREAM_TIMEOUT" }),
      ),
    ).toMatch(/medium/);
    expect(
      formatGenerationFailure(new DOMException("Aborted", "AbortError")),
    ).toMatch(/cancelled/i);
    expect(formatGenerationFailure("unexpected")).toBe("Generation failed.");
    expect(formatAdminFailure("unexpected", "Fallback")).toBe("Fallback");
  });

  it("records the provided model in provenance and falls back when omitted or blank", () => {
    const customModel = catalogueEntry({
      proposal: proposal(),
      id: "npc-fantasy-smith-01",
      alt: "Smith.",
      prompt: "the prompt",
      model: "  gpt-image-1.5  ",
      date: "2026-12-07",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(customModel.provenance.model).toBe("gpt-image-1.5");

    for (const model of [undefined, "", "   "]) {
      const fallback = catalogueEntry({
        proposal: proposal(),
        id: "npc-fantasy-smith-01",
        alt: "Smith.",
        prompt: "the prompt",
        model,
        date: "2026-12-07",
        preview: published("preview", 240, 320),
        display: published("display", 768, 1024),
      });
      expect(fallback.provenance.model).toBe("gpt-image-2");
    }
  });

  it("turns live backlog proposals into valid entries", async () => {
    const assets = parseCatalogue(seedArtwork);
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");
    // Two rows in the admin demand export shape, as recorded in D1.
    const row = {
      unmappedCues: [],
      matchedAssetId: null,
      lastSeenAt: "2026-12-06T14:16:30.470Z",
      catalogueVersion: catalogue.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      resolutionStatus: "no-match",
      outcome: "catalogue-gap",
      gap: "catalogue-gap",
      candidateQuality: "none",
      selectionSource: "none",
      selectedAssetType: null,
      displayStatus: "not-observed",
    };
    const report = buildArtworkBacklog(
      [
        {
          ...row,
          signature: "a".repeat(64),
          type: "npc",
          genre: "pirate",
          knownCues: ["human", "official"],
          demographicCues: ["adult", "female"],
          observationCount: 17,
        },
        {
          ...row,
          signature: "b".repeat(64),
          type: "atmosphere",
          genre: "pirate",
          knownCues: ["dawn", "quiet", "interior", "town"],
          demographicCues: [],
          observationCount: 17,
        },
      ],
      assets,
      catalogue,
    );
    const ready = report.proposals.filter((p) => p.action !== "defer");
    expect(ready.map((p) => p.type).sort()).toEqual(["atmosphere", "npc"]);
    const ids = new Set(seedArtwork.map((asset) => asset.id));
    for (const proposal of ready) {
      const portrait = orientationFor(proposal.type) === "portrait";
      const entry = catalogueEntry({
        proposal,
        id: nextFreeId(proposal, ids),
        alt: "Generated artwork.",
        prompt: housePrompt(proposal),
        date: "2026-12-07",
        preview: published(
          "preview",
          portrait ? 240 : 320,
          portrait ? 320 : 180,
        ),
        display: published(
          "display",
          portrait ? 768 : 1280,
          portrait ? 1024 : 720,
        ),
      });
      expect(checkCatalogueEntry(entry, seedArtwork)).toBeNull();
    }
  });
});

describe("ArtworkCurationService", () => {
  it("sends each call with the admin token to its route", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(
          `${init?.method} ${String(input).replace("https://w.test", "")} ${new Headers(init?.headers).get("Content-Type") ?? ""}`,
        );
        return new Response("{}");
      },
    );
    const service = new ArtworkCurationService(
      fetchImpl as unknown as typeof fetch,
      "https://w.test",
    );
    await service.demand("t");
    await service.reviews("t");
    await service.saveReviews("t", { k: "approved" });
    await service.generate("t", {
      prompt: "p",
      orientation: "portrait",
      quality: "high",
      proposalKey: "k",
    });
    await service.upload(
      "t",
      "npc-fantasy-smith-01",
      "display",
      new Blob(["x"], { type: "image/webp" }),
    );
    expect(calls).toEqual([
      "GET /api/admin/artwork/demand ",
      "GET /api/admin/artwork/reviews ",
      "PUT /api/admin/artwork/reviews application/json",
      "POST /api/admin/artwork/generate application/json",
      "PUT /api/admin/artwork/assets/npc-fantasy-smith-01/display image/webp",
    ]);
    for (const [, init] of fetchImpl.mock.calls) {
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t");
      expect(new Headers(init?.headers).has("X-Admin-Actor")).toBe(false);
    }
  });

  it("forwards X-Admin-Actor on generate and upload when reviewer/actor is provided", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}"));
    const service = new ArtworkCurationService(
      fetchImpl as unknown as typeof fetch,
      "https://w.test",
    );
    await service.generate("t", {
      prompt: "p",
      orientation: "portrait",
      quality: "high",
      proposalKey: "k",
      reviewer: "  Mira Voss  ",
    });
    await service.upload(
      "t",
      "npc-fantasy-smith-01",
      "display",
      new Blob(["x"], { type: "image/webp" }),
      "  Mira Voss  ",
    );
    expect(
      new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get("X-Admin-Actor"),
    ).toBe("Mira Voss");
    expect(
      new Headers(fetchImpl.mock.calls[1]?.[1]?.headers).get("X-Admin-Actor"),
    ).toBe("Mira Voss");
  });

  it("configures GENERATE_CLIENT_TIMEOUT_MS below Cloudflare's 100s timeout and attaches a composed signal to generate", async () => {
    expect(GENERATE_CLIENT_TIMEOUT_MS).toBe(95_000);
    expect(GENERATE_CLIENT_TIMEOUT_MS).toBeLessThan(100_000);

    let receivedSignal: AbortSignal | undefined;
    const controller = new AbortController();
    const service = new ArtworkCurationService(
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        receivedSignal = init?.signal ?? undefined;
        return new Response(
          JSON.stringify({ image: "AAAA", model: "gpt-image-2" }),
        );
      }) as unknown as typeof fetch,
      "https://w.test",
    );
    await service.generate(
      "t",
      {
        prompt: "p",
        orientation: "portrait",
        quality: "high",
        proposalKey: "k",
      },
      controller.signal,
    );
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal).not.toBe(controller.signal);
  });

  it("surfaces the worker's message on a failed generation", async () => {
    const service = new ArtworkCurationService(
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: "Image generation is not configured." },
            }),
            { status: 503 },
          ),
      ) as unknown as typeof fetch,
      "https://w.test",
    );
    await expect(
      service.generate("t", {
        prompt: "p",
        orientation: "portrait",
        quality: "high",
        proposalKey: "k",
      }),
    ).rejects.toThrow("Image generation is not configured.");
  });

  it("sends the starting review snapshot for conflict-safe merging", async () => {
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          reviews: { "npc:fantasy:a": "approved", "npc:fantasy:b": "rejected" },
          baseReviews: { "npc:fantasy:a": "pending" },
        });
        return new Response('{"reviews":{}}', { status: 200 });
      },
    );
    const service = new ArtworkCurationService(
      fetchImpl as unknown as typeof fetch,
      "https://w.test",
    );
    await service.saveReviews(
      "t",
      { "npc:fantasy:a": "approved", "npc:fantasy:b": "rejected" },
      { "npc:fantasy:a": "pending" },
    );
  });
});

describe("WebP variants", () => {
  it("crops the centre to cover the target", () => {
    // 1024×1536 portrait source into 768×1024 (3:4): trim top and bottom.
    expect(coverCrop(1024, 1536, 768, 1024)).toEqual({
      sx: 0,
      sy: 85,
      sw: 1024,
      sh: 1365,
    });
    // 1536×1024 landscape into 1280×720 (16:9).
    expect(coverCrop(1536, 1024, 1280, 720)).toEqual({
      sx: 0,
      sy: 80,
      sw: 1536,
      sh: 864,
    });
  });

  it("lowers quality until the image fits the budget", async () => {
    const sizes = [50_000, 40_000, 30_000];
    const encode = vi.fn(
      async () =>
        new Blob([new Uint8Array(sizes.shift() ?? 1)], { type: "image/webp" }),
    );
    const result = await encodeWithinBudget(encode, 32 * 1024);
    expect(result.blob.size).toBe(30_000);
    expect(encode).toHaveBeenCalledTimes(3);
    expect(result.quality).toBeLessThan(0.86);
  });

  it("refuses a browser that falls back to PNG", async () => {
    await expect(
      encodeWithinBudget(
        async () => new Blob(["x"], { type: "image/png" }),
        32_000,
      ),
    ).rejects.toBeInstanceOf(WebpUnsupportedError);
  });

  it("gives up when even the lowest quality is too large", async () => {
    await expect(
      encodeWithinBudget(
        async () => new Blob([new Uint8Array(40_000)], { type: "image/webp" }),
        32_000,
      ),
    ).rejects.toThrow("byte budget");
  });

  it("renders both variants at the catalogue sizes", async () => {
    const drawn: number[][] = [];
    const bitmap = { width: 1024, height: 1536, close: vi.fn() };
    const deps = {
      decode: async () => bitmap as unknown as ImageBitmap,
      canvas: (width: number, height: number) =>
        ({
          width,
          height,
          getContext: () => ({
            drawImage: (...args: number[]) => drawn.push(args.slice(1)),
          }),
          toBlob: (callback: (blob: Blob) => void) =>
            callback(new Blob(["w"], { type: "image/webp" })),
        }) as unknown as HTMLCanvasElement,
    };
    const variants = await encodeVariants(new Blob(), "portrait", deps);
    expect([variants.display.width, variants.display.height]).toEqual([
      768, 1024,
    ]);
    expect([variants.preview.width, variants.preview.height]).toEqual([
      240, 320,
    ]);
    expect(drawn[0].slice(4)).toEqual([0, 0, 768, 1024]);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("decodes base64 into image bytes", async () => {
    const blob = base64ToBlob(btoa("PNG"));
    expect(blob.type).toBe("image/png");
    expect(await blob.text()).toBe("PNG");
  });
});

const opportunity = (
  overrides: Partial<DemandOpportunity> = {},
): DemandOpportunity => ({
  key: "npc:pirate:adult+female+human+official",
  type: "npc",
  requestedGenre: "pirate",
  genre: "pirate",
  matchedGenres: [],
  cues: ["adult", "female", "human", "official"],
  candidateId: null,
  observations: { generated: 10, encountered: 2, total: 12 },
  unmetObservations: 12,
  byQuality: { missing: 12, fallback: 0, partial: 0, exact: 0 },
  weighted: { generated: 10, encountered: 6, total: 16 },
  score: 16,
  ...overrides,
});

const customVocabulary = (
  entries: { word: string; facets: readonly ArtworkVocabularyFacet[] }[],
) =>
  compileArtworkVocabulary({
    ...BUNDLED_ARTWORK_VOCABULARY,
    entries: [
      ...BUNDLED_ARTWORK_VOCABULARY.entries,
      ...entries.map((entry) => ({
        word: entry.word,
        facets: [...entry.facets],
        synonyms: [],
      })),
    ],
  });

describe("opportunityToProposal", () => {
  it("converts an actionable opportunity into a Studio-compatible proposal", () => {
    const converted = opportunityToProposal(opportunity());
    expect(converted).not.toBeNull();
    expect(converted).toMatchObject({
      key: "npc:pirate:adult+female+human+official",
      type: "npc",
      genre: "pirate",
      archetype: "official",
      action: "generate",
      review: "approved",
      unmetObservations: 12,
      coverableObservations: 12,
      requiredPrimary: ["human", "official"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      existingArchetypeAssetIds: [],
    });
    expect(housePrompt(converted!)).toContain("cohesive pirate palette");
    expect(nextFreeId(converted!, new Set())).toBe("npc-pirate-official-01");
  });

  it("uses requestedGenre and marks existing candidateId as vary", () => {
    const converted = opportunityToProposal(
      opportunity({
        key: "location:cyberpunk:neon-lit+space-station",
        type: "location",
        requestedGenre: "cyberpunk",
        genre: "science-fiction",
        cues: ["neon-lit", "space-station"],
        candidateId: "loc-scifi-station-01",
      }),
    );
    expect(converted).toMatchObject({
      type: "location",
      genre: "cyberpunk",
      archetype: "space-station",
      action: "vary",
      requiredPrimary: ["space-station"],
      optionalCues: ["neon-lit"],
      existingArchetypeAssetIds: ["loc-scifi-station-01"],
    });
  });

  it("resolves custom cyberpunk vocabulary cues when that vocabulary is supplied", () => {
    const stagingVocab = customVocabulary([
      { word: "netrunner", facets: ["specific-role"] },
      { word: "neon-alley", facets: ["setting"] },
    ]);
    const row = opportunity({
      key: "npc:cyberpunk:female+neon-alley+netrunner",
      requestedGenre: "cyberpunk",
      genre: "science-fiction",
      cues: ["female", "neon-alley", "netrunner"],
    });
    expect(opportunityToProposal(row)).toBeNull();
    const converted = opportunityToProposal(row, stagingVocab);
    expect(converted).toMatchObject({
      type: "npc",
      genre: "cyberpunk",
      archetype: "netrunner",
      requiredPrimary: ["netrunner"],
      requiredDemographic: ["female"],
      optionalCues: ["neon-alley"],
    });
    expect(housePrompt(converted!)).toContain("female netrunner, neon alley");
  });

  it("supports monster and atmosphere opportunities and falls back to canonical key when blank", () => {
    const monster = opportunityToProposal(
      opportunity({
        key: "   ",
        type: "monster",
        requestedGenre: "fantasy",
        genre: "fantasy",
        cues: ["dragon"],
      }),
    );
    expect(monster).toMatchObject({
      key: "monster:fantasy:dragon:dragon:any",
      archetype: "dragon",
      requiredPrimary: ["dragon"],
    });
    expect(housePrompt(monster!)).toContain("clear full-body silhouette");
    expect(housePrompt(monster!)).not.toContain("expressive bust or half-body");
    const atmo = opportunityToProposal(
      opportunity({
        key: "atmo:horror:dawn+quiet",
        type: "atmosphere",
        requestedGenre: "horror",
        genre: "horror",
        cues: ["dawn", "quiet"],
      }),
    );
    expect(atmo).toMatchObject({
      archetype: "quiet",
      requiredPrimary: ["dawn", "quiet"],
    });
  });

  it.each([
    ["empty cues", opportunity({ cues: [] })],
    ["ancestry-only npc", opportunity({ cues: ["human"] })],
    [
      "conflicting npc ancestries",
      opportunity({ cues: ["elf", "dwarf", "smith"] }),
    ],
    ["day-only atmosphere", opportunity({ type: "atmosphere", cues: ["day"] })],
    [
      "generic creature monster",
      opportunity({ type: "monster", cues: ["creature"] }),
    ],
    ["unknown type", opportunity({ type: "weapon" })],
    [
      "unknown genres",
      opportunity({ requestedGenre: "unknown", genre: "also-unknown" }),
    ],
    ["zero unmet observations", opportunity({ unmetObservations: 0 })],
  ])("returns null for unresolvable opportunity (%s)", (_label, row) => {
    expect(opportunityToProposal(row)).toBeNull();
  });
});

const envState = (
  environment: "prod" | "staging",
  fingerprint: string | null,
  healthy = true,
): EnvironmentState => ({
  environment,
  fingerprint,
  release: fingerprint ? 1 : null,
  bundled: fingerprint === null,
  recent: [],
  healthy,
});

describe("resolveVocabularyTarget", () => {
  const prodFp = "c".repeat(64);
  const stagingFp = "d".repeat(64);

  it("defaults to prod when prod has a healthy published release", () => {
    expect(
      resolveVocabularyTarget([
        envState("staging", stagingFp, true),
        envState("prod", prodFp, true),
      ]),
    ).toEqual({
      environment: "prod",
      fingerprint: prodFp,
      hasStagingRelease: true,
      note: "",
    });
  });

  it("automatically falls back to staging when prod has no release and staging is healthy", () => {
    const target = resolveVocabularyTarget([
      envState("staging", stagingFp, true),
      envState("prod", null, true),
    ]);
    expect(target).toMatchObject({
      environment: "staging",
      fingerprint: stagingFp,
      hasStagingRelease: true,
    });
    expect(target.note).toContain("staging release");
  });

  it("falls back to bundled when prod is unhealthy or when no release exists", () => {
    const unhealthyProd = resolveVocabularyTarget([
      envState("staging", stagingFp, true),
      envState("prod", prodFp, false),
    ]);
    expect(unhealthyProd).toMatchObject({
      environment: "prod",
      fingerprint: null,
      hasStagingRelease: true,
    });
    expect(unhealthyProd.note).toContain("built-in tags");

    const unhealthyStaging = resolveVocabularyTarget([
      envState("staging", stagingFp, false),
      envState("prod", null, true),
    ]);
    expect(unhealthyStaging).toMatchObject({
      environment: "staging",
      fingerprint: null,
      hasStagingRelease: true,
    });
    expect(unhealthyStaging.note).toContain("built-in tags");

    expect(
      resolveVocabularyTarget([
        envState("staging", null, true),
        envState("prod", null, true),
      ]),
    ).toEqual({
      environment: "prod",
      fingerprint: null,
      hasStagingRelease: false,
      note: "",
    });
  });

  it("switches to staging or prod explicitly when requested", () => {
    const envs = [
      envState("staging", stagingFp, true),
      envState("prod", prodFp, true),
    ];
    expect(resolveVocabularyTarget(envs, "staging")).toMatchObject({
      environment: "staging",
      fingerprint: stagingFp,
      hasStagingRelease: true,
      note: "Using the staging vocabulary release.",
    });
    expect(
      resolveVocabularyTarget(
        [envState("staging", stagingFp, true), envState("prod", null, true)],
        "prod",
      ),
    ).toMatchObject({
      environment: "prod",
      fingerprint: null,
      hasStagingRelease: true,
    });
    expect(
      resolveVocabularyTarget(
        [envState("staging", null, true), envState("prod", prodFp, true)],
        "staging",
      ),
    ).toMatchObject({
      environment: "prod",
      fingerprint: prodFp,
      hasStagingRelease: false,
    });
  });
});

describe("loadVocabularyTarget", () => {
  it("returns bundled without fetching when fingerprint is null", async () => {
    const vocabularyFor = vi.fn();
    const result = await loadVocabularyTarget({ vocabularyFor }, "admin", {
      environment: "prod",
      fingerprint: null,
      hasStagingRelease: false,
      note: "note",
    });
    expect(vocabularyFor).not.toHaveBeenCalled();
    expect(result.vocabulary).toBe(getBundledArtworkVocabulary());
    expect(result.note).toBe("note");
  });

  it("falls back to bundled with an error note when a release cannot be read", async () => {
    const vocabularyFor = vi.fn().mockRejectedValue(new Error("boom"));
    const result = await loadVocabularyTarget({ vocabularyFor }, "admin", {
      environment: "staging",
      fingerprint: "d".repeat(64),
      hasStagingRelease: true,
      note: "",
    });
    expect(result.vocabulary).toBe(getBundledArtworkVocabulary());
    expect(result.note).toContain("staging release");
    expect(result.note).toContain("built-in tags");
  });
});

describe("visual identity curation & studio persistence", () => {
  const sampleIdentity = {
    apparentAge: "late thirties",
    physique: "broad-shouldered, sturdy build",
    presentation: "female",
    faceMorphology: "square jaw, warm hazel eyes, short nose",
    hairAndGrooming: "thick chestnut braid with an iron pin",
    complexionAndMarks: "soot-smudged olive skin with faint forearm burn scars",
    attireAndAccessories: "heavy waxed leather apron over rolled linen sleeves",
  };

  it("integrates validated identity into planNpcHousePrompt and catalogueEntry for NPCs only", () => {
    const npcProposal = proposal();
    const enriched = planNpcHousePrompt(npcProposal, {
      catalogue: seedArtwork,
      variantIndex: 0,
      identity: sampleIdentity,
    });
    expect(enriched.prompt).toContain("square jaw, warm hazel eyes");
    expect(enriched.prompt).toContain("heavy waxed leather apron");

    const visualIdentity = toVisualIdentityProvenance(sampleIdentity, {
      schemaVersion: 1,
      promptVersion: 1,
      source: "llm",
      model: "luna-fast",
    });
    expect(visualIdentity).toBeDefined();

    const npcAsset = catalogueEntry({
      proposal: npcProposal,
      id: "npc-fantasy-smith-01",
      alt: "Chestnut-braided smith at the forge.",
      prompt: enriched.prompt,
      intendedComposition: enriched.plan.composition,
      visualIdentity,
      date: "2026-12-14",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(npcAsset.provenance.visualIdentity).toEqual(visualIdentity);
    expect(checkCatalogueEntry(npcAsset, seedArtwork)).toBeNull();

    const monsterAsset = catalogueEntry({
      proposal: proposal({
        type: "monster",
        archetype: "dragon",
        requiredPrimary: ["dragon"],
        requiredDemographic: [],
      }),
      id: "monster-fantasy-dragon-01",
      alt: "Cave dragon.",
      prompt: "dragon prompt",
      visualIdentity,
      date: "2026-12-14",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(monsterAsset.provenance.visualIdentity).toBeUndefined();
  });

  it("persists and clears studio identity by (proposalKey, compositionKey) and strips non-candidate fields", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      get length() {
        return store.size;
      },
      key: () => null,
    };
    const npcProposal = proposal();
    const plan0 = planNpcHousePrompt(npcProposal, { variantIndex: 0 }).plan;
    const plan1 = planNpcHousePrompt(npcProposal, { variantIndex: 1 }).plan;

    const candidate = toNpcIdentityCandidate(npcProposal, plan0.composition);
    expect(Object.keys(candidate)).toEqual(["proposal", "composition"]);
    expect(Object.keys(candidate.proposal)).toEqual([
      "key",
      "genre",
      "archetype",
      "requiredPrimary",
      "requiredDemographic",
      "optionalCues",
    ]);

    const record = {
      status: "ready" as const,
      identity: sampleIdentity,
      meta: {
        schemaVersion: 1 as const,
        promptVersion: 1 as const,
        source: "llm" as const,
        model: "luna-fast",
      },
    };
    writeStoredStudioIdentity(
      storage,
      npcProposal.key,
      plan0.composition,
      record,
    );
    expect(
      readStoredStudioIdentity(storage, npcProposal.key, plan0.composition),
    ).toEqual(record);
    expect(
      readStoredStudioIdentity(storage, npcProposal.key, plan1.composition),
    ).toBeNull();

    clearStoredStudioIdentity(storage, npcProposal.key, plan0.composition);
    expect(
      readStoredStudioIdentity(storage, npcProposal.key, plan0.composition),
    ).toBeNull();
  });

  it("calls POST /api/admin/artwork/identity and returns identity + meta", async () => {
    expect(IDENTITY_CLIENT_TIMEOUT_MS).toBe(35_000);
    expect(IDENTITY_CLIENT_TIMEOUT_MS).toBeGreaterThan(30_000);
    expect(IDENTITY_CLIENT_TIMEOUT_MS).toBeLessThan(100_000);

    let receivedSignal: AbortSignal | undefined;
    const controller = new AbortController();
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        receivedSignal = init?.signal ?? undefined;
        return new Response(
          JSON.stringify({
            status: "ready",
            identity: sampleIdentity,
            meta: {
              schemaVersion: 1,
              promptVersion: 1,
              source: "llm",
              model: "luna-fast",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );
    const service = new ArtworkCurationService(
      fetchMock as unknown as typeof fetch,
      "https://w.test",
    );
    const npcProposal = proposal();
    const plan = planNpcHousePrompt(npcProposal).plan;
    const res = await service.enrichIdentity(
      "admin-token",
      {
        ...toNpcIdentityCandidate(npcProposal, plan.composition),
        reviewer: "Mira Voss",
      },
      controller.signal,
    );
    expect(res.status).toBe("ready");
    expect(res.identity).toEqual(sampleIdentity);
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal).not.toBe(controller.signal);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://w.test/api/admin/artwork/identity",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });
});

describe("identity-aware curation helpers (#5961)", () => {
  const baseGap: IdentityDemandGap = {
    key: "npc:cyberpunk:official:official:any:id-nationality-filipino",
    requestedGenre: "cyberpunk",
    roleCue: "official",
    facet: "nationality",
    value: "filipino",
    observations: 9,
    evaluableObservations: 9,
    byOutcome: { missing: 5, fallback: 0, partial: 0, exact: 4, excluded: 0 },
    distinctDaysAtLeast: 3,
    mergedBuckets: 2,
    thresholdMet: true,
    origin: "public-generator",
    countUnit: "facet-observations",
    disposition: "identity-variant-gap",
    existingArchetypeAssetIds: ["npc-scifi-official-01"],
    existingIdentityAssetIds: [],
  };

  it("converts actionable identity gaps into approved ArtProposals compatible with #5955 toNpcIdentityCandidate", () => {
    const converted = identityGapToProposal(baseGap);
    expect(converted).not.toBeNull();
    expect(converted!.review).toBe("approved");
    expect(converted!.action).toBe("vary");
    expect(converted!.requiredPrimary).toEqual(["official"]);
    expect(converted!.requiredDemographic).toEqual([]);
    expect(converted!.identityContext?.facets.nationality).toEqual({
      requirement: "requested",
      values: ["filipino"],
      status: "explicit",
    });

    const plan = planNpcHousePrompt(converted!).plan;
    const candidate = toNpcIdentityCandidate(converted!, plan.composition);
    expect(NpcIdentityCandidateSchema.safeParse(candidate).success).toBe(true);

    // Covered, roleless, or signal-review gaps return null
    expect(
      identityGapToProposal({ ...baseGap, disposition: "identity-covered" }),
    ).toBeNull();
    expect(
      identityGapToProposal({
        ...baseGap,
        roleCue: "",
        disposition: "identity-unanchored-role",
      }),
    ).toBeNull();
    expect(
      identityGapToProposal({
        ...baseGap,
        disposition: "identity-signal-review",
      }),
    ).toBeNull();
  });

  it("formats requested, representative-diversity, and legacy-unknown identity context lines clearly", () => {
    const reqLines = formatIdentityContextLines(
      requestedIdentityContext("nationality", "filipino", {
        representativeVariantSuggested: true,
      }),
    );
    expect(reqLines[0]).toContain("Requested identity variant");
    expect(reqLines[1]).toContain("nationality: filipino");
    expect(reqLines[2]).toContain("Multiple identities");

    const repLines = formatIdentityContextLines(
      representativeIdentityContext({
        hints: [{ facet: "complexion", value: "medium-brown" }],
      }),
    );
    expect(repLines[0]).toContain("Representative diversity");
    expect(repLines[1]).toContain("never invented");
    expect(repLines[1]).toContain("complexion=medium-brown");

    const legacyLines = formatIdentityContextLines(
      legacyUnknownIdentityContext("historical-unknown"),
    );
    expect(legacyLines[0]).toContain("Legacy / unknown identity");
    expect(legacyLines[1]).toContain("historical-unknown");
  });

  it("forwards identityContext cleanly, separates session cache keys by digest, defaults identityReview, and persists 3-layer NPC metadata (#5963)", () => {
    const sampleIdentity = {
      apparentAge: "late thirties",
      physique: "broad-shouldered, sturdy build",
      presentation: "female",
      faceMorphology: "square jaw, warm hazel eyes, short nose",
      hairAndGrooming: "thick chestnut braid with an iron pin",
      complexionAndMarks: "medium-brown skin with a faint chin mole",
      attireAndAccessories: "tailored charcoal blazer over crisp collar",
    };
    const apoloniaContext = requestedIdentityContext("nationality", "filipino");
    const apoloniaProposal = proposal({
      key: "npc:contemporary:forensic-accountant:nationality:filipino",
      genre: "contemporary",
      archetype: "forensic-accountant",
      requiredPrimary: ["forensic-accountant"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext: apoloniaContext,
    });
    const plan = planNpcHousePrompt(apoloniaProposal, { variantIndex: 0 });
    expect(plan.prompt).toContain("Filipino forensic accountant");

    const candidate = toNpcIdentityCandidate(
      apoloniaProposal,
      plan.plan.composition,
    );
    expect(candidate.proposal.identityContext).toEqual(apoloniaContext);
    expect(JSON.stringify(candidate)).not.toMatch(/apolonia|manila/i);

    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      get length() {
        return store.size;
      },
      key: () => null,
    };
    const storedRecord = {
      status: "ready" as const,
      identity: sampleIdentity,
      meta: {
        schemaVersion: 1 as const,
        promptVersion: 2 as const,
        source: "llm" as const,
        model: "luna-fast",
      },
    };
    const otherContext = requestedIdentityContext("nationality", "nigerian");
    expect(identityContextDigest(apoloniaContext)).not.toBe(
      identityContextDigest(otherContext),
    );
    writeStoredStudioIdentity(
      storage,
      apoloniaProposal.key,
      plan.plan.composition,
      storedRecord,
      apoloniaContext,
    );
    expect(
      readStoredStudioIdentity(
        storage,
        apoloniaProposal.key,
        plan.plan.composition,
        apoloniaContext,
      ),
    ).toEqual(storedRecord);
    expect(
      readStoredStudioIdentity(
        storage,
        apoloniaProposal.key,
        plan.plan.composition,
        otherContext,
      ),
    ).toBeNull();
    clearStoredStudioIdentity(
      storage,
      apoloniaProposal.key,
      plan.plan.composition,
      apoloniaContext,
    );
    expect(
      readStoredStudioIdentity(
        storage,
        apoloniaProposal.key,
        plan.plan.composition,
        apoloniaContext,
      ),
    ).toBeNull();

    const defaultReview = defaultIdentityReview(
      sampleIdentity,
      plan.plan.composition,
      true,
    );
    expect(defaultReview.reviewState).toBe("adjusted");
    expect(defaultReview.visibleFeatures).toEqual({
      apparentAge: "late thirties",
      presentation: "female",
    });

    const intendedIdentity = toIntendedIdentityProvenance(apoloniaContext);
    const asset = catalogueEntry({
      proposal: apoloniaProposal,
      id: "npc-contemporary-forensic-accountant-01",
      alt: "Filipino forensic accountant.",
      prompt: plan.prompt,
      intendedComposition: plan.plan.composition,
      intendedIdentity,
      identityReview: {
        ...defaultReview,
        reviewState: "approved",
        visibleFeatures: {
          ...defaultReview.visibleFeatures,
          complexion: "medium-brown",
          hairColour: "black",
          hairTexture: "wavy",
        },
      },
      date: "2026-12-14",
      preview: published("preview", 240, 320),
      display: published("display", 768, 1024),
    });
    expect(
      asset.provenance.intendedIdentity?.facets.nationality?.values,
    ).toEqual(["filipino"]);
    expect(asset.review.identityReview?.visibleFeatures.complexion).toBe(
      "medium-brown",
    );
  });
});
