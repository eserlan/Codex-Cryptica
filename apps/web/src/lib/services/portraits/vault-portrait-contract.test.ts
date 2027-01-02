/** @vitest-environment jsdom */
import { cleanup, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphImageManager, GraphTransformer } from "graph-engine";
import { selectIllustration } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { Entity } from "schema";
import { ArtworkCache } from "#lib/services/adventure/artwork/artwork-cache.js";
import { saveEntityImageFile } from "#lib/components/entity-detail/entity-image-file.js";
import { VaultPortraitSnapshotService } from "./vault-portrait-snapshot.js";

const { vaultMock } = vi.hoisted(() => ({
  vaultMock: {
    isGuest: false,
    defaultVisibility: "visible" as const,
    activeVaultId: "vault-contract-1" as string | null,
    entities: new Map<string, Entity>(),
    blobs: new Map<string, Blob>(),
    resolveImageUrl: vi.fn(async (path: string) =>
      vaultMock.blobs.has(path) ? `blob:${path}` : "",
    ),
    saveImageToVault: vi.fn(async (file: Blob, entityId: string) => {
      const image = `images/img_${entityId}_1700000000000.webp`;
      const thumbnail = `images/img_${entityId}_1700000000000_thumb.webp`;
      vaultMock.blobs.set(image, file);
      vaultMock.blobs.set(thumbnail, file);
      return { image, thumbnail };
    }),
    updateEntity: vi.fn(
      async (id: string, patch: { image?: string; thumbnail?: string }) => {
        const existing = vaultMock.entities.get(id);
        if (!existing) return false;
        vaultMock.entities.set(id, { ...existing, ...patch });
        return true;
      },
    ),
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: vaultMock }));
vi.mock("#lib/stores/oracle.svelte.js", () => ({ oracle: { messages: [] } }));
vi.mock("#lib/stores/debug.svelte.js", () => ({
  debugStore: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("#lib/stores/map-session.svelte.js", () => ({ mapSession: {} }));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "fantasy" } },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: { openLightbox: vi.fn() },
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));

import DetailThumbnail from "#lib/components/entity-detail/DetailThumbnail.svelte";

const WEBP_HEADER = new TextEncoder().encode("RIFFxxxxWEBP");

function makeBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(WEBP_HEADER);
  return bytes;
}

describe("Vault portrait cross-layer contract", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vaultMock.entities.clear();
    vaultMock.blobs.clear();
    vaultMock.activeVaultId = "vault-contract-1";
    vaultMock.isGuest = false;
  });

  it("matches runtime catalogue -> validates WebP -> persists images/img_* -> resolves in DetailThumbnail and GraphImageManager with zero demand telemetry", async () => {
    const entity: Entity = {
      id: "npc-contract-1",
      title: "Bram",
      type: "character",
      labels: ["innkeeper"],
      content: "",
      lore: "Private secret lore that must never affect portrait matching",
      connections: [],
      createdAt: 1,
      updatedAt: 1,
    } as unknown as Entity;
    vaultMock.entities.set(entity.id, entity);

    const expectedAsset = selectIllustration(
      seedArtwork,
      {
        type: entity.type,
        title: entity.title,
        labels: entity.labels,
        cues: ["Innkeeper"],
      },
      "fantasy",
    )!;
    expect(expectedAsset).toBeTruthy();
    const expectedBytes = makeBytes(expectedAsset.variants.display.bytes);

    const fetchSpy = vi.fn(async (url: string) => {
      expect(url).toBe(expectedAsset.variants.display.url);
      return new Response(expectedBytes as BlobPart, {
        status: 200,
        headers: { "Content-Type": "image/webp" },
      });
    });

    const service = new VaultPortraitSnapshotService({
      isOnline: () => true,
      getActiveVaultId: () => vaultMock.activeVaultId,
      getArtworkMode: () => "illustrations-first",
      getEntityImage: (id) => vaultMock.entities.get(id)?.image,
      getCatalogue: async () => seedArtwork,
      fetch: fetchSpy,
      createArtworkCache: (guardedFetch) =>
        new ArtworkCache({
          read: async () => null,
          write: async () => {},
          fetch: guardedFetch,
          digest: async () => expectedAsset.variants.display.sha256,
          dimensions: async () => ({
            width: expectedAsset.variants.display.width,
            height: expectedAsset.variants.display.height,
          }),
        }),
      saveEntityImageFile: (id, file, overrides) =>
        saveEntityImageFile(id, file, {
          saveImageToVault: vaultMock.saveImageToVault,
          updateEntity: vaultMock.updateEntity,
          readDimensions: async () => ({
            width: expectedAsset.variants.display.width,
            height: expectedAsset.variants.display.height,
          }),
          notify: vi.fn(),
          ...overrides,
        }),
    });

    const attachResult = await service.autoAttachGeneratedPortrait({
      entityId: entity.id,
      title: entity.title,
      entityType: entity.type,
      labels: entity.labels,
      sourceGeneratorId: "npc",
      themeId: "fantasy",
      options: { role: "Innkeeper" },
    });

    expect(attachResult).toEqual({
      attached: true,
      image: `images/img_${entity.id}_1700000000000.webp`,
      assetId: expectedAsset.id,
    });

    const persisted = vaultMock.entities.get(entity.id)!;
    expect(persisted.image).toMatch(/^images\/img_npc-contract-1_\d+\.webp$/);
    expect(persisted.image).not.toMatch(/^images\/artwork_/);
    expect(persisted.thumbnail).toMatch(
      /^images\/img_npc-contract-1_\d+_thumb\.webp$/,
    );

    // Entity View thumbnail resolves local OPFS snapshot
    const view = render(DetailThumbnail, { entity: persisted });
    await waitFor(() => {
      const img = view.container.querySelector("img");
      expect(img?.getAttribute("src")).toBe(`blob:${persisted.image}`);
    });

    // Cytoscape Graph node data + GraphImageManager resolves local OPFS thumbnail
    const [nodeElement] = GraphTransformer.entitiesToElements([persisted]);
    const nodeData = nodeElement.data;
    expect(nodeData.image).toBe(persisted.image);
    expect(nodeData.thumbnail).toBe(persisted.thumbnail);

    const nodeStore: Record<string, unknown> = { ...nodeData };
    const mockNode = {
      id: () => persisted.id,
      hidden: () => false,
      removed: () => false,
      visible: () => true,
      position: () => ({ x: 0, y: 0 }),
      data: (key?: string | Record<string, unknown>, value?: unknown) => {
        if (typeof key === "object") {
          Object.assign(nodeStore, key);
          return mockNode;
        }
        if (key !== undefined && value !== undefined) {
          nodeStore[key] = value;
          return mockNode;
        }
        return key === undefined ? nodeStore : nodeStore[key];
      },
      removeData: vi.fn((key: string) => {
        delete nodeStore[key];
      }),
    };
    const mockCy = {
      destroyed: () => false,
      nodes: () => ({
        filter: (fn: (n: any) => boolean) => [mockNode].filter(fn),
      }),
      batch: (fn: () => void) => fn(),
      style: () => ({ update: vi.fn() }),
      on: vi.fn(),
      off: vi.fn(),
      extent: () => ({ x1: -100, y1: -100, x2: 100, y2: 100 }),
    };
    const manager = new GraphImageManager(mockCy as any);
    let resolvedDone!: () => void;
    const synced = new Promise<void>((resolve) => {
      resolvedDone = resolve;
    });
    manager.sync({
      showImages: true,
      resolveImageUrl: (path) => vaultMock.resolveImageUrl(path),
      releaseImageUrl: vi.fn(),
      onBatchApplied: resolvedDone,
    });
    await synced;
    expect(nodeStore.resolvedImage).toBe(`blob:${persisted.thumbnail}`);

    // Zero telemetry calls to /api/artwork-demand/*
    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).includes("/api/artwork-demand"),
      ),
    ).toBe(false);
  });

  it("preserves existing entity images and degrades to a silent no-op when offline or fetch fails", async () => {
    const existing: Entity = {
      id: "npc-existing",
      title: "Lyra",
      type: "character",
      labels: ["innkeeper"],
      image: "images/custom-keep.webp",
      content: "",
      lore: "",
      connections: [],
      createdAt: 1,
      updatedAt: 1,
    } as unknown as Entity;
    vaultMock.entities.set(existing.id, existing);

    const fetchSpy = vi.fn(async () => new Response("err", { status: 500 }));
    const service = new VaultPortraitSnapshotService({
      isOnline: () => false,
      getActiveVaultId: () => vaultMock.activeVaultId,
      getArtworkMode: () => "illustrations-first",
      getEntityImage: (id) => vaultMock.entities.get(id)?.image,
      getCatalogue: async () => seedArtwork,
      fetch: fetchSpy,
      createArtworkCache: (guardedFetch) =>
        new ArtworkCache({
          read: async () => null,
          write: async () => {},
          fetch: guardedFetch,
          digest: async () => "0".repeat(64),
          dimensions: async () => ({ width: 768, height: 1024 }),
        }),
      saveEntityImageFile: (id, file, overrides) =>
        saveEntityImageFile(id, file, {
          saveImageToVault: vaultMock.saveImageToVault,
          updateEntity: vaultMock.updateEntity,
          readDimensions: async () => ({
            width: expectedAsset.variants.display.width,
            height: expectedAsset.variants.display.height,
          }),
          notify: vi.fn(),
          ...overrides,
        }),
    });

    const skippedExisting = await service.autoAttachGeneratedPortrait({
      entityId: existing.id,
      title: existing.title,
      entityType: existing.type,
      labels: existing.labels,
      sourceGeneratorId: "npc",
      themeId: "fantasy",
    });
    expect(skippedExisting).toEqual({
      attached: false,
      reason: "existing-image",
    });
    expect(vaultMock.entities.get(existing.id)?.image).toBe(
      "images/custom-keep.webp",
    );

    const offlineEntity: Entity = {
      ...existing,
      id: "npc-offline",
      image: undefined,
    };
    vaultMock.entities.set(offlineEntity.id, offlineEntity);
    const offlineRes = await service.autoAttachGeneratedPortrait({
      entityId: offlineEntity.id,
      title: offlineEntity.title,
      entityType: offlineEntity.type,
      labels: offlineEntity.labels,
      sourceGeneratorId: "npc",
      themeId: "fantasy",
    });
    expect(offlineRes).toEqual({ attached: false, reason: "offline" });
    expect(vaultMock.entities.get(offlineEntity.id)?.image).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
