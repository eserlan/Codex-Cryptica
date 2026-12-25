import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  ArtworkAliasesService,
  type ArtworkCueAliasRow,
} from "#lib/services/admin/artwork-aliases.js";
import {
  ArtworkCatalogueService,
  type CatalogueAssetRow,
} from "#lib/services/admin/artwork-catalogue.js";
import {
  ArtworkGapsService,
  type ArtworkGapRow,
} from "#lib/services/admin/artwork-gaps.js";
import { ArtworkStudioService } from "#lib/services/admin/artwork-studio.js";
import ArtworkCuration from "./ArtworkCuration.svelte";

vi.mock("#lib/services/admin/webp-variants.js", () => ({
  encodeVariants: vi.fn(async () => ({
    preview: {
      blob: new Blob(["prev"], { type: "image/webp" }),
      bytes: 2048,
      width: 240,
      height: 320,
    },
    display: {
      blob: new Blob(["disp"], { type: "image/webp" }),
      bytes: 16384,
      width: 768,
      height: 1024,
    },
  })),
}));

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

function makeAsset(
  id: string,
  overrides: Partial<OpenCatalogueAsset> = {},
): OpenCatalogueAsset {
  return {
    id,
    version: 1,
    type: "npc",
    genres: ["fantasy"],
    primaryCues: ["guard"],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: ["adult"],
    featureCues: ["armoured"],
    excludes: [],
    alt: "Fantasy city guard portrait.",
    variants: {
      preview: {
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview.webp`,
        mime: "image/webp",
        width: 240,
        height: 320,
        bytes: 2048,
        sha256: "a".repeat(64),
      },
      display: {
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display.webp`,
        mime: "image/webp",
        width: 768,
        height: 1024,
        bytes: 16384,
        sha256: "b".repeat(64),
      },
    },
    origin: "team-generated-ai",
    provenance: {
      tool: "OpenAI image generation",
      model: "gpt-image-2",
      generatedAt: "2026-12-14",
      prompt: "Fantasy guard portrait",
      creator: "Codex Cryptica Team",
      distributionBasis: "First-party team-generated artwork",
      referencePermissions: "None required",
      attribution: "Codex Cryptica Team (AI-assisted)",
    },
    review: {
      status: "approved",
      reviewer: "Mira",
      date: "2026-12-14",
      notes: "Approved.",
    },
    ...overrides,
  };
}

function makeGap(overrides: Partial<ArtworkGapRow> = {}): ArtworkGapRow {
  return {
    gapKey: "gap-farmer-01",
    environment: "production",
    genre: "fantasy",
    type: "npc",
    requestedCues: ["farmer", "human"],
    demographicCues: ["female"],
    matchedAssetId: null,
    outcome: "missing",
    identityHints: {
      nationality: ["filipino"],
      complexion: "medium-brown",
    },
    status: "open",
    hits: 7,
    firstSeenAt: "2026-12-10T00:00:00.000Z",
    lastSeenAt: "2026-12-14T12:00:00.000Z",
    ...overrides,
  };
}

function makeServices(
  initialGaps: ArtworkGapRow[] = [makeGap()],
  initialAssets: CatalogueAssetRow[] = [
    {
      assetId: "npc-fantasy-guard-01",
      source: "studio",
      revision: 2,
      updatedAt: "2026-12-14T00:00:00.000Z",
      updatedBy: "Mira",
      asset: makeAsset("npc-fantasy-guard-01"),
    },
  ],
) {
  let gaps = [...initialGaps];
  let assets = [...initialAssets];

  const gapsService = new ArtworkGapsService(vi.fn(), "https://w.test");
  const catalogueService = new ArtworkCatalogueService(
    vi.fn(),
    "https://w.test",
  );
  const studioService = new ArtworkStudioService(vi.fn(), "https://w.test");
  const aliasesService = new ArtworkAliasesService(vi.fn(), "https://w.test");
  let aliases: ArtworkCueAliasRow[] = [];

  const listAliases = vi
    .spyOn(aliasesService, "list")
    .mockImplementation(async () => ({ items: [...aliases] }));
  const upsertAlias = vi
    .spyOn(aliasesService, "upsert")
    .mockImplementation(async (_token, alias, canonicalCue, reviewer) => {
      const item: ArtworkCueAliasRow = {
        alias,
        canonicalCue,
        updatedAt: "2026-12-15T10:00:00.000Z",
        updatedBy: reviewer ?? null,
      };
      aliases = [...aliases.filter((row) => row.alias !== alias), item].sort(
        (a, b) => (a.alias < b.alias ? -1 : a.alias > b.alias ? 1 : 0),
      );
      return { ok: true, item, auditFailed: false };
    });
  const removeAlias = vi
    .spyOn(aliasesService, "remove")
    .mockImplementation(async (_token, alias) => {
      aliases = aliases.filter((row) => row.alias !== alias);
      return { ok: true, alias, auditFailed: false };
    });

  const listGaps = vi
    .spyOn(gapsService, "list")
    .mockImplementation(async (_token, filters = {}) => {
      const items = gaps.filter((g) => {
        if (
          filters.status &&
          filters.status !== "all" &&
          g.status !== filters.status
        )
          return false;
        if (filters.type && g.type !== filters.type) return false;
        if (filters.genre && g.genre !== filters.genre) return false;
        if (
          filters.q &&
          !g.requestedCues.join(" ").includes(filters.q.toLowerCase())
        )
          return false;
        return true;
      });
      const open = gaps.filter((g) => g.status === "open");
      return {
        items,
        totals: {
          openCount: open.length,
          openHits: open.reduce((sum, g) => sum + g.hits, 0),
        },
      };
    });

  const setGapStatus = vi
    .spyOn(gapsService, "setStatus")
    .mockImplementation(async (_token, gapKey, status) => {
      gaps = gaps.map((g) => (g.gapKey === gapKey ? { ...g, status } : g));
      return { ok: true, gapKey, status, auditFailed: false };
    });

  const listCatalogue = vi
    .spyOn(catalogueService, "list")
    .mockImplementation(async () => ({
      seedImported: false,
      items: assets,
    }));

  const saveCatalogue = vi
    .spyOn(catalogueService, "save")
    .mockImplementation(async (_token, asset, options) => {
      const existing = assets.find((a) => a.assetId === asset.id);
      const revision = (existing?.revision ?? 0) + 1;
      const nextRow: CatalogueAssetRow = {
        assetId: asset.id,
        source: existing?.source ?? "studio",
        revision,
        updatedAt: "2026-12-14T15:00:00.000Z",
        updatedBy: options.reviewer ?? "Mira",
        asset,
      };
      assets = existing
        ? assets.map((a) => (a.assetId === asset.id ? nextRow : a))
        : [...assets, nextRow];
      return {
        ok: true,
        assetId: asset.id,
        source: nextRow.source,
        revision,
        updatedAt: nextRow.updatedAt!,
        updatedBy: nextRow.updatedBy!,
        auditFailed: false,
      };
    });

  const removeCatalogue = vi
    .spyOn(catalogueService, "remove")
    .mockImplementation(async (_token, assetId) => {
      assets = assets.filter((a) => a.assetId !== assetId);
      return { ok: true, assetId, auditFailed: false };
    });

  const LLM_ENRICHED_PROMPT =
    "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female Filipino human farmer in her early thirties, sturdy build, warm dark eyes and weathered smile lines, braided black hair tucked under a woven sun hat, medium-brown sun-tanned unmarked skin, linen tunic and muddy leather apron, working outdoors in three-quarter framing, eye-level angle, diffused daylight. Cohesive fantasy palette. No text, watermarks, borders or UI.";

  const enrichIdentity = vi
    .spyOn(studioService, "enrichIdentity")
    .mockResolvedValue({
      status: "ready",
      prompt: LLM_ENRICHED_PROMPT,
      identity: {
        apparentAge: "early thirties",
        physique: "sturdy build",
        presentation: "female",
        faceMorphology: "warm dark eyes, weathered smile lines",
        hairAndGrooming: "braided black hair tucked under a sun hat",
        complexionAndMarks: "medium-brown sun-tanned skin",
        attireAndAccessories: "linen tunic and muddy leather apron",
      },
      meta: {
        schemaVersion: 1,
        promptVersion: 3,
        source: "llm",
        model: "luna-fast",
      },
      auditFailed: false,
    });

  const enhancePrompt = vi
    .spyOn(studioService, "enhancePrompt")
    .mockResolvedValue({
      status: "ready",
      prompt:
        "Painterly tabletop RPG environment illustration, wide 16:9 composition: A mist-shrouded stone crypt beneath ancient yews at midnight, iron gate ajar, flickering lantern light across wet moss and cracked flagstones. Cohesive horror palette. No text, watermarks, borders or UI.",
      meta: {
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
      },
    });

  const generate = vi.spyOn(studioService, "generate").mockResolvedValue({
    image: btoa("fake-png-bytes"),
    model: "gpt-image-2",
    auditFailed: false,
  });

  const uploadVariant = vi
    .spyOn(studioService, "uploadVariant")
    .mockImplementation(async (_token, id, variant) => ({
      key: `adventure-artwork/${id}-${variant}-abc.webp`,
      url: `https://assets.codexcryptica.com/adventure-artwork/${id}-${variant}-abc.webp`,
      sha256: variant === "preview" ? "a".repeat(64) : "b".repeat(64),
      bytes: variant === "preview" ? 2048 : 16384,
      width: variant === "preview" ? 240 : 768,
      height: variant === "preview" ? 320 : 1024,
      existed: false,
      auditFailed: false,
    }));

  return {
    gapsService,
    catalogueService,
    studioService,
    aliasesService,
    listGaps,
    setGapStatus,
    listCatalogue,
    saveCatalogue,
    removeCatalogue,
    listAliases,
    upsertAlias,
    removeAlias,
    enrichIdentity,
    enhancePrompt,
    generate,
    uploadVariant,
  };
}

describe("ArtworkCuration 3-tab UI (#5977)", () => {
  beforeEach(() => {
    let urlCounter = 0;
    URL.createObjectURL = vi.fn(() => `blob:mock-${++urlCounter}`);
    URL.revokeObjectURL = vi.fn();
  });

  it("loads Missing Gaps, filters by search, and updates gap status (Resolve / Ignore / Reopen)", async () => {
    const {
      gapsService,
      catalogueService,
      studioService,
      aliasesService,
      listGaps,
      setGapStatus,
    } = makeServices([
      makeGap({ gapKey: "gap-1", requestedCues: ["farmer"], hits: 12 }),
      makeGap({
        gapKey: "gap-2",
        requestedCues: ["dockhand"],
        status: "resolved",
        hits: 3,
      }),
    ]);

    const storage = memoryStorage({ "codex-admin-reviewer-name": "Mira" });
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService,
        catalogueService,
        studioService,
        aliasesService,
        storage,
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    expect(screen.getByTestId("gaps-summary").textContent).toContain(
      "1 open gaps · 12 open hits · showing 1",
    );

    await fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "all" },
    });
    await waitFor(() => {
      expect(screen.getAllByTestId("gap-row")).toHaveLength(2);
    });
    expect(listGaps).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({ status: "all" }),
    );

    const reopenBtn = screen.getByRole("button", { name: "Reopen" });
    await fireEvent.click(reopenBtn);
    await waitFor(() => {
      expect(setGapStatus).toHaveBeenCalledWith(
        "secret-token",
        "gap-2",
        "open",
        "Mira",
      );
    });

    const ignoreBtns = screen.getAllByRole("button", { name: "Ignore" });
    await fireEvent.click(ignoreBtns[0]!);
    await waitFor(() => {
      expect(setGapStatus).toHaveBeenCalledWith(
        "secret-token",
        "gap-1",
        "ignored",
        "Mira",
      );
    });

    const reviewerInput = screen.getByLabelText("Reviewer");
    await fireEvent.input(reviewerInput, { target: { value: "Kieran" } });
    await fireEvent.blur(reviewerInput);
    expect(storage.data.get("codex-admin-reviewer-name")).toBe("Kieran");
  });

  it("opens a gap in Studio, validates cues/ID, enriches NPC identity, generates, and publishes with gap resolution", async () => {
    const services = makeServices([
      makeGap({
        featureCues: ["scarred"],
        settingCues: ["alley"],
        moodCues: ["tense"],
        timeCues: ["night"],
      }),
    ]);
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    const gapRow = await screen.findByTestId("gap-row");
    expect(gapRow.textContent).toContain("feature: scarred");
    expect(gapRow.textContent).toContain("setting: alley");
    expect(gapRow.textContent).toContain("mood: tense");
    expect(gapRow.textContent).toContain("time: night");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );

    const studio = await screen.findByTestId("artwork-studio-view");
    expect(studio.textContent).toContain("Originating gap:");
    const primaryInput = screen.getByLabelText(
      "Primary cues",
    ) as HTMLInputElement;
    expect(primaryInput.value).toBe("farmer, human");
    const culturalInput = screen.getByLabelText(
      "Cultural context",
    ) as HTMLInputElement;
    expect(culturalInput.value).toBe("filipino");
    const idInput = screen.getByLabelText("Catalogue ID") as HTMLInputElement;
    expect(idInput.maxLength).toBe(100);
    expect(idInput.value).toBe("npc-fantasy-farmer-human-01");

    // Drawer displays identity hints from gap
    const drawer = screen.getByTestId("studio-identity-drawer");
    expect(drawer.textContent).toContain("filipino");
    expect(drawer.textContent).toContain("medium-brown");

    // Invalid cue input triggers alert
    await fireEvent.input(screen.getByLabelText("Features (max 8)"), {
      target: { value: "Bad!" },
    });
    expect(screen.getByRole("alert").textContent).toContain("bad!");
    await fireEvent.input(screen.getByLabelText("Features (max 8)"), {
      target: { value: "mud-splattered" },
    });

    // Vary composition & Enrich with AI
    await fireEvent.click(
      screen.getByRole("button", { name: "Vary composition" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Enrich with AI" }),
    );
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(1);
    });
    expect(drawer.textContent).toContain("luna-fast");
    const promptInput = screen.getByLabelText(
      "Image prompt",
    ) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("weathered smile lines");
    expect(screen.getByRole("button", { name: "New identity" })).toBeTruthy();

    // 2-click Generate -> Regenerate Image -> Publish
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    expect(services.generate).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Regenerate Image" }),
    ).toBeTruthy();

    // Invalid catalogue ID or missing primary cue blocks publish
    await fireEvent.input(idInput, { target: { value: "bad id" } });
    const publishBtn = screen.getByRole("button", {
      name: "Publish to Catalogue",
    }) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(true);

    await fireEvent.input(idInput, {
      target: { value: "npc-fantasy-farmer-human-01" },
    });
    expect(publishBtn.disabled).toBe(false);

    await fireEvent.input(primaryInput, { target: { value: "" } });
    expect(studio.textContent).toContain(
      "Enter at least one primary cue before publishing.",
    );
    expect(publishBtn.disabled).toBe(true);

    await fireEvent.input(primaryInput, { target: { value: "farmer, human" } });
    await fireEvent.input(idInput, {
      target: { value: "npc-fantasy-farmer-human-01" },
    });
    expect(publishBtn.disabled).toBe(false);
    await fireEvent.click(publishBtn);

    await waitFor(() => {
      expect(services.uploadVariant).toHaveBeenCalledTimes(2);
      expect(services.saveCatalogue).toHaveBeenCalledWith(
        "secret-token",
        expect.objectContaining({
          id: "npc-fantasy-farmer-human-01",
          featureCues: ["mud-splattered"],
        }),
        { reviewer: "Mira" },
      );
      expect(services.setGapStatus).toHaveBeenCalledWith(
        "secret-token",
        "gap-farmer-01",
        "resolved",
        "Mira",
      );
    });
  });

  it("supports Catalogue Assets filtering, inline edit, withdraw/reinstate, clone to Studio, and delete", async () => {
    const services = makeServices(
      [],
      [
        {
          assetId: "npc-fantasy-guard-01",
          source: "studio",
          revision: 2,
          updatedAt: "2026-12-14T00:00:00.000Z",
          updatedBy: "Mira",
          asset: makeAsset("npc-fantasy-guard-01"),
        },
        {
          assetId: "loc-horror-crypt-01",
          source: "seed",
          revision: 0,
          updatedAt: null,
          updatedBy: null,
          asset: makeAsset("loc-horror-crypt-01", {
            type: "location",
            genres: ["horror"],
            primaryCues: ["crypt"],
            demographicCues: undefined,
            featureCues: undefined,
            alt: "Mist-choked stone crypt.",
          }),
        },
      ],
    );

    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await fireEvent.click(
      screen.getByRole("tab", { name: /Catalogue Assets/ }),
    );
    await waitFor(() => {
      expect(screen.getAllByTestId("catalogue-row")).toHaveLength(2);
    });

    await fireEvent.input(screen.getByLabelText("Search ID, alt, or cues"), {
      target: { value: "guard" },
    });
    expect(screen.getAllByTestId("catalogue-row")).toHaveLength(1);

    // Inline Edit & Save with expectedRevision
    await fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByLabelText("Time cues")).toBeNull();
    await fireEvent.input(screen.getByLabelText("Alt text"), {
      target: { value: "Veteran watch captain portrait." },
    });
    await fireEvent.input(screen.getByLabelText("Time / lighting / weather"), {
      target: { value: "night, lanternlit" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    await waitFor(() => {
      expect(services.saveCatalogue).toHaveBeenCalledWith(
        "secret-token",
        expect.objectContaining({
          id: "npc-fantasy-guard-01",
          alt: "Veteran watch captain portrait.",
          timeCues: ["night", "lanternlit"],
        }),
        { reviewer: "Mira", expectedRevision: 2 },
      );
    });

    // Withdraw -> Reinstate
    await fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => {
      expect(services.saveCatalogue).toHaveBeenCalledWith(
        "secret-token",
        expect.objectContaining({
          id: "npc-fantasy-guard-01",
          withdrawn: true,
        }),
        { reviewer: "Mira", expectedRevision: 3 },
      );
    });

    // Clone to Studio
    await fireEvent.click(screen.getByRole("button", { name: "Clone" }));
    const studio = await screen.findByTestId("artwork-studio-view");
    expect(
      (screen.getByLabelText("Catalogue ID") as HTMLInputElement).value,
    ).toBe("npc-fantasy-guard-02");
    expect(studio).toBeTruthy();

    // Return to Catalogue & 2-step Delete
    await fireEvent.click(
      screen.getByRole("tab", { name: /Catalogue Assets/ }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "Confirm Delete" }),
    );
    await waitFor(() => {
      expect(services.removeCatalogue).toHaveBeenCalledWith(
        "secret-token",
        "npc-fantasy-guard-01",
        { reviewer: "Mira", expectedRevision: 4 },
      );
    });
  });

  it("sends previousSummary & collectionSummary on New identity, preserves identity on Vary composition, preserves manual edits, and reuses prompt on Regenerate Image (#5975)", async () => {
    const services = makeServices([makeGap()]);
    const variedPrompt =
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: The same Filipino human farmer in her early thirties, sturdy build, braided black hair under a woven sun hat, medium-brown skin, linen tunic and muddy apron, seated by a wooden fence in waist-up framing, low-angle perspective, warm afternoon glow. Cohesive fantasy palette. No text, watermarks, borders or UI.";
    const secondIdentityPrompt =
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: A distinct adult female Filipino human farmer in her late forties, lean build, short grey-streaked dark curls, clear warm brown unmarked skin, rough wool vest and woven basket, three-quarter framing, eye-level angle. Cohesive fantasy palette. No text, watermarks, borders or UI.";

    services.enrichIdentity
      .mockResolvedValueOnce({
        status: "ready",
        prompt:
          "Painterly tabletop RPG character illustration, vertical 3:4 portrait: Initial Filipino human farmer in her early thirties, sturdy build, braided black hair, medium-brown skin, muddy apron, standing outdoors in three-quarter framing, eye-level angle. Cohesive fantasy palette. No text, watermarks, borders or UI.",
        identity: {
          apparentAge: "early thirties",
          physique: "sturdy build",
          presentation: "female",
          faceMorphology: "warm dark eyes, round chin",
          hairAndGrooming: "braided black hair tucked under a sun hat",
          complexionAndMarks: "medium-brown sun-tanned skin",
          attireAndAccessories: "linen tunic and muddy leather apron",
        },
        meta: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
        },
        auditFailed: false,
      })
      .mockResolvedValueOnce({
        status: "ready",
        prompt: variedPrompt,
        identity: {
          apparentAge: "early thirties",
          physique: "sturdy build",
          presentation: "female",
          faceMorphology: "warm dark eyes, round chin",
          hairAndGrooming: "braided black hair tucked under a sun hat",
          complexionAndMarks: "medium-brown sun-tanned skin",
          attireAndAccessories: "linen tunic and muddy leather apron",
        },
        meta: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
        },
        auditFailed: false,
      })
      .mockResolvedValueOnce({
        status: "ready",
        prompt: secondIdentityPrompt,
        identity: {
          apparentAge: "late forties",
          physique: "lean, wiry build",
          presentation: "female",
          faceMorphology: "sharp cheekbones, hazel eyes",
          hairAndGrooming: "short grey-streaked dark curls",
          complexionAndMarks: "clear warm brown unmarked skin",
          attireAndAccessories: "rough wool vest and woven basket",
        },
        meta: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
        },
        auditFailed: false,
      });

    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );
    await screen.findByTestId("artwork-studio-view");

    // 1. Enrich with AI
    await fireEvent.click(
      screen.getByRole("button", { name: "Enrich with AI" }),
    );
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(1);
    });
    const promptInput = screen.getByLabelText(
      "Image prompt",
    ) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("Initial Filipino human farmer");

    // 2. Vary composition preserves identity and sends preservedIdentity
    await fireEvent.click(
      screen.getByRole("button", { name: "Vary composition" }),
    );
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(2);
    });
    const varyReq = services.enrichIdentity.mock.calls[1]![1];
    expect(varyReq.preservedIdentity).toMatchObject({
      apparentAge: "early thirties",
    });
    expect(varyReq.clauses).toBeDefined();
    expect(promptInput.value).toBe(variedPrompt);

    // 3. New identity sends previousIdentitySummary + collectionSummary
    await fireEvent.click(screen.getByRole("button", { name: "New identity" }));
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(3);
    });
    const newIdReq = services.enrichIdentity.mock.calls[2]![1];
    expect(newIdReq.previousIdentitySummary).toContain("age: early thirties");
    expect(newIdReq.collectionSummary).toContain("Collection NPCs");
    expect(promptInput.value).toBe(secondIdentityPrompt);

    // 4. Manual edit + Regenerate Image preserves edited prompt verbatim
    await fireEvent.input(promptInput, {
      target: { value: "Operator custom manual prompt override." },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    expect(services.generate).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({
        prompt: "Operator custom manual prompt override.",
        promptEdited: true,
      }),
      expect.any(AbortSignal),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Regenerate Image" }),
    );
    await waitFor(() => {
      expect(services.generate).toHaveBeenCalledTimes(2);
    });
    expect(services.enrichIdentity).toHaveBeenCalledTimes(3);
    expect(services.generate).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({
        prompt: "Operator custom manual prompt override.",
      }),
      expect.any(AbortSignal),
    );
  });

  it("supports Enhance with AI, Cancel, fallback notice, manual refinement, inline generate, Regenerate reuse, and cloned prompts for non-NPC seeds (#5983)", async () => {
    const locationGap = makeGap({
      gapKey: "gap-loc-crypt",
      type: "location",
      genre: "horror",
      requestedCues: ["crypt"],
      demographicCues: [],
      identityHints: undefined,
    });
    const services = makeServices(
      [locationGap],
      [
        {
          assetId: "mon-fantasy-wyvern-01",
          source: "studio",
          revision: 1,
          updatedAt: "2026-12-14T00:00:00.000Z",
          updatedBy: "Mira",
          asset: makeAsset("monster-fantasy-wyvern-01", {
            type: "monster",
            genres: ["fantasy"],
            primaryCues: ["wyvern"],
            demographicCues: undefined,
            featureCues: undefined,
            alt: "Fantasy wyvern portrait.",
            provenance: {
              tool: "OpenAI image generation",
              model: "gpt-image-2",
              generatedAt: "2026-12-14",
              prompt:
                "Cloned wyvern vertical 3:4 portrait prompt. No text, watermarks, borders or UI.",
              creator: "Codex Cryptica Team",
              distributionBasis: "First-party team-generated artwork",
              referencePermissions: "None required",
              attribution: "Codex Cryptica Team (AI-assisted)",
            },
          }),
        },
      ],
    );

    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    // NPC default Studio hides Enhance with AI
    await fireEvent.click(screen.getByRole("tab", { name: /^Studio$/ }));
    await screen.findByTestId("artwork-studio-view");
    expect(
      screen.queryByRole("button", { name: "Enhance with AI" }),
    ).toBeNull();

    // Open non-NPC gap in Studio -> Enhance with AI is visible
    await fireEvent.click(screen.getByRole("tab", { name: /Missing Gaps/ }));
    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );
    await screen.findByTestId("artwork-studio-view");
    expect(
      screen.getByRole("button", { name: "Enhance with AI" }),
    ).toBeTruthy();

    const promptInput = screen.getByLabelText(
      "Image prompt",
    ) as HTMLTextAreaElement;
    const basePrompt = promptInput.value;

    // 1. Inline Generate Image attaches promptCandidate, updates textarea, and Regenerate sends promptMeta
    const inlineEnhancedPrompt =
      "Painterly tabletop RPG environment illustration, wide 16:9 composition: A sunken stone crypt beneath gnarled yew roots, iron grate rusted open, chill mist drifting across wet flagstones. Cohesive horror palette. No text, watermarks, borders or UI.";
    services.generate.mockResolvedValueOnce({
      image: btoa("fake-png-bytes"),
      model: "gpt-image-2",
      prompt: inlineEnhancedPrompt,
      promptMeta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    expect(services.generate.mock.calls[0]![1]).toMatchObject({
      prompt: basePrompt,
      orientation: "landscape",
      promptCandidate: expect.objectContaining({
        key: "gap:gap-loc-crypt",
        type: "location",
        genre: "horror",
        primaryCues: ["crypt"],
      }),
    });
    expect(services.generate.mock.calls[0]![1].promptEdited).toBeUndefined();
    expect(promptInput.value).toBe(inlineEnhancedPrompt);

    // Regenerate skips promptCandidate and reuses promptMeta
    services.generate.mockResolvedValueOnce({
      image: btoa("fake-png-bytes"),
      model: "gpt-image-2",
      promptMeta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Regenerate Image" }),
    );
    await waitFor(() => expect(services.generate).toHaveBeenCalledTimes(2));
    expect(services.generate.mock.calls[1]![1]).toMatchObject({
      prompt: inlineEnhancedPrompt,
      promptMeta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    expect(services.generate.mock.calls[1]![1].promptCandidate).toBeUndefined();

    // 2. Enhance with AI loading + Cancel keeps existing prompt untouched
    let rejectCancelled!: (reason?: unknown) => void;
    services.enhancePrompt.mockImplementationOnce(
      (_token, _input, signal) =>
        new Promise((_resolve, reject) => {
          rejectCancelled = reject;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Enhance with AI" }),
    );
    expect(screen.getByRole("button", { name: "Enhancing…" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Enhance with AI" }),
      ).toBeTruthy(),
    );
    expect(promptInput.value).toBe(inlineEnhancedPrompt);
    void rejectCancelled;

    // 3. Fallback notice keeps existing prompt untouched
    services.enhancePrompt.mockResolvedValueOnce({
      status: "fallback",
      prompt: null,
      meta: {
        promptVersion: 1,
        source: "fallback",
        fallbackReason: "upstream-error",
      },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Enhance with AI" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("unavailable");
    });
    expect(promptInput.value).toBe(inlineEnhancedPrompt);

    // 4. Manual edit + Enhance with AI sends promptEdited: true & currentPrompt, then Generate sends verbatim
    await fireEvent.input(promptInput, {
      target: { value: "Operator rough draft of flooded crypt." },
    });
    const refinedPrompt =
      "Painterly tabletop RPG environment illustration, wide 16:9 composition: Operator rough draft of a flooded stone crypt expanded with shimmering black water and moss-slick arches. Cohesive horror palette. No text, watermarks, borders or UI.";
    services.enhancePrompt.mockResolvedValueOnce({
      status: "ready",
      prompt: refinedPrompt,
      meta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Enhance with AI" }),
    );
    await waitFor(() => expect(promptInput.value).toBe(refinedPrompt));
    expect(services.enhancePrompt).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({
        currentPrompt: "Operator rough draft of flooded crypt.",
        promptEdited: true,
      }),
      expect.any(AbortSignal),
    );

    await fireEvent.click(
      screen.getByRole("button", { name: "Regenerate Image" }),
    );
    await waitFor(() => expect(services.generate).toHaveBeenCalledTimes(3));
    expect(services.generate.mock.calls[2]![1]).toMatchObject({
      prompt: refinedPrompt,
      promptEdited: true,
    });
    expect(services.generate.mock.calls[2]![1].promptCandidate).toBeUndefined();

    // 5. Cloned non-NPC asset sends promptEdited: true verbatim with zero promptCandidate
    await fireEvent.click(
      screen.getByRole("tab", { name: /Catalogue Assets/ }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Clone" }));
    await screen.findByTestId("artwork-studio-view");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await waitFor(() => expect(services.generate).toHaveBeenCalledTimes(4));
    expect(services.generate.mock.calls[3]![1]).toMatchObject({
      prompt:
        "Cloned wyvern vertical 3:4 portrait prompt. No text, watermarks, borders or UI.",
      promptEdited: true,
    });
    expect(services.generate.mock.calls[3]![1].promptCandidate).toBeUndefined();
  });

  it("lists, validates, adds, and deletes cue aliases inside the Cue Aliases card (#5991)", async () => {
    const services = makeServices();
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("artwork-cue-aliases-card");
    expect(
      screen.getByText("No custom cue aliases configured yet."),
    ).toBeTruthy();

    const aliasInput = screen.getByLabelText("Alias cue") as HTMLInputElement;
    const canonicalInput = screen.getByLabelText(
      "Canonical cue",
    ) as HTMLInputElement;

    // Inline validation rejects self-aliases and meta labels without calling backend
    await fireEvent.input(aliasInput, { target: { value: "guard" } });
    await fireEvent.input(canonicalInput, { target: { value: "guard" } });
    await fireEvent.click(screen.getByRole("button", { name: "Save alias" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Alias and canonical cue must differ",
    );
    expect(services.upsertAlias).not.toHaveBeenCalled();

    await fireEvent.input(aliasInput, { target: { value: "swashbuckler" } });
    await fireEvent.input(canonicalInput, { target: { value: "pirate" } });
    await fireEvent.click(screen.getByRole("button", { name: "Save alias" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Canonical cue cannot be a meta label",
    );
    expect(services.upsertAlias).not.toHaveBeenCalled();

    // Valid alias saves, lists, and deletes
    await fireEvent.input(aliasInput, { target: { value: "warrior" } });
    await fireEvent.input(canonicalInput, { target: { value: "fighter" } });
    await fireEvent.click(screen.getByRole("button", { name: "Save alias" }));

    const row = await screen.findByTestId("cue-alias-row");
    expect(row.textContent).toContain("warrior");
    expect(row.textContent).toContain("fighter");
    expect(row.textContent).toContain("by Mira");
    expect(services.upsertAlias).toHaveBeenCalledWith(
      "secret-token",
      "warrior",
      "fighter",
      "Mira",
    );

    await fireEvent.click(
      screen.getByRole("button", { name: "Delete alias warrior" }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("cue-alias-row")).toBeNull(),
    );
    expect(services.removeAlias).toHaveBeenCalledWith(
      "secret-token",
      "warrior",
      "Mira",
    );
  });

  it("keeps the post-save alias list when the initial list request resolves late", async () => {
    const services = makeServices();
    let resolveInitial!: (value: { items: ArtworkCueAliasRow[] }) => void;
    services.listAliases.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInitial = resolve;
        }),
    );
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage(),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("artwork-cue-aliases-card");
    await fireEvent.input(screen.getByLabelText("Alias cue"), {
      target: { value: "warrior" },
    });
    await fireEvent.input(screen.getByLabelText("Canonical cue"), {
      target: { value: "fighter" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save alias" }));

    const savedRow = await screen.findByTestId("cue-alias-row");
    expect(savedRow.textContent).toContain("warrior");
    resolveInitial({ items: [] });
    await waitFor(() =>
      expect(screen.getByTestId("cue-alias-row").textContent).toContain(
        "warrior",
      ),
    );
  });

  it("displays fallbackDetails in the identity drawer when validation-failed fallback occurs", async () => {
    const services = makeServices();
    services.enrichIdentity.mockResolvedValueOnce({
      status: "fallback",
      prompt: null,
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: 3,
        source: "fallback",
        fallbackReason: "validation-failed",
        fallbackDetails: [
          'Identity traits contradict ancestry "half-orc"',
          "Prompt omits required role",
        ],
      },
    });
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage(),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );
    await screen.findByTestId("artwork-studio-view");

    await fireEvent.click(
      screen.getByRole("button", { name: "Enrich with AI" }),
    );
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(1);
    });
    const drawer = screen.getByTestId("studio-identity-drawer");
    expect(drawer.textContent).toContain(
      'Procedural fallback (validation-failed): Identity traits contradict ancestry "half-orc"; Prompt omits required role',
    );
  });

  it("pre-fills Cultural context from gap.identityHints and wires edited values into Studio identity enrichment and publish", async () => {
    const heritageGap = makeGap({
      gapKey: "gap-activist-01",
      requestedCues: ["activist", "human"],
      demographicCues: ["female", "adult"],
      identityHints: {
        culturalHeritage: ["turkish"],
        nationality: ["canadian", "turkish"],
      },
    });
    const services = makeServices([heritageGap]);
    services.enrichIdentity.mockResolvedValue({
      status: "ready",
      prompt:
        "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female Turkish and Canadian human activist in her thirties, sturdy build, dark brown eyes, wavy dark hair tied back, warm olive skin, utility jacket over sturdy boots, three-quarter framing, eye-level angle. Cohesive fantasy palette. No text, watermarks, borders or UI.",
      identity: {
        apparentAge: "early thirties",
        physique: "sturdy build",
        presentation: "female",
        faceMorphology: "dark brown eyes, determined brow",
        hairAndGrooming: "wavy dark hair tied back",
        complexionAndMarks: "warm olive skin",
        attireAndAccessories: "utility jacket over sturdy boots",
      },
      meta: {
        schemaVersion: 1,
        promptVersion: 4,
        source: "llm",
        model: "luna-fast",
      },
      auditFailed: false,
    });

    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );
    await screen.findByTestId("artwork-studio-view");

    // 1. Pre-filled from gap.identityHints (culturalHeritage + nationality, deduplicated)
    const culturalInput = screen.getByLabelText(
      "Cultural context",
    ) as HTMLInputElement;
    expect(culturalInput.value).toBe("turkish, canadian");
    const drawer = screen.getByTestId("studio-identity-drawer");
    expect(drawer.textContent).toContain("Nationality: canadian, turkish");
    expect(drawer.textContent).toContain("Heritage: turkish");

    // 2. Switch to blank Studio NPC, validate invalid/over-cap Cultural context, then set valid values
    await fireEvent.click(screen.getByRole("button", { name: "New Artwork" }));
    await fireEvent.input(screen.getByLabelText("Primary cues"), {
      target: { value: "engineer" },
    });
    const blankCulturalInput = screen.getByLabelText(
      "Cultural context",
    ) as HTMLInputElement;
    expect(blankCulturalInput.value).toBe("");

    await fireEvent.input(blankCulturalInput, {
      target: { value: "Bad!" },
    });
    expect(screen.getByRole("alert").textContent).toContain("bad!");

    await fireEvent.input(blankCulturalInput, {
      target: { value: "turkish, canadian, irish, french" },
    });
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter no more than three cultural context values.",
    );

    await fireEvent.input(blankCulturalInput, {
      target: { value: "turkish, canadian" },
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(drawer.textContent).toContain("Nationality: turkish, canadian");
    expect(drawer.textContent).toContain("Heritage: turkish");
    expect(
      (screen.getByLabelText("Image prompt") as HTMLTextAreaElement).value,
    ).toContain("Turkish and Canadian");

    // 3. Enrich with AI + Generate + Publish wires identityContext and intendedIdentity
    await fireEvent.click(
      screen.getByRole("button", { name: "Enrich with AI" }),
    );
    await waitFor(() =>
      expect(services.enrichIdentity).toHaveBeenCalledTimes(1),
    );
    expect(
      services.enrichIdentity.mock.calls[0]![1].proposal.identityContext
        ?.facets,
    ).toMatchObject({
      nationality: {
        requirement: "requested",
        status: "explicit",
        values: ["turkish", "canadian"],
      },
      culturalHeritage: {
        requirement: "requested",
        status: "explicit",
        values: ["turkish"],
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");

    await fireEvent.input(blankCulturalInput, {
      target: { value: "turkish, canadian, irish, french" },
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Publish to Catalogue",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await fireEvent.input(blankCulturalInput, {
      target: { value: "turkish, canadian" },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Publish to Catalogue" }),
    );
    await waitFor(() =>
      expect(services.saveCatalogue).toHaveBeenCalledTimes(1),
    );
    const savedAsset = services.saveCatalogue.mock.calls[0]![1];
    expect(savedAsset.provenance.intendedIdentity?.facets).toMatchObject({
      nationality: {
        requirement: "requested",
        status: "explicit",
        values: ["turkish", "canadian"],
      },
      culturalHeritage: {
        requirement: "requested",
        status: "explicit",
        values: ["turkish"],
      },
    });

    // 4. Non-NPC types hide Cultural context input
    await fireEvent.change(screen.getByLabelText("Type"), {
      target: { value: "location" },
    });
    expect(screen.queryByLabelText("Cultural context")).toBeNull();
  });

  it("defaults Studio quality to medium and allows switching to high", async () => {
    const services = makeServices();
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await fireEvent.click(screen.getByRole("tab", { name: /^Studio$/ }));
    await screen.findByTestId("artwork-studio-view");

    const qualitySelect = screen.getByLabelText("Quality") as HTMLSelectElement;
    expect(qualitySelect.value).toBe("medium");

    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    expect(services.generate).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({ quality: "medium" }),
      expect.any(AbortSignal),
    );

    await fireEvent.change(qualitySelect, { target: { value: "high" } });
    expect(qualitySelect.value).toBe("high");

    await fireEvent.click(
      screen.getByRole("button", { name: "Regenerate Image" }),
    );
    await waitFor(() => {
      expect(services.generate).toHaveBeenCalledTimes(2);
    });
    expect(services.generate).toHaveBeenLastCalledWith(
      "secret-token",
      expect.objectContaining({ quality: "high" }),
      expect.any(AbortSignal),
    );
  });

  it("preserves all categorized cues on dense (>40-cue) gaps and blocks publish until trimmed", async () => {
    const services = makeServices([
      {
        gapKey: "gap-dense-42",
        environment: "production",
        genre: "cyberpunk",
        type: "npc",
        requestedCues: Array.from(
          { length: 16 },
          (_, i) => `role-variant-${i}`,
        ),
        demographicCues: ["female", "adult"],
        featureCues: ["wire-glasses", "scarred", "hooded", "cyber-arm"],
        settingCues: [
          "alley-wall",
          "culvert",
          "market",
          "neon-street",
          "steel-stairs",
          "wet-kerb",
          "noodle-bar",
          "pipe-nest",
        ],
        moodCues: [
          "neon-lit",
          "tense",
          "ominous",
          "quiet",
          "hushed",
          "brooding",
          "frantic",
          "sullen",
        ],
        timeCues: ["night", "rain", "foggy", "midnight"],
        matchedAssetId: null,
        outcome: "missing",
        hits: 1,
        status: "open",
        firstSeenAt: "2026-12-15T00:00:00Z",
        lastSeenAt: "2026-12-15T00:00:00Z",
      },
    ]);
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        aliasesService: services.aliasesService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );
    await screen.findByTestId("artwork-studio-view");

    expect((screen.getByLabelText("Mood cues") as HTMLInputElement).value).toBe(
      "neon-lit, tense, ominous, quiet, hushed, brooding, frantic, sullen",
    );
    expect(screen.queryByLabelText("Time cues")).toBeNull();
    const timeInput = screen.getByLabelText(
      "Time / lighting / weather",
    ) as HTMLInputElement;
    expect(timeInput.value).toBe("night, rain, foggy, midnight");
    expect(timeInput.placeholder).toBe("e.g. night, candlelit, rain");
    expect(screen.getByRole("alert").textContent).toContain(
      "Too many cues (42/40 max)",
    );

    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    const publishBtn = screen.getByRole("button", {
      name: "Publish to Catalogue",
    }) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(true);

    await fireEvent.input(screen.getByLabelText("Primary cues"), {
      target: { value: "role-variant-0, role-variant-1" },
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(publishBtn.disabled).toBe(false);
  });
});
