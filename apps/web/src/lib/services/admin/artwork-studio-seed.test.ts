import { describe, expect, it } from "vitest";
import { validateOpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import { ARTWORK_ID_PATTERN } from "schema";
import {
  deriveSeedFromInputs,
  EMPTY_CUE_INPUTS,
  studioIdProblem,
} from "./artwork-studio-flow";
import {
  blankStudioSeed,
  buildStudioCatalogueAsset,
  checkStudioAsset,
  gapToStudioSeed,
  housePrompt,
  MAX_CATALOGUE_ID_LENGTH,
  nextFreeId,
  suggestedAlt,
  type StudioSeed,
} from "./artwork-studio-seed";

const EIGHT_CUE_MONSTER_CUES = [
  "cavern-dwelling",
  "crystal-tapping",
  "large",
  "mineral-plated",
  "mutant-beast",
  "six-limbed",
  "steed-sized",
  "throat-belled",
] as const;

function makeMonsterSeed(
  genre: StudioSeed["genre"] = "fantasy",
  primaryCues: readonly string[] = EIGHT_CUE_MONSTER_CUES,
): StudioSeed {
  return {
    ...blankStudioSeed("monster", genre),
    key: "gap:monster-test",
    primaryCues: [...primaryCues],
  };
}

describe("a creature portrait is named after the creature (#6390)", () => {
  const seedFor = (requestedCues: string[]) =>
    gapToStudioSeed({
      gapKey: "gap-wraiths",
      type: "monster",
      genre: "fantasy",
      requestedCues,
    } as never);
  // Gaps arrive in alphabetical order.
  const trio = seedFor([
    "blue-white-translucent-faces",
    "frost-blackened-fingertips",
    "medium",
    "mournful",
    "three-human-sized-wraiths",
    "undead",
  ]);

  it("uses the kind, family and size for the ID", () => {
    const id = nextFreeId(trio, new Set());
    expect(id).toBe(
      "monster-fantasy-three-human-sized-wraiths-undead-medium-01",
    );
    expect(ARTWORK_ID_PATTERN.test(id)).toBe(true);
    expect(nextFreeId(trio, new Set([id]))).toBe(id.replace(/01$/, "02"));
    expect(
      nextFreeId(seedFor(["amber-eyes", "beast", "large", "wolf"]), new Set()),
    ).toBe("monster-fantasy-wolf-beast-large-01");
  });

  it("starts the description and prompt with it, and keeps every cue", () => {
    expect(suggestedAlt(trio)).toMatch(
      /^Portrait of fantasy three human sized wraiths, undead, medium,/,
    );
    expect(housePrompt(trio)).toContain(
      "silhouette: three human sized wraiths,",
    );
    expect(trio.primaryCues).toHaveLength(6);
  });

  // Cues typed or pasted into the Studio's fields keep the order they came in.
  const pasted = (cues: string[], type: "monster" | "location" = "monster") =>
    deriveSeedFromInputs(trio, type, "fantasy", {
      ...EMPTY_CUE_INPUTS,
      primary: cues.join(", "),
    }).seed;
  const DETAILS = ["hovering-tattered-hems", "ice-crusted-fingers", "medium"];

  it.each(["three-human-sized-spirits", "wraith-trio", "trio-of-wraiths"])(
    "names pasted cues after %s (#6394)",
    (kind) => {
      const seed = pasted([...DETAILS, kind, "undead"]);
      expect(nextFreeId(seed, new Set())).toBe(
        `monster-fantasy-${kind}-undead-medium-01`,
      );
      expect(suggestedAlt(seed)).toContain(
        `fantasy ${kind.replaceAll("-", " ")}, undead, medium`,
      );
    },
  );

  it("puts the family first in pasted or cloned cues with no kind", () => {
    const id = "monster-fantasy-undead-medium-hovering-tattered-hems-";
    const cues = [...DETAILS, "undead"];
    expect(nextFreeId(pasted(cues), new Set())).toContain(id);
    expect(
      nextFreeId(
        { type: "monster", genre: "fantasy", primaryCues: cues },
        new Set(),
      ),
    ).toContain(id);
  });

  it("does not reorder cues for other artwork", () => {
    expect(pasted(["stone-bridge", "wolf"], "location").primaryCues).toEqual([
      "stone-bridge",
      "wolf",
    ]);
  });

  it("still uses the features when no cue names the kind", () => {
    expect(nextFreeId(seedFor(["beast", "bone-antlers"]), new Set())).toBe(
      "monster-fantasy-beast-bone-antlers-01",
    );
  });
});

describe("nextFreeId", () => {
  it("caps an 8-cue monster gap ID at <= 100 chars on a hyphen boundary and passes validateOpenCatalogueAsset", () => {
    const seed = makeMonsterSeed("fantasy");
    const id = nextFreeId(seed, new Set());

    expect(id.length).toBeLessThanOrEqual(MAX_CATALOGUE_ID_LENGTH);
    expect(id).toBe(
      "monster-fantasy-mutant-beast-large-cavern-dwelling-crystal-tapping-mineral-plated-six-limbed-01",
    );
    expect(id.endsWith("-01")).toBe(true);
    expect(id).not.toContain("--");
    expect(ARTWORK_ID_PATTERN.test(id)).toBe(true);

    const asset = buildStudioCatalogueAsset({
      seed,
      id,
      alt: "Six-limbed crystal-tapping mutant beast in a cavern.",
      prompt:
        "Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette.",
      date: "2026-12-15",
      preview: {
        key: `adventure-artwork/${id}-preview.webp`,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview.webp`,
        sha256: "a".repeat(64),
        bytes: 12000,
        width: 240,
        height: 320,
        existed: false,
      },
      display: {
        key: `adventure-artwork/${id}-display.webp`,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display.webp`,
        sha256: "b".repeat(64),
        bytes: 80000,
        width: 768,
        height: 1024,
        existed: false,
      },
    });

    const result = validateOpenCatalogueAsset(asset);
    expect(result.ok).toBe(true);
  });

  it("preserves prefix-genre-...-NN when incrementing past existing IDs and for long genres", () => {
    const fantasySeed = makeMonsterSeed("fantasy");
    const first = nextFreeId(fantasySeed, new Set());
    const second = nextFreeId(fantasySeed, new Set([first]));
    expect(second).toBe(first.replace(/-01$/, "-02"));
    expect(second.length).toBeLessThanOrEqual(MAX_CATALOGUE_ID_LENGTH);
    expect(ARTWORK_ID_PATTERN.test(second)).toBe(true);

    const postApocSeed = makeMonsterSeed("post-apocalyptic");
    const postApocId = nextFreeId(postApocSeed, new Set());
    expect(postApocId.length).toBeLessThanOrEqual(MAX_CATALOGUE_ID_LENGTH);
    expect(postApocId.startsWith("monster-post-apocalyptic-")).toBe(true);
    expect(postApocId.endsWith("-01")).toBe(true);
    expect(ARTWORK_ID_PATTERN.test(postApocId)).toBe(true);
  });

  it("keeps a segment whose trailing hyphen falls immediately after the cue budget", () => {
    // prefix "npc-fantasy" (11) + "-" (1) + "-01" (3) = 15 chars -> 85 char cue budget.
    const exactFitPrefix = `${"a".repeat(80)}-bbbb`; // 85 chars
    const id = nextFreeId(
      {
        type: "npc",
        genre: "fantasy",
        primaryCues: [exactFitPrefix, "extra"],
      },
      new Set(),
    );

    expect(id).toBe(`npc-fantasy-${exactFitPrefix}-01`);
    expect(id.length).toBe(MAX_CATALOGUE_ID_LENGTH);
    expect(ARTWORK_ID_PATTERN.test(id)).toBe(true);
  });

  it("hard-caps an unhyphenated cue exceeding the remaining budget", () => {
    const id = nextFreeId(
      {
        type: "monster",
        genre: "fantasy",
        primaryCues: ["x".repeat(120)],
      },
      new Set(),
    );

    expect(id.length).toBe(MAX_CATALOGUE_ID_LENGTH);
    expect(id.endsWith("-01")).toBe(true);
    expect(ARTWORK_ID_PATTERN.test(id)).toBe(true);
  });

  it("keeps short cue IDs intact and falls back to artwork when cues are empty", () => {
    expect(
      nextFreeId(
        { type: "location", genre: "fantasy", primaryCues: ["tavern"] },
        new Set(),
      ),
    ).toBe("loc-fantasy-tavern-01");

    expect(
      nextFreeId({ type: "npc", genre: "fantasy", primaryCues: [] }, new Set()),
    ).toBe("npc-fantasy-artwork-01");
  });

  it("derives a bounded, valid, unoccupied ID when all 99 suffixes are occupied", () => {
    const seed = makeMonsterSeed("fantasy");
    const first = nextFreeId(seed, new Set());
    const base = first.slice(0, -3);
    const existing = new Set<string>();
    for (let n = 1; n < 100; n++) {
      existing.add(`${base}-${String(n).padStart(2, "0")}`);
    }

    const fallback = nextFreeId(seed, existing);
    expect(existing.has(fallback)).toBe(false);
    expect(fallback.length).toBeLessThanOrEqual(MAX_CATALOGUE_ID_LENGTH);
    expect(ARTWORK_ID_PATTERN.test(fallback)).toBe(true);
    expect(studioIdProblem(fallback, existing)).toBe("");

    // Also verify when the primary ID already hits the exact 100-char limit.
    const maxCue = `${"a".repeat(80)}-bbbb`;
    const maxSeed: StudioSeed = {
      ...blankStudioSeed("npc", "fantasy"),
      primaryCues: [maxCue],
    };
    const maxFirst = nextFreeId(maxSeed, new Set());
    expect(maxFirst.length).toBe(MAX_CATALOGUE_ID_LENGTH);
    const maxBase = maxFirst.slice(0, -3);
    const maxExisting = new Set<string>();
    for (let n = 1; n < 100; n++) {
      maxExisting.add(`${maxBase}-${String(n).padStart(2, "0")}`);
    }

    const maxFallback = nextFreeId(maxSeed, maxExisting);
    expect(maxExisting.has(maxFallback)).toBe(false);
    expect(maxFallback.length).toBeLessThanOrEqual(MAX_CATALOGUE_ID_LENGTH);
    expect(ARTWORK_ID_PATTERN.test(maxFallback)).toBe(true);
    expect(studioIdProblem(maxFallback, maxExisting)).toBe("");
  });
});

describe("studioIdProblem", () => {
  it("accepts a 100-char valid ID and rejects >100-char, malformed, or duplicate IDs", () => {
    const ok100 = `npc-fantasy-${"a".repeat(85)}-01`;
    expect(ok100.length).toBe(100);
    expect(studioIdProblem(ok100, new Set())).toBe("");

    const over100 = `npc-fantasy-${"a".repeat(86)}-01`;
    expect(over100.length).toBe(101);
    expect(studioIdProblem(over100, new Set())).toBe(
      "ID must be 100 characters or fewer.",
    );

    expect(studioIdProblem("bad-id", new Set())).toBe(
      "ID must match <prefix>-<genre>-<name>-NN.",
    );
    expect(studioIdProblem(ok100, new Set([ok100]))).toBe(
      `"${ok100}" already exists in catalogue.`,
    );
  });
});

describe("NPC feature cue placement", () => {
  it("routes NPC feature cues from gapToStudioSeed into featureCues and blocks misplaced features in checkStudioAsset", () => {
    const seed = gapToStudioSeed({
      gapKey: "gap-npc-scarred",
      environment: "production",
      genre: "fantasy",
      type: "npc",
      requestedCues: ["half-orc", "scarred", "warrior"],
      demographicCues: ["adult", "female"],
      hits: 1,
      status: "open",
      firstSeenAt: "2026-12-15T00:00:00Z",
      lastSeenAt: "2026-12-15T00:00:00Z",
    });

    expect(seed.primaryCues).toEqual(["half-orc", "warrior"]);
    expect(seed.featureCues).toEqual(["scarred"]);

    const invalidAsset = buildStudioCatalogueAsset({
      seed: {
        ...seed,
        primaryCues: ["half-orc", "scarred", "warrior"],
        featureCues: [],
      },
      id: "npc-fantasy-half-orc-scarred-warrior-01",
      alt: "Scarred half-orc warrior.",
      prompt: "Painterly fantasy portrait of a scarred half-orc warrior.",
      date: "2026-12-15",
      preview: {
        url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-half-orc-scarred-warrior-01-preview-aaaaaaaaaaaaaaaa.webp",
        width: 240,
        height: 320,
        bytes: 12000,
        sha256: "a".repeat(64),
      },
      display: {
        url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-half-orc-scarred-warrior-01-display-bbbbbbbbbbbbbbbb.webp",
        width: 768,
        height: 1024,
        bytes: 90000,
        sha256: "b".repeat(64),
      },
    });
    expect(checkStudioAsset(invalidAsset, new Set())).toContain("featureCues");
  });

  it("seeds categorized NPC, location, scene, atmosphere, and monster gaps cleanly without duplicate cues or empty primaryCues", () => {
    const baseGap = {
      environment: "production" as const,
      genre: "cyberpunk" as const,
      demographicCues: [] as const,
      matchedAssetId: null,
      outcome: "missing" as const,
      hits: 2,
      status: "open" as const,
      firstSeenAt: "2026-12-15T00:00:00Z",
      lastSeenAt: "2026-12-15T00:00:00Z",
    };

    const makePreviewDisplay = (
      id: string,
      orientation: "portrait" | "landscape",
    ) => ({
      preview: {
        key: `adventure-artwork/${id}-preview.webp`,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview.webp`,
        sha256: "a".repeat(64),
        bytes: 12000,
        width: orientation === "portrait" ? 240 : 320,
        height: orientation === "portrait" ? 320 : 180,
        existed: false,
      },
      display: {
        key: `adventure-artwork/${id}-display.webp`,
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display.webp`,
        sha256: "b".repeat(64),
        bytes: 80000,
        width: orientation === "portrait" ? 768 : 1280,
        height: orientation === "portrait" ? 1024 : 720,
        existed: false,
      },
    });

    const categorizedNpc = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-npc-categorized",
      type: "npc",
      requestedCues: ["corporate-agent", "corporate-clone"],
      demographicCues: ["female", "adult"],
      featureCues: [
        "wire-glasses",
        "scarred",
        "hooded",
        "cyber-arm",
        "chrome-jaw",
        "red-gloves",
        "ink-stained",
        "silver-ring",
        "extra",
      ],
      settingCues: ["alley-wall"],
      moodCues: ["neon-lit"],
      timeCues: ["night"],
    });
    expect(categorizedNpc.primaryCues).toEqual([
      "corporate-agent",
      "corporate-clone",
    ]);
    expect(categorizedNpc.featureCues).toEqual([
      "wire-glasses",
      "scarred",
      "hooded",
      "cyber-arm",
      "chrome-jaw",
      "red-gloves",
      "ink-stained",
      "silver-ring",
    ]);
    expect(categorizedNpc.settingCues).toEqual(["alley-wall"]);
    expect(categorizedNpc.moodCues).toEqual(["neon-lit"]);
    expect(categorizedNpc.timeCues).toEqual(["night"]);
    const npcId = nextFreeId(categorizedNpc, new Set());
    expect(
      validateOpenCatalogueAsset(
        buildStudioCatalogueAsset({
          seed: categorizedNpc,
          id: npcId,
          alt: "Corporate agent clone.",
          prompt: "Portrait of a corporate agent clone.",
          date: "2026-12-15",
          ...makePreviewDisplay(npcId, "portrait"),
        }),
      ).ok,
    ).toBe(true);

    const tavernLoc = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-loc-tavern",
      type: "location",
      genre: "fantasy",
      requestedCues: ["tavern", "interior", "ominous", "night"],
      featureCues: ["scarred"], // ignored on non-npc
    });
    expect(tavernLoc.primaryCues).toEqual(["tavern"]);
    expect(tavernLoc.settingCues).toEqual(["interior"]);
    expect(tavernLoc.moodCues).toEqual(["ominous"]);
    expect(tavernLoc.timeCues).toEqual(["night"]);
    expect(tavernLoc.featureCues).toEqual([]);
    const locId = nextFreeId(tavernLoc, new Set());
    expect(
      validateOpenCatalogueAsset(
        buildStudioCatalogueAsset({
          seed: tavernLoc,
          id: locId,
          alt: "Ominous tavern interior at night.",
          prompt: "Scene of an ominous tavern interior at night.",
          date: "2026-12-15",
          ...makePreviewDisplay(locId, "landscape"),
        }),
      ).ok,
    ).toBe(true);

    const framingOnlyLoc = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-loc-urban-night",
      type: "location",
      requestedCues: ["urban", "night"],
    });
    expect(framingOnlyLoc.primaryCues).toEqual(["urban", "night"]);
    expect(framingOnlyLoc.settingCues).toEqual([]);
    expect(framingOnlyLoc.timeCues).toEqual([]);
    const urbanId = nextFreeId(framingOnlyLoc, new Set());
    expect(
      validateOpenCatalogueAsset(
        buildStudioCatalogueAsset({
          seed: framingOnlyLoc,
          id: urbanId,
          alt: "Urban night street.",
          prompt: "Scene of an urban street at night.",
          date: "2026-12-15",
          ...makePreviewDisplay(urbanId, "landscape"),
        }),
      ).ok,
    ).toBe(true);

    const atmo = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-atmo",
      type: "atmosphere",
      genre: "horror",
      requestedCues: ["ominous", "night"],
    });
    expect(atmo.primaryCues).toEqual(["ominous", "night"]);
    expect(atmo.moodCues).toEqual([]);
    expect(atmo.timeCues).toEqual([]);
    const atmoId = nextFreeId(atmo, new Set());
    expect(
      validateOpenCatalogueAsset(
        buildStudioCatalogueAsset({
          seed: atmo,
          id: atmoId,
          alt: "Ominous night atmosphere.",
          prompt: "Ominous night atmosphere.",
          date: "2026-12-15",
          ...makePreviewDisplay(atmoId, "landscape"),
        }),
      ).ok,
    ).toBe(true);

    const scene = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-scene",
      type: "scene",
      genre: "fantasy",
      requestedCues: ["ambush", "forest", "ominous", "dusk"],
    });
    expect(scene.primaryCues).toEqual(["ambush"]);
    expect(scene.settingCues).toEqual(["forest"]);
    expect(scene.moodCues).toEqual(["ominous"]);
    expect(scene.timeCues).toEqual(["dusk"]);

    const monster = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-monster",
      type: "monster",
      genre: "fantasy",
      requestedCues: ["chimera", "large"],
      settingCues: ["desert"],
      moodCues: ["ominous"],
      timeCues: ["dusk"],
    });
    expect(monster.primaryCues).toEqual(["chimera", "large"]);
    expect(monster.settingCues).toEqual(["desert"]);
    expect(monster.moodCues).toEqual(["ominous"]);
    expect(monster.timeCues).toEqual(["dusk"]);
    expect(monster.featureCues).toEqual([]);

    const featureOnlyNpc = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-npc-feature-only",
      type: "npc",
      requestedCues: ["scarred"],
    });
    expect(featureOnlyNpc.primaryCues).toEqual([]);
    expect(featureOnlyNpc.featureCues).toEqual(["scarred"]);
    expect(suggestedAlt(featureOnlyNpc)).toBe("Portrait of cyberpunk scarred.");
    expect(housePrompt(featureOnlyNpc)).toContain("scarred");
    expect(housePrompt(featureOnlyNpc)).not.toContain(": ,");
    const featureOnlyNpcId = nextFreeId(featureOnlyNpc, new Set());
    expect(
      checkStudioAsset(
        buildStudioCatalogueAsset({
          seed: featureOnlyNpc,
          id: featureOnlyNpcId,
          alt: suggestedAlt(featureOnlyNpc),
          prompt: housePrompt(featureOnlyNpc),
          date: "2026-12-15",
          ...makePreviewDisplay(featureOnlyNpcId, "portrait"),
        }),
        new Set(),
      ),
    ).toContain("primaryCue");

    const completedNpcSeed: StudioSeed = {
      ...featureOnlyNpc,
      primaryCues: ["guard"],
    };
    const completedNpcId = nextFreeId(completedNpcSeed, new Set());
    expect(
      validateOpenCatalogueAsset(
        buildStudioCatalogueAsset({
          seed: completedNpcSeed,
          id: completedNpcId,
          alt: suggestedAlt(completedNpcSeed),
          prompt: housePrompt(completedNpcSeed),
          date: "2026-12-15",
          ...makePreviewDisplay(completedNpcId, "portrait"),
        }),
      ).ok,
    ).toBe(true);

    // Dense >40-cue gap preserves all persisted categories instead of dropping mood/time cues
    const denseNpc = gapToStudioSeed({
      ...baseGap,
      gapKey: "gap-npc-dense",
      type: "npc",
      requestedCues: Array.from({ length: 16 }, (_, i) => `role-variant-${i}`),
      demographicCues: ["female", "adult"],
      featureCues: ["wire-glasses", "scarred", "hooded", "cyber-arm"],
      settingCues: [
        "alley-wall",
        "culvert",
        "market",
        "neon-street",
        "steel-stairs",
        "wet-kerb",
        "noodle-bar",
        "pipe-nest",
      ],
      moodCues: [
        "neon-lit",
        "tense",
        "ominous",
        "quiet",
        "hushed",
        "brooding",
        "frantic",
        "sullen",
      ],
      timeCues: ["night", "rain", "foggy", "midnight"],
    });
    expect(denseNpc.moodCues).toEqual([
      "neon-lit",
      "tense",
      "ominous",
      "quiet",
      "hushed",
      "brooding",
      "frantic",
      "sullen",
    ]);
    expect(denseNpc.timeCues).toEqual(["night", "rain", "foggy", "midnight"]);
    const denseNpcId = nextFreeId(denseNpc, new Set());
    expect(
      checkStudioAsset(
        buildStudioCatalogueAsset({
          seed: denseNpc,
          id: denseNpcId,
          alt: suggestedAlt(denseNpc),
          prompt: housePrompt(denseNpc),
          date: "2026-12-15",
          ...makePreviewDisplay(denseNpcId, "portrait"),
        }),
        new Set(),
      ),
    ).toContain("Too many cues");
  });

  it("allows all canonical NPC age cues including child and teen through Studio asset validation", () => {
    for (const ageCue of ["child", "teen", "young", "adult", "aged"] as const) {
      const seed = gapToStudioSeed({
        environment: "production",
        genre: "fantasy",
        gapKey: `gap-npc-age-${ageCue}`,
        type: "npc",
        requestedCues: ["urchin"],
        demographicCues: ["female", ageCue],
        matchedAssetId: null,
        outcome: "missing",
        identityHints: null,
        hits: 1,
        status: "open",
        firstSeenAt: "2026-12-15T00:00:00Z",
        lastSeenAt: "2026-12-15T00:00:00Z",
      });
      expect(seed.demographicCues).toEqual(["female", ageCue]);
      const id = nextFreeId(seed, new Set());
      const asset = buildStudioCatalogueAsset({
        seed,
        id,
        alt: suggestedAlt(seed),
        prompt: housePrompt(seed),
        date: "2026-12-15",
        preview: {
          key: `adventure-artwork/${id}-preview.webp`,
          url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview.webp`,
          sha256: "a".repeat(64),
          bytes: 12000,
          width: 240,
          height: 320,
          existed: false,
        },
        display: {
          key: `adventure-artwork/${id}-display.webp`,
          url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display.webp`,
          sha256: "b".repeat(64),
          bytes: 80000,
          width: 768,
          height: 1024,
          existed: false,
        },
      });
      expect(checkStudioAsset(asset, new Set())).toBeNull();
      expect(validateOpenCatalogueAsset(asset).ok).toBe(true);
    }

    const invalidAgeAsset = buildStudioCatalogueAsset({
      seed: {
        key: "new:npc:fantasy",
        type: "npc",
        genre: "fantasy",
        primaryCues: ["urchin"],
        demographicCues: ["female", "toddler"],
        settingCues: [],
        moodCues: [],
        timeCues: [],
        featureCues: [],
        excludes: [],
      },
      id: "npc-fantasy-urchin-99",
      alt: "Portrait of fantasy urchin.",
      prompt: housePrompt({
        key: "new:npc:fantasy",
        type: "npc",
        genre: "fantasy",
        primaryCues: ["urchin"],
        demographicCues: ["female"],
        settingCues: [],
        moodCues: [],
        timeCues: [],
        featureCues: [],
        excludes: [],
      }),
      date: "2026-12-15",
      preview: {
        key: "adventure-artwork/npc-fantasy-urchin-99-preview.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-urchin-99-preview.webp",
        sha256: "a".repeat(64),
        bytes: 12000,
        width: 240,
        height: 320,
        existed: false,
      },
      display: {
        key: "adventure-artwork/npc-fantasy-urchin-99-display.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-urchin-99-display.webp",
        sha256: "b".repeat(64),
        bytes: 80000,
        width: 768,
        height: 1024,
        existed: false,
      },
    });
    expect(checkStudioAsset(invalidAgeAsset, new Set())).toContain(
      "Invalid NPC demographic cues",
    );
  });
});
