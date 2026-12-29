import { describe, expect, it, vi } from "vitest";
import {
  computeImageRevision,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  type EntityImageAttachment,
  type UpdateEntityImageInput,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import type { LocalEntity } from "./vault/types";
import type {
  PreviousPrimaryFields,
  UndoEntityImageTarget,
  VaultImageWriteTarget,
  AddedEntityImageUndoInfo,
} from "./chat-bridge-images";
import {
  applyEntityPatch,
  capturePrimaryFields,
  sameAttachmentState,
  samePrimaryFields,
  toSnapshot,
  resolveEditableTarget,
} from "./chat-bridge-images-state";
import { resolveUpdatedProvenance } from "./chat-bridge-images-provenance";
import {
  buildAttachment,
  buildUpdatedAttachment,
  buildUpdateEntityPatch,
  isEffectiveMetadataSame,
} from "./chat-bridge-images-attachments";
import {
  cleanupSavedFiles,
  checkStoredSizeCap,
  saveStagedBlobToVault,
  verifyVaultStorageAccess,
} from "./chat-bridge-images-storage";
import {
  prepareEntityForBridge,
  validatePreCommitState,
} from "./chat-bridge-images-preparation";
import {
  resolveAbortMapping,
  buildUpdateSuccessOutput,
} from "./chat-bridge-images-outcomes";
import {
  executeConditionalCommit,
  mapNonSavedCommitOutcome,
  computePersistedRevisionIfCurrent,
} from "./chat-bridge-images-transactions";
import { persistAttachmentAfterSave } from "./chat-bridge-images-add";
import { prepareUpdateCommit } from "./chat-bridge-images-update-preparation";
import { vaultEntityImageUpdater } from "./chat-bridge-images-update";
import { vaultEntityImageDetacher } from "./chat-bridge-images-detach";
import {
  buildUndoEntityUpdate,
  buildUndoUpdatedImagePatch,
  buildUndoDetachedImagePatch,
} from "./chat-bridge-images-undo-patches";
import { undoAddedEntityImage } from "./chat-bridge-images-undo";

const attachment: EntityImageAttachment = {
  id: "img_test",
  image: "images/test.webp",
  role: "portrait",
  visibility: "visible",
  label: "Original",
  provenance: { kind: "unknown" },
  createdAt: 1,
  updatedAt: 2,
};
const staged: StagedTransferPayload = {
  transferId: "transfer",
  binding: {
    sessionKey: "session",
    vaultId: "vault",
    entityId: "entry",
    entityTitle: "Entry",
    intent: "add",
  },
  bytes: new Uint8Array([1, 2]),
  asset: {
    mimeType: "image/png",
    bytes: 2,
    width: 10,
    height: 20,
    sourceSha256: "a".repeat(64),
  },
};
function makeEntity(overrides: Partial<LocalEntity> = {}): LocalEntity {
  return {
    id: "entry",
    type: "character",
    title: "Entry",
    labels: [],
    aliases: [],
    connections: [],
    content: "Prose",
    lore: "Secret",
    status: "active",
    createdAt: 1,
    updatedAt: 2,
    images: [{ ...attachment }],
    ...overrides,
  };
}
function harness(entity = makeEntity()) {
  const handle = { name: "vault" } as FileSystemDirectoryHandle;
  const notes: {
    -readonly [K in keyof VaultImageWriteTarget]: VaultImageWriteTarget[K];
  } = {
    activeVaultId: "vault",
    defaultVisibility: "visible",
    isGuest: false,
    isInitialized: true,
    entities: { entry: entity },
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: vi.fn(() => true),
    getActiveVaultHandle: vi.fn(async () => handle),
    saveImageToVault: vi.fn(async () => ({
      image: "images/saved.webp",
      thumbnail: "",
    })),
    commitEntityConditionally: vi.fn(async (params) => {
      if (!params.canCommit())
        return { status: "aborted" as const, reason: "not-allowed" };
      const prepared = await params.prepare(notes.entities[params.entityId]);
      if (!prepared.ok)
        return { status: "aborted" as const, reason: prepared.reason };
      notes.entities[params.entityId] = prepared.next;
      return { status: "saved" as const, entity: prepared.next };
    }),
  };
  return { notes, handle, entity };
}
async function command(entity: LocalEntity): Promise<UpdateEntityImageInput> {
  return {
    requestId: "request",
    entityId: entity.id,
    imageId: attachment.id,
    expectedImageRevision: await computeImageRevision(entity),
    label: "Updated",
  };
}
function undoInfo(): AddedEntityImageUndoInfo {
  const previousPrimary: PreviousPrimaryFields = { image: "images/old.webp" };
  return {
    vaultId: "vault",
    entityId: "entry",
    entityTitle: "Entry",
    role: "portrait",
    addedImageId: attachment.id,
    addedImagePath: attachment.image,
    previousPrimary,
  };
}

describe("image state snapshots and conflict comparison", () => {
  it("copies primary fields and removes explicitly cleared values without losing prose", () => {
    const entity = makeEntity({
      image: attachment.image,
      thumbnail: "thumb",
      imageArtDirection: {
        visualAnchors: ["tree"],
      } as LocalEntity["imageArtDirection"],
    });
    const primary = capturePrimaryFields(entity);
    expect(primary.imageArtDirection).not.toBe(entity.imageArtDirection);
    const patched = applyEntityPatch(entity, { thumbnail: undefined }, 50);
    expect(patched).not.toHaveProperty("thumbnail");
    expect(patched).toMatchObject({
      content: "Prose",
      lore: "Secret",
      updatedAt: 50,
      modifiedAt: 50,
    });
    expect(samePrimaryFields(entity, primary)).toBe(true);
    expect(samePrimaryFields(patched, primary)).toBe(false);
  });
  it("normalises optional defaults and detects every persisted scalar change", () => {
    // Legacy stored attachments may predate the required metadata defaults.
    const defaults = {
      ...attachment,
      role: undefined,
      visibility: undefined,
    } as unknown as EntityImageAttachment;
    expect(
      sameAttachmentState(defaults, {
        ...defaults,
        role: "other",
        visibility: "visible",
      }),
    ).toBe(true);
    const changes: Partial<EntityImageAttachment>[] = [
      { id: "another" },
      { image: "different" },
      { thumbnail: "thumb" },
      { role: "other" },
      { visibility: "hidden" },
      { label: "other" },
      { caption: "caption" },
      { alt: "alt" },
      { imageFocus: "top" },
      { width: 5 },
      { height: 5 },
      { mimeType: "image/png" },
      { sha256: "b".repeat(64) },
      { createdAt: 5 },
      { updatedAt: 5 },
      { provenance: { kind: "generated" } },
    ];
    for (const change of changes)
      expect(
        sameAttachmentState(attachment, { ...attachment, ...change }),
      ).toBe(false);
    expect(
      sameAttachmentState(attachment, {
        ...attachment,
        provenance: { kind: "unknown", internalNotes: undefined },
      }),
    ).toBe(true);
  });
  it("checks revision and editing before resolving the live target", async () => {
    const entity = makeEntity();
    const cmd = await command(entity);
    expect(
      await resolveEditableTarget(entity, () => false, entity.id, cmd),
    ).toMatchObject({ ok: true, target: { id: attachment.id } });
    expect(
      await resolveEditableTarget(entity, () => true, entity.id, cmd),
    ).toEqual({ ok: false, reason: "editing" });
    expect(
      await resolveEditableTarget(entity, () => false, entity.id, {
        ...cmd,
        expectedImageRevision: "0".repeat(64),
      }),
    ).toEqual({ ok: false, reason: "conflict" });
  });
});

describe("provenance policy", () => {
  it("preserves source hash and internal notes for the same kind but drops notes for a new kind", async () => {
    const cmd = await command(makeEntity());
    const previous = {
      kind: "unknown" as const,
      sourceSha256: "a".repeat(64),
      internalNotes: "Private",
    };
    expect(
      resolveUpdatedProvenance(
        previous,
        { ...cmd, provenance: { kind: "unknown" } },
        undefined,
      ).provenance,
    ).toEqual(previous);
    expect(
      resolveUpdatedProvenance(
        previous,
        { ...cmd, provenance: { kind: "generated" } },
        undefined,
      ).provenance,
    ).not.toHaveProperty("internalNotes");
  });
  it("resets replacement provenance and keeps clearing absent provenance a no-op", async () => {
    const cmd = await command(makeEntity());
    expect(
      resolveUpdatedProvenance(
        undefined,
        { ...cmd, clearProvenance: true },
        undefined,
      ),
    ).toEqual({ provenance: undefined, provenanceReset: false });
    expect(
      resolveUpdatedProvenance({ kind: "generated" }, cmd, staged),
    ).toEqual({
      provenance: { kind: "unknown", sourceSha256: staged.asset.sourceSha256 },
      provenanceReset: true,
    });
    expect(
      resolveUpdatedProvenance(
        { kind: "unknown", sourceSha256: "a".repeat(64) },
        { ...cmd, clearProvenance: true },
        undefined,
      ).provenanceReset,
    ).toBe(false);
  });
});

describe("attachment construction and cover ordering", () => {
  it("uses stored metadata and preserves empty labels while omitting absent fields", async () => {
    const cmd = await command(makeEntity());
    const built = buildAttachment({
      imageId: "new",
      saved: { image: "saved", thumbnail: "", width: 30 },
      command: {
        requestId: "request",
        entityId: "entry",
        transferId: "transfer",
        expectedImageRevision: cmd.expectedImageRevision,
        role: "portrait",
        label: "",
      },
      staged,
      visibility: "hidden",
      now: 5,
    });
    expect(built.attachment).toMatchObject({
      label: "",
      width: 30,
      height: 20,
      mimeType: "image/webp",
      visibility: "hidden",
    });
    expect(built.attachment).not.toHaveProperty("caption");
    const next = buildUpdatedAttachment({
      previous: attachment,
      command: { ...cmd, label: null },
      visibility: "visible",
      timestamp: 6,
    });
    expect(next).not.toHaveProperty("label");
    expect(isEffectiveMetadataSame(attachment, next, false, false)).toBe(false);
  });
  it("promotes a duplicate path before its sibling and leaves metadata-only covers alone", () => {
    const sibling = { ...attachment, id: "sibling" };
    const built = buildUpdateEntityPatch(
      makeEntity(),
      [sibling, attachment],
      1,
      attachment,
      { wasPrimary: false, isPrimary: true, saved: false, setAsPrimary: true },
    );
    expect(built.writtenIndex).toBe(0);
    expect(built.patch.images?.map((item) => item.id)).toEqual([
      attachment.id,
      sibling.id,
    ]);
    expect(built.patch.image).toBe(attachment.image);
    expect(
      buildUpdateEntityPatch(makeEntity(), [attachment], 0, attachment, {
        wasPrimary: true,
        isPrimary: true,
        saved: false,
      }).patch,
    ).not.toHaveProperty("image");
  });
});

describe("vault storage", () => {
  it("checks the size boundary and maps read failures", async () => {
    const { handle } = harness();
    expect(
      await checkStoredSizeCap(
        "images/a",
        handle,
        async () => new Blob([new Uint8Array(MAX_IMAGE_TRANSFER_STORED_BYTES)]),
      ),
    ).toEqual({ ok: true });
    expect(
      await checkStoredSizeCap(
        "images/a",
        handle,
        async () =>
          new Blob([new Uint8Array(MAX_IMAGE_TRANSFER_STORED_BYTES + 1)]),
      ),
    ).toMatchObject({ ok: false, code: "converted_exceeds_backup_limit" });
    expect(
      await checkStoredSizeCap("images/a", handle, async () => {
        throw Error("read");
      }),
    ).toMatchObject({ ok: false, code: "persistence_failed" });
  });
  it("cleans only captured paths and continues after a deletion failure", async () => {
    const { handle } = harness();
    const remove = vi.fn(async () => {
      throw Error("delete");
    });
    await cleanupSavedFiles(
      [undefined, "./", "./images/a", "/images/b"],
      handle,
      "vault",
      remove,
    );
    expect(remove.mock.calls).toHaveLength(2);
    expect(remove).toHaveBeenCalledWith(["images", "b"], handle, "vault");
  });
  it("copies staged bytes and rejects switched vaults during handle lookup", async () => {
    const { notes, handle } = harness();
    expect(
      await saveStagedBlobToVault(notes, "entry", "suffix", staged, handle),
    ).toEqual({ image: "images/saved.webp", thumbnail: "" });
    notes.saveImageToVault = vi.fn(async () => {
      throw Error("save");
    });
    expect(
      await saveStagedBlobToVault(notes, "entry", "suffix", staged, handle),
    ).toBeNull();
    notes.getActiveVaultHandle = vi.fn(async () => {
      notes.activeVaultId = "other";
      return handle;
    });
    expect(
      await verifyVaultStorageAccess(
        notes,
        () => false,
        "entry",
        () => true,
      ),
    ).toMatchObject({ ok: false, reply: { outcome: "unavailable" } });
  });
});

describe("bridge entity preparation", () => {
  it("loads and snapshots verified content and refuses an edit started while loading", async () => {
    const { notes } = harness();
    expect(
      await prepareEntityForBridge(
        notes,
        () => false,
        "entry",
        () => true,
      ),
    ).toMatchObject({ ok: true, snapshot: { id: "entry" } });
    let editing = false;
    notes.loadEntityContent = vi.fn(async () => {
      editing = true;
    });
    expect(
      await prepareEntityForBridge(
        notes,
        () => editing,
        "entry",
        () => true,
      ),
    ).toMatchObject({ ok: false, outcome: "editing" });
  });
  it("allows valid commits and rejects oversized or cancelled transfers", () => {
    const { notes } = harness();
    expect(
      validatePreCommitState(
        notes,
        () => false,
        "entry",
        2,
        () => true,
      ),
    ).toBeNull();
    expect(
      validatePreCommitState(
        notes,
        () => false,
        "entry",
        MAX_IMAGE_TRANSFER_STORED_BYTES + 1,
        () => true,
      ),
    ).toMatchObject({ code: "converted_exceeds_backup_limit" });
    expect(
      validatePreCommitState(
        notes,
        () => false,
        "entry",
        2,
        () => false,
      ),
    ).toMatchObject({ outcome: "unavailable" });
  });
});

describe("mutation outcome mapping", () => {
  it("maps an editing rejection only while the captured vault is still current", () => {
    const { notes } = harness();
    expect(
      resolveAbortMapping(
        notes,
        "vault",
        "entry",
        "not-allowed",
        () => true,
        () => true,
      ).outcome,
    ).toBe("editing");
    notes.activeVaultId = "other";
    expect(
      resolveAbortMapping(
        notes,
        "vault",
        "entry",
        "not-allowed",
        () => true,
        () => true,
      ).outcome,
    ).toBe("unavailable");
  });
  it("includes provenance reset messaging only for replacement resets", () => {
    const output = buildUpdateSuccessOutput("entry", "revision", attachment, {
      outcome: "saved",
      replacedBytes: true,
      provenanceReset: true,
      isPrimary: false,
    });
    expect(output).toMatchObject({
      provenanceReset: true,
      message: expect.stringContaining("previous provenance"),
    });
    expect(
      buildUpdateSuccessOutput("entry", "revision", attachment, {
        outcome: "no_change",
        replacedBytes: false,
        provenanceReset: false,
        isPrimary: false,
      }),
    ).not.toHaveProperty("message");
  });
});

describe("conditional transaction boundary", () => {
  it("returns prepared metadata only for confirmed saves and retains no-change metadata", async () => {
    const { notes, handle, entity } = harness();
    const params = {
      notes,
      editing: () => false,
      entityId: "entry",
      startingVaultId: "vault",
      vaultHandle: handle,
      current: () => true,
    };
    expect(
      await executeConditionalCommit({
        ...params,
        prepareLive: async () => ({
          ok: true,
          next: entity,
          patch: {},
          meta: "meta",
        }),
      }),
    ).toEqual({ status: "saved", meta: "meta" });
    expect(
      await executeConditionalCommit({
        ...params,
        prepareLive: async () => ({
          ok: false,
          reason: "no_change",
          meta: "same",
        }),
      }),
    ).toEqual({ status: "aborted", reason: "no_change", noChangeMeta: "same" });
  });
  it("keeps files after ambiguous commits and rolls back confirmed failures", async () => {
    const { notes, handle } = harness();
    const remove = vi.fn(async () => {});
    const params = {
      notes,
      startingVaultId: "vault",
      vaultHandle: handle,
      entityId: "entry",
      current: () => true,
      editing: () => false,
      saved: { image: "images/new", thumbnail: "" },
      deleteFile: remove,
      writeFailedMessage: "Failed",
      unknownResult: { outcome: "unknown" as const, message: "Unknown" },
    };
    expect(
      await mapNonSavedCommitOutcome({
        ...params,
        commitOutcome: { status: "ambiguous" },
      }),
    ).toEqual(params.unknownResult);
    expect(remove).not.toHaveBeenCalled();
    expect(
      await mapNonSavedCommitOutcome({
        ...params,
        commitOutcome: { status: "write-failed" },
      }),
    ).toMatchObject({ outcome: "unavailable" });
    expect(remove).toHaveBeenCalledOnce();
    expect(
      await computePersistedRevisionIfCurrent(
        notes,
        "entry",
        "vault",
        () => true,
        () => true,
      ),
    ).toBeTruthy();
    expect(
      await computePersistedRevisionIfCurrent(
        notes,
        "entry",
        "vault",
        () => false,
        () => true,
      ),
    ).toBeNull();
  });
});

describe("attachment add transaction", () => {
  it("records undo on success and rolls back files on revision conflict", async () => {
    const { notes, handle, entity } = harness();
    const onAdded = vi.fn();
    const remove = vi.fn(async () => {});
    const params = {
      notes,
      editing: () => false,
      entityId: "entry",
      startingVaultId: "vault",
      vaultHandle: handle,
      imageId: "new",
      saved: { image: "images/new", thumbnail: "" },
      command: {
        requestId: "request",
        entityId: "entry",
        transferId: "transfer",
        expectedImageRevision: await computeImageRevision(entity),
        role: "portrait" as const,
      },
      staged,
      current: () => true,
      options: { onAdded, deleteFile: remove },
      timestamp: 5,
    };
    expect(await persistAttachmentAfterSave(params)).toMatchObject({
      outcome: "saved",
      imageId: "new",
    });
    expect(onAdded).toHaveBeenCalledOnce();
    expect(
      await persistAttachmentAfterSave({ ...params, imageId: "next" }),
    ).toMatchObject({ outcome: "conflict" });
    expect(remove).toHaveBeenCalledOnce();
  });
});

describe("update preparation", () => {
  it("builds a new attachment and reports unchanged metadata without a write", async () => {
    const { notes, entity } = harness();
    const cmd = await command(entity);
    const params = {
      notes,
      editing: () => false,
      entityId: "entry",
      command: cmd,
      timestamp: 5,
    };
    expect(await prepareUpdateCommit(entity, params)).toMatchObject({
      ok: true,
      patch: { images: [{ label: "Updated" }] },
    });
    expect(
      await prepareUpdateCommit(entity, {
        ...params,
        command: { ...cmd, label: "Original" },
      }),
    ).toMatchObject({
      ok: false,
      reason: "no_change",
      meta: { changedPrimary: false },
    });
  });
});

describe("update handler", () => {
  it("saves metadata and refuses stale revisions without notifying undo twice", async () => {
    const { notes, entity } = harness();
    const onUpdated = vi.fn();
    const cmd = await command(entity);
    const update = vaultEntityImageUpdater(notes, () => false, {
      onUpdated,
      now: () => 5,
    });
    expect(
      await update(toSnapshot(entity, "visible"), cmd, undefined, () => true),
    ).toMatchObject({ outcome: "saved" });
    expect(
      await update(toSnapshot(entity, "visible"), cmd, undefined, () => true),
    ).toMatchObject({ outcome: "conflict" });
    expect(onUpdated).toHaveBeenCalledOnce();
  });
});

describe("detach handler", () => {
  it("unlinks the primary image and refuses a subsequent missing target", async () => {
    const { notes, entity } = harness(makeEntity({ image: attachment.image }));
    const onDetached = vi.fn();
    const cmd = await command(entity);
    const detach = vaultEntityImageDetacher(notes, () => false, {
      onDetached,
      now: () => 5,
    });
    expect(
      await detach(toSnapshot(entity, "visible"), cmd, () => true),
    ).toMatchObject({
      outcome: "saved",
      clearedPrimary: true,
      remainingCount: 0,
    });
    expect(notes.entities.entry).not.toHaveProperty("image");
    expect(
      await detach(
        toSnapshot(entity, "visible"),
        {
          ...cmd,
          expectedImageRevision: await computeImageRevision(
            notes.entities.entry,
          ),
        },
        () => true,
      ),
    ).toMatchObject({ outcome: "invalid", code: "image_not_found" });
    expect(onDetached).toHaveBeenCalledOnce();
  });
});

describe("undo patch guards", () => {
  it("restores add primary fields and refuses an already removed image", () => {
    const undo = undoInfo();
    const entity = makeEntity({ image: attachment.image });
    expect(buildUndoEntityUpdate(entity, () => false, undo)).toMatchObject({
      ok: true,
      patch: { image: "images/old.webp", images: undefined },
    });
    expect(
      buildUndoEntityUpdate(makeEntity({ images: [] }), () => false, undo),
    ).toEqual({ ok: false, reason: "already_removed" });
  });
  it("rejects superseded updates and duplicate detach restoration", () => {
    const entity = makeEntity();
    const primary = capturePrimaryFields(entity);
    const undo = {
      vaultId: "vault",
      entityId: "entry",
      entityTitle: "Entry",
      imageId: attachment.id,
      role: "portrait" as const,
      replacedBytes: false,
      previousAttachment: attachment,
      writtenAttachment: { ...attachment, label: "Other" },
      writtenImagePath: attachment.image,
      previousPrimary: primary,
      writtenPrimary: primary,
      changedPrimary: false,
      wasLegacyVirtual: false,
      previousIndex: 0,
      writtenIndex: 0,
    };
    expect(buildUndoUpdatedImagePatch(entity, () => false, undo)).toEqual({
      ok: false,
      reason: "superseded",
    });
    expect(
      buildUndoDetachedImagePatch(entity, () => false, {
        ...undo,
        detachedAttachment: attachment,
        originalIndex: 0,
        clearedPrimary: false,
      }),
    ).toEqual({ ok: false, reason: "already_present" });
  });
});

describe("undo execution", () => {
  it("confirms a saved undo and rejects a vault switch during handle acquisition", async () => {
    const { notes, handle } = harness();
    const target: UndoEntityImageTarget = notes;
    const notify = vi.fn();
    expect(
      await undoAddedEntityImage(target, () => false, undoInfo(), { notify }),
    ).toBe(true);
    expect(notify).toHaveBeenCalledWith(
      "Removed added image from Entry.",
      "info",
    );
    notes.entities.entry = makeEntity();
    notes.getActiveVaultHandle = vi.fn(async () => {
      notes.activeVaultId = "other";
      return handle;
    });
    expect(
      await undoAddedEntityImage(target, () => false, undoInfo(), { notify }),
    ).toBe(false);
    expect(notify).toHaveBeenLastCalledWith(
      "Cannot undo: the active vault has changed.",
      "info",
    );
  });
});
