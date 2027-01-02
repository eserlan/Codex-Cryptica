import { describe, expect, it, vi } from "vitest";
import {
  MAX_ENTITY_IMAGES,
  type Entity,
  type EntityImageAttachment,
} from "schema";
import {
  addEntityGalleryImage,
  detachEntityImage,
  getVisibleGalleryImages,
  isExternalImageReference,
  isVaultLocalImagePath,
  setPrimaryEntityImage,
  shouldAutoExpandGallery,
  toggleEntityImageVisibility,
  type EntityGalleryDeps,
} from "./entity-image-gallery.js";
import {
  MAX_ENTITY_IMAGE_BYTES,
  MAX_ENTITY_IMAGE_PIXELS,
} from "./entity-image-limits.js";

function makeEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: "crooked-copper",
    type: "place",
    title: "The Crooked Copper",
    labels: [],
    aliases: [],
    connections: [],
    content: "A bustling dockside tavern with a cellar.",
    status: "active",
    ...overrides,
  };
}

function makeAttachment(
  overrides: Partial<EntityImageAttachment> = {},
): EntityImageAttachment {
  return {
    id: "img_ext",
    image: "images/tavern_ext.webp",
    thumbnail: "images/tavern_ext_thumb.webp",
    role: "exterior",
    visibility: "visible",
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

const vaultHandle = { name: "vault-1" } as FileSystemDirectoryHandle;

function makeDeps(
  overrides: Partial<EntityGalleryDeps> = {},
): EntityGalleryDeps {
  return {
    saveImageToVault: vi.fn(async () => ({
      image: "images/new_img_abc.webp",
      thumbnail: "images/new_img_abc_thumb.webp",
      sha256: "a".repeat(64),
      mimeType: "image/webp" as const,
      width: 1200,
      height: 800,
    })),
    readDimensions: vi.fn(async () => ({ width: 1200, height: 800 })),
    getActiveVaultHandle: vi.fn(async () => vaultHandle),
    deleteVaultFile: vi.fn(async () => undefined),
    updateEntity: vi.fn(async () => true),
    notify: vi.fn(),
    now: () => 5000,
    createId: () => "img_new123",
    getActiveVaultId: () => "vault-1",
    ...overrides,
  };
}

describe("a new cover while an earlier one is stored as legacy-primary (#6602)", () => {
  const entity = makeEntity({
    image: "images/new.webp",
    images: [
      makeAttachment({ id: "legacy-primary", image: "images/old.webp" }),
    ],
  });
  const idOf = (image: string) =>
    getVisibleGalleryImages(entity, {
      isGuest: false,
      defaultVisibility: "visible",
    }).find((img) => img.image === image)!.id;
  const savedImages = (deps: EntityGalleryDeps) =>
    vi
      .mocked(deps.updateEntity)
      .mock.calls[0]![1].images?.map((img) => [img.image, img.visibility]);

  it.each([
    ["images/old.webp", "hidden", "visible"],
    ["images/new.webp", "visible", "hidden"],
  ])("hides only %s", async (image, oldVisibility, newVisibility) => {
    const deps = makeDeps();
    await toggleEntityImageVisibility(entity, idOf(image), deps);
    expect(savedImages(deps)).toEqual([
      ["images/new.webp", newVisibility],
      ["images/old.webp", oldVisibility],
    ]);
  });

  it.each([
    ["images/old.webp", "images/new.webp", false],
    ["images/new.webp", "images/old.webp", true],
  ])("removes only %s", async (image, kept, clearedPrimary) => {
    const deps = makeDeps();
    const result = await detachEntityImage(entity, idOf(image), deps);
    expect(savedImages(deps)).toEqual([[kept, "visible"]]);
    expect(result).toMatchObject({ ok: true, clearedPrimary });
  });
});

describe("entity-image-gallery helpers", () => {
  describe("getVisibleGalleryImages & shouldAutoExpandGallery", () => {
    it("handles empty, legacy single, and multi-image entities", () => {
      const empty = makeEntity();
      expect(
        getVisibleGalleryImages(empty, {
          isGuest: false,
          defaultVisibility: "visible",
        }),
      ).toEqual([]);
      expect(shouldAutoExpandGallery(empty, [])).toBe(false);

      const legacy = makeEntity({
        image: "images/legacy.webp",
        thumbnail: "images/legacy_thumb.webp",
      });
      const legacyResolved = getVisibleGalleryImages(legacy, {
        isGuest: false,
        defaultVisibility: "visible",
      });
      expect(legacyResolved).toHaveLength(1);
      expect(legacyResolved[0]).toMatchObject({
        id: "legacy-primary",
        image: "images/legacy.webp",
        isPrimary: true,
        isLegacyVirtual: true,
      });
      expect(shouldAutoExpandGallery(legacy, legacyResolved)).toBe(false);

      const multi = makeEntity({
        image: "images/tavern_ext.webp",
        images: [
          makeAttachment({ id: "img_ext", role: "exterior" }),
          makeAttachment({
            id: "img_floor1",
            image: "images/floor1.webp",
            role: "floorplan",
            label: "Ground floor",
          }),
          makeAttachment({
            id: "img_cellar",
            image: "images/cellar.webp",
            role: "floorplan",
            label: "Cellar",
            visibility: "hidden",
          }),
        ],
      });
      const gmResolved = getVisibleGalleryImages(multi, {
        isGuest: false,
        defaultVisibility: "visible",
      });
      expect(gmResolved).toHaveLength(3);
      expect(shouldAutoExpandGallery(multi, gmResolved)).toBe(true);
    });

    it("hides hidden attachments and GM-only provenance in guest mode", () => {
      const tavern = makeEntity({
        image: "images/tavern_ext.webp",
        images: [
          makeAttachment({
            id: "img_ext",
            role: "exterior",
            visibility: "visible",
            provenance: {
              kind: "commissioned",
              creator: "A. Artist",
              license: "CC BY 4.0",
              seed: "secret-seed",
              sourceSha256: "b".repeat(64),
              internalNotes: "GM-only prompt note",
            },
          }),
          makeAttachment({
            id: "img_cellar",
            image: "images/cellar.webp",
            role: "floorplan",
            visibility: "hidden",
          }),
        ],
      });

      const guestImages = getVisibleGalleryImages(tavern, {
        isGuest: true,
        defaultVisibility: "visible",
      });
      expect(guestImages).toHaveLength(1);
      expect(guestImages[0].id).toBe("img_ext");
      expect(guestImages[0].provenance).toEqual({
        kind: "commissioned",
        creator: "A. Artist",
        license: "CC BY 4.0",
      });

      const hiddenEntity = makeEntity({
        labels: ["hidden"],
        images: [makeAttachment()],
      });
      expect(
        getVisibleGalleryImages(hiddenEntity, {
          isGuest: true,
          defaultVisibility: "visible",
        }),
      ).toEqual([]);
    });

    it("distinguishes vault-local paths from external image references", () => {
      expect(isVaultLocalImagePath("images/tavern.webp")).toBe(true);
      expect(isVaultLocalImagePath("/images/tavern.webp")).toBe(true);
      expect(isVaultLocalImagePath("https://example.com/a.webp")).toBe(false);
      expect(isVaultLocalImagePath("http://example.com/a.webp")).toBe(false);
      expect(isVaultLocalImagePath("//cdn.example.com/a.webp")).toBe(false);
      expect(isVaultLocalImagePath("data:image/png;base64,abc")).toBe(false);
      expect(isExternalImageReference("https://example.com/a.webp")).toBe(true);
      expect(isExternalImageReference("images/tavern.webp")).toBe(false);
      expect(isExternalImageReference("")).toBe(false);
    });
  });

  describe("addEntityGalleryImage", () => {
    it("saves with uniqueSuffix and includeMetadata and materialises legacy primary image", async () => {
      const deps = makeDeps();
      const legacy = makeEntity({
        image: "images/legacy.webp",
        thumbnail: "images/legacy_thumb.webp",
        imageFocus: "top",
        imageArtDirection: { prompt: "old prompt", provider: "cloudflare" },
      });
      const file = new File(["png-bytes"], "floorplan.png", {
        type: "image/png",
      });

      const result = await addEntityGalleryImage(
        legacy,
        file,
        {
          role: "floorplan",
          label: "Ground floor",
          caption: "Taproom & hearth",
          alt: "Top-down tavern floorplan",
          visibility: "hidden",
        },
        deps,
      );

      expect(result.ok).toBe(true);
      expect(deps.saveImageToVault).toHaveBeenCalledWith(
        file,
        "crooked-copper",
        "floorplan.png",
        { uniqueSuffix: "img_new123", includeMetadata: true, vaultHandle },
      );

      expect(deps.updateEntity).toHaveBeenCalledWith("crooked-copper", {
        images: [
          expect.objectContaining({
            id: "legacy-primary",
            image: "images/legacy.webp",
            thumbnail: "images/legacy_thumb.webp",
            imageFocus: "top",
          }),
          expect.objectContaining({
            id: "img_new123",
            image: "images/new_img_abc.webp",
            thumbnail: "images/new_img_abc_thumb.webp",
            role: "floorplan",
            label: "Ground floor",
            caption: "Taproom & hearth",
            alt: "Top-down tavern floorplan",
            visibility: "hidden",
            width: 1200,
            height: 800,
            mimeType: "image/webp",
            sha256: "a".repeat(64),
          }),
        ],
      });
    });

    it("updates primary mirror and clears stale imageArtDirection when setAsPrimary is true", async () => {
      const deps = makeDeps();
      const entity = makeEntity({
        image: "images/old.webp",
        imageArtDirection: { prompt: "stale" },
      });
      const file = new File(["bytes"], "ext.png", { type: "image/png" });

      const result = await addEntityGalleryImage(
        entity,
        file,
        { role: "exterior", setAsPrimary: true },
        deps,
      );

      expect(result.ok).toBe(true);
      expect(deps.updateEntity).toHaveBeenCalledWith(
        "crooked-copper",
        expect.objectContaining({
          image: "images/new_img_abc.webp",
          thumbnail: "images/new_img_abc_thumb.webp",
          imageFocus: undefined,
          imageArtDirection: undefined,
        }),
      );
    });

    it("rejects SVG and non-image files without touching vault", async () => {
      const deps = makeDeps();
      const svg = new File(["<svg/>"], "evil.svg", { type: "image/svg+xml" });
      const resSvg = await addEntityGalleryImage(makeEntity(), svg, {}, deps);
      expect(resSvg.ok).toBe(false);
      expect(deps.saveImageToVault).not.toHaveBeenCalled();

      const txt = new File(["hello"], "note.txt", { type: "text/plain" });
      const resTxt = await addEntityGalleryImage(makeEntity(), txt, {}, deps);
      expect(resTxt.ok).toBe(false);
      expect(deps.saveImageToVault).not.toHaveBeenCalled();
    });

    it("blocks adding past MAX_ENTITY_IMAGES", async () => {
      const deps = makeDeps();
      const fullImages = Array.from({ length: MAX_ENTITY_IMAGES }, (_, i) =>
        makeAttachment({ id: `img_${i}`, image: `images/${i}.webp` }),
      );
      const file = new File(["x"], "extra.png", { type: "image/png" });
      const res = await addEntityGalleryImage(
        makeEntity({ images: fullImages }),
        file,
        {},
        deps,
      );
      expect(res.ok).toBe(false);
      expect(deps.saveImageToVault).not.toHaveBeenCalled();
    });

    it("rejects before updateEntity if the active vault changes mid-upload", async () => {
      let activeVaultId: string | null = "vault-a";
      const deps = makeDeps({
        getActiveVaultId: () => activeVaultId,
        saveImageToVault: vi.fn(async () => {
          activeVaultId = "vault-b";
          return {
            image: "images/new_img_abc.webp",
            thumbnail: "images/new_img_abc_thumb.webp",
          };
        }),
      });
      const file = new File(["bytes"], "ext.png", { type: "image/png" });
      const res = await addEntityGalleryImage(makeEntity(), file, {}, deps);

      expect(res.ok).toBe(false);
      expect(deps.updateEntity).not.toHaveBeenCalled();
      expect(deps.notify).toHaveBeenCalled();
      // Removed from the vault they were written to, not the one now open.
      expect(vi.mocked(deps.deleteVaultFile).mock.calls).toEqual([
        ["images/new_img_abc_thumb.webp", vaultHandle],
        ["images/new_img_abc.webp", vaultHandle],
      ]);
    });

    const png = (size = 5) => {
      const file = new File(["bytes"], "ext.png", { type: "image/png" });
      Object.defineProperty(file, "size", { value: size });
      return file;
    };

    it("rejects a file over the byte limit without reading it", async () => {
      const deps = makeDeps();
      const res = await addEntityGalleryImage(
        makeEntity(),
        png(MAX_ENTITY_IMAGE_BYTES + 1),
        {},
        deps,
      );
      expect(res).toEqual({
        ok: false,
        error: "This image is too large. The limit is 25 MB.",
      });
      expect(deps.readDimensions).not.toHaveBeenCalled();
      expect(deps.saveImageToVault).not.toHaveBeenCalled();
    });

    it.each([
      ["too many pixels", async () => ({ width: 8000, height: 6501 })],
      ["could not be read", async () => undefined],
      ["could not be read", () => Promise.reject(new Error("decode"))],
    ])("rejects before saving: %s", async (message, readDimensions) => {
      const deps = makeDeps({ readDimensions });
      const res = await addEntityGalleryImage(makeEntity(), png(), {}, deps);
      expect(res).toMatchObject({
        ok: false,
        error: expect.stringContaining(message),
      });
      expect(deps.saveImageToVault).not.toHaveBeenCalled();
    });

    it("accepts a file exactly at both limits and keeps its files", async () => {
      const deps = makeDeps({
        readDimensions: async () => ({
          width: 8000,
          height: MAX_ENTITY_IMAGE_PIXELS / 8000,
        }),
      });
      const res = await addEntityGalleryImage(
        makeEntity(),
        png(MAX_ENTITY_IMAGE_BYTES),
        {},
        deps,
      );
      expect(res.ok).toBe(true);
      expect(deps.deleteVaultFile).not.toHaveBeenCalled();
    });

    it("writes nothing if the vault changes while the size is read", async () => {
      let activeVaultId = "vault-a";
      const deps = makeDeps({
        getActiveVaultId: () => activeVaultId,
        readDimensions: async () => {
          activeVaultId = "vault-b";
          return { width: 10, height: 10 };
        },
      });
      const res = await addEntityGalleryImage(makeEntity(), png(), {}, deps);
      expect(res.ok).toBe(false);
      expect(deps.saveImageToVault).not.toHaveBeenCalled();
    });

    it("removes the new files when the entry no longer exists", async () => {
      const deps = makeDeps({
        updateEntity: vi.fn(async () => false),
        deleteVaultFile: vi.fn(() => Promise.reject(new Error("locked"))),
      });
      const res = await addEntityGalleryImage(makeEntity(), png(), {}, deps);
      expect(res.ok).toBe(false);
      // A failed removal does not stop the other file or the reply.
      expect(deps.deleteVaultFile).toHaveBeenCalledTimes(2);
    });

    it("keeps the files when saving the entry fails, as the entry may link to them", async () => {
      const deps = makeDeps({
        updateEntity: vi.fn(() => Promise.reject(new Error("disk full"))),
      });
      const res = await addEntityGalleryImage(makeEntity(), png(), {}, deps);
      expect(res.ok).toBe(false);
      expect(deps.deleteVaultFile).not.toHaveBeenCalled();
    });
  });

  describe("toggleEntityImageVisibility, setPrimaryEntityImage, detachEntityImage", () => {
    it("toggles attachment visibility without mutating unrelated fields", async () => {
      const deps = makeDeps();
      const entity = makeEntity({
        images: [
          makeAttachment({ id: "img_1", visibility: "visible" }),
          makeAttachment({
            id: "img_2",
            image: "images/2.webp",
            visibility: "hidden",
          }),
        ],
      });

      const res = await toggleEntityImageVisibility(entity, "img_1", deps);
      expect(res).toEqual({ ok: true, visibility: "hidden" });
      expect(deps.updateEntity).toHaveBeenCalledWith("crooked-copper", {
        images: [
          expect.objectContaining({
            id: "img_1",
            visibility: "hidden",
            updatedAt: 5000,
          }),
          expect.objectContaining({ id: "img_2", visibility: "hidden" }),
        ],
      });
    });

    it("promotes an attachment to primary and clears stale non-generated imageArtDirection", async () => {
      const deps = makeDeps();
      const entity = makeEntity({
        image: "images/tavern_ext.webp",
        imageArtDirection: { prompt: "old AI prompt" },
        images: [
          makeAttachment({
            id: "img_ext",
            provenance: { kind: "generated" },
          }),
          makeAttachment({
            id: "img_floor",
            image: "images/floor.webp",
            thumbnail: "images/floor_thumb.webp",
            imageFocus: "left",
            role: "floorplan",
            provenance: { kind: "external", sourceLabel: "Watabou" },
          }),
        ],
      });

      const res = await setPrimaryEntityImage(entity, "img_floor", deps);
      expect(res).toEqual({ ok: true, image: "images/floor.webp" });
      expect(deps.updateEntity).toHaveBeenCalledWith("crooked-copper", {
        images: expect.any(Array),
        image: "images/floor.webp",
        thumbnail: "images/floor_thumb.webp",
        imageFocus: "left",
        imageArtDirection: undefined,
      });
    });

    it("detaches non-primary without clearing entity.image, and detaches primary without silent promotion", async () => {
      const deps = makeDeps();
      const entity = makeEntity({
        image: "images/tavern_ext.webp",
        thumbnail: "images/tavern_ext_thumb.webp",
        images: [
          makeAttachment({ id: "img_ext", image: "images/tavern_ext.webp" }),
          makeAttachment({ id: "img_floor", image: "images/floor.webp" }),
        ],
      });

      const nonPrimary = await detachEntityImage(entity, "img_floor", deps);
      expect(nonPrimary).toEqual({
        ok: true,
        clearedPrimary: false,
        remainingCount: 1,
      });
      expect(deps.updateEntity).toHaveBeenLastCalledWith("crooked-copper", {
        images: [expect.objectContaining({ id: "img_ext" })],
      });

      const primary = await detachEntityImage(entity, "img_ext", deps);
      expect(primary).toEqual({
        ok: true,
        clearedPrimary: true,
        remainingCount: 1,
      });
      expect(deps.updateEntity).toHaveBeenLastCalledWith("crooked-copper", {
        images: [expect.objectContaining({ id: "img_floor" })],
        image: undefined,
        thumbnail: undefined,
        imageFocus: undefined,
        imageArtDirection: undefined,
      });
    });

    it("preserves primary cover mirror when detaching a non-primary duplicate image path", async () => {
      const deps = makeDeps();
      const entity = makeEntity({
        image: "images/shared.webp",
        thumbnail: "images/shared_thumb.webp",
        imageFocus: "center",
        imageArtDirection: { prompt: "keep me" },
        images: [
          makeAttachment({
            id: "img_primary",
            image: "images/shared.webp",
            thumbnail: "images/shared_thumb.webp",
          }),
          makeAttachment({
            id: "img_duplicate",
            image: "images/shared.webp",
            thumbnail: "images/shared_thumb.webp",
          }),
        ],
      });

      const dupRes = await detachEntityImage(entity, "img_duplicate", deps);
      expect(dupRes).toEqual({
        ok: true,
        clearedPrimary: false,
        remainingCount: 1,
      });
      expect(deps.updateEntity).toHaveBeenLastCalledWith("crooked-copper", {
        images: [expect.objectContaining({ id: "img_primary" })],
      });

      const primaryRes = await detachEntityImage(entity, "img_primary", deps);
      expect(primaryRes).toEqual({
        ok: true,
        clearedPrimary: true,
        remainingCount: 1,
      });
      expect(deps.updateEntity).toHaveBeenLastCalledWith("crooked-copper", {
        images: [expect.objectContaining({ id: "img_duplicate" })],
        image: undefined,
        thumbnail: undefined,
        imageFocus: undefined,
        imageArtDirection: undefined,
      });
    });
  });
});
