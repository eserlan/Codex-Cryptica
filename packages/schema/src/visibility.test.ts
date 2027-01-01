import { describe, it, expect } from "vitest";
import {
  revealEntityPatch,
  isEntityVisible,
  isPlayerSafeEntity,
  sanitizePlayerSafeEntity,
  truncatePlayerSafeText,
  type VisibilitySettings,
} from "./visibility";
import type { Entity } from "./entity";

describe("isEntityVisible", () => {
  const baseEntity: Entity = {
    id: "test-node",
    title: "Test Node",
    type: "character",
    labels: [],
    connections: [],
    content: "",
  };

  const adminSettings: VisibilitySettings = {
    sharedMode: false,
    defaultVisibility: "visible",
  };

  const sharedVisibleSettings: VisibilitySettings = {
    sharedMode: true,
    defaultVisibility: "visible",
  };

  const sharedHiddenSettings: VisibilitySettings = {
    sharedMode: true,
    defaultVisibility: "hidden",
  };

  it("should show everything in admin mode regardless of labels", () => {
    expect(
      isEntityVisible({ ...baseEntity, labels: ["hidden"] }, adminSettings),
    ).toBe(true);
    expect(isEntityVisible(baseEntity, adminSettings)).toBe(true);
  });

  describe("native visibility field", () => {
    it.each(["hidden", "gm-only", " Hidden "])(
      "hides an entry whose visibility is %j, even with a revealed label",
      (visibility) => {
        const entity = {
          ...baseEntity,
          labels: ["revealed"],
          visibility,
        } as unknown as Entity;
        expect(isEntityVisible(entity, sharedVisibleSettings)).toBe(false);
        expect(isPlayerSafeEntity(entity, "visible")).toBe(false);
      },
    );

    it("still shows a natively hidden entry to the GM", () => {
      expect(
        isEntityVisible({ ...baseEntity, visibility: "hidden" }, adminSettings),
      ).toBe(true);
    });

    it("does not let visible override a hidden label or the vault default", () => {
      const entity: Entity = { ...baseEntity, visibility: "visible" };
      expect(isEntityVisible(entity, sharedVisibleSettings)).toBe(true);
      expect(isEntityVisible(entity, sharedHiddenSettings)).toBe(false);
      expect(
        isEntityVisible(
          { ...entity, labels: ["hidden"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);
    });
  });

  describe("Shared Mode: Visible by Default", () => {
    it("should show unlabeled nodes", () => {
      expect(isEntityVisible(baseEntity, sharedVisibleSettings)).toBe(true);
    });

    it("should hide nodes labeled with 'hidden'", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["hidden"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);
    });

    it("should hide nodes even if they also have 'revealed' label (precedence)", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["hidden", "revealed"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);
    });
  });

  describe("Shared Mode: Hidden by Default", () => {
    it("should hide unlabeled nodes", () => {
      expect(isEntityVisible(baseEntity, sharedHiddenSettings)).toBe(false);
    });

    it("should show nodes labeled with 'revealed'", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["revealed"] },
          sharedHiddenSettings,
        ),
      ).toBe(true);
    });

    it("should show nodes with 'visible' label (alias)", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["visible"] },
          sharedHiddenSettings,
        ),
      ).toBe(true);
    });

    it("should hide nodes with 'hidden' label", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["hidden"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);
    });

    it("should still hide nodes labeled with 'hidden' even if they have 'revealed'", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["hidden", "revealed"] },
          sharedHiddenSettings,
        ),
      ).toBe(false);
    });
  });

  describe("Case Sensitivity", () => {
    it("should handle uppercase labels", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["HIDDEN"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);

      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["REVEALED"] },
          sharedHiddenSettings,
        ),
      ).toBe(true);
    });

    it("should handle mixed-case labels", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["Hidden"] },
          sharedVisibleSettings,
        ),
      ).toBe(false);

      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["Revealed"] },
          sharedHiddenSettings,
        ),
      ).toBe(true);

      expect(
        isEntityVisible(
          { ...baseEntity, labels: ["Visible"] },
          sharedHiddenSettings,
        ),
      ).toBe(true);
    });
  });

  describe("Legacy Tags Fallback", () => {
    it("should recognize legacy tags for unmigrated objects", () => {
      expect(
        isEntityVisible(
          { ...baseEntity, tags: ["hidden"] } as unknown as Entity,
          sharedVisibleSettings,
        ),
      ).toBe(false);
      expect(
        isEntityVisible(
          { ...baseEntity, tags: ["revealed"] } as unknown as Entity,
          sharedHiddenSettings,
        ),
      ).toBe(true);
    });
  });
});

describe("isPlayerSafeEntity & sanitizePlayerSafeEntity", () => {
  const base: Entity = {
    id: "pub-1",
    title: "Harbour Gate",
    type: "location",
    labels: [],
    connections: [],
    content: "Guards inspect wagons.",
    status: "active",
  };

  it("excludes drafts, reports, hidden/gm-only, and default-hidden records", () => {
    expect(isPlayerSafeEntity(base, "visible")).toBe(true);
    expect(isPlayerSafeEntity({ ...base, status: "draft" }, "visible")).toBe(
      false,
    );
    expect(isPlayerSafeEntity({ ...base, kind: "report" }, "visible")).toBe(
      false,
    );
    expect(
      isPlayerSafeEntity({ ...base, visibility: "gm-only" as any }, "visible"),
    ).toBe(false);
    expect(
      isPlayerSafeEntity({ ...base, labels: [" hidden "] }, "visible"),
    ).toBe(false);
    expect(isPlayerSafeEntity(base, "hidden")).toBe(false);
    expect(
      isPlayerSafeEntity(
        { ...base, id: "hid-1", visibility: "hidden", labels: ["hidden"] },
        "hidden",
        new Set(["hid-1"]),
      ),
    ).toBe(true);
    expect(
      isPlayerSafeEntity(
        { ...base, id: "draft-1", status: "draft" },
        "visible",
        new Set(["draft-1"]),
      ),
    ).toBe(false);
  });

  it("strips adventure labels but keeps every other label", () => {
    const entity = {
      ...base,
      labels: [
        "ally",
        "adventure:the-secret-heist",
        "Adventure:Two",
        "venture",
      ],
    } as Entity;
    const sanitized = sanitizePlayerSafeEntity(entity, new Set(), new Set());
    expect(sanitized.labels).toEqual(["ally", "venture"]);
    expect(entity.labels).toContain("adventure:the-secret-heist");
  });

  it("strips private fields, biome links, and dangling entity links", () => {
    const sanitized = sanitizePlayerSafeEntity(
      {
        ...base,
        lore: "Secret lore",
        image: "images/artwork_secret.png",
        content:
          "Public note [Secret Draft](draft-1) and [Public](pub-2).\n\n## Reference links\n- [Research](https://private.example/ref)\n",
        biome: {
          own: { terrain: "Coast" },
          referenceLinks: [
            { url: "https://private.example/ref", label: "Research" },
          ],
        } as any,
      } as Entity,
      new Set(["pub-1", "pub-2"]),
      new Set(["pub-1", "pub-2", "draft-1"]),
    );

    expect(sanitized.lore).toBeUndefined();
    expect(sanitized.image).toBeUndefined();
    expect(sanitized.biome?.referenceLinks).toEqual([]);
    expect(sanitized.content).toContain("[Redacted]");
    expect(sanitized.content).toContain("[Public](pub-2)");
    expect(sanitized.content).not.toContain("draft-1");
    expect(sanitized.content).not.toContain("https://private.example/ref");
  });

  it("strips GM-only adventureScenario and arbitrary private metadata while keeping allowlisted public keys", () => {
    const sanitized = sanitizePlayerSafeEntity(
      {
        ...base,
        metadata: {
          coordinates: { x: 10, y: 20 },
          width: 320,
          height: 180,
          adventureScenario: {
            lockedTruth: { hiddenTruth: "The mayor is the cultist." },
          },
          privateGmNote: "SECRET_CULTIST_PLAN",
          customExtension: { secretFlag: true },
        } as Entity["metadata"],
      } as Entity,
      new Set(["pub-1"]),
      new Set(["pub-1"]),
    );

    expect(sanitized.metadata).toEqual({
      coordinates: { x: 10, y: 20 },
      width: 320,
      height: 180,
    });
    expect(JSON.stringify(sanitized)).not.toContain("SECRET_CULTIST_PLAN");
    expect(JSON.stringify(sanitized)).not.toContain("customExtension");
  });

  it("redacts image links, wikilinks, reference links/defs, and trailing incomplete boundary links", () => {
    const entity = {
      ...base,
      content: [
        "Inline ![Hidden Map](draft-1) and outer [Safe ![Leak](draft-1)](pub-2).",
        "Wiki [[draft-1|Shadow Ally]] and [[banner.png]].",
        "Refs [Masked Agent][r1], [Collapsed Secret][], [Draft Ref], and ![RefImg][r1].",
        '[r1]: ./draft-1.md "GM Villain Note"',
        "[Collapsed Secret]: draft-1",
        "[Draft Ref]: draft-1",
      ].join("\n"),
    } as Entity;

    const sanitized = sanitizePlayerSafeEntity(
      entity,
      new Set(["pub-1", "pub-2"]),
      new Set(["pub-1", "pub-2", "draft-1"]),
    );

    expect(sanitized.content).not.toContain("Hidden Map");
    expect(sanitized.content).not.toContain("Leak");
    expect(sanitized.content).not.toContain("Shadow Ally");
    expect(sanitized.content).not.toContain("Masked Agent");
    expect(sanitized.content).not.toContain("Collapsed Secret");
    expect(sanitized.content).not.toContain("Draft Ref");
    expect(sanitized.content).not.toContain("GM Villain Note");
    expect(sanitized.content).not.toContain("draft-1");
    expect(sanitized.content).toContain("[[banner.png]]");

    const cutAtBoundary = sanitizePlayerSafeEntity(
      { ...base, content: "Safe intro [Long Secret Name](draft-1" },
      new Set(["pub-1"]),
      new Set(["pub-1", "draft-1"]),
      { redactTrailingIncomplete: true },
    );
    expect(cutAtBoundary.content).toBe("Safe intro [Redacted]");

    const safeCut = truncatePlayerSafeText("Intro [Long Secret Label", 16);
    expect(safeCut.length).toBeLessThanOrEqual(16);
    expect(safeCut).not.toContain("Long Secret");
  });

  it("strips hidden connections and connections targeting excluded entities", () => {
    const sanitized = sanitizePlayerSafeEntity(
      {
        ...base,
        connections: [
          {
            target: "pub-2",
            type: "related_to",
            strength: 1,
            label: "leads to",
          },
          {
            target: "pub-2",
            type: "owns",
            strength: 1,
            label: "holds clue: Secret Key",
            hidden: true,
          },
          { target: "draft-1", type: "enemy", strength: 1, label: "opposes" },
        ],
      },
      new Set(["pub-1", "pub-2"]),
      new Set(["pub-1", "pub-2", "draft-1"]),
    );

    expect(sanitized.connections).toEqual([
      { target: "pub-2", type: "related_to", strength: 1, label: "leads to" },
    ]);
  });
});

describe("revealEntityPatch (shared image auto-reveal)", () => {
  const entity = (labels: string[], tags: string[] = []) =>
    ({ id: "e", title: "E", labels, tags }) as unknown as Entity;
  const visibleAfter = (
    e: Entity,
    patch: ReturnType<typeof revealEntityPatch>,
    defaultVisibility: "visible" | "hidden",
  ) => isPlayerSafeEntity({ ...e, ...patch } as Entity, defaultVisibility);

  it.each([
    ["a hidden label, default visible", ["hidden", "npc"], "visible", ["npc"]],
    ["a Hidden label, default hidden", ["Hidden"], "hidden", ["revealed"]],
    ["no label, default hidden", ["npc"], "hidden", ["npc", "revealed"]],
    [
      "hidden plus revealed, default hidden",
      ["hidden", "revealed"],
      "hidden",
      ["revealed"],
    ],
  ] as const)("reveals %s", (_case, labels, defaultVisibility, expected) => {
    const e = entity([...labels]);
    const patch = revealEntityPatch(e, defaultVisibility);
    expect(patch).toEqual({ labels: expected });
    expect(visibleAfter(e, patch, defaultVisibility)).toBe(true);
  });

  it("clears a legacy hidden tag too", () => {
    const e = entity(["npc"], ["Hidden", "villain"]);
    const patch = revealEntityPatch(e, "visible");
    expect(patch).toEqual({ labels: ["npc"], tags: ["villain"] });
    expect(visibleAfter(e, patch, "visible")).toBe(true);
  });

  it("sets a hidden visibility field back to visible, and trims labels", () => {
    const e = {
      ...entity([" Hidden ", "npc"]),
      visibility: "hidden",
    } as unknown as Entity;
    const patch = revealEntityPatch(e, "visible");
    expect(patch).toEqual({ labels: ["npc"], visibility: "visible" });
    expect(visibleAfter(e, patch, "visible")).toBe(true);
  });

  it.each([
    ["a draft", { status: "draft" }],
    ["a report", { kind: "report" }],
  ])("never reveals %s", (_c, extra) => {
    const e = { ...entity(["hidden"]), ...extra } as unknown as Entity;
    expect(revealEntityPatch(e, "visible")).toBeNull();
  });

  it.each([
    ["no label, default visible", [], "visible"],
    ["a revealed label, default hidden", ["revealed"], "hidden"],
  ] as const)("returns null when already visible: %s", (_c, labels, d) => {
    expect(revealEntityPatch(entity([...labels]), d)).toBeNull();
  });

  it("does not mutate the entity", () => {
    const labels = ["hidden"];
    const tags = ["hidden"];
    revealEntityPatch(entity(labels, tags), "visible");
    expect(labels).toEqual(["hidden"]);
    expect(tags).toEqual(["hidden"]);
  });
});

describe("sanitizePlayerSafeEntity multi-image filtering (#6598)", () => {
  it("strips hidden attachments, private snapshot paths, and GM-only provenance fields", () => {
    const base: Entity = {
      id: "tavern",
      type: "place",
      title: "Tavern",
      labels: [],
      aliases: [],
      connections: [],
      content: "Public",
      status: "active",
      images: [
        {
          id: "img_pub",
          image: "images/pub.webp",
          thumbnail: "images/pub_thumb.webp",
          role: "exterior",
          visibility: "visible",
          provenance: {
            kind: "generated",
            creator: "A. Artist",
            generator: "gemini",
            seed: "secret-seed",
            sourceSha256: "a".repeat(64),
            internalNotes: "GM prompt secret",
          },
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "img_gm",
          image: "images/cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "img_priv",
          image: "images/artwork_snap.webp",
          role: "handout",
          visibility: "visible",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    };

    const sanitized = sanitizePlayerSafeEntity(
      base,
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(sanitized.images).toHaveLength(1);
    expect(sanitized.images![0].id).toBe("img_pub");
    expect(sanitized.images![0].provenance).toEqual({
      kind: "generated",
      creator: "A. Artist",
      generator: "gemini",
    });

    const allHidden = sanitizePlayerSafeEntity(
      { ...base, images: [base.images![1]] },
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect("images" in allHidden).toBe(false);
  });

  it("clears or safely rebinds legacy image and thumbnail when they alias a hidden attachment", () => {
    const hiddenCover: Entity = {
      id: "tavern",
      type: "place",
      title: "Tavern",
      labels: [],
      aliases: [],
      connections: [],
      content: "Public",
      status: "active",
      image: "images/cellar.webp",
      thumbnail: "images/cellar_thumb.webp",
      imageFocus: "top",
      images: [
        {
          id: "img_gm",
          image: "images/cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "img_pub",
          image: "images/pub.webp",
          thumbnail: "images/pub_thumb.webp",
          imageFocus: "center",
          role: "exterior",
          visibility: "visible",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    };

    const rebound = sanitizePlayerSafeEntity(
      hiddenCover,
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(rebound.image).toBe("images/pub.webp");
    expect(rebound.thumbnail).toBe("images/pub_thumb.webp");
    expect(rebound.imageFocus).toBe("center");
    expect(JSON.stringify(rebound)).not.toContain("cellar");

    const cleared = sanitizePlayerSafeEntity(
      { ...hiddenCover, images: [hiddenCover.images![0]] },
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(cleared.image).toBeUndefined();
    expect(cleared.thumbnail).toBeUndefined();
    expect(cleared.images).toBeUndefined();
    expect(JSON.stringify(cleared)).not.toContain("cellar");

    const hiddenThumbOnly = sanitizePlayerSafeEntity(
      {
        ...hiddenCover,
        image: "images/pub.webp",
        thumbnail: "images/cellar_thumb.webp",
      },
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(hiddenThumbOnly.image).toBe("images/pub.webp");
    expect(hiddenThumbOnly.thumbnail).toBeUndefined();
  });

  it("strips leading-slash and backslash legacy aliases of hidden attachments", () => {
    const aliased: Entity = {
      id: "tavern",
      type: "place",
      title: "Tavern",
      labels: [],
      aliases: [],
      connections: [],
      content: "Public",
      status: "active",
      image: "/images/cellar.webp",
      thumbnail: "/images/cellar_thumb.webp",
      images: [
        {
          id: "img_gm",
          image: "images/cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    };

    const clearedLeadingSlash = sanitizePlayerSafeEntity(
      aliased,
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(clearedLeadingSlash.image).toBeUndefined();
    expect(clearedLeadingSlash.thumbnail).toBeUndefined();
    expect(JSON.stringify(clearedLeadingSlash)).not.toContain("cellar");

    const clearedReverse = sanitizePlayerSafeEntity(
      {
        ...aliased,
        image: "images/cellar.webp",
        thumbnail: " ./images\\cellar_thumb.webp ",
        images: [{ ...aliased.images![0], image: "/images/cellar.webp" }],
      },
      new Set(["tavern"]),
      new Set(["tavern"]),
    );
    expect(clearedReverse.image).toBeUndefined();
    expect(clearedReverse.thumbnail).toBeUndefined();
    expect(JSON.stringify(clearedReverse)).not.toContain("cellar");
  });
});
