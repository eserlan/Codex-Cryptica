import { buildNonNpcPromptCandidate } from "#lib/services/admin/artwork-studio";
import {
  blankStudioSeed,
  housePrompt,
} from "#lib/services/admin/artwork-studio-seed";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { expect, it } from "vitest";
import { projectPersonVisualCues } from "@codex/adventure-artwork-engine";
import {
  buildVillainPrompt,
  parseVillainResponse,
} from "generator-engine/public-villain";
import { GENERATOR_SLUGS } from "./generator-slugs";
import {
  captureGenerator,
  capturePublicNpcIdentity,
  curatedArtworkCues,
} from "./generator-artwork-subjects";
import {
  isStreamableSlug,
  showsStagedProgress,
} from "./generator-page-generation";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";

const forms = {
  npc: { theme: "Cyberpunk / Corporate", role: "Bartender" },
  dndNpc: { role: "Guard" },
  settlement: { genre: "Fantasy", size: "Village" },
  creature: { genre: "Classic Fantasy", category: "Natural Beast" },
  alienRace: {
    genre: "Hard Sci-Fi",
    bodyPlan: "Hexapodal",
    homeEnvironment: "Ocean world",
  },
  socialHub: { genre: "Fantasy", venueType: "Inn" },
  ship: { genre: "Sci-Fi" },
  dungeon: { genre: "Fantasy", purpose: "Temple & Shrine" },
  villain: { archetype: "Guard" },
  oneShot: { genre: "Fantasy" },
  business: { genre: "Fantasy" },
  adventure: { genre: "Fantasy" },
};

const result = {
  title: "Secret",
  content: "secret",
  labels: [],
  visualCues: ["harbour"],
  business: { identity: { type: "Inn" }, leadership: { role: "owner" } },
  oneShot: { npcs: [{ role: "Guard" }, { role: "Guard" }] },
} as unknown as GeneratorOutput;

const npcOut = (extra: Partial<GeneratorOutput> = {}) =>
  ({
    title: "Mara Venn",
    summary: "A guard.",
    lore: "",
    content: "Mara Venn guards the gate.",
    labels: [],
    ...extra,
  }) as unknown as GeneratorOutput;

it("audits every route against its live completion path and exercises every adapter", () => {
  const matrix = readFileSync(
    new NodeURL(
      "../../../../../../docs/adventure-artwork-generators.md",
      import.meta.url,
    ),
    "utf8",
  );
  const rows = matrix
    .split("\n")
    .filter((l) => /^\| [a-z]/.test(l))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  expect(rows.map((r) => r[1])).toEqual([...GENERATOR_SLUGS]);
  for (const [index, slug] of GENERATOR_SLUGS.entries()) {
    const row = rows[index]!;
    if (slug === "random") {
      expect(row[4]).toBe("Skip");
      continue;
    }
    expect(row[3]).toBe(
      showsStagedProgress(slug)
        ? "Staged"
        : isStreamableSlug(slug)
          ? "Streaming"
          : "Final",
    );
    const project = captureGenerator(slug, forms, "Fantasy");
    expect(row[4], slug).toBe(project ? "Assess" : "Skip");
    if (!project) continue;
    expect(project({ ...result, content: "" })).toBeUndefined();
    const batch = project(result)!;
    const telemetryFields = batch.subjects.map(
      ({ display: _d, ...rest }) => rest,
    );
    expect(telemetryFields.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(telemetryFields)).not.toContain("Secret");
  }
});

it("captures curated open kebab-case cues for LibraryPicture.subject.cues across NPC and world generators", () => {
  expect(
    curatedArtworkCues("npc", {
      npc: { theme: "Classic Fantasy", role: "Farmer", ancestry: "Tiefling" },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never),
  ).toEqual(["farmer", "tiefling"]);

  expect(
    curatedArtworkCues("social-hub", {
      socialHub: { genre: "Cyberpunk", venueType: "Hacker Café" },
    } as never),
  ).toEqual(["hacker-cafe"]);

  expect(
    curatedArtworkCues("settlement", {
      settlement: {
        genre: "Fantasy",
        size: "Village",
        environment: "My Custom Secret Swamp",
      },
    } as never),
  ).toEqual(["village"]);

  expect(
    curatedArtworkCues("creature", {
      creature: {
        genre: "Classic Fantasy",
        category: "Undead / Reanimated",
        size: "Large / Steed-sized",
      },
    } as never),
  ).toEqual(["undead", "large"]);

  expect(
    curatedArtworkCues("dungeon-generator", {
      dungeon: { genre: "Fantasy", purpose: "Temple & Shrine" },
    } as never),
  ).toEqual(["temple"]);
});

it("captures semantic options before the form changes and excludes absent structured cast", () => {
  const input = { ...forms, npc: { ...forms.npc } };
  const project = captureGenerator("npc", input, "Sci-Fi")!;
  input.npc.theme = "Modern";
  expect(project(result)?.genre).toBe("Cyberpunk / Corporate");
  expect(
    captureGenerator("one-shot-adventure-generator", forms, "Fantasy")!({
      ...result,
      visualCues: undefined,
      oneShot: undefined,
    })?.subjects,
  ).toEqual([]);
});

it("projects curated fields, model visualCues, and demographicCues while scrubbing names and non-safe userText", () => {
  const capture = captureGenerator(
    "dnd-npc",
    {
      ...forms,
      dndNpc: {
        role: "Noble",
        race: "Human",
        campaignContext: "scarred burn-scar secret",
      },
      curatedSelections: { dndNpc: { role: true, race: true } },
    } as never,
    "Fantasy",
  )!;

  const batch = capture({
    ...result,
    title: "Lady Vess",
    labels: ["noble"],
    visualCues: [
      "female",
      "elderly",
      "silver-haired",
      "scarred",
      "burn-scar",
      "secret",
      "Vess",
    ],
  } as unknown as GeneratorOutput)!;

  expect(batch.subjects[0]?.demographicCues).toEqual(["female", "aged"]);
  expect(batch.subjects[0]?.cues).toEqual([
    "noble",
    "human",
    "silver-haired",
    "scarred",
    "burn-scar",
    "secret",
  ]);
  expect(batch.subjects[0]?.display?.subject.cues).toEqual(
    expect.arrayContaining([
      "noble",
      "human",
      "silver-haired",
      "scarred",
      "burn-scar",
      "secret",
    ]),
  );
  const telemetry = batch.subjects.map(({ display: _d, ...rest }) => rest);
  expect(JSON.stringify(telemetry)).not.toMatch(/vess/i);
});

it("rejects custom Own option NPC fields and omits non-human ancestries on human-only themes", () => {
  const customNpc = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Modern Conspiracy",
        role: "Shadow Auditor",
        ancestry: "Elf",
        background: "whistleblower",
      },
      curatedSelections: { npc: { role: false, ancestry: true } },
    } as never,
    "Modern Conspiracy",
  )!;
  const batch = customNpc(
    npcOut({
      labels: ["guard", "elderly"],
      visualCues: ["hooded", "whistleblower", "mara"],
    }),
  )!;
  expect(batch.subjects[0]?.cues).toEqual(["hooded", "whistleblower"]);
  expect(batch.subjects[0]?.demographicCues).toEqual(["aged"]);
  const telemetry = batch.subjects.map(({ display: _d, ...rest }) => rest);
  expect(JSON.stringify(telemetry)).not.toMatch(/elf|mara/i);
});

it("strips leaked character names in one-shot and business outputs", () => {
  const oneShot = captureGenerator(
    "one-shot-adventure-generator",
    { ...forms, oneShot: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const oneShotBatch = oneShot({
    ...result,
    title: "Shadow over Valen",
    content: "They met Kestrel by the docks.\n### Mira — auditor",
    oneShot: {
      scenes: [{ location: "Old Quays" }],
      npcs: [
        {
          name: "Mira Vance",
          role: "Mira",
          npcIdentity: {
            visualAppearance: { complexion: "olive", hairColour: ["black"] },
          },
        },
        { name: "Dorian", role: "Kestrel" },
        {
          name: "Thorne",
          role: "auditor",
          npcIdentity: {
            culturalHeritage: ["Irish"],
          },
        },
      ],
    },
    visualCueGroups: {
      primary: ["lighthouse", "mira-quay"],
      setting: ["sea-cave"],
      mood: ["eerie"],
      time: ["dusk"],
    },
    visualCues: ["lighthouse", "sea-cave", "eerie", "dusk"],
  } as unknown as GeneratorOutput)!;
  expect(oneShotBatch.subjects[0]).toEqual({
    type: "location",
    cues: ["lighthouse"],
    demographicCues: [],
    settingCues: ["sea-cave"],
    moodCues: ["eerie"],
    timeCues: ["dusk"],
  });
  expect(oneShotBatch.subjects.slice(1).map((s) => s.cues)).toEqual([
    [],
    [],
    ["auditor"],
  ]);
  expect(
    oneShotBatch.subjects.slice(1).every((s) => s.demographicCues.length === 0),
  ).toBe(true);
  expect(oneShotBatch.subjects[0]?.identityHints).toBeUndefined();
  expect(oneShotBatch.subjects[1]?.identityHints).toEqual({
    complexion: "olive",
    hairColour: ["black"],
  });
  expect(oneShotBatch.subjects[2]?.identityHints).toBeUndefined();
  expect(oneShotBatch.subjects[3]?.identityHints).toEqual({
    culturalHeritage: ["irish"],
  });

  const biz = captureGenerator(
    "business",
    { ...forms, business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const bizBatch = biz({
    ...result,
    content: "They asked Orin for credit.",
    business: {
      identity: { name: "Sable Ledger", type: "Guildhall" },
      leadership: { name: "Mira", role: "executive" },
    },
    visualCues: ["obsidian"],
  } as unknown as GeneratorOutput)!;
  expect(bizBatch.subjects[0]).toMatchObject({
    type: "location",
    cues: ["guildhall", "obsidian"],
  });
  expect(bizBatch.subjects[1]).toMatchObject({
    type: "npc",
    cues: ["executive", "obsidian"],
  });
});

it("projects local-only approved NPC identity handoffs and bounded identityHints without leaking PII", () => {
  for (const excludedSlug of [
    "settlement",
    "creature",
    "faction-roster",
    "personality",
    "origin-generator",
    "names",
    "fantasy-names",
    "adventure-generator",
  ] as const) {
    expect(
      capturePublicNpcIdentity(excludedSlug, forms as never, "Fantasy"),
    ).toBeUndefined();
  }

  const batch = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Modern Conspiracy",
        role: "Guard",
        nationality: "Filipino",
        location: "Manila",
        campaignContext: "Secret Korean contact",
      },
      curatedSelections: { npc: { role: true, nationality: true } },
    } as never,
    "Modern Conspiracy",
  )!({
    ...result,
    title: "Apolonia Dizon",
    content: "Guards the archive.",
    npcIdentity: {
      culturalHeritage: ["Irish", "Korean"],
      visualAppearance: {
        complexion: "olive",
        hairColour: ["white", "black"],
        hairTexture: "coily",
      },
    },
  } as unknown as GeneratorOutput)!;

  expect(batch.subjects[0]?.identityHints).toEqual({
    nationality: ["filipino"],
    culturalHeritage: ["irish"],
    complexion: "olive",
    hairColour: ["black", "white"],
    hairTexture: "coily",
  });
  const telemetry = batch.subjects.map(({ display: _d, ...rest }) => rest);
  expect(JSON.stringify(telemetry)).not.toMatch(
    /apolonia|dizon|manila|korean/i,
  );

  const campaignContextBatch = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Modern Conspiracy",
        role: "Guard",
        location: "Ankara",
        campaignContext:
          "A Turkish-Canadian former combat engineer turned activist",
      },
      curatedSelections: { npc: { role: true } },
    } as never,
    "Modern Conspiracy",
  )!({
    ...result,
    title: "Leyla Demir",
    content: "Organizes the dockworkers.",
  } as unknown as GeneratorOutput)!;

  expect(campaignContextBatch.subjects[0]?.identityHints).toEqual({
    nationality: ["canadian", "turkish"],
    culturalHeritage: ["turkish"],
  });
  const campaignTelemetry = campaignContextBatch.subjects.map(
    ({ display: _d, ...rest }) => rest,
  );
  expect(JSON.stringify(campaignTelemetry)).not.toMatch(
    /leyla|demir|ankara|engineer|activist/i,
  );
});

it("handles Svelte-style Proxy objects in curatedSelections without throwing DataCloneError", () => {
  const proxiedSelections = new Proxy(
    {
      npc: new Proxy({ role: true, ancestry: true }, {}),
      dndNpc: new Proxy({ role: false, race: false }, {}),
    },
    {},
  );
  const project = captureGenerator(
    "npc",
    {
      ...forms,
      npc: new Proxy(
        { theme: "Fantasy", role: "Guard", ancestry: "Half-Elf" },
        {},
      ),
      curatedSelections: proxiedSelections,
    } as never,
    "Fantasy",
  );
  expect(project).toBeTypeOf("function");
  const batch = project!({
    ...result,
    title: "Neri",
    content: "A soft-spoken half-elf guard.",
    labels: ["guard"],
    visualCues: ["woman", "adult", "half-elf", "guard"],
  });
  expect(batch?.subjects[0]?.cues).toEqual(["guard", "half-elf"]);
  expect(batch?.subjects[0]?.demographicCues).toEqual(["female", "adult"]);
});

it("projects curated creature habitats and preserves Mirage Cantor relational anatomy while scrubbing Random and custom habitats (#6002)", () => {
  expect(
    curatedArtworkCues("creature", {
      creature: {
        genre: "Classic Fantasy",
        category: "Magical Beast / Chimera",
        size: "Large / Steed-sized",
        habitat: "Deserts & Arid Badlands",
      },
    } as never),
  ).toEqual(["chimera", "large", "desert"]);

  expect(
    curatedArtworkCues("creature", {
      creature: {
        genre: "Classic Fantasy",
        category: "Magical Beast / Chimera",
        size: "Large / Steed-sized",
        habitat: "Random",
      },
    } as never),
  ).toEqual(["chimera", "large"]);

  const capture = captureGenerator(
    "creature",
    {
      ...forms,
      creature: {
        genre: "Classic Fantasy",
        category: "Magical Beast / Chimera",
        size: "Large / Steed-sized",
        habitat: "Deserts & Arid Badlands",
        temperament: "Fully Sapient / Cultured",
      },
    } as never,
    "Classic Fantasy",
  )!;

  const mirageBatch = capture({
    title: "Mirage Cantor",
    summary: "A sapient three-headed desert chimera.",
    content:
      "### At a Glance\n- **Classification**: Magical Beast / Chimera\n- **Size & Form**: Large / Steed-sized\n- **Habitat**: Deserts & Arid Badlands\n### Appearance & Anatomy\nFeline forebody, split hind hooves, pale feathered spine.",
    lore: "### True Origin\nAncient desert guardian.",
    labels: ["creature", "monster-generator"],
    visualCues: [
      "three-heads-total",
      "lioness main head",
      "ibex shoulder head",
      "serpent headed tail",
      "feline-forebody",
      "Split Hind Hooves",
      "pale-feathered-spine",
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
    ],
  } as unknown as GeneratorOutput)!;

  expect(mirageBatch.subjects[0]?.cues).toEqual([
    "chimera",
    "large",
    "three-heads-total",
    "lioness-main-head",
    "ibex-shoulder-head",
    "serpent-headed-tail",
    "feline-forebody",
    "split-hind-hooves",
    "pale-feathered-spine",
    "desert",
    "tawny-fur",
    "pebbled-flanks",
    "heat-shimmer",
    "sapient",
  ]);
});

it("keeps multiword alien body-plan and environment selections as curated monster cues (#6062)", () => {
  const cues = curatedArtworkCues("alien-race", {
    alienRace: {
      genre: "Hard Sci-Fi",
      bodyPlan: "Quadrupedal with manipulator trunk",
      homeEnvironment: "Ocean world",
    },
  } as never);
  expect(cues).toEqual(["quadrupedal-with-manipulator-trunk", "ocean-world"]);
});

it("projects an alien race as a monster subject, never an npc (#6062)", () => {
  const capture = captureGenerator("alien-race", forms as never, "Sci-Fi")!;
  expect(capture).toBeTypeOf("function");
  const batch = capture({
    title: "Ith'vareen",
    summary: "A six-limbed ocean species.",
    content: "## Biology & Lifecycle\nSix limbs, four load-bearing.",
    lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
    labels: ["alien-race", "hexapodal"],
    visualCues: ["hexapod", "ocean"],
  } as unknown as GeneratorOutput)!;
  expect(batch.genre).toBe("Hard Sci-Fi");
  expect(batch.subjects).toHaveLength(1);
  expect(batch.subjects[0]?.type).toBe("monster");
  expect(batch.subjects[0]?.demographicCues).toEqual([]);
  expect(batch.subjects[0]?.cues).toContain("hexapod");
});

it("routes categorized NPC visualCueGroups cleanly so Nomad survives userText/prose and oil-stained/culvert do not pollute primaryCues", () => {
  const capture = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Nomad",
        background: "Nomad Convoy Kid",
        campaignContext: "Smuggles grease through storm drains",
      },
      curatedSelections: { npc: { role: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!;

  const batch = capture({
    title: "Toma Zoric",
    summary: "A culvert-running Cyberpunk Nomad.",
    content:
      "Toma Zoric is a Nomad who knows every culvert under Sector 4. His jacket is oil-stained.",
    lore: "### At a Glance\n- **Role**: Nomad",
    labels: ["nomad", "npc-generator"],
    visualCues: [
      "nomad",
      "male",
      "adult",
      "oil-stained",
      "scarred",
      "culvert",
      "alley",
      "tense",
      "night",
    ],
    visualCueGroups: {
      primary: ["nomad"],
      demographics: ["male", "adult"],
      features: ["oil-stained", "scarred", "grease"],
      setting: ["culvert", "alley"],
      mood: ["tense"],
      time: ["night"],
    },
  } as unknown as GeneratorOutput)!;

  const subject = batch.subjects[0]!;
  expect(subject.cues).toEqual(["nomad"]);
  expect(subject.demographicCues).toEqual(["male", "adult"]);
  // Clean lowercase "grease" from campaignContext survives in featureCues
  expect(subject.featureCues).toEqual(["oil-stained", "scarred", "grease"]);
  expect(subject.settingCues).toEqual(["culvert", "alley"]);
  expect(subject.moodCues).toEqual(["tense"]);
  expect(subject.timeCues).toEqual(["night"]);

  const displaySubject = subject.display!.subject;
  expect(displaySubject.cues).toEqual(["nomad"]);
  expect(displaySubject.featureCues).toEqual([
    "oil-stained",
    "scarred",
    "grease",
  ]);
  expect(displaySubject.settingCues).toEqual(["culvert", "alley"]);

  const projected = projectPersonVisualCues({
    structuredCues: displaySubject.cues,
    labels: displaySubject.labels,
    names: [displaySubject.title],
    featureCues: displaySubject.featureCues,
    settingCues: displaySubject.settingCues,
    moodCues: displaySubject.moodCues,
    timeCues: displaySubject.timeCues,
  });
  expect(projected.primaryCues).toEqual(["nomad"]);
  expect(projected.demographicCues).toEqual(["male", "adult"]);
  expect(projected.featureCues).toEqual(["oil-stained", "scarred", "grease"]);
  expect(projected.settingCues).toEqual(["culvert", "alley"]);
  expect(projected.moodCues).toEqual(["tense"]);
  expect(projected.timeCues).toEqual(["night"]);
});

it("deduplicates partial compound tokens on NPC primary cues and normalises 2-word categorized cues while scrubbing proper names", () => {
  const capture = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Cyberpunk / Corporate",
        role: "Corporate Agent",
        ancestry: "Corporate Clone",
      },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Cyberpunk / Corporate",
  )!;

  const batch = capture({
    title: "Toma Zoric",
    summary: "A corporate agent clone.",
    content: "Toma Zoric meets the syndicate.",
    labels: ["corporate-agent"],
    visualCueGroups: {
      primary: ["corporate-agent", "agent", "corporate-clone", "clone"],
      demographics: ["female", "adult"],
      features: ["wire glasses", "Toma Zoric"],
      setting: ["alley wall"],
      mood: ["neon lit"],
      time: ["night"],
    },
  } as unknown as GeneratorOutput)!;

  const subject = batch.subjects[0]!;
  expect(subject.cues).toEqual(["corporate-agent", "corporate-clone"]);
  expect(subject.display?.subject.cues).toEqual([
    "corporate-agent",
    "corporate-clone",
  ]);
  expect(subject.featureCues).toEqual(["wire-glasses"]);
  expect(subject.settingCues).toEqual(["alley-wall"]);
  expect(subject.moodCues).toEqual(["neon-lit"]);
  expect(subject.timeCues).toEqual(["night"]);
  const { display: _d, ...telemetry } = subject;
  expect(JSON.stringify(telemetry)).not.toMatch(/toma|zoric/i);

  const halfElfCapture = captureGenerator(
    "npc",
    {
      ...forms,
      npc: { theme: "Classic Fantasy", role: "Rogue", ancestry: "Half-Elf" },
      curatedSelections: { npc: { role: true, ancestry: true } },
    } as never,
    "Classic Fantasy",
  )!;
  const halfElfBatch = halfElfCapture({
    title: "Lyra",
    summary: "A half-elf rogue.",
    content: "Lyra patrols the woods.",
    labels: ["rogue"],
    visualCues: ["half-elf", "elf", "rogue"],
  } as unknown as GeneratorOutput)!;
  expect(halfElfBatch.subjects[0]?.cues).toEqual(["rogue", "half-elf"]);
});

it("round-trips categorized bbeg-generator visualCues through parseVillainResponse and captureGenerator", () => {
  const { resolved } = buildVillainPrompt(
    {
      genre: "Classic Fantasy",
      archetype: "Crime Lord",
      campaignContext: "Smuggles silk through secret tunnels",
    },
    "",
  );
  const parsed = parseVillainResponse(
    JSON.stringify({
      title: "Corvin Locke",
      conflictDomain: "Criminal Empire",
      content:
        "### Public Face\nCorvin Locke is a philanthropist merchant.\n### Signature / Calling Card\nStamped brass coins.",
      lore: "### Core Concept\nHeads the dockside syndicate.",
      labels: ["villain", "bbeg-generator", "imported-draft"],
      visualCues: {
        primary: ["crime-lord"],
        demographics: ["male", "aged"],
        features: ["scarred", "velvet-coat", "silk", "Corvin Locke"],
        setting: ["harbour"],
        mood: ["sinister"],
        time: ["fog"],
      },
    }),
    resolved,
  );

  const capture = captureGenerator(
    "bbeg-generator",
    {
      ...forms,
      villain: {
        archetype: "Crime Lord",
        campaignContext: "Smuggles silk through secret tunnels",
      },
      curatedSelections: { villain: { archetype: true } },
    } as never,
    "Classic Fantasy",
  )!;

  const batch = capture(parsed as unknown as GeneratorOutput)!;
  const subject = batch.subjects[0]!;
  expect(subject.type).toBe("npc");
  expect(subject.cues).toEqual(["crime-lord"]);
  expect(subject.demographicCues).toEqual(["male", "aged"]);
  expect(subject.featureCues).toEqual(["scarred", "velvet-coat", "silk"]);
  expect(subject.settingCues).toEqual(["harbour"]);
  expect(subject.moodCues).toEqual(["sinister"]);
  expect(subject.timeCues).toEqual(["fog"]);
  expect(JSON.stringify(subject)).not.toMatch(/corvin|locke|tunnels/i);
});

it("keeps generic place cues on business and one-shot sibling generators while scrubbing proper names", () => {
  const bizCapture = captureGenerator(
    "business",
    { ...forms, business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const bizBatch = bizCapture({
    title: "Saltmere Tavern",
    summary: "A busy tavern on the square.",
    content: "They met at Saltmere Tavern near Market Square.",
    labels: [],
    business: {
      identity: { name: "Saltmere Tavern", type: "Tavern" },
      leadership: { name: "Mira Vale", role: "innkeeper" },
    },
    visualCues: ["tavern", "market-square", "saltmere-tavern", "mira-vale"],
  } as unknown as GeneratorOutput)!;
  expect(bizBatch.subjects[0]).toMatchObject({
    type: "location",
    cues: ["tavern", "market-square"],
  });
  expect(bizBatch.subjects[1]).toMatchObject({
    type: "npc",
    cues: ["innkeeper", "tavern", "market-square"],
  });
  expect(JSON.stringify(bizBatch).toLowerCase()).not.toMatch(
    /saltmere|mira|vale/,
  );

  const oneShotCapture = captureGenerator(
    "one-shot-adventure-generator",
    { ...forms, oneShot: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const oneShotBatch = oneShotCapture({
    title: "The Tower Beneath the Moon",
    summary: "Action around Orroth's Tower and Gooseberry Market.",
    content: "Pella Wren guards the Tower and Market.",
    labels: ["one-shot"],
    coverLocation: "Orroth's Tower",
    visualCueGroups: {
      primary: ["floating-tower", "orroth-tower"],
      setting: ["market-square", "gooseberry-market"],
      mood: ["ominous"],
      time: ["night"],
    },
    oneShot: {
      scenes: [
        { location: "Orroth's Tower" },
        { location: "Gooseberry Market" },
      ],
      npcs: [{ name: "Pella Wren", role: "watch-captain" }],
    },
  } as unknown as GeneratorOutput)!;
  expect(oneShotBatch.subjects[0]).toEqual({
    type: "location",
    cues: ["floating-tower"],
    demographicCues: [],
    settingCues: ["market-square"],
    moodCues: ["ominous"],
    timeCues: ["night"],
  });
  expect(oneShotBatch.subjects[1]).toMatchObject({
    type: "npc",
    cues: ["watch-captain"],
    demographicCues: [],
  });
  expect(JSON.stringify(oneShotBatch).toLowerCase()).not.toMatch(
    /orroth|gooseberry|pella|wren/,
  );
});

it("preserves Captain Casse open cues and maps female-presenting without duplicating demographic cues in cues", () => {
  const capture = captureGenerator(
    "npc",
    {
      ...forms,
      npc: {
        theme: "Classic Fantasy",
        role: "Random",
        ancestry: "Random",
        campaignContext: "secret oathbreaker",
      },
    } as never,
    "Classic Fantasy",
  )!;

  const batch = capture({
    title: "Captain Casse",
    summary: "A warforged paladin of the silver watch.",
    content:
      "Captain Casse is a warforged paladin. Warforged knights are clockwork-driven and honor-bound, though she keeps a secret oathbreaker past.",
    lore: "Forged in an ancient foundry.",
    labels: ["paladin", "female-presenting"],
    visualCueGroups: {
      primary: [
        "paladin",
        "warforged",
        "clockwork-driven",
        "honor-bound",
        "casse-crest",
        "oathbreaker",
      ],
      demographics: ["female-presenting"],
      features: ["shield-bearing"],
      setting: [],
      mood: [],
      time: [],
    },
  } as unknown as GeneratorOutput)!;

  const subject = batch.subjects[0]!;
  expect(subject.demographicCues).toEqual(["female"]);
  expect(subject.cues).toEqual([
    "paladin",
    "warforged",
    "clockwork-driven",
    "honor-bound",
    "oathbreaker",
  ]);
  expect(subject.cues).not.toContain("female");
  expect(subject.cues).not.toContain("female-presenting");
  expect(subject.featureCues).toEqual(["shield-bearing"]);

  const { display: _d, ...telemetry } = subject;
  expect(JSON.stringify(telemetry).toLowerCase()).not.toMatch(/casse|secret/);
});

it("preserves multi-word structured roles and venue types on business and one-shot NPCs while scrubbing names", () => {
  const bizCapture = captureGenerator(
    "business",
    { ...forms, business: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const bizBatch = bizCapture({
    title: "Gilded Gear",
    summary: "A floating tavern run by a clockwork paladin.",
    content: "Mira Vale runs the taproom.",
    labels: [],
    business: {
      identity: { name: "Gilded Gear", type: "Floating Tavern" },
      leadership: { name: "Mira Vale", role: "clockwork paladin" },
    },
    visualCues: ["female-presenting", "honor-bound", "mira-vale"],
  } as unknown as GeneratorOutput)!;

  expect(bizBatch.subjects[0]).toMatchObject({
    type: "location",
    cues: ["floating-tavern", "honor-bound"],
  });
  expect(bizBatch.subjects[1]).toMatchObject({
    type: "npc",
    cues: ["clockwork-paladin", "honor-bound"],
    demographicCues: ["female"],
  });
  expect(JSON.stringify(bizBatch).toLowerCase()).not.toMatch(
    /gilded|gear|mira|vale/,
  );

  const oneShotCapture = captureGenerator(
    "one-shot-adventure-generator",
    { ...forms, oneShot: { genre: "Fantasy" } } as never,
    "Fantasy",
  )!;
  const oneShotBatch = oneShotCapture({
    title: "Spire of Echoes",
    summary: "An infiltration above Orroth's Tower.",
    content: "Pella Wren guards the gate.",
    labels: ["one-shot"],
    coverLocation: "Orroth's Tower",
    visualCueGroups: {
      primary: ["floating-tower"],
    },
    oneShot: {
      scenes: [{ location: "Orroth's Tower" }],
      npcs: [
        { name: "Pella Wren", role: "clockwork paladin" },
        { name: "Dorian Pike", role: "Dorian Pike" },
      ],
    },
  } as unknown as GeneratorOutput)!;

  expect(oneShotBatch.subjects[1]).toMatchObject({
    type: "npc",
    cues: ["clockwork-paladin"],
    demographicCues: [],
  });
  expect(oneShotBatch.subjects[2]).toMatchObject({
    type: "npc",
    cues: [],
    demographicCues: [],
  });
});

it("passes guarded custom ancestry warforged and SAFE_GENERIC_CUE_TOKENS paladin into captureGenerator while keeping free-form notes and capturePublicNpcIdentity strict", () => {
  const customForms = {
    ...forms,
    npc: {
      theme: "Classic Fantasy",
      role: "Random",
      ancestry: "warforged",
      campaignContext: "A paladin inspired by My secret NPC Bob Vance",
    },
    curatedSelections: { npc: { ancestry: false, role: false } },
  } as never;

  const output = {
    title: "Captain Casse",
    summary: "A warforged paladin.",
    content: "Captain Casse is a warforged paladin sworn to the silver watch.",
    lore: "Forged in an ancient foundry.",
    labels: ["paladin", "female-presenting"],
    npcIdentity: { specificRole: "warforged" },
    visualCueGroups: {
      primary: [
        "paladin",
        "warforged",
        "bob",
        "vance",
        "bob-vance",
        "secret",
        "secret-npc",
        "my",
        "inspired",
        "casse",
      ],
      demographics: ["female-presenting"],
      features: ["shield-bearing"],
      setting: [],
      mood: [],
      time: [],
    },
  } as unknown as GeneratorOutput;

  const batch = captureGenerator("npc", customForms, "Classic Fantasy")!(
    output,
  )!;
  const subject = batch.subjects[0]!;
  expect(subject.cues).toEqual(["paladin", "warforged", "secret", "inspired"]);
  expect(subject.demographicCues).toEqual(["female"]);
  expect(subject.featureCues).toEqual(["shield-bearing"]);

  const { display: _d, ...telemetry } = subject;
  const serialized = JSON.stringify(telemetry).toLowerCase();
  for (const forbidden of ["bob", "vance", "casse", '"my"', "secret-npc"]) {
    expect(serialized).not.toContain(forbidden);
  }
  expect(subject.cues).not.toContain("npc");
  expect(subject.cues).not.toContain("my");

  const identityProjection = capturePublicNpcIdentity(
    "npc",
    customForms,
    "Classic Fantasy",
  )!(output as never)!;
  expect(identityProjection.extracted[0]?.roleCandidates).toEqual([]);
  expect(JSON.stringify(identityProjection).toLowerCase()).not.toContain(
    "warforged",
  );
});

it("captures Bram Kramp bounty-hunter and tiefling-ranger cues while scrubbing proper names and keeping capturePublicNpcIdentity strict", () => {
  const bramForms = {
    ...forms,
    npc: {
      theme: "Classic Fantasy",
      role: "Random",
      ancestry: "Random",
      campaignContext:
        'Bram "The Switch" Kramp (The Solstice Bounty Hunter)\nA towering, horned tiefling ranger who wears heavy rusted chains and carries a massive wicker pack. He only takes contracts on the truly wicked—corrupt tax collectors, cruel landlords, and oathbreakers—and prefers to stuff his targets alive into his enchanted sack rather than kill them.',
    },
  } as never;

  const bramOutput = {
    title: 'Bram "The Switch" Kramp',
    summary: "A towering horned tiefling ranger and bounty hunter.",
    content:
      'Bram "The Switch" Kramp is a bounty hunter who tracks oathbreakers as a tiefling ranger.',
    lore: "Wears rusted chains and a wicker pack.",
    labels: ["bounty-hunter", "male"],
    npcIdentity: { specificRole: "bounty hunter" },
    visualCueGroups: {
      primary: [
        "bounty-hunter",
        "tiefling-ranger",
        "bram",
        "kramp",
        "bram-kramp",
        "switch",
        "solstice",
      ],
      demographics: ["male"],
      features: ["rusted-chains", "wicker-pack"],
      setting: [],
      mood: [],
      time: [],
    },
  } as unknown as GeneratorOutput;

  const batch = captureGenerator("npc", bramForms, "Classic Fantasy")!(
    bramOutput,
  )!;
  const subject = batch.subjects[0]!;
  expect(subject.cues).toEqual(["bounty-hunter", "tiefling-ranger"]);
  expect(subject.demographicCues).toEqual(["male"]);
  expect(subject.featureCues).toEqual(["rusted-chains", "wicker-pack"]);

  const { display: _d, ...telemetry } = subject;
  expect(JSON.stringify(telemetry).toLowerCase()).not.toMatch(
    /bram|kramp|switch|solstice/,
  );

  const identityProjection = capturePublicNpcIdentity(
    "npc",
    bramForms,
    "Classic Fantasy",
  )!(bramOutput as never)!;
  expect(identityProjection.extracted[0]?.roleCandidates).toEqual([]);
});

it("keeps a trio of wraiths a trio, from the generator to the Studio prompt (#6382)", () => {
  const capture = captureGenerator(
    "creature",
    {
      ...forms,
      creature: {
        genre: "Classic Fantasy",
        category: "Undead / Reanimated",
        size: "Medium / Human-sized",
        campaignContext:
          "Wassail Wraiths (Undead)\nA trio of frostbitten, ragged spirits.",
      },
    } as never,
    "Classic Fantasy",
  )!;
  const [subject] = capture({
    title: "The Midnight Wassail",
    summary: "The Wassail Wraiths are a trio of cultured dead.",
    content: "They arrive at midnight. The Wraiths draw warmth.",
    lore: "The Wassail Wraiths were three hosts.",
    labels: ["creature", "monster-generator"],
    visualCues: [
      "three-human-sized-wraiths",
      "ragged-rime-stiff-garments",
      "three-part-midnight-carol",
      "hollow-amber-eyes",
      "solemn",
      "singing-outside-a-tavern-door",
    ],
  } as unknown as GeneratorOutput)!.subjects;
  expect(subject?.cues).toEqual([
    "undead",
    "medium",
    "three-human-sized-wraiths",
    "solemn",
    "singing-outside-a-tavern-door",
    "ragged-rime-stiff-garments",
    "three-part-midnight-carol",
    "hollow-amber-eyes",
  ]);

  const seed = { ...blankStudioSeed("monster", "fantasy") };
  const trio = housePrompt({ ...seed, primaryCues: subject!.cues });
  expect(trio).toContain("three human sized wraiths");
  expect(trio).not.toContain("carol");
  expect(trio).toContain("Show the whole group together");
  expect(trio).toContain(
    "Pose and temperament: solemn, singing outside a tavern door.",
  );
  expect(
    housePrompt({ ...seed, primaryCues: ["undead", "pale-wraith"] }),
  ).not.toMatch(/group|Pose/);
});

it("keeps a creature's pose when its title uses the same plain words (#6388)", () => {
  const [subject] = captureGenerator(
    "creature",
    { ...forms, creature: { genre: "Classic Fantasy" } } as never,
    "Classic Fantasy",
  )!({
    title: "Frost at the Door",
    summary: "Three cultured dead who sing until someone unbars a door.",
    content: "Rimed with frost, they sing outside the tavern door.",
    lore: "",
    labels: ["creature", "monster-generator"],
    visualCues: [
      "three-human-sized-wraiths",
      "drifting-cloth-hems",
      "hypnotic-three-part-carol",
      "solemn",
      "singing-outside-tavern-door",
    ],
  } as unknown as GeneratorOutput)!.subjects;
  const prompt = housePrompt({
    ...blankStudioSeed("monster", "fantasy"),
    primaryCues: subject!.cues,
  });
  expect(prompt).toContain(
    "Pose and temperament: solemn, singing outside tavern door.",
  );
  expect(prompt).toContain("drifting cloth hems");
  expect(prompt).not.toContain("carol");
  const enhanced = buildNonNpcPromptCandidate({
    ...blankStudioSeed("monster", "fantasy"),
    primaryCues: subject!.cues,
  });
  expect(enhanced?.preferredCues).toContain("singing-outside-tavern-door");
  expect(enhanced?.preferredCues).not.toContain("hypnotic-three-part-carol");
});
