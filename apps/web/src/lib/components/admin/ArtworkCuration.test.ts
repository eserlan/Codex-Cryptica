import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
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

  const enrichIdentity = vi
    .spyOn(studioService, "enrichIdentity")
    .mockResolvedValue({
      status: "ready",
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
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
      },
      auditFailed: false,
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
    listGaps,
    setGapStatus,
    listCatalogue,
    saveCatalogue,
    removeCatalogue,
    enrichIdentity,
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
    const services = makeServices([makeGap()]);
    render(ArtworkCuration, {
      props: {
        token: "secret-token",
        gapsService: services.gapsService,
        catalogueService: services.catalogueService,
        studioService: services.studioService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
        identityStorage: memoryStorage(),
      },
    });

    await screen.findByTestId("gap-row");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate in Studio" }),
    );

    const studio = await screen.findByTestId("artwork-studio-view");
    expect(studio.textContent).toContain("Originating gap:");
    const primaryInput = screen.getByLabelText(
      "Primary cues",
    ) as HTMLInputElement;
    expect(primaryInput.value).toBe("farmer, human");
    const idInput = screen.getByLabelText("Catalogue ID") as HTMLInputElement;
    expect(idInput.value).toBe("npc-fantasy-farmer-human-01");

    // Drawer displays identity hints from gap
    const drawer = screen.getByTestId("studio-identity-drawer");
    expect(drawer.textContent).toContain("filipino");
    expect(drawer.textContent).toContain("medium-brown");

    // Invalid cue input triggers alert
    await fireEvent.input(screen.getByLabelText("Features (max 4)"), {
      target: { value: "Bad!" },
    });
    expect(screen.getByRole("alert").textContent).toContain("bad!");
    await fireEvent.input(screen.getByLabelText("Features (max 4)"), {
      target: { value: "mud-splattered" },
    });

    // Vary composition & Enrich with AI
    await fireEvent.click(screen.getByRole("button", { name: "Vary" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "Enrich with AI" }),
    );
    await waitFor(() => {
      expect(services.enrichIdentity).toHaveBeenCalledTimes(1);
    });
    expect(drawer.textContent).toContain("luna-fast");

    // 2-click Generate -> Publish
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate Image" }),
    );
    await screen.findByTestId("studio-preview");
    expect(services.generate).toHaveBeenCalledTimes(1);

    // Invalid catalogue ID blocks publish
    await fireEvent.input(idInput, { target: { value: "bad id" } });
    const publishBtn = screen.getByRole("button", {
      name: "Publish to Catalogue",
    }) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(true);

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
    await fireEvent.input(screen.getByLabelText("Alt text"), {
      target: { value: "Veteran watch captain portrait." },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    await waitFor(() => {
      expect(services.saveCatalogue).toHaveBeenCalledWith(
        "secret-token",
        expect.objectContaining({
          id: "npc-fantasy-guard-01",
          alt: "Veteran watch captain portrait.",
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
});
