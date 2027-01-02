import { describe, expect, it, vi } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { ArtworkCache } from "#lib/services/adventure/artwork/artwork-cache.js";
import {
  VaultPortraitSnapshotService,
  extractPortraitOptionCues,
  isPortraitEntity,
  isPortraitGenerator,
} from "./vault-portrait-snapshot.js";

const npcSeed = seedArtwork.find(
  (asset) => asset.type === "npc" && asset.primaryCues.includes("innkeeper"),
)!;

const WEBP_BYTES = new TextEncoder().encode("RIFFxxxxWEBP");

function makeAsset(
  id: string,
  type: ArtworkAsset["type"],
  primaryCues: string[],
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset {
  return {
    ...npcSeed,
    id,
    type,
    genres: ["fantasy"],
    primaryCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
    variants: {
      preview: {
        ...npcSeed.variants.preview,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview.webp`,
        bytes: WEBP_BYTES.byteLength,
        width: 240,
        height: 320,
        sha256: "b".repeat(64),
      },
      display: {
        ...npcSeed.variants.display,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display.webp`,
        bytes: WEBP_BYTES.byteLength,
        width: 1280,
        height: 1024,
        sha256: "a".repeat(64),
      },
    },
    ...overrides,
  } as ArtworkAsset;
}

const elfInnkeeper = makeAsset("npc-elf-innkeeper", "npc", [
  "elf",
  "innkeeper",
]);
const wolfMonster = makeAsset("monster-wolf", "monster", ["wolf", "beast"], {
  settingCues: ["forest"],
});
const testCatalogue = [elfInnkeeper, wolfMonster];

function createWebpResponse(): Response {
  return new Response(WEBP_BYTES, {
    status: 200,
    headers: { "Content-Type": "image/webp" },
  });
}

function createHarness(
  options: {
    online?: boolean;
    vaultId?: string | null;
    artworkMode?:
      | "illustrations-first"
      | "silhouettes-first"
      | "illustrations-only"
      | "silhouettes-only"
      | "off";
    cachedBlob?: Blob | null;
    digestHex?: string;
    fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
    catalogue?: readonly ArtworkAsset[];
    autoMatchTimeoutMs?: number;
  } = {},
) {
  let online = options.online ?? true;
  let activeVaultId =
    options.vaultId === undefined ? "vault-1" : options.vaultId;
  let artworkMode = options.artworkMode ?? "illustrations-first";
  const entityImages = new Map<string, string>();
  const fetchSpy = vi.fn(
    options.fetchImpl ?? (async () => createWebpResponse()),
  );
  const saveImageToVault = vi.fn(async (_file: Blob, id: string) => ({
    image: `images/img_${id}_1000.webp`,
    thumbnail: `images/img_${id}_1000_thumb.webp`,
  }));
  const updateEntity = vi.fn(
    async (id: string, patch: { image: string; thumbnail?: string }) => {
      entityImages.set(id, patch.image);
      return true;
    },
  );
  const saveEntityImageFile = vi.fn(
    async (entityId: string, file: File, overrides = {}) => {
      const { saveEntityImageFile: realSave } =
        await import("#lib/components/entity-detail/entity-image-file.js");
      return realSave(entityId, file, {
        saveImageToVault,
        updateEntity,
        readDimensions: async () => ({ width: 1280, height: 1024 }),
        notify: vi.fn(),
        ...overrides,
      });
    },
  );

  const service = new VaultPortraitSnapshotService({
    isOnline: () => online,
    getActiveVaultId: () => activeVaultId,
    getArtworkMode: () => artworkMode,
    getEntityImage: (id) => entityImages.get(id),
    getCatalogue: async () => options.catalogue ?? testCatalogue,
    fetch: fetchSpy,
    createArtworkCache: (guardedFetch) =>
      new ArtworkCache({
        read: async () => options.cachedBlob ?? null,
        write: async () => {},
        fetch: guardedFetch,
        digest: async () => options.digestHex ?? "a".repeat(64),
        dimensions: async () => ({ width: 1280, height: 1024 }),
      }),
    saveEntityImageFile,
    autoMatchTimeoutMs: options.autoMatchTimeoutMs ?? 3000,
  });

  return {
    service,
    fetchSpy,
    saveImageToVault,
    updateEntity,
    saveEntityImageFile,
    entityImages,
    setOnline: (value: boolean) => {
      online = value;
    },
    setActiveVaultId: (value: string | null) => {
      activeVaultId = value;
    },
    setArtworkMode: (value: typeof artworkMode) => {
      artworkMode = value;
    },
  };
}

describe("portrait helpers", () => {
  it("recognizes portrait entity types and portrait generators", () => {
    for (const type of ["character", "npc", "villain", "creature", "monster"]) {
      expect(isPortraitEntity({ type })).toBe(true);
    }
    for (const type of [
      "location",
      "faction",
      "note",
      "item",
      undefined,
      null,
    ]) {
      expect(isPortraitEntity({ type })).toBe(false);
    }
    expect(isPortraitGenerator("npc", "character")).toBe(true);
    expect(isPortraitGenerator("villain", "character")).toBe(true);
    expect(isPortraitGenerator("creature", "creature")).toBe(true);
    expect(isPortraitGenerator("alien-race", "creature")).toBe(true);
    expect(isPortraitGenerator("business", "character")).toBe(false);
    expect(isPortraitGenerator("faction-roster", "character")).toBe(false);
    expect(isPortraitGenerator("settlement", "location")).toBe(false);
    expect(isPortraitGenerator("npc", "location")).toBe(false);
  });

  it("extracts structured option cues cleanly without empty values", () => {
    expect(
      extractPortraitOptionCues({
        race: "Elf",
        role: "Bartender",
        background: "",
        category: "Natural Beast",
        habitat: "Forest",
        ignoredSecretField: "secret",
      }),
    ).toEqual(["Elf", "Bartender", "Natural Beast", "Forest"]);
    // Alien race options use body plan and homeworld, not creature keys (#6062).
    expect(
      extractPortraitOptionCues({
        bodyPlan: "Hexapodal",
        homeEnvironment: "Ocean world",
      }),
    ).toEqual(["Hexapodal", "Ocean world"]);
  });
});

describe("VaultPortraitSnapshotService", () => {
  it("downloads and validates a WebP portrait file from the catalogue", async () => {
    const { service, fetchSpy } = createHarness();
    const res = await service.fetchValidatedPortraitFile(elfInnkeeper);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.file.type).toBe("image/webp");
      expect(res.file.name).toBe("npc-elf-innkeeper.webp");
      expect(res.file.size).toBe(WEBP_BYTES.byteLength);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).includes("/api/artwork-demand"),
      ),
    ).toBe(false);
  });

  it("uses CacheStorage offline when cached, and skips network when offline and uncached", async () => {
    const cachedHarness = createHarness({
      online: false,
      cachedBlob: new Blob([WEBP_BYTES], { type: "image/webp" }),
    });
    const cachedResult =
      await cachedHarness.service.fetchValidatedPortraitFile(elfInnkeeper);
    expect(cachedResult.ok).toBe(true);
    expect(cachedHarness.fetchSpy).not.toHaveBeenCalled();

    const uncachedHarness = createHarness({ online: false, cachedBlob: null });
    const uncachedResult =
      await uncachedHarness.service.fetchValidatedPortraitFile(elfInnkeeper);
    expect(uncachedResult).toEqual({ ok: false, reason: "offline" });
    expect(uncachedHarness.fetchSpy).not.toHaveBeenCalled();
  });

  it("returns fetch-failed on invalid SHA-256 or HTTP failure and aborted on AbortSignal", async () => {
    const badHash = createHarness({ digestHex: "f".repeat(64) });
    expect(
      await badHash.service.fetchValidatedPortraitFile(elfInnkeeper),
    ).toEqual({
      ok: false,
      reason: "fetch-failed",
    });

    const controller = new AbortController();
    controller.abort();
    const aborted = createHarness();
    expect(
      await aborted.service.fetchValidatedPortraitFile(
        elfInnkeeper,
        controller.signal,
      ),
    ).toEqual({ ok: false, reason: "aborted" });
    expect(aborted.fetchSpy).not.toHaveBeenCalled();
  });

  it("guards against active vault switches during applyCataloguePortraitToEntity", async () => {
    const harness = createHarness({
      fetchImpl: async () => {
        harness.setActiveVaultId("vault-2");
        return createWebpResponse();
      },
    });
    const res = await harness.service.applyCataloguePortraitToEntity(
      "npc-1",
      elfInnkeeper,
      { expectedVaultId: "vault-1" },
    );
    expect(res).toEqual({ ok: false, reason: "vault-changed" });
    expect(harness.updateEntity).not.toHaveBeenCalled();
  });

  it("auto-matches NPC and Creature drafts on save and persists images/img_* paths", async () => {
    const npcHarness = createHarness();
    const npcRes = await npcHarness.service.autoAttachGeneratedPortrait({
      entityId: "npc-1",
      title: "Bram",
      entityType: "character",
      sourceGeneratorId: "npc",
      themeId: "fantasy",
      options: { race: "Elf", role: "Bartender" },
    });
    expect(npcRes).toEqual({
      attached: true,
      image: "images/img_npc-1_1000.webp",
      assetId: "npc-elf-innkeeper",
    });
    expect(npcHarness.entityImages.get("npc-1")).toBe(
      "images/img_npc-1_1000.webp",
    );

    const creatureHarness = createHarness();
    const creatureRes =
      await creatureHarness.service.autoAttachGeneratedPortrait({
        entityId: "wolf-1",
        title: "Greyfang",
        entityType: "creature",
        labels: ["wolf"],
        sourceGeneratorId: "creature",
        themeId: "fantasy",
        options: { category: "Natural Beast", habitat: "Forest" },
      });
    expect(creatureRes).toEqual({
      attached: true,
      image: "images/img_wolf-1_1000.webp",
      assetId: "monster-wolf",
    });
    expect(
      creatureHarness.fetchSpy.mock.calls.some(([url]) =>
        String(url).includes("/api/artwork-demand"),
      ),
    ).toBe(false);
  });

  it("respects artworkMode, existing images, missing matches, and timeouts cleanly", async () => {
    for (const artworkMode of ["off", "silhouettes-only"] as const) {
      const harness = createHarness({ artworkMode });
      const res = await harness.service.autoAttachGeneratedPortrait({
        entityId: "npc-1",
        title: "Bram",
        entityType: "character",
        sourceGeneratorId: "npc",
        themeId: "fantasy",
        options: { race: "Elf", role: "Bartender" },
      });
      expect(res).toEqual({ attached: false, reason: "disabled-by-mode" });
      expect(harness.fetchSpy).not.toHaveBeenCalled();
    }

    const silhouettesFirst = createHarness({
      artworkMode: "silhouettes-first",
    });
    const skippedBySilhouette =
      await silhouettesFirst.service.autoAttachGeneratedPortrait({
        entityId: "npc-wiz",
        title: "Wizard",
        labels: ["wizard"],
        entityType: "character",
        sourceGeneratorId: "npc",
        themeId: "fantasy",
        options: { race: "Elf", role: "Bartender" },
      });
    expect(skippedBySilhouette).toEqual({
      attached: false,
      reason: "disabled-by-mode",
    });

    const existing = createHarness();
    existing.entityImages.set("npc-1", "images/custom.webp");
    expect(
      await existing.service.autoAttachGeneratedPortrait({
        entityId: "npc-1",
        title: "Bram",
        entityType: "character",
        sourceGeneratorId: "npc",
        themeId: "fantasy",
        options: { race: "Elf", role: "Bartender" },
      }),
    ).toEqual({ attached: false, reason: "existing-image" });

    const unmapped = createHarness();
    expect(
      await unmapped.service.autoAttachGeneratedPortrait({
        entityId: "npc-2",
        title: "Unknown",
        entityType: "character",
        sourceGeneratorId: "npc",
        themeId: "fantasy",
        options: { race: "Dragonborn" },
      }),
    ).toEqual({ attached: false, reason: "no-match" });

    const timeoutHarness = createHarness({
      autoMatchTimeoutMs: 20,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            {
              once: true,
            },
          );
        }),
    });
    expect(
      await timeoutHarness.service.autoAttachGeneratedPortrait({
        entityId: "npc-1",
        title: "Bram",
        entityType: "character",
        sourceGeneratorId: "npc",
        themeId: "fantasy",
        options: { race: "Elf", role: "Bartender" },
      }),
    ).toEqual({ attached: false, reason: "timeout" });
  });
});
