import { describe, expect, it, vi } from "vitest";
import {
  computeImageRevision,
  MAX_ENTITY_IMAGES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  type EntityImageAttachment,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import {
  undoAddedEntityImage,
  vaultEntityImageWriter,
  type AddedEntityImageUndoInfo,
  type VaultImageWriteTarget,
} from "./chat-bridge-images";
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
  let updateResult: boolean | Error = true;
  const onAddedCalls: AddedEntityImageUndoInfo[] = [];
  const notifyCalls: Array<{ message: string; type: string }> = [];

  const vaultHandle = { name: "vault_1" } as FileSystemDirectoryHandle;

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
    updateEntity: vi.fn(async (id, patch) => {
      const live = entities[id];
      if (!live) return false;
      // Simulate EntityWriteMutations mutating memory before awaiting persistence.
      entities[id] = {
        ...live,
        ...patch,
        updatedAt: 9999,
      };
      for (const key of Object.keys(patch) as (keyof LocalEntity)[]) {
        if (patch[key] === undefined) delete entities[id][key];
      }
      if (updateResult instanceof Error) throw updateResult;
      return updateResult;
    }),
  };

  const writer = vaultEntityImageWriter(target, (id) => editingId === id, {
    now: () => 5000,
    createImageId: () => "img_added_1",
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
  });

  return {
    target,
    entities,
    opfsFiles,
    deletedPaths,
    onAddedCalls,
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
    setUpdateResult: (v: boolean | Error) => {
      updateResult = v;
    },
    undo: (info: AddedEntityImageUndoInfo) =>
      undoAddedEntityImage(target, (id) => editingId === id, info, {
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

  it("rolls back OPFS files and in-memory fields when updateEntity returns false or throws", async () => {
    for (const failure of [false, new Error("disk full")] as const) {
      const h = createHarness(
        makeEntity({
          image: "images/original.webp",
          thumbnail: "images/original_thumb.webp",
          imageFocus: "center",
        }),
      );
      h.setUpdateResult(failure);
      const prep = await h.writer.prepareEntity("tavern", () => true);
      if (!prep.ok) throw new Error("prep failed");
      const rev = await computeImageRevision(prep.snapshot);

      const res = await h.writer.commitAdd(
        prep.snapshot,
        {
          entityId: "tavern",
          transferId: "tr_test_1",
          expectedImageRevision: rev,
          requestId: "req-fail",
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
    }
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
    expect(h.target.updateEntity).not.toHaveBeenCalled();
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
