import { describe, expect, it, vi } from "vitest";
import {
  computeImageRevision,
  MAX_ENTITY_IMAGES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  resolveEntityImages,
  type EntityImageAttachment,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";

const cacheSet = vi.fn(async () => true);
const cacheInvalidatePreload = vi.fn();
const updateLastInternalChangeMock = vi.fn(async () => undefined);

vi.mock("../services/cache.svelte", () => ({
  cacheService: {
    set: (...args: unknown[]) =>
      (cacheSet as (...a: unknown[]) => unknown)(...args),
    getEntityContent: vi.fn(async () => null),
    invalidatePreload: (...args: unknown[]) =>
      (cacheInvalidatePreload as (...a: unknown[]) => unknown)(...args),
  },
}));
vi.mock("./vault/registry", () => ({
  updateLastInternalChange: (...args: unknown[]) =>
    (updateLastInternalChangeMock as (...a: unknown[]) => unknown)(...args),
}));

import {
  undoAddedEntityImage,
  undoDetachedEntityImage,
  undoUpdatedEntityImage,
  vaultEntityImageWriter,
  type AddedEntityImageUndoInfo,
  type DetachedEntityImageUndoInfo,
  type UpdatedEntityImageUndoInfo,
  type VaultImageWriteTarget,
} from "./chat-bridge-images";
import {
  EntityPersistenceService,
  type VaultScopedEntityCommitParams,
} from "./vault/entity-persistence";
import type { LocalEntity } from "./vault/types";

function makeEntity(overrides: Partial<LocalEntity> = {}): LocalEntity {
  return {
    id: "tavern",
    type: "location",
    title: "The Crooked Copper",
    labels: [],
    aliases: [],
    connections: [],
    content: "Dockside tavern prose.",
    lore: "Smuggler cellar below.",
    status: "active",
    createdAt: 100,
    updatedAt: 200,
    ...overrides,
  };
}

function makeStagedPayload(
  overrides: Partial<StagedTransferPayload> = {},
): StagedTransferPayload {
  return {
    transferId: "tr_test_1",
    binding: {
      sessionKey: "sess_1",
      vaultId: "vault_1",
      entityId: "tavern",
      entityTitle: "The Crooked Copper",
      intent: "add",
    },
    bytes: new Uint8Array([1, 2, 3, 4]),
    asset: {
      mimeType: "image/png",
      bytes: 4,
      width: 1024,
      height: 768,
      sourceSha256: "a".repeat(64),
    },
    ...overrides,
  };
}

function createHarness(initialEntity: LocalEntity = makeEntity()) {
  const opfsFiles = new Map<string, Blob>();
  const deletedPaths: string[][] = [];
  const entities: Record<string, LocalEntity> = {
    [initialEntity.id]: { ...initialEntity },
  };
  let activeVaultId: string | null = "vault_1";
  let editingId: string | null = null;
  let contentVerified = true;
  let saveToDiskImpl: (
    vaultHandle: FileSystemDirectoryHandle,
    vaultId: string,
    entity: LocalEntity,
    isGuest: boolean,
  ) => Promise<void> = async () => {};
  const onAddedCalls: AddedEntityImageUndoInfo[] = [];
  const onUpdatedCalls: UpdatedEntityImageUndoInfo[] = [];
  const onDetachedCalls: DetachedEntityImageUndoInfo[] = [];
  const notifyCalls: Array<{ message: string; type: string }> = [];
  let replaceSeq = 0;
  const diskWrites: Array<{
    vaultHandle: FileSystemDirectoryHandle;
    vaultId: string;
    entity: LocalEntity;
  }> = [];

  const vaultHandle = { name: "vault_1" } as FileSystemDirectoryHandle;
  const saveToDisk = vi.fn(
    async (
      handle: FileSystemDirectoryHandle,
      vaultId: string,
      entity: LocalEntity,
      isGuest: boolean,
    ) => {
      diskWrites.push({ vaultHandle: handle, vaultId, entity });
      await saveToDiskImpl(handle, vaultId, entity, isGuest);
    },
  );
  const enqueueSave = vi.fn(
    async <T>(_id: string, task: () => Promise<T>): Promise<T> => task(),
  );

  const persistence = new EntityPersistenceService({
    repository: {
      get entities() {
        return entities;
      },
      pendingSaveCount: 0,
      enqueueSave,
      waitForAllSaves: async () => {},
      saveToDisk,
    } as unknown as ConstructorParameters<
      typeof EntityPersistenceService
    >[0]["repository"],
    activeVaultId: () => activeVaultId,
    isGuest: () => false,
    getSpecificVaultHandle: async () => vaultHandle,
    isContentLoaded: () => true,
    loadContent: async () => {},
    markContentLoaded: () => {},
    setStatus: () => {},
    setErrorMessage: () => {},
  });

  const target: VaultImageWriteTarget = {
    get activeVaultId() {
      return activeVaultId;
    },
    defaultVisibility: "visible",
    isGuest: false,
    isInitialized: true,
    entities,
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: vi.fn(() => contentVerified),
    getActiveVaultHandle: vi.fn(async () => vaultHandle),
    saveImageToVault: vi.fn(async (_blob, entityId, _name, opts) => {
      const imagePath = `images/img_${entityId}_${opts?.uniqueSuffix ?? "x"}.webp`;
      const thumbPath = `images/img_${entityId}_${opts?.uniqueSuffix ?? "x"}_thumb.webp`;
      opfsFiles.set(
        imagePath,
        new Blob([new Uint8Array(16)], { type: "image/webp" }),
      );
      opfsFiles.set(
        thumbPath,
        new Blob([new Uint8Array(8)], { type: "image/webp" }),
      );
      return {
        image: imagePath,
        thumbnail: thumbPath,
        sha256: "b".repeat(64),
        mimeType: "image/webp" as const,
        width: 1024,
        height: 768,
      };
    }),
    commitEntityConditionally: vi.fn(
      (params: Omit<VaultScopedEntityCommitParams, "applyInMemory">) =>
        persistence.persistEntityConditionally({
          ...params,
          applyInMemory: (expectedLive, next) => {
            if (entities[params.entityId] !== expectedLive) return false;
            entities[params.entityId] = next;
            return true;
          },
        }),
    ),
  };

  const writer = vaultEntityImageWriter(target, (id) => editingId === id, {
    now: () => 5000,
    createImageId: () => "img_added_1",
    createReplacementSuffix: (imageId) => `${imageId}_r${++replaceSeq}`,
    deleteFile: async (path) => {
      deletedPaths.push(path);
      opfsFiles.delete(path.join("/"));
    },
    readStoredBlob: async (path) => {
      const blob = opfsFiles.get(path.join("/"));
      if (!blob) throw new Error("NotFoundError");
      return blob;
    },
    onAdded: (undo) => onAddedCalls.push(undo),
    onUpdated: (undo) => onUpdatedCalls.push(undo),
    onDetached: (undo) => onDetachedCalls.push(undo),
  });

  return {
    target,
    persistence,
    entities,
    opfsFiles,
    deletedPaths,
    diskWrites,
    saveToDisk,
    vaultHandle,
    onAddedCalls,
    onUpdatedCalls,
    onDetachedCalls,
    notifyCalls,
    writer,
    setVaultId: (v: string | null) => {
      activeVaultId = v;
    },
    setEditing: (id: string | null) => {
      editingId = id;
    },
    setContentVerified: (v: boolean) => {
      contentVerified = v;
    },
    setSaveToDiskImpl: (fn: typeof saveToDiskImpl) => {
      saveToDiskImpl = fn;
    },
    undo: (info: AddedEntityImageUndoInfo) =>
      undoAddedEntityImage(target, (id) => editingId === id, info, {
        notify: (message, type) => notifyCalls.push({ message, type }),
      }),
    undoUpdate: (info: UpdatedEntityImageUndoInfo) =>
      undoUpdatedEntityImage(target, (id) => editingId === id, info, {
        notify: (message, type) => notifyCalls.push({ message, type }),
      }),
    undoDetach: (info: DetachedEntityImageUndoInfo) =>
      undoDetachedEntityImage(target, (id) => editingId === id, info, {
        notify: (message, type) => notifyCalls.push({ message, type }),
      }),
  };
}

describe("vaultEntityImageWriter & undoAddedEntityImage (#6594)", () => {
  it("attaches non-primary image while preserving legacy primary and prose", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/existing_cover.webp",
        thumbnail: "images/existing_cover_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Mist over docks",
          provider: "gemini",
        },
      }),
    );
    const prep = await h.writer.prepareEntity("tavern", () => true);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const rev = await computeImageRevision(prep.snapshot);
    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-1",
        role: "floorplan",
        label: "Ground Floor",
        caption: "Main taproom.",
        alt: "Tavern floorplan",
      },
      makeStagedPayload(),
      () => true,
    );

    expect(res).toMatchObject({
      outcome: "saved",
      entityId: "tavern",
      imageId: "img_added_1",
      isPrimary: false,
      role: "floorplan",
      visibility: "visible",
      mimeType: "image/webp",
      width: 1024,
      height: 768,
      sourceSha256: "a".repeat(64),
      sha256: "b".repeat(64),
    });
    expect(Object.hasOwn(res, "content")).toBe(false);

    // Legacy primary & prose stay untouched; legacy-primary is materialised at index 0.
    const savedEntity = h.entities.tavern;
    expect(savedEntity.image).toBe("images/existing_cover.webp");
    expect(savedEntity.thumbnail).toBe("images/existing_cover_thumb.webp");
    expect(savedEntity.imageFocus).toBe("top");
    expect(savedEntity.imageArtDirection).toEqual({
      artDirectionVersion: 2,
      prompt: "Mist over docks",
      provider: "gemini",
    });
    expect(savedEntity.content).toBe("Dockside tavern prose.");
    expect(savedEntity.images?.map((i) => i.id)).toEqual([
      "legacy-primary",
      "img_added_1",
    ]);
    expect(h.onAddedCalls).toHaveLength(1);
  });

  it("mirrors primary fields and clears imageArtDirection on setAsPrimary unless generated", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/old.webp",
        thumbnail: "images/old_thumb.webp",
        imageFocus: "bottom",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Old prompt",
          provider: "gemini",
        },
      }),
    );
    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-primary",
        role: "exterior",
        setAsPrimary: true,
        provenance: { kind: "external", creator: "Alex" },
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res).toMatchObject({ outcome: "saved", isPrimary: true });
    expect(h.entities.tavern.image).toBe("images/img_tavern_img_added_1.webp");
    expect(h.entities.tavern.thumbnail).toBe(
      "images/img_tavern_img_added_1_thumb.webp",
    );
    expect(h.entities.tavern.imageFocus).toBeUndefined();
    expect(h.entities.tavern.imageArtDirection).toBeUndefined();
  });

  it("forces visibility: hidden when the parent entity is hidden from players", async () => {
    const h = createHarness(makeEntity({ visibility: "hidden" }));
    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-hidden",
        role: "handout",
        visibility: "visible",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res).toMatchObject({ outcome: "saved", visibility: "hidden" });
    expect(h.entities.tavern.images?.[0].visibility).toBe("hidden");
  });

  it("enforces legacy promotion boundary at 30 vs 31 existing gallery images", async () => {
    const makeAttachment = (idx: number): EntityImageAttachment => ({
      id: `img_${idx}`,
      image: `images/img_${idx}.webp`,
      role: "other",
      visibility: "visible",
      createdAt: idx,
      updatedAt: idx,
    });

    // 30 gallery + 1 legacy = 31 -> allows adding 1 more (32nd).
    const h30 = createHarness(
      makeEntity({
        image: "images/legacy.webp",
        images: Array.from({ length: 30 }, (_, i) => makeAttachment(i)),
      }),
    );
    const prep30 = await h30.writer.prepareEntity("tavern", () => true);
    if (!prep30.ok) throw new Error("prep30 failed");
    const rev30 = await computeImageRevision(prep30.snapshot);
    const ok30 = await h30.writer.commitAdd(
      prep30.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev30,
        requestId: "req-30",
        role: "other",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(ok30.outcome).toBe("saved");
    expect(h30.entities.tavern.images).toHaveLength(MAX_ENTITY_IMAGES);

    // 31 gallery + 1 unmaterialised legacy = 32 -> rejects with capacity_exceeded.
    const h31 = createHarness(
      makeEntity({
        image: "images/legacy.webp",
        images: Array.from({ length: 31 }, (_, i) => makeAttachment(i)),
      }),
    );
    const prep31 = await h31.writer.prepareEntity("tavern", () => true);
    if (!prep31.ok) throw new Error("prep31 failed");
    const rev31 = await computeImageRevision(prep31.snapshot);
    const blocked31 = await h31.writer.commitAdd(
      prep31.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev31,
        requestId: "req-31",
        role: "other",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(blocked31).toMatchObject({
      outcome: "conflict",
      code: "capacity_exceeded",
    });
    expect(h31.opfsFiles.size).toBe(0);
    expect(h31.deletedPaths).toEqual([
      ["images", "img_tavern_img_added_1.webp"],
      ["images", "img_tavern_img_added_1_thumb.webp"],
    ]);
  });

  it("rolls back OPFS files and preserves entity state when disk persistence fails", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/original.webp",
        thumbnail: "images/original_thumb.webp",
        imageFocus: "center",
      }),
    );
    h.setSaveToDiskImpl(async () => {
      throw new Error("OPFS quota exceeded");
    });

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-disk-fail",
        role: "interior",
        setAsPrimary: true,
      },
      makeStagedPayload(),
      () => true,
    );

    expect(res).toMatchObject({
      outcome: "unavailable",
      code: "persistence_failed",
    });
    expect(h.opfsFiles.size).toBe(0);
    expect(h.deletedPaths).toEqual([
      ["images", "img_tavern_img_added_1.webp"],
      ["images", "img_tavern_img_added_1_thumb.webp"],
    ]);
    expect(h.entities.tavern.image).toBe("images/original.webp");
    expect(h.entities.tavern.thumbnail).toBe("images/original_thumb.webp");
    expect(h.entities.tavern.imageFocus).toBe("center");
    expect(h.entities.tavern.images).toBeUndefined();
    expect(h.entities.tavern.updatedAt).toBe(200);
    expect(h.onAddedCalls).toHaveLength(0);
  });

  it("rejects concurrent entity mutations without silently dropping images or reporting saved", async () => {
    // 1. Concurrent images mutation during saveImageToVault -> abort before saveToDisk, roll back OPFS files
    const h1 = createHarness(makeEntity());
    const prep1 = await h1.writer.prepareEntity("tavern", () => true);
    if (!prep1.ok) throw new Error("prep failed");
    const rev1 = await computeImageRevision(prep1.snapshot);
    const origSave = h1.target.saveImageToVault;
    h1.target.saveImageToVault = vi.fn(async (blob, entityId, name, opts) => {
      h1.entities.tavern = {
        ...h1.entities.tavern,
        images: [
          {
            id: "img_concurrent",
            image: "images/concurrent.webp",
            role: "handout",
            visibility: "visible",
            createdAt: 4000,
            updatedAt: 4000,
          },
        ],
      };
      return origSave(blob, entityId, name, opts);
    });

    const res1 = await h1.writer.commitAdd(
      prep1.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev1,
        requestId: "req-concurrent-save",
        role: "exterior",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res1).toMatchObject({ outcome: "conflict" });
    expect(h1.saveToDisk).not.toHaveBeenCalled();
    expect(h1.opfsFiles.size).toBe(0);
    expect(h1.deletedPaths).toHaveLength(2);
    expect(h1.entities.tavern.images?.map((i) => i.id)).toEqual([
      "img_concurrent",
    ]);
    expect(h1.onAddedCalls).toHaveLength(0);

    // 2. Concurrent in-memory mutation while saveToDisk is in flight -> disk write landed, so keep OPFS files and return unknown
    const h2 = createHarness(makeEntity());
    const prep2 = await h2.writer.prepareEntity("tavern", () => true);
    if (!prep2.ok) throw new Error("prep failed");
    const rev2 = await computeImageRevision(prep2.snapshot);
    h2.setSaveToDiskImpl(async () => {
      h2.entities.tavern = {
        ...h2.entities.tavern,
        title: "Renamed Mid-Write",
        images: [
          {
            id: "img_mid_write",
            image: "images/mid_write.webp",
            role: "portrait",
            visibility: "visible",
            createdAt: 4500,
            updatedAt: 4500,
          },
        ],
      };
    });

    const res2 = await h2.writer.commitAdd(
      prep2.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev2,
        requestId: "req-concurrent-disk",
        role: "exterior",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res2).toMatchObject({ outcome: "unknown" });
    expect(h2.saveToDisk).toHaveBeenCalledTimes(1);
    expect(h2.opfsFiles.size).toBe(2);
    expect(h2.deletedPaths).toHaveLength(0);
    expect(h2.entities.tavern.title).toBe("Renamed Mid-Write");
    expect(h2.entities.tavern.images?.map((i) => i.id)).toEqual([
      "img_mid_write",
    ]);
    expect(h2.onAddedCalls).toHaveLength(0);

    // 3. Defensive check: if commit reports saved without addedImageId present, return unknown with no Undo toast or OPFS deletion
    const h3 = createHarness(makeEntity());
    h3.target.commitEntityConditionally = vi.fn(async (params) => {
      const prepared = await params.prepare(h3.entities.tavern);
      if (!prepared.ok) throw new Error(`unexpected abort: ${prepared.reason}`);
      // Intentionally drop images (simulating an overtaken merge bug)
      h3.entities.tavern = { ...h3.entities.tavern, updatedAt: 9999 };
      return { status: "saved", entity: h3.entities.tavern };
    });
    const prep3 = await h3.writer.prepareEntity("tavern", () => true);
    if (!prep3.ok) throw new Error("prep failed");
    const rev3 = await computeImageRevision(prep3.snapshot);
    const res3 = await h3.writer.commitAdd(
      prep3.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev3,
        requestId: "req-missing-image",
        role: "exterior",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res3).toMatchObject({ outcome: "unknown" });
    expect(h3.opfsFiles.size).toBe(2);
    expect(h3.deletedPaths).toHaveLength(0);
    expect(h3.onAddedCalls).toHaveLength(0);
  });

  it("preserves Vault A OPFS files and leaves Vault B untouched on vault switch after disk write", async () => {
    const h = createHarness(makeEntity());
    const vaultBEntity = makeEntity({
      title: "Vault B Tavern",
      content: "Different vault prose.",
    });
    h.setSaveToDiskImpl(async (_handle, vaultId, entity) => {
      expect(vaultId).toBe("vault_1");
      expect(entity.images?.map((i) => i.id)).toEqual(["img_added_1"]);
      h.setVaultId("vault_2");
      h.entities.tavern = vaultBEntity;
    });

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);
    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-switch-after-disk",
        role: "exterior",
        setAsPrimary: true,
      },
      makeStagedPayload(),
      () => true,
    );

    expect(res).toMatchObject({ outcome: "unknown" });
    expect(h.diskWrites).toHaveLength(1);
    expect(h.diskWrites[0].vaultHandle).toBe(h.vaultHandle);
    expect(h.opfsFiles.size).toBe(2);
    expect(h.deletedPaths).toHaveLength(0);
    expect(h.entities.tavern).toBe(vaultBEntity);
    expect(h.entities.tavern.images).toBeUndefined();
    expect(h.onAddedCalls).toHaveLength(0);
  });

  it("keeps OPFS files and returns saved if post-disk cache bookkeeping fails", async () => {
    cacheSet.mockRejectedValueOnce(new Error("IDB quota exceeded"));
    const h = createHarness(makeEntity());
    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-cache-fail",
        role: "floorplan",
      },
      makeStagedPayload(),
      () => true,
    );

    expect(res).toMatchObject({ outcome: "saved", imageId: "img_added_1" });
    expect(h.opfsFiles.size).toBe(2);
    expect(h.deletedPaths).toHaveLength(0);
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual(["img_added_1"]);
    expect(h.onAddedCalls).toHaveLength(1);
  });

  it("aborts before writing on vault switch during handle lookup and scopes save+rollback to the captured handle", async () => {
    // 1. Vault switches while getActiveVaultHandle() is awaiting -> saveImageToVault is never called
    const h1 = createHarness();
    const handleA = { name: "vault_1" } as FileSystemDirectoryHandle;
    h1.target.getActiveVaultHandle = vi.fn(async () => {
      h1.setVaultId("vault_2");
      return handleA;
    });
    const prep1 = await h1.writer.prepareEntity("tavern", () => true);
    if (!prep1.ok) throw new Error("prep failed");
    const res1 = await h1.writer.commitAdd(
      prep1.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: await computeImageRevision(prep1.snapshot),
        requestId: "req-switch-before-save",
        role: "exterior",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res1).toMatchObject({
      outcome: "unavailable",
      code: "persistence_failed",
    });
    expect(h1.target.saveImageToVault).not.toHaveBeenCalled();

    // 2. Vault switches while saveImageToVault() is awaiting -> save uses handleA and rollback deletes from handleA
    const h2 = createHarness();
    const handleA2 = { name: "vault_1" } as FileSystemDirectoryHandle;
    const deletedHandles: FileSystemDirectoryHandle[] = [];
    const writer2 = vaultEntityImageWriter(h2.target, () => false, {
      now: () => 5000,
      createImageId: () => "img_added_1",
      deleteFile: async (path, root) => {
        deletedHandles.push(root);
        h2.deletedPaths.push(path);
        h2.opfsFiles.delete(path.join("/"));
      },
      readStoredBlob: async (path) => {
        const blob = h2.opfsFiles.get(path.join("/"));
        if (!blob) throw new Error("NotFoundError");
        return blob;
      },
    });
    h2.target.getActiveVaultHandle = vi.fn(async () => handleA2);
    const origSave = h2.target.saveImageToVault;
    h2.target.saveImageToVault = vi.fn(async (blob, entityId, name, opts) => {
      expect(opts?.vaultHandle).toBe(handleA2);
      h2.setVaultId("vault_2");
      return origSave(blob, entityId, name, opts);
    });
    const prep2 = await writer2.prepareEntity("tavern", () => true);
    if (!prep2.ok) throw new Error("prep failed");
    const res2 = await writer2.commitAdd(
      prep2.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: await computeImageRevision(prep2.snapshot),
        requestId: "req-switch-during-save",
        role: "exterior",
      },
      makeStagedPayload(),
      () => true,
    );
    expect(res2).toMatchObject({
      outcome: "unavailable",
    });
    expect(h2.opfsFiles.size).toBe(0);
    expect(deletedHandles).toEqual([handleA2, handleA2]);
  });

  it("rolls back OPFS files when stored WebP exceeds 5 MiB backup cap", async () => {
    const h = createHarness();
    h.target.saveImageToVault = vi.fn(async () => {
      const imagePath = "images/img_tavern_img_added_1.webp";
      const thumbPath = "images/img_tavern_img_added_1_thumb.webp";
      h.opfsFiles.set(
        imagePath,
        new Blob([new Uint8Array(MAX_IMAGE_TRANSFER_STORED_BYTES + 1)], {
          type: "image/webp",
        }),
      );
      h.opfsFiles.set(
        thumbPath,
        new Blob([new Uint8Array(8)], { type: "image/webp" }),
      );
      return {
        image: imagePath,
        thumbnail: thumbPath,
        sha256: "b".repeat(64),
        mimeType: "image/webp" as const,
        width: 4000,
        height: 4000,
      };
    });

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-oversized",
        role: "other",
      },
      makeStagedPayload(),
      () => true,
    );

    expect(res).toMatchObject({
      outcome: "unavailable",
      code: "converted_exceeds_backup_limit",
    });
    expect(h.opfsFiles.size).toBe(0);
    expect(h.deletedPaths).toHaveLength(2);
    expect(h.saveToDisk).not.toHaveBeenCalled();
    expect(h.onAddedCalls).toHaveLength(0);
  });

  it("soft-detaches added image on Undo while retaining OPFS files and refusing on vault switch or active edit", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/original.webp",
        thumbnail: "images/original_thumb.webp",
        imageFocus: "top",
      }),
    );
    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    await h.writer.commitAdd(
      prep.snapshot,
      {
        entityId: "tavern",
        transferId: "tr_test_1",
        expectedImageRevision: rev,
        requestId: "req-undo",
        role: "exterior",
        setAsPrimary: true,
      },
      makeStagedPayload(),
      () => true,
    );
    const undoInfo = h.onAddedCalls[0];
    expect(undoInfo).toBeDefined();

    // Refuses cleanly on vault switch
    h.setVaultId("vault_2");
    expect(await h.undo(undoInfo)).toBe(false);
    expect(h.entities.tavern.images).toHaveLength(2);
    h.setVaultId("vault_1");

    // Refuses cleanly when entry is open in edit mode
    h.setEditing("tavern");
    expect(await h.undo(undoInfo)).toBe(false);
    expect(h.entities.tavern.images).toHaveLength(2);
    h.setEditing(null);

    // Concurrent edit to prose & another attachment stays intact on Undo
    h.entities.tavern.content = "Updated prose.";
    h.entities.tavern.images!.push({
      id: "img_concurrent",
      image: "images/concurrent.webp",
      role: "handout",
      visibility: "visible",
      createdAt: 6000,
      updatedAt: 6000,
    });

    expect(await h.undo(undoInfo)).toBe(true);
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual([
      "legacy-primary",
      "img_concurrent",
    ]);
    expect(h.entities.tavern.content).toBe("Updated prose.");
    expect(h.entities.tavern.image).toBe("images/original.webp");
    expect(h.entities.tavern.thumbnail).toBe("images/original_thumb.webp");
    expect(h.entities.tavern.imageFocus).toBe("top");
    // OPFS files are retained on soft-detach Undo
    expect(h.opfsFiles.has("images/img_tavern_img_added_1.webp")).toBe(true);
    expect(h.opfsFiles.has("images/img_tavern_img_added_1_thumb.webp")).toBe(
      true,
    );
  });
});

describe("vaultEntityImageUpdater, vaultEntityImageDetacher & Undo (#6596)", () => {
  it("updates metadata only, clears nullable fields, preserves internalNotes on same kind, and returns no_change when identical", async () => {
    const existingAttachment: EntityImageAttachment = {
      id: "img_floor_1",
      image: "images/floor_1.webp",
      thumbnail: "images/floor_1_thumb.webp",
      role: "floorplan",
      label: "Ground Floor",
      caption: "Taproom level",
      alt: "Ground floor map",
      visibility: "visible",
      imageFocus: "center",
      provenance: {
        kind: "generated",
        generator: "gemini",
        sourceSha256: "f".repeat(64),
        internalNotes: "Prompt: ink floorplan",
      },
      mimeType: "image/webp",
      width: 1024,
      height: 768,
      sha256: "e".repeat(64),
      createdAt: 1000,
      updatedAt: 1000,
    };
    const h = createHarness(
      makeEntity({
        images: [existingAttachment],
      }),
    );
    h.opfsFiles.set("images/floor_1.webp", new Blob([new Uint8Array(10)]));

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev1 = await computeImageRevision(prep.snapshot);

    // No-op effective metadata -> no_change, zero disk writes, no Undo toast
    const noChange = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_floor_1",
        expectedImageRevision: rev1,
        requestId: "req-no-change",
        role: "floorplan",
        visibility: "visible",
      },
      undefined,
      () => true,
    );
    expect(noChange).toMatchObject({
      outcome: "no_change",
      replacedBytes: false,
      imageRevision: rev1,
    });
    expect(h.saveToDisk).not.toHaveBeenCalled();
    expect(h.onUpdatedCalls).toHaveLength(0);

    // Update caption, clear label/alt via null, update provenance with same kind (preserves internalNotes & sourceSha256)
    const updated = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_floor_1",
        expectedImageRevision: rev1,
        requestId: "req-meta-1",
        label: null,
        alt: null,
        caption: "Updated cellar stairs.",
        visibility: "hidden",
        provenance: {
          kind: "generated",
          generator: "imagen",
        },
      },
      undefined,
      () => true,
    );
    expect(updated).toMatchObject({
      outcome: "saved",
      entityId: "tavern",
      imageId: "img_floor_1",
      replacedBytes: false,
      visibility: "hidden",
    });
    expect(h.target.saveImageToVault).not.toHaveBeenCalled();
    expect(h.saveToDisk).toHaveBeenCalledTimes(1);

    const attAfter = h.entities.tavern.images![0];
    expect(attAfter.label).toBeUndefined();
    expect(attAfter.alt).toBeUndefined();
    expect(attAfter.caption).toBe("Updated cellar stairs.");
    expect(attAfter.imageFocus).toBe("center");
    expect(attAfter.createdAt).toBe(1000);
    expect(attAfter.updatedAt).toBe(5000);
    expect(attAfter.provenance).toEqual({
      kind: "generated",
      generator: "imagen",
      sourceSha256: "f".repeat(64),
      internalNotes: "Prompt: ink floorplan",
    });

    // Changing provenance kind drops stale internalNotes; clearProvenance clears all attribution & notes
    const prep2 = await h.writer.prepareEntity("tavern", () => true);
    if (!prep2.ok) throw new Error("prep2 failed");
    const rev2 = await computeImageRevision(prep2.snapshot);
    const kindChanged = await h.writer.commitUpdate!(
      prep2.snapshot,
      {
        entityId: "tavern",
        imageId: "img_floor_1",
        expectedImageRevision: rev2,
        requestId: "req-meta-2",
        provenance: { kind: "external", creator: "Cartographer" },
      },
      undefined,
      () => true,
    );
    expect(kindChanged).toMatchObject({ outcome: "saved" });
    expect(h.entities.tavern.images![0].provenance).toEqual({
      kind: "external",
      creator: "Cartographer",
      sourceSha256: "f".repeat(64),
    });

    const prep3 = await h.writer.prepareEntity("tavern", () => true);
    if (!prep3.ok) throw new Error("prep3 failed");
    const rev3 = await computeImageRevision(prep3.snapshot);
    const cleared = await h.writer.commitUpdate!(
      prep3.snapshot,
      {
        entityId: "tavern",
        imageId: "img_floor_1",
        expectedImageRevision: rev3,
        requestId: "req-meta-3",
        clearProvenance: true,
      },
      undefined,
      () => true,
    );
    expect(cleared).toMatchObject({
      outcome: "saved",
      provenanceReset: true,
    });
    expect(h.entities.tavern.images![0].provenance).toEqual({
      kind: "unknown",
      sourceSha256: "f".repeat(64),
    });
  });

  it("replaces bytes with fresh filename, keeps old OPFS file, resets provenance, clears imageArtDirection on primary, and supports Undo with superseded guard", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/old_cover.webp",
        thumbnail: "images/old_cover_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Old cover prompt",
          provider: "gemini",
        },
      }),
    );
    h.opfsFiles.set("images/old_cover.webp", new Blob([new Uint8Array(12)]));
    h.opfsFiles.set(
      "images/old_cover_thumb.webp",
      new Blob([new Uint8Array(6)]),
    );

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "legacy-primary",
        expectedImageRevision: rev,
        requestId: "req-replace-legacy",
        role: "exterior",
      },
      makeStagedPayload({
        binding: {
          sessionKey: "sess_1",
          vaultId: "vault_1",
          entityId: "tavern",
          entityTitle: "The Crooked Copper",
          intent: "replace",
          targetImageId: "legacy-primary",
        },
      }),
      () => true,
    );

    expect(res).toMatchObject({
      outcome: "saved",
      entityId: "tavern",
      imageId: "legacy-primary",
      replacedBytes: true,
      provenanceReset: true,
      isPrimary: true,
      role: "exterior",
      sourceSha256: "a".repeat(64),
      sha256: "b".repeat(64),
    });
    expect(h.entities.tavern.image).toBe(
      "images/img_tavern_legacy-primary_r1.webp",
    );
    expect(h.entities.tavern.imageFocus).toBe("top");
    expect(h.entities.tavern.imageArtDirection).toBeUndefined();
    expect(h.entities.tavern.images![0].provenance).toEqual({
      kind: "unknown",
      sourceSha256: "a".repeat(64),
    });
    // Old OPFS files stayed completely intact
    expect(h.opfsFiles.has("images/old_cover.webp")).toBe(true);
    expect(h.opfsFiles.has("images/old_cover_thumb.webp")).toBe(true);

    const undoInfo = h.onUpdatedCalls[0];
    expect(undoInfo).toBeDefined();

    // Refuses if superseded by a newer replacement
    const savedPath = h.entities.tavern.image;
    h.entities.tavern.images![0].image = "images/newer_replace.webp";
    h.entities.tavern.image = "images/newer_replace.webp";
    expect(await h.undoUpdate(undoInfo)).toBe(false);

    // Restores cleanly when matching writtenImagePath
    h.entities.tavern.images![0].image = savedPath!;
    h.entities.tavern.image = savedPath;
    expect(await h.undoUpdate(undoInfo)).toBe(true);
    expect(h.entities.tavern.image).toBe("images/old_cover.webp");
    expect(h.entities.tavern.thumbnail).toBe("images/old_cover_thumb.webp");
    expect(h.entities.tavern.imageFocus).toBe("top");
    expect(h.entities.tavern.imageArtDirection).toEqual({
      artDirectionVersion: 2,
      prompt: "Old cover prompt",
      provider: "gemini",
    });
    expect(h.entities.tavern.images![0].role).toBe("other");
    // Replacement OPFS file is retained (non-destructive Undo)
    expect(h.opfsFiles.has("images/img_tavern_legacy-primary_r1.webp")).toBe(
      true,
    );
  });

  it("rolls back ONLY newly written replacement OPFS files on 5 MiB cap or disk failure", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/old_cover.webp",
        images: [
          {
            id: "img_1",
            image: "images/old_cover.webp",
            thumbnail: "images/old_cover_thumb.webp",
            role: "exterior",
            visibility: "visible",
            createdAt: 100,
            updatedAt: 100,
          },
        ],
      }),
    );
    h.opfsFiles.set("images/old_cover.webp", new Blob([new Uint8Array(12)]));
    h.opfsFiles.set(
      "images/old_cover_thumb.webp",
      new Blob([new Uint8Array(6)]),
    );
    h.setSaveToDiskImpl(async () => {
      throw new Error("Disk write failed");
    });

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_1",
        expectedImageRevision: rev,
        requestId: "req-fail-replace",
      },
      makeStagedPayload({
        binding: {
          sessionKey: "sess_1",
          vaultId: "vault_1",
          entityId: "tavern",
          entityTitle: "The Crooked Copper",
          intent: "replace",
          targetImageId: "img_1",
        },
      }),
      () => true,
    );
    expect(res).toMatchObject({
      outcome: "unavailable",
      code: "persistence_failed",
    });
    // Old OPFS files untouched; new replacement files deleted
    expect(h.opfsFiles.has("images/old_cover.webp")).toBe(true);
    expect(h.opfsFiles.has("images/old_cover_thumb.webp")).toBe(true);
    expect(h.opfsFiles.has("images/img_tavern_img_1_r1.webp")).toBe(false);
    expect(h.deletedPaths).toEqual([
      ["images", "img_tavern_img_1_r1.webp"],
      ["images", "img_tavern_img_1_r1_thumb.webp"],
    ]);
    expect(h.entities.tavern.image).toBe("images/old_cover.webp");
    expect(h.onUpdatedCalls).toHaveLength(0);
  });

  it("soft-detaches primary and non-primary images without silent promotion or OPFS deletion, and restores via Undo", async () => {
    const primaryAtt: EntityImageAttachment = {
      id: "img_cover",
      image: "images/cover.webp",
      thumbnail: "images/cover_thumb.webp",
      role: "exterior",
      visibility: "visible",
      imageFocus: "top",
      createdAt: 100,
      updatedAt: 100,
    };
    const floorAtt: EntityImageAttachment = {
      id: "img_floor",
      image: "images/floor.webp",
      role: "floorplan",
      visibility: "hidden",
      createdAt: 200,
      updatedAt: 200,
    };
    const h = createHarness(
      makeEntity({
        image: "images/cover.webp",
        thumbnail: "images/cover_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Cover prompt",
          provider: "gemini",
        },
        images: [primaryAtt, floorAtt],
      }),
    );
    h.opfsFiles.set("images/cover.webp", new Blob([new Uint8Array(10)]));
    h.opfsFiles.set("images/floor.webp", new Blob([new Uint8Array(10)]));

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    // Detach primary: clears primary fields WITHOUT silently promoting img_floor
    const detachRes = await h.writer.commitDetach!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_cover",
        expectedImageRevision: rev,
        requestId: "req-detach-cover",
      },
      () => true,
    );
    expect(detachRes).toMatchObject({
      outcome: "saved",
      entityId: "tavern",
      detachedImageId: "img_cover",
      clearedPrimary: true,
      remainingCount: 1,
    });
    expect(h.entities.tavern.image).toBeUndefined();
    expect(h.entities.tavern.thumbnail).toBeUndefined();
    expect(h.entities.tavern.imageFocus).toBeUndefined();
    expect(h.entities.tavern.imageArtDirection).toBeUndefined();
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual(["img_floor"]);
    expect(h.opfsFiles.has("images/cover.webp")).toBe(true);
    expect(h.entities.tavern.content).toBe("Dockside tavern prose.");

    const undoInfo = h.onDetachedCalls[0];
    expect(undoInfo).toBeDefined();

    // If a new cover was assigned after detach, Undo re-links img_cover without overwriting the new cover
    h.entities.tavern.image = "images/floor.webp";
    expect(await h.undoDetach(undoInfo)).toBe(true);
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual([
      "img_cover",
      "img_floor",
    ]);
    expect(h.entities.tavern.image).toBe("images/floor.webp");

    // Re-detach & Undo when no new cover was assigned -> restores previousPrimary
    h.entities.tavern.image = "images/cover.webp";
    h.entities.tavern.thumbnail = "images/cover_thumb.webp";
    h.entities.tavern.imageFocus = "top";
    const prep3 = await h.writer.prepareEntity("tavern", () => true);
    if (!prep3.ok) throw new Error("prep3 failed");
    const rev3 = await computeImageRevision(prep3.snapshot);
    await h.writer.commitDetach!(
      prep3.snapshot,
      {
        entityId: "tavern",
        imageId: "img_cover",
        expectedImageRevision: rev3,
        requestId: "req-detach-cover-2",
      },
      () => true,
    );
    expect(await h.undoDetach(h.onDetachedCalls[1])).toBe(true);
    expect(h.entities.tavern.image).toBe("images/cover.webp");
    expect(h.entities.tavern.thumbnail).toBe("images/cover_thumb.webp");
    expect(h.entities.tavern.imageFocus).toBe("top");
  });

  it("refuses Undo when attachment metadata changed after update (preserves synced edits)", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/cover.webp",
        images: [
          {
            id: "img_cover",
            image: "images/cover.webp",
            role: "exterior",
            caption: "Original caption",
            alt: "Original alt",
            visibility: "visible",
            createdAt: 100,
            updatedAt: 100,
          },
        ],
      }),
    );

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_cover",
        expectedImageRevision: rev,
        requestId: "req-update-meta",
        caption: "Updated caption",
      },
      undefined,
      () => true,
    );
    expect(res).toMatchObject({ outcome: "saved" });
    const undoInfo = h.onUpdatedCalls[0];
    expect(undoInfo).toBeDefined();

    // Simulate a later synced metadata edit that leaves the image path unchanged
    h.entities.tavern.images![0] = {
      ...h.entities.tavern.images![0],
      caption: "Synced newer caption",
      alt: "Synced newer alt",
      updatedAt: 999,
    };

    expect(await h.undoUpdate(undoInfo)).toBe(false);
    expect(h.entities.tavern.images![0].caption).toBe("Synced newer caption");
    expect(h.entities.tavern.images![0].alt).toBe("Synced newer alt");
    expect(h.notifyCalls.at(-1)).toEqual({
      message: "Cannot undo: this image was modified again more recently.",
      type: "info",
    });
  });

  it("places promoted attachment before duplicate-path siblings so resolved primary matches and Undo restores order", async () => {
    const attA: EntityImageAttachment = {
      id: "img_a",
      image: "images/shared.webp",
      role: "exterior",
      visibility: "visible",
      createdAt: 100,
      updatedAt: 100,
    };
    const attB: EntityImageAttachment = {
      id: "img_b",
      image: "images/shared.webp",
      role: "interior",
      visibility: "visible",
      createdAt: 200,
      updatedAt: 200,
    };
    const h = createHarness(
      makeEntity({
        image: "images/shared.webp",
        images: [attA, attB],
      }),
    );

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_b",
        expectedImageRevision: rev,
        requestId: "req-promote-shared",
        setAsPrimary: true,
      },
      undefined,
      () => true,
    );
    expect(res).toMatchObject({
      outcome: "saved",
      entityId: "tavern",
      imageId: "img_b",
      isPrimary: true,
    });
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual([
      "img_b",
      "img_a",
    ]);
    const listedAfterPromote = resolveEntityImages(h.entities.tavern);
    expect(listedAfterPromote.find((i) => i.id === "img_b")?.isPrimary).toBe(
      true,
    );
    expect(listedAfterPromote.find((i) => i.id === "img_a")?.isPrimary).toBe(
      false,
    );

    const undoInfo = h.onUpdatedCalls[0];
    expect(undoInfo).toBeDefined();
    expect(await h.undoUpdate(undoInfo)).toBe(true);
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual([
      "img_a",
      "img_b",
    ]);
    const listedAfterUndo = resolveEntityImages(h.entities.tavern);
    expect(listedAfterUndo.find((i) => i.id === "img_a")?.isPrimary).toBe(true);
    expect(listedAfterUndo.find((i) => i.id === "img_b")?.isPrimary).toBe(
      false,
    );
  });

  it("refuses update Undo without clobbering newer entity-level imageFocus or imageArtDirection", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/old_cover.webp",
        thumbnail: "images/old_cover_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Old cover prompt",
          provider: "gemini",
        },
      }),
    );

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const res = await h.writer.commitUpdate!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "legacy-primary",
        expectedImageRevision: rev,
        requestId: "req-replace-focus-guard",
      },
      makeStagedPayload({
        binding: {
          sessionKey: "sess_1",
          vaultId: "vault_1",
          entityId: "tavern",
          entityTitle: "The Crooked Copper",
          intent: "replace",
          targetImageId: "legacy-primary",
        },
      }),
      () => true,
    );
    expect(res).toMatchObject({ outcome: "saved", replacedBytes: true });
    const undoInfo = h.onUpdatedCalls[0];
    expect(undoInfo).toBeDefined();
    const replacedPath = h.entities.tavern.image;

    // User changes entity-level imageFocus without touching entity.images[0]
    h.entities.tavern.imageFocus = "bottom";
    expect(await h.undoUpdate(undoInfo)).toBe(false);
    expect(h.entities.tavern.image).toBe(replacedPath);
    expect(h.entities.tavern.imageFocus).toBe("bottom");
    expect(h.notifyCalls.at(-1)).toEqual({
      message: "Cannot undo: this image was modified again more recently.",
      type: "info",
    });

    // Restoring imageFocus allows Undo check to move on; changing imageArtDirection also refuses Undo
    h.entities.tavern.imageFocus = "top";
    h.entities.tavern.imageArtDirection = {
      artDirectionVersion: 2,
      prompt: "Newer art direction",
      provider: "openai",
    };
    expect(await h.undoUpdate(undoInfo)).toBe(false);
    expect(h.entities.tavern.image).toBe(replacedPath);
    expect(h.entities.tavern.imageArtDirection).toEqual({
      artDirectionVersion: 2,
      prompt: "Newer art direction",
      provider: "openai",
    });
    expect(h.notifyCalls.at(-1)).toEqual({
      message: "Cannot undo: this image was modified again more recently.",
      type: "info",
    });
  });

  it("preserves newer entity-level imageFocus on detach Undo when primary fields changed after detach", async () => {
    const h = createHarness(
      makeEntity({
        image: "images/cover.webp",
        thumbnail: "images/cover_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          artDirectionVersion: 2,
          prompt: "Cover prompt",
          provider: "gemini",
        },
        images: [
          {
            id: "img_cover",
            image: "images/cover.webp",
            thumbnail: "images/cover_thumb.webp",
            role: "exterior",
            visibility: "visible",
            imageFocus: "top",
            createdAt: 100,
            updatedAt: 100,
          },
        ],
      }),
    );

    const prep = await h.writer.prepareEntity("tavern", () => true);
    if (!prep.ok) throw new Error("prep failed");
    const rev = await computeImageRevision(prep.snapshot);

    const detachRes = await h.writer.commitDetach!(
      prep.snapshot,
      {
        entityId: "tavern",
        imageId: "img_cover",
        expectedImageRevision: rev,
        requestId: "req-detach-focus-guard",
      },
      () => true,
    );
    expect(detachRes).toMatchObject({ outcome: "saved", clearedPrimary: true });
    const undoInfo = h.onDetachedCalls[0];
    expect(undoInfo).toBeDefined();

    // Entity-level imageFocus edited while image remains undefined must not be clobbered on Undo
    h.entities.tavern.imageFocus = "bottom";
    expect(await h.undoDetach(undoInfo)).toBe(true);
    expect(h.entities.tavern.images?.map((i) => i.id)).toEqual(["img_cover"]);
    expect(h.entities.tavern.image).toBeUndefined();
    expect(h.entities.tavern.imageFocus).toBe("bottom");
    expect(h.entities.tavern.imageArtDirection).toBeUndefined();
  });
});
