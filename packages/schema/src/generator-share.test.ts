import { describe, expect, it } from "vitest";
import {
  GENERATOR_SHARE_ADVENTURE_LIMITS,
  GeneratorShareAdventureTopologySchema,
  GeneratorShareCreateSchema,
  GeneratorShareMetadataSchema,
  GeneratorShareReadMetadataSchema,
  GeneratorShareSchema,
  GeneratorShareVisibilityPatchSchema,
  GeneratorShareVisibilityResponseSchema,
  GENERATOR_SHARE_LIMITS,
  PublicShareGalleryItemSchema,
  PublicShareGalleryQuerySchema,
  PublicShareGalleryResponseSchema,
  PublicShareGeneratorCountsResponseSchema,
  expandGeneratorShareThemeFilter,
  formatGeneratorShareThemeLabel,
  supportsShareVisibility,
  type GeneratorShareAdventureTopology,
} from "./index";

const valid = {
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nA watchful guide.",
  metadata: { generatorPath: "/generators/npc", description: "A guide." },
};

describe("generator share schemas", () => {
  it("accepts the text-only create contract", () => {
    expect(GeneratorShareCreateSchema.parse(valid)).toEqual(valid);
  });

  it("rejects arbitrary routes and binary-looking payload fields", () => {
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, generatorPath: "/app" },
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        image: "data:image/png;base64,abc",
      }).success,
    ).toBe(false);
  });

  it("bounds content and labels", () => {
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        content: "x".repeat(GENERATOR_SHARE_LIMITS.maxContentLength + 1),
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: {
          ...valid.metadata,
          labels: [
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
          ],
        },
      }).success,
    ).toBe(false);
  });

  it("requires a public snapshot to have a valid share ID slug and timestamp", () => {
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
      }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "not_valid_slug",
        createdAt: "2026-09-13T12:00:00Z",
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "yesterday",
      }).success,
    ).toBe(false);
  });
});

it("accepts illustration references and rejects arbitrary image addresses", () => {
  const share = (illustrationId: string) =>
    GeneratorShareCreateSchema.safeParse({
      ...valid,
      metadata: { ...valid.metadata, illustrationId },
    });
  expect(share("loc-fantasy-castle-02").success).toBe(true);
  expect(share("https://example.org/image").success).toBe(false);
});

describe("portrait and public asset allowlist validation", () => {
  const portraitUrl =
    "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp";
  const screenshotUrl =
    "https://assets.codexcryptica.com/screenshots/generator-npc.jpg";

  it("accepts allowlisted portrait metadata on create and read schemas", () => {
    const metadata = {
      ...valid.metadata,
      imageUrl: portraitUrl,
      portraitUrl,
      portraitAlt: "Hooded wayfarer in wool cloak.",
      imageWidth: 768,
      imageHeight: 1024,
      illustrationId: "npc-fantasy-traveller-01",
    };
    expect(
      GeneratorShareCreateSchema.safeParse({ ...valid, metadata }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        metadata,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-12-14T12:00:00Z",
      }).success,
    ).toBe(true);
  });

  it("rejects non-allowlisted imageUrl and portraitUrl on create", () => {
    for (const bad of [
      "https://example.org/portrait.webp",
      "https://codexcryptica.com/og-image.png",
      "http://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      "blob:https://codexcryptica.com/123",
      "data:image/webp;base64,AAAA",
      "/local/portrait.webp",
    ]) {
      expect(
        GeneratorShareCreateSchema.safeParse({
          ...valid,
          metadata: { ...valid.metadata, imageUrl: bad },
        }).success,
      ).toBe(false);
      expect(
        GeneratorShareCreateSchema.safeParse({
          ...valid,
          metadata: { ...valid.metadata, portraitUrl: bad },
        }).success,
      ).toBe(false);
    }

    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, portraitUrl: screenshotUrl },
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareCreateSchema.safeParse({
        ...valid,
        metadata: { ...valid.metadata, imageWidth: 0, imageHeight: 5000 },
      }).success,
    ).toBe(false);
  });

  it("keeps reading legacy codexcryptica.com imageUrl snapshots while keeping portraitUrl strict", () => {
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-legacy-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
        metadata: {
          ...valid.metadata,
          imageUrl: "https://codexcryptica.com/og-image.png",
        },
      }).success,
    ).toBe(true);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-legacy-a1b2c3",
        createdAt: "2026-09-13T12:00:00Z",
        metadata: {
          ...valid.metadata,
          portraitUrl: "https://codexcryptica.com/og-image.png",
        },
      }).success,
    ).toBe(false);
  });
});

describe("public gallery and visibility schemas", () => {
  it("accepts optional isPublic on create and visibility status on read", () => {
    expect(
      GeneratorShareCreateSchema.parse({ ...valid, isPublic: true }).isPublic,
    ).toBe(true);
    expect(
      GeneratorShareSchema.parse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-12-16T12:00:00.000Z",
        isPublic: true,
        moderationStatus: "approved",
      }),
    ).toMatchObject({ isPublic: true, moderationStatus: "approved" });

    expect(
      GeneratorShareCreateSchema.safeParse({ ...valid, isPublic: "yes" })
        .success,
    ).toBe(false);
    expect(
      GeneratorShareSchema.safeParse({
        ...valid,
        shareId: "npc-mara-venn-a1b2c3",
        createdAt: "2026-12-16T12:00:00.000Z",
        moderationStatus: "deleted",
      }).success,
    ).toBe(false);
  });

  it("validates visibility patch and response payloads strictly", () => {
    expect(
      GeneratorShareVisibilityPatchSchema.parse({ isPublic: true }),
    ).toEqual({ isPublic: true });
    expect(
      GeneratorShareVisibilityPatchSchema.safeParse({
        isPublic: true,
        moderationStatus: "approved",
      }).success,
    ).toBe(false);
    expect(
      GeneratorShareVisibilityResponseSchema.parse({
        shareId: "npc-mara-venn-a1b2c3",
        isPublic: false,
        moderationStatus: "hidden",
      }),
    ).toEqual({
      shareId: "npc-mara-venn-a1b2c3",
      isPublic: false,
      moderationStatus: "hidden",
    });
  });

  it("validates PublicShareGalleryQuerySchema defaults, limits, and invalid inputs", () => {
    expect(PublicShareGalleryQuerySchema.parse({})).toEqual({ limit: 24 });
    expect(
      PublicShareGalleryQuerySchema.parse({
        generatorId: "bbeg-generator",
        theme: "fantasy",
        q: "Mara",
        limit: "50",
      }),
    ).toEqual({
      generatorId: "bbeg-generator",
      theme: "fantasy",
      q: "Mara",
      limit: 50,
    });

    for (const bad of [
      { limit: 0 },
      { limit: 51 },
      { limit: "abc" },
      { generatorId: "../bad" },
      { extra: "nope" },
    ]) {
      expect(PublicShareGalleryQuerySchema.safeParse(bad).success).toBe(false);
    }
  });

  it("strictly strips or rejects content and managementTokenHash on PublicShareGalleryItemSchema", () => {
    const galleryItem = {
      shareId: "npc-mara-venn-a1b2c3",
      generatorId: "npc",
      title: "Mara Venn",
      createdAt: "2026-12-16T12:00:00.000Z",
      viewCount: 4,
      featured: true,
      metadata: {
        description: "A watchful guide.",
        theme: "fantasy",
        generatorPath: "/generators/npc",
      },
    };

    expect(
      PublicShareGalleryResponseSchema.parse({
        items: [galleryItem],
        cursor: null,
      }),
    ).toEqual({ items: [galleryItem], cursor: null });

    expect(
      GeneratorShareReadMetadataSchema.safeParse(galleryItem.metadata).success,
    ).toBe(true);
    expect(
      PublicShareGalleryItemSchema.safeParse({
        ...galleryItem,
        content: "# Secret",
      }).success,
    ).toBe(false);
    expect(
      PublicShareGalleryItemSchema.safeParse({
        ...galleryItem,
        managementTokenHash: "hash",
      }).success,
    ).toBe(false);
  });

  it("expands canonical theme IDs, hub slugs, and historical display labels symmetrically", () => {
    expect(expandGeneratorShareThemeFilter("fantasy")).toEqual(
      expect.arrayContaining(["fantasy", "classic fantasy"]),
    );
    expect(expandGeneratorShareThemeFilter("Classic Fantasy")).toEqual(
      expect.arrayContaining(["fantasy", "classic fantasy"]),
    );
    expect(expandGeneratorShareThemeFilter("gothic-horror")).toEqual(
      expect.arrayContaining([
        "gothic-horror",
        "horror",
        "gothic horror",
        "vampire / gothic noir",
      ]),
    );
    expect(expandGeneratorShareThemeFilter("sci-fi")).toEqual(
      expect.arrayContaining(["sci-fi", "scifi", "sci-fi / space opera"]),
    );
    expect(expandGeneratorShareThemeFilter("custom-unknown")).toEqual([
      "custom-unknown",
    ]);
    expect(formatGeneratorShareThemeLabel("fantasy")).toBe("Classic Fantasy");
    expect(formatGeneratorShareThemeLabel("gothic-horror")).toBe(
      "Gothic Horror",
    );
    expect(formatGeneratorShareThemeLabel(null)).toBeNull();
  });

  it("reports visibility control support only when D1 gallery metadata is present", () => {
    expect(
      supportsShareVisibility({ isPublic: false, moderationStatus: "none" }),
    ).toBe(true);
    expect(
      supportsShareVisibility({ isPublic: true, moderationStatus: "approved" }),
    ).toBe(true);
    expect(supportsShareVisibility({})).toBe(false);
    expect(supportsShareVisibility({ isPublic: false })).toBe(false);
    expect(supportsShareVisibility({ moderationStatus: "none" })).toBe(false);
  });

  it("validates PublicShareGeneratorCountsResponseSchema strictly", () => {
    expect(
      PublicShareGeneratorCountsResponseSchema.parse({
        counts: { npc: 3, "bbeg-generator": 0, tavern: 12 },
      }),
    ).toEqual({ counts: { npc: 3, "bbeg-generator": 0, tavern: 12 } });
    expect(
      PublicShareGeneratorCountsResponseSchema.parse({ counts: {} }),
    ).toEqual({ counts: {} });

    for (const bad of [
      {},
      { counts: { npc: -1 } },
      { counts: { npc: 1.5 } },
      { counts: { "": 1 } },
      { counts: { "../bad": 1 } },
      { counts: { NPC: 1 } },
      { counts: { npc: 1 }, extra: true },
    ]) {
      expect(
        PublicShareGeneratorCountsResponseSchema.safeParse(bad).success,
      ).toBe(false);
    }
  });
});

function buildSampleAdventureTopology(
  overrides: Partial<GeneratorShareAdventureTopology> = {},
): GeneratorShareAdventureTopology {
  return {
    shapeLabel: "Locked Citadel",
    hasTravelTimes: true,
    unit: "watches",
    clock: {
      mode: "time",
      unit: "watches",
      length: 6,
      unitLasts: "4 hours",
      fastestRouteCost: 4,
      spareBudget: 2,
      delayCost: 1,
      hasTravelTimes: true,
    },
    nodes: [
      {
        id: "loc-1",
        title: "Sunken Causeway",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
        isCrucible: false,
        connectsTo: ["Bell Tower", "Flooded Archive"],
      },
      {
        id: "loc-2",
        title: "Bell Tower",
        act: 2,
        tier: "core",
        detailState: "detailed",
        isEntry: false,
        isCrucible: false,
        gatedBy: "Sexton Seal",
        connectsTo: ["Sanctum"],
      },
      {
        id: "loc-3",
        title: "Flooded Archive",
        act: 2,
        tier: "core",
        detailState: "horizon",
        isEntry: false,
        isCrucible: false,
        connectsTo: ["Sanctum"],
      },
      {
        id: "loc-4",
        title: "Sanctum",
        act: 4,
        tier: "crucible",
        detailState: "detailed",
        isEntry: false,
        isCrucible: true,
        gatedBy: "Sexton Seal",
        connectsTo: [],
      },
    ],
    edges: [
      {
        id: "edge-0",
        from: "loc-1",
        to: "loc-2",
        twoWay: true,
        status: "locked",
        cost: 1,
        unit: "watches",
        opensAt: "Act 2",
        gatedBy: "Sexton Seal",
        pastLockCost: 1.5,
      },
      {
        id: "edge-1",
        from: "loc-1",
        to: "loc-3",
        twoWay: true,
        status: "open",
        cost: 1.5,
        unit: "watches",
      },
      {
        id: "edge-2",
        from: "loc-2",
        to: "loc-4",
        twoWay: false,
        status: "closed-shortcut",
        cost: 1,
        unit: "watches",
      },
      {
        id: "edge-3",
        from: "loc-3",
        to: "loc-4",
        twoWay: true,
        status: "alternate-open",
        cost: 2,
        unit: "watches",
      },
    ],
    discoveries: [
      {
        id: "clue-1",
        title: "Tide Ledger",
        foundAt: ["Sunken Causeway"],
        opens: "Bell Tower",
      },
    ],
    ...overrides,
  };
}

describe("adventure share topology schema", () => {
  it.each<{
    name: string;
    topology: GeneratorShareAdventureTopology;
  }>([
    {
      name: "timed travel clock with locked and alternate routes",
      topology: buildSampleAdventureTopology(),
    },
    {
      name: "event-driven clock without travel times",
      topology: buildSampleAdventureTopology({
        hasTravelTimes: false,
        unit: undefined,
        clock: {
          mode: "events",
          steps: 4,
          movedBy: "Every failed stealth check",
          hasTravelTimes: false,
        },
        edges: [
          {
            id: "edge-0",
            from: "loc-1",
            to: "loc-2",
            twoWay: true,
            status: "open",
          },
        ],
      }),
    },
    {
      name: "local site clock without overland travel times",
      topology: buildSampleAdventureTopology({
        hasTravelTimes: false,
        unit: undefined,
        clock: {
          mode: "time",
          unit: "turns",
          length: 12,
          local: true,
          hasTravelTimes: false,
        },
        edges: [
          {
            id: "edge-0",
            from: "loc-1",
            to: "loc-4",
            twoWay: false,
            status: "locked",
            gatedBy: "Vault Key",
          },
        ],
      }),
    },
    {
      name: "clockless adventure with zero edges and zero discoveries",
      topology: {
        hasTravelTimes: false,
        nodes: [
          {
            id: "loc-1",
            title: "Ash Pier",
            act: 1,
            tier: "entry",
            detailState: "detailed",
            isEntry: true,
            isCrucible: true,
            connectsTo: [],
          },
        ],
        edges: [],
        discoveries: [],
      },
    },
    {
      name: "multi-act horizon nodes with no clock",
      topology: buildSampleAdventureTopology({
        shapeLabel: "Branching Reef",
        clock: undefined,
      }),
    },
  ])(
    "accepts valid $name across metadata, create, read, and gallery schemas",
    ({ topology }) => {
      const metadata = {
        generatorPath: "/generators/adventure-generator",
        theme: "fantasy",
        adventureTopology: topology,
      };

      expect(GeneratorShareAdventureTopologySchema.parse(topology)).toEqual(
        topology,
      );
      expect(GeneratorShareMetadataSchema.parse(metadata)).toEqual(metadata);
      expect(GeneratorShareReadMetadataSchema.parse(metadata)).toEqual(
        metadata,
      );
      expect(
        GeneratorShareCreateSchema.parse({
          generatorId: "adventure-generator",
          title: "The Sunken Causeway",
          content: "# Adventure\n\nSafe pitch.",
          metadata,
        }),
      ).toBeDefined();
      expect(
        GeneratorShareSchema.parse({
          shareId: "adventure-generator-sunken-a1b2c3",
          generatorId: "adventure-generator",
          title: "The Sunken Causeway",
          content: "# Adventure\n\nSafe pitch.",
          metadata,
          createdAt: "2026-12-26T12:00:00.000Z",
          isPublic: true,
          moderationStatus: "approved",
        }),
      ).toBeDefined();
      expect(
        PublicShareGalleryItemSchema.parse({
          shareId: "adventure-generator-sunken-a1b2c3",
          generatorId: "adventure-generator",
          title: "The Sunken Causeway",
          createdAt: "2026-12-26T12:00:00.000Z",
          viewCount: 0,
          featured: false,
          metadata,
        }),
      ).toBeDefined();
    },
  );

  it("rejects forbidden GM spoiler fields at every nested .strict() level", () => {
    const base = buildSampleAdventureTopology();

    const topLevelSpoilers = [
      "hiddenTruth",
      "villainMotive",
      "midpointTurn",
      "gmNote",
      "initialSituation",
      "clockSpec",
      "npcs",
      "threats",
      "outcomes",
    ];
    for (const key of topLevelSpoilers) {
      expect(
        GeneratorShareAdventureTopologySchema.safeParse({
          ...base,
          [key]: "spoiler",
        }).success,
      ).toBe(false);
    }

    for (const clockSpoiler of [
      "midpointCost",
      "stepMarks",
      "startsAt",
      "climaxAt",
    ]) {
      expect(
        GeneratorShareAdventureTopologySchema.safeParse({
          ...base,
          clock: { ...base.clock!, [clockSpoiler]: 3 },
        }).success,
      ).toBe(false);
    }

    for (const nodeSpoiler of ["horizon", "secret", "dilemma", "tactic"]) {
      expect(
        GeneratorShareAdventureTopologySchema.safeParse({
          ...base,
          nodes: [{ ...base.nodes[0], [nodeSpoiler]: "spoiler" }],
        }).success,
      ).toBe(false);
    }

    expect(
      GeneratorShareAdventureTopologySchema.safeParse({
        ...base,
        edges: [{ ...base.edges[0], secret: "hidden passage" }],
      }).success,
    ).toBe(false);

    for (const discoverySpoiler of [
      "text",
      "foreshadowsMidpoint",
      "involves",
    ]) {
      expect(
        GeneratorShareAdventureTopologySchema.safeParse({
          ...base,
          discoveries: [
            { ...base.discoveries[0], [discoverySpoiler]: "spoiler" },
          ],
        }).success,
      ).toBe(false);
    }
  });

  it("rejects edges referencing missing or identical node IDs", () => {
    const base = buildSampleAdventureTopology();

    expect(
      GeneratorShareAdventureTopologySchema.safeParse({
        ...base,
        edges: [
          {
            id: "edge-bad-to",
            from: "loc-1",
            to: "loc-missing",
            twoWay: false,
            status: "open",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      GeneratorShareAdventureTopologySchema.safeParse({
        ...base,
        edges: [
          {
            id: "edge-bad-from",
            from: "loc-missing",
            to: "loc-1",
            twoWay: false,
            status: "open",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      GeneratorShareAdventureTopologySchema.safeParse({
        ...base,
        edges: [
          {
            id: "edge-self-loop",
            from: "loc-1",
            to: "loc-1",
            twoWay: false,
            status: "open",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("enforces the 12 KiB UTF-8 byte budget on adventureTopology", () => {
    const nodes = Array.from(
      { length: GENERATOR_SHARE_ADVENTURE_LIMITS.maxNodes },
      (_, i) => ({
        id: `loc-${i + 1}`,
        title: "語".repeat(75),
        act: ((i % 4) + 1) as 1 | 2 | 3 | 4,
        tier: (i === 0 ? "entry" : "core") as "entry" | "core",
        detailState: "detailed" as const,
        isEntry: i === 0,
        isCrucible: false,
        gatedBy: "鎖".repeat(75),
        connectsTo: Array.from(
          { length: GENERATOR_SHARE_ADVENTURE_LIMITS.maxConnectsTo },
          () => "道".repeat(75),
        ),
      }),
    );

    const oversized: GeneratorShareAdventureTopology = {
      shapeLabel: "脈".repeat(55),
      hasTravelTimes: false,
      nodes,
      edges: [],
      discoveries: [],
    };

    const byteLength = new TextEncoder().encode(
      JSON.stringify(oversized),
    ).byteLength;
    expect(byteLength).toBeGreaterThan(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxTopologyBytes,
    );
    expect(
      GeneratorShareAdventureTopologySchema.safeParse(oversized).success,
    ).toBe(false);
  });
});
