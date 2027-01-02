import { describe, expect, it } from "bun:test";
import {
  EntitySchema,
  EntityImageAttachmentSchema,
  EntityImageProvenanceSchema,
  MAX_ENTITY_IMAGES,
  LEGACY_PRIMARY_IMAGE_ID,
  computeImageRevision,
  collectHiddenEntityImagePaths,
  defaultRoleForEntityType,
  isHiddenEntityImagePath,
  isPrivateImagePath,
  normalizeEntityImagesForWrite,
  normalizeImagePathKey,
  projectPlayerSafeImageProvenance,
  projectSafeEntityImageMetadata,
  provenanceFromArtDirection,
  resolveEntityImages,
  resolvePrimaryEntityImage,
  sanitizePlayerSafeEntityImages,
  type EntityImageAttachment,
} from "./index";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function makeAttachment(
  overrides: Partial<EntityImageAttachment> = {},
): EntityImageAttachment {
  return {
    id: "img_floor1",
    image: "images/tavern_floor1.webp",
    thumbnail: "images/tavern_floor1_thumb.webp",
    role: "floorplan",
    label: "Ground floor",
    caption: "Common room and hearth",
    alt: "Top-down tavern floorplan",
    visibility: "visible",
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    ...overrides,
  };
}

describe("EntityImage schemas", () => {
  it("validates provenance URLs, SHA-256 digests, and attachment IDs", () => {
    expect(
      EntityImageProvenanceSchema.safeParse({
        kind: "external",
        sourceUrl: "https://watabou.itch.io/one-page-dungeon",
        sourceSha256: SHA_A,
        creator: "Watabou",
        internalNotes: "GM prompt note",
      }).success,
    ).toBe(true);

    expect(
      EntityImageProvenanceSchema.safeParse({
        kind: "external",
        sourceUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      EntityImageProvenanceSchema.safeParse({
        kind: "external",
        sourceUrl: "https://user:secret@example.com/art.webp",
      }).success,
    ).toBe(false);

    expect(
      EntityImageProvenanceSchema.safeParse({
        kind: "external",
        sourceSha256: "not-a-sha",
      }).success,
    ).toBe(false);

    expect(
      EntityImageAttachmentSchema.safeParse({
        id: "../escape",
        image: "images/a.webp",
        createdAt: 1,
        updatedAt: 1,
      }).success,
    ).toBe(false);
  });

  it("enforces MAX_ENTITY_IMAGES on EntitySchema", () => {
    const valid = Array.from({ length: MAX_ENTITY_IMAGES }, (_, idx) =>
      makeAttachment({ id: `img_${idx}`, image: `images/${idx}.webp` }),
    );
    expect(
      EntitySchema.safeParse({
        id: "tavern",
        type: "place",
        title: "Crooked Copper",
        images: valid,
      }).success,
    ).toBe(true);

    const tooMany = [
      ...valid,
      makeAttachment({ id: "img_extra", image: "images/extra.webp" }),
    ];
    expect(
      EntitySchema.safeParse({
        id: "tavern",
        type: "place",
        title: "Crooked Copper",
        images: tooMany,
      }).success,
    ).toBe(false);
  });
});

describe("resolveEntityImages & legacy compatibility", () => {
  it("returns empty array when entity has neither image nor images", () => {
    expect(resolveEntityImages({ id: "e1", type: "note" })).toEqual([]);
    expect(
      resolvePrimaryEntityImage({ id: "e1", type: "note" }),
    ).toBeUndefined();
  });

  it("synthesises a non-mutating legacy-primary entry from entity.image + imageArtDirection", () => {
    const legacy = {
      id: "hero",
      type: "character",
      image: "images/hero.webp",
      thumbnail: "images/hero_thumb.webp",
      imageFocus: "top" as const,
      imageArtDirection: {
        prompt: "A scarred ranger in rain",
        negativePrompt: "blurry",
        provider: "gemini",
        model: "imagen-3",
      },
      createdAt: 100,
      updatedAt: 200,
    };

    const resolved = resolveEntityImages(legacy);
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      id: LEGACY_PRIMARY_IMAGE_ID,
      image: "images/hero.webp",
      thumbnail: "images/hero_thumb.webp",
      role: "portrait",
      visibility: "visible",
      imageFocus: "top",
      isPrimary: true,
      isLegacyVirtual: true,
      provenance: {
        kind: "generated",
        generator: "gemini",
        generatorVersion: "imagen-3",
        internalNotes:
          "Prompt: A scarred ranger in rain\nNegative prompt: blurry",
      },
    });
    expect((legacy as { images?: unknown }).images).toBeUndefined();
    expect(defaultRoleForEntityType("place")).toBe("other");
    expect(provenanceFromArtDirection(undefined)).toBeUndefined();
  });

  it("marks only the matching attachment as primary when entity.image is already materialised", () => {
    const first = makeAttachment({
      id: "img_ext",
      image: "images/exterior.webp",
      role: "exterior",
    });
    const second = makeAttachment({
      id: "img_cellar",
      image: "images/cellar.webp",
      role: "floorplan",
    });
    const resolved = resolveEntityImages({
      id: "tavern",
      type: "place",
      image: "images/exterior.webp",
      images: [first, second],
    });
    expect(resolved.map((img) => [img.id, img.isPrimary])).toEqual([
      ["img_ext", true],
      ["img_cellar", false],
    ]);
    expect(resolved.every((img) => !img.isLegacyVirtual)).toBe(true);
    expect(
      resolvePrimaryEntityImage({
        id: "tavern",
        image: "images/exterior.webp",
        images: [first, second],
      })?.id,
    ).toBe("img_ext");
  });

  it("materialises legacy entity.image on write without mutating the source entity", () => {
    const legacy = {
      id: "tavern",
      type: "place",
      image: "images/exterior.webp",
      thumbnail: "images/exterior_thumb.webp",
      imageFocus: "center" as const,
      imageArtDirection: { prompt: "Rainy tavern" },
    };
    const next = normalizeEntityImagesForWrite(legacy, 500);
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe(LEGACY_PRIMARY_IMAGE_ID);
    expect(next[0].image).toBe("images/exterior.webp");
    expect(next[0].provenance?.internalNotes).toContain("Rainy tavern");
    expect((legacy as { images?: unknown }).images).toBeUndefined();
  });

  it("gives a new cover its own ID when an earlier cover is stored as legacy-primary", () => {
    const entity = {
      id: "tavern",
      image: "images/new.webp",
      images: [
        makeAttachment({
          id: LEGACY_PRIMARY_IMAGE_ID,
          image: "images/old.webp",
        }),
      ],
    };
    const ids = (images: EntityImageAttachment[]) =>
      images.map((img) => [img.id, img.image]);
    const expected = [
      ["legacy-primary-2", "images/new.webp"],
      [LEGACY_PRIMARY_IMAGE_ID, "images/old.webp"],
    ];

    expect(ids(resolveEntityImages(entity))).toEqual(expected);
    const written = normalizeEntityImagesForWrite(entity, 500);
    expect(ids(written)).toEqual(expected);

    // Saved once, then given a third cover.
    expect(
      ids(
        resolveEntityImages({
          ...entity,
          image: "images/third.webp",
          images: written,
        }),
      ),
    ).toEqual([["legacy-primary-3", "images/third.webp"], ...expected]);
  });

  it("separates stored attachments that share an ID, without changing the source", () => {
    const long = "x".repeat(64);
    const images = ["a", "a", "a-2", "a", long, long].map((id, i) =>
      makeAttachment({ id, image: `images/${i}.webp` }),
    );
    const before = structuredClone(images);
    const ids = resolveEntityImages({ id: "e1", images }).map((img) => img.id);

    expect(ids).toEqual([
      "a",
      "a-3",
      "a-2",
      "a-4",
      long,
      `${"x".repeat(62)}-2`,
    ]);
    expect(images).toEqual(before);
    const written = normalizeEntityImagesForWrite({ id: "e1", images }, 500);
    expect(written.map((img) => img.id)).toEqual(ids);
    for (const img of written) {
      expect(EntityImageAttachmentSchema.safeParse(img).success).toBe(true);
    }
  });

  it("still accepts an entry with a repeated ID, so it can be opened and repaired", () => {
    const images = [
      makeAttachment({ id: "a", image: "images/1.webp" }),
      makeAttachment({ id: "a", image: "images/2.webp" }),
    ];
    expect(
      EntitySchema.safeParse({ id: "e1", type: "note", title: "E", images })
        .success,
    ).toBe(true);
  });

  it("rejects overflow when materialising legacy entity.image would exceed MAX_ENTITY_IMAGES", () => {
    const fullImages = Array.from({ length: MAX_ENTITY_IMAGES }, (_, i) =>
      makeAttachment({
        id: `img_${i}`,
        image: `images/img_${i}.webp`,
        thumbnail: `images/img_${i}_thumb.webp`,
      }),
    );

    expect(
      normalizeEntityImagesForWrite(
        { id: "tavern", image: "images/img_0.webp", images: fullImages },
        500,
      ),
    ).toHaveLength(MAX_ENTITY_IMAGES);

    expect(() =>
      normalizeEntityImagesForWrite(
        {
          id: "tavern",
          image: "images/unmaterialised.webp",
          images: fullImages,
        },
        500,
      ),
    ).toThrow(/maximum 32/i);
  });
});

describe("safe metadata projection & sanitization", () => {
  it("strips internalNotes, seed, sourceSha256 and OPFS paths when projecting safe metadata", () => {
    const attachment = makeAttachment({
      sha256: SHA_B,
      mimeType: "image/webp",
      width: 1200,
      height: 800,
      provenance: {
        kind: "generated",
        creator: "GM",
        generator: "gemini",
        seed: "seed-42",
        sourceSha256: SHA_A,
        internalNotes: "Secret villain prompt",
      },
    });

    const publicProj = projectSafeEntityImageMetadata(attachment, {
      isPrimary: true,
      hiddenFromPlayers: false,
    });
    expect("image" in publicProj).toBe(false);
    expect("thumbnail" in publicProj).toBe(false);
    expect(publicProj.provenance).toEqual({
      kind: "generated",
      creator: "GM",
      generator: "gemini",
    });

    const gmProj = projectSafeEntityImageMetadata(attachment, {
      includeSourceSha256: true,
    });
    expect(gmProj.provenance).toEqual({
      kind: "generated",
      creator: "GM",
      generator: "gemini",
      seed: "seed-42",
      sourceSha256: SHA_A,
    });
    expect(projectPlayerSafeImageProvenance(attachment.provenance)).toEqual({
      kind: "generated",
      creator: "GM",
      generator: "gemini",
    });

    const credentialUrlAttachment = makeAttachment({
      provenance: {
        kind: "external",
        sourceUrl: "https://user:pass@cdn.example.com/art.webp",
        creator: "Artist",
      },
    });
    expect(
      projectSafeEntityImageMetadata(credentialUrlAttachment).provenance,
    ).toEqual({
      kind: "external",
      creator: "Artist",
    });

    const queryUrlAttachment = makeAttachment({
      provenance: {
        kind: "external",
        sourceUrl: "https://cdn.example.com/art.webp?token=secret-jwt",
        creator: "Artist",
      },
    });
    expect(
      projectSafeEntityImageMetadata(queryUrlAttachment).provenance,
    ).toEqual({
      kind: "external",
      creator: "Artist",
    });
  });

  it("filters hidden and private snapshot attachments in sanitizePlayerSafeEntityImages", () => {
    const input: EntityImageAttachment[] = [
      makeAttachment({
        id: "img_pub",
        image: "images/pub.webp",
        provenance: {
          kind: "external",
          creator: "A. Artist",
          internalNotes: "GM secret note",
          seed: "99",
          sourceSha256: SHA_A,
        },
      }),
      makeAttachment({
        id: "img_hidden",
        image: "images/secret_floor.webp",
        visibility: "hidden",
      }),
      makeAttachment({
        id: "img_snap",
        image: "images/artwork_private.webp",
      }),
    ];
    const safe = sanitizePlayerSafeEntityImages(input);
    expect(safe).toHaveLength(1);
    expect(safe![0].id).toBe("img_pub");
    expect(safe![0].provenance).toEqual({
      kind: "external",
      creator: "A. Artist",
    });
    expect(input[0].provenance?.internalNotes).toBe("GM secret note");
  });
});

describe("computeImageRevision", () => {
  it("is deterministic regardless of property order and decoupled from prose", async () => {
    const a = makeAttachment({
      id: "img_1",
      image: "images/one.webp",
      provenance: { kind: "external", creator: "Alice", sourceLabel: "Sketch" },
    });
    const b = makeAttachment({
      provenance: { sourceLabel: "Sketch", creator: "Alice", kind: "external" },
      image: "images/one.webp",
      id: "img_1",
    });

    const rev1 = await computeImageRevision({
      id: "tavern",
      image: "images/one.webp",
      images: [a],
    });
    const rev2 = await computeImageRevision({
      id: "tavern",
      image: "images/one.webp",
      images: [b],
    });
    const rev3 = await computeImageRevision({
      id: "tavern",
      image: "images/one.webp",
      images: [{ ...b, label: "Changed label" }],
    });

    expect(rev1).toMatch(/^[a-f0-9]{64}$/);
    expect(rev1).toBe(rev2);
    expect(rev1).not.toBe(rev3);
  });

  it("changes revision when legacy Art Direction provider or model changes", async () => {
    const revA = await computeImageRevision({
      id: "hero",
      type: "character",
      image: "images/hero.webp",
      imageArtDirection: { provider: "gemini", model: "imagen-3" },
    });
    const revB = await computeImageRevision({
      id: "hero",
      type: "character",
      image: "images/hero.webp",
      imageArtDirection: { provider: "openai", model: "imagen-3" },
    });
    const revC = await computeImageRevision({
      id: "hero",
      type: "character",
      image: "images/hero.webp",
      imageArtDirection: { provider: "gemini", model: "imagen-4" },
    });
    expect(revA).not.toBe(revB);
    expect(revA).not.toBe(revC);
  });
});

describe("normalizeImagePathKey & hidden path aliasing", () => {
  it("normalizes whitespace, leading ./ or /, backslashes, and repeated separators while keeping URI schemes intact", () => {
    expect(normalizeImagePathKey("  /images/secret.webp  ")).toBe(
      "images/secret.webp",
    );
    expect(normalizeImagePathKey(".//.//images//./secret.webp")).toBe(
      "images/secret.webp",
    );
    expect(normalizeImagePathKey(".\\images\\secret.webp")).toBe(
      "images/secret.webp",
    );
    expect(normalizeImagePathKey("https://example.com/a.webp")).toBe(
      "https://example.com/a.webp",
    );
    expect(normalizeImagePathKey("   /./   ")).toBeUndefined();
    expect(isPrivateImagePath(" /images//artwork_snap.webp ")).toBe(true);
    expect(isPrivateImagePath("images\\artwork_snap.webp")).toBe(true);
    expect(isPrivateImagePath("images/public.webp")).toBe(false);
  });

  it("matches leading-slash and backslash aliases against hidden attachments in both directions", () => {
    const hidden = collectHiddenEntityImagePaths([
      { image: "images/secret.webp", visibility: "hidden" },
      { image: "/images/alt_secret.webp", visibility: "hidden" },
    ]);
    expect(isHiddenEntityImagePath("/images/secret.webp", hidden)).toBe(true);
    expect(isHiddenEntityImagePath(" ./images\\secret.webp ", hidden)).toBe(
      true,
    );
    expect(isHiddenEntityImagePath("/images/secret_thumb.webp", hidden)).toBe(
      true,
    );
    expect(isHiddenEntityImagePath("images/alt_secret.webp", hidden)).toBe(
      true,
    );
    expect(
      isHiddenEntityImagePath("images/alt_secret_thumb.webp", hidden),
    ).toBe(true);
  });
});
