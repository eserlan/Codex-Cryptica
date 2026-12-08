/** Synthetic, player-visible fixtures only. Expectations describe suitable art, not current behaviour. */
import type { StateFact } from "../packages/adventure-engine/src/types";
import type { summarizeArtworkCues } from "../apps/web/src/lib/services/adventure/artwork/artwork-cue-summary";
import type { ArtworkNpcEntity } from "../apps/web/src/lib/services/adventure/artwork/npc-portrait-selection";

export type SubjectType =
  | "npc"
  | "monster"
  | "location"
  | "scene"
  | "atmosphere";
export type ExpectedGap =
  | "none"
  | "catalogue-gap"
  | "vocabulary-gap"
  | "detection-failure"
  | "unsupported-genre"
  | "not-applicable";

export interface ArtworkEvaluationFixture {
  id: string;
  subject: SubjectType;
  theme: string;
  expectedGenre: string;
  session: NonNullable<Parameters<typeof summarizeArtworkCues>[0]>;
  entities: Readonly<Record<string, ArtworkNpcEntity>>;
  expected: {
    count: number;
    required: readonly string[];
    optional: readonly string[];
    forbidden: readonly string[];
    /** IDs of directly suitable assets, or "vault" for a private selection. */
    suitable: readonly string[];
    /** Explicitly permitted fallback IDs. Empty means abstain if no suitable art. */
    fallbacks?: readonly string[];
    incompatibleCues?: readonly string[];
    incompatibleIds?: readonly string[];
    gap: ExpectedGap;
    reason: string;
  };
}

type Expected = ArtworkEvaluationFixture["expected"];
type FixtureInput = {
  id: string;
  theme?: string;
  genre?: string;
  subject: SubjectType;
  session: Omit<ArtworkEvaluationFixture["session"], "vaultId">;
  entities?: ArtworkEvaluationFixture["entities"];
  expected: Pick<Expected, "required" | "suitable" | "gap" | "reason"> &
    Partial<Expected>;
};

function fixture(input: FixtureInput): ArtworkEvaluationFixture {
  return {
    id: input.id,
    subject: input.subject,
    theme: input.theme ?? "fantasy",
    expectedGenre: input.genre ?? "fantasy",
    session: { vaultId: "synthetic-evaluation-vault", ...input.session },
    entities: input.entities ?? {},
    expected: { count: 1, optional: [], forbidden: [], ...input.expected },
  };
}

function fact(
  text: string,
  cues: string[] = [],
  overrides: Partial<StateFact> = {},
): StateFact {
  return {
    id: "synthetic-actor",
    source: "provisional",
    text,
    cues,
    ...overrides,
  };
}

type CharacterInput = Omit<FixtureInput, "session" | "subject"> & {
  subject?: "npc" | "monster";
  characters: StateFact[];
  context?: Omit<FixtureInput["session"], "visibleState">;
};

function character(input: CharacterInput): ArtworkEvaluationFixture {
  return fixture({
    ...input,
    subject: input.subject ?? "npc",
    session: {
      ...input.context,
      visibleState: { activeCharacters: input.characters },
    },
  });
}

type EnvironmentInput = Omit<FixtureInput, "session" | "subject"> & {
  subject?: "location" | "scene" | "atmosphere";
  name: string;
  cues: string[];
  situation?: string;
  recordId?: string;
};

function environment(input: EnvironmentInput): ArtworkEvaluationFixture {
  return fixture({
    ...input,
    subject: input.subject ?? "location",
    session: {
      currentPlaceId: "synthetic-place",
      places: [
        {
          id: "synthetic-place",
          name: input.name,
          cues: input.cues,
          sourceRecordId: input.recordId,
        },
      ],
      visibleState: input.situation
        ? {
            situation: fact(input.situation, [], { id: "synthetic-situation" }),
          }
        : {},
    },
  });
}

export const ARTWORK_EVALUATION_FIXTURES: readonly ArtworkEvaluationFixture[] =
  [
    character({
      id: "npc-elf-ranger",
      characters: [fact("Arel, an elf ranger", ["elf", "ranger", "forest"])],
      expected: {
        required: ["elf", "ranger"],
        optional: ["forest"],
        suitable: ["npc-fantasy-elf-ranger-01"],
        gap: "none",
        reason: "Existing ancestry and role portrait.",
      },
    }),
    character({
      id: "npc-orc-wizard",
      characters: [fact("Borel, an orc wizard", ["orc", "wizard"])],
      expected: {
        required: ["orc", "wizard"],
        suitable: [],
        incompatibleCues: ["elf", "human", "gnome"],
        gap: "catalogue-gap",
        reason: "No orc wizard; a different ancestry or class is not adequate.",
      },
    }),
    character({
      id: "npc-female-dwarf-smith",
      characters: [
        fact("Ceral, a female dwarf smith", ["dwarf", "smith", "female"]),
      ],
      expected: {
        required: ["dwarf", "smith", "female"],
        suitable: [],
        incompatibleCues: ["human", "elf"],
        gap: "catalogue-gap",
        reason: "Human smith and dwarf fighter are not this subject.",
      },
    }),
    character({
      id: "npc-innkeeper-synonym",
      characters: [
        fact("Derel, a human tavern keeper", ["human", "tavern keeper"]),
      ],
      expected: {
        required: ["innkeeper", "human"],
        suitable: ["npc-fantasy-merchant-02"],
        gap: "none",
        reason: "Reviewed innkeeper portrait; synonym should resolve.",
      },
    }),
    character({
      id: "npc-negated-ancestry",
      characters: [fact("Erel, a guard who is not an orc", ["guard"])],
      expected: {
        required: ["guard"],
        forbidden: ["orc"],
        suitable: [
          "npc-fantasy-guard-01",
          "npc-fantasy-guard-02",
          "npc-fantasy-guard-03",
        ],
        incompatibleCues: ["orc"],
        gap: "none",
        reason: "Negated ancestry is not a visible attribute.",
      },
    }),
    character({
      id: "npc-other-person-role",
      characters: [
        fact("Ferel, a human blacksmith who killed a wizard", [
          "human",
          "smith",
        ]),
      ],
      expected: {
        required: ["human", "smith"],
        forbidden: ["wizard"],
        suitable: ["npc-fantasy-worker-01"],
        incompatibleCues: ["wizard"],
        gap: "none",
        reason: "The wizard is a different person.",
      },
    }),
    character({
      id: "npc-unmapped-smuggler",
      characters: [fact("Gerel, a human smuggler", ["human", "smuggler"])],
      expected: {
        required: ["human", "smuggler"],
        suitable: [],
        fallbacks: ["npc-fantasy-merchant-03", "npc-fantasy-merchant-02"],
        gap: "vocabulary-gap",
        reason:
          "Smuggler should be retained as a candidate archetype, not equated to merchant.",
      },
    }),
    character({
      id: "npc-vault-image",
      characters: [
        fact("Herel, a worker", ["worker"], {
          source: "canonical",
          sourceRecordId: "synthetic-npc",
        }),
      ],
      entities: {
        "synthetic-npc": {
          id: "synthetic-npc",
          type: "character",
          labels: ["human", "worker"],
          image: "images/synthetic-portrait.webp",
        },
      },
      expected: {
        required: ["worker", "human"],
        suitable: ["vault"],
        gap: "not-applicable",
        reason: "A canonical private portrait takes precedence.",
      },
    }),
    character({
      id: "npc-repeated-identity",
      characters: [
        fact("Irel, a human worker", ["human", "worker"], {
          source: "canonical",
          sourceRecordId: "synthetic-worker",
        }),
        fact("Irel, a human worker", ["human", "worker"], {
          id: "synthetic-duplicate",
          source: "canonical",
          sourceRecordId: "synthetic-worker",
        }),
      ],
      entities: {
        "synthetic-worker": { id: "synthetic-worker", type: "character" },
      },
      expected: {
        required: ["human", "worker"],
        suitable: [
          "npc-fantasy-worker-03",
          "npc-fantasy-worker-04",
          "npc-fantasy-worker-05",
          "npc-fantasy-worker-06",
        ],
        gap: "none",
        reason: "Two facts refer to a single visible subject.",
      },
    }),
    character({
      id: "npc-absent",
      characters: [fact("Jarel, a guard", ["guard"], { placeId: "away" })],
      context: {
        currentPlaceId: "here",
        places: [
          { id: "here", name: "Here" },
          { id: "away", name: "Away" },
        ],
      },
      expected: {
        count: 0,
        required: [],
        suitable: [],
        gap: "not-applicable",
        reason: "NPC at a different location must not be selected.",
      },
    }),
    character({
      id: "npc-modern-guard",
      theme: "modern",
      genre: "contemporary",
      characters: [fact("Karel, a guard", ["guard"])],
      expected: {
        required: ["guard"],
        suitable: [
          "npc-contemporary-guard-01",
          "npc-contemporary-scholar-01",
          "npc-contemporary-guard-03",
        ],
        gap: "none",
        reason: "Existing modern security portraits.",
      },
    }),
    character({
      id: "npc-scifi-worker",
      theme: "scifi",
      genre: "science-fiction",
      characters: [fact("Larel, a human worker", ["human", "worker"])],
      expected: {
        required: ["human", "worker"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "No sci-fi NPC portraits in the seed.",
      },
    }),
    character({
      id: "npc-neutral-worker",
      theme: "workspace",
      genre: "neutral",
      characters: [fact("Marel, a human worker", ["human", "worker"])],
      expected: {
        required: ["human", "worker"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "No neutral NPC portrait; do not assume fantasy.",
      },
    }),
    character({
      id: "npc-name-only",
      characters: [fact("Narel")],
      expected: {
        required: [],
        suitable: [],
        gap: "detection-failure",
        reason: "A name alone does not establish appearance.",
      },
    }),
    environment({
      id: "location-forest-day",
      name: "Forest path",
      cues: ["forest", "wilderness", "exterior", "day"],
      expected: {
        required: ["forest", "day"],
        optional: ["wilderness", "exterior"],
        suitable: ["loc-fantasy-forest-01"],
        gap: "none",
        reason: "Daytime forest artwork exists.",
      },
    }),
    environment({
      id: "location-forest-fog-dawn",
      name: "Forest path",
      cues: ["forest", "wilderness", "exterior", "fog", "dawn"],
      expected: {
        required: ["forest", "fog", "dawn"],
        optional: ["wilderness"],
        suitable: ["loc-fantasy-forest-02"],
        incompatibleIds: ["loc-fantasy-forest-01"],
        gap: "none",
        reason: "Existing misty dawn forest, not the daytime variant.",
      },
    }),
    environment({
      id: "location-town-hall",
      name: "Town hall",
      cues: ["town", "interior", "official", "town hall"],
      expected: {
        required: ["town", "interior", "town-hall"],
        suitable: [],
        incompatibleIds: ["loc-fantasy-industrial-01"],
        gap: "catalogue-gap",
        reason:
          "Town hall is a distinct concept; a workshop is not a civic hall.",
      },
    }),
    environment({
      id: "location-fantasy-market",
      name: "Market square",
      cues: ["market", "town", "busy", "day"],
      expected: {
        required: ["market", "town"],
        optional: ["busy", "day"],
        suitable: ["loc-fantasy-market-01"],
        gap: "none",
        reason: "Existing fantasy market.",
      },
    }),
    environment({
      id: "location-neutral-market",
      theme: "workspace",
      genre: "neutral",
      name: "Market square",
      cues: ["market", "town"],
      expected: {
        required: ["market"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "No neutral market; fantasy is not assumed.",
      },
    }),
    environment({
      id: "location-unknown-theme",
      theme: "unrecognised-theme",
      genre: "unknown",
      name: "Market square",
      cues: ["market"],
      expected: {
        required: ["market"],
        suitable: [],
        gap: "unsupported-genre",
        reason: "Unknown genre must not be counted as proven image demand.",
      },
    }),
    environment({
      id: "location-unsupported-pirate",
      theme: "pirate",
      genre: "unsupported",
      name: "Market square",
      cues: ["market", "town"],
      expected: {
        required: ["market", "town"],
        suitable: [],
        gap: "unsupported-genre",
        reason: "Known world style without reviewed compatible catalogue art.",
      },
    }),
    environment({
      id: "location-scifi-station",
      theme: "scifi",
      genre: "science-fiction",
      name: "Transit hub",
      cues: ["space-station", "interior"],
      expected: {
        required: ["space-station"],
        optional: ["interior"],
        suitable: ["loc-scifi-station-01"],
        gap: "none",
        reason: "Explicit space-station cue; existing image.",
      },
    }),
    environment({
      id: "location-horror-swamp",
      theme: "horror",
      genre: "horror",
      name: "Swamp",
      cues: ["swamp", "fog", "night"],
      expected: {
        required: ["swamp"],
        optional: ["fog", "night"],
        suitable: ["loc-horror-swamp-01"],
        gap: "none",
        reason: "Genre-compatible swamp image.",
      },
    }),
    environment({
      id: "location-vault-image",
      name: "Private castle",
      cues: ["castle"],
      recordId: "synthetic-castle",
      entities: {
        "synthetic-castle": {
          id: "synthetic-castle",
          image: "images/synthetic-castle.webp",
        },
      },
      expected: {
        required: ["castle"],
        suitable: ["vault"],
        gap: "not-applicable",
        reason: "Existing canonical image overrides catalogue.",
      },
    }),
    character({
      id: "monster-wolf-prose",
      subject: "monster",
      characters: [fact("A wolf stands before you.")],
      expected: {
        required: ["wolf"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "Generic present animal; no monster catalogue yet.",
      },
    }),
    character({
      id: "monster-giant-spider",
      subject: "monster",
      characters: [fact("A giant spider blocks the door", ["giant spider"])],
      expected: {
        required: ["spider", "giant"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "Species-specific cue without a broad marker.",
      },
    }),
    character({
      id: "monster-ooze",
      subject: "monster",
      characters: [fact("A translucent ooze rises", ["creature", "ooze"])],
      expected: {
        required: ["ooze"],
        optional: ["creature"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "Monster marker and actual species must be detected.",
      },
    }),
    character({
      id: "monster-canonical-dragon",
      subject: "monster",
      characters: [
        fact("A dragon circles overhead", ["dragon"], {
          source: "canonical",
          sourceRecordId: "synthetic-dragon",
        }),
      ],
      entities: {
        "synthetic-dragon": { id: "synthetic-dragon", type: "creature" },
      },
      expected: {
        required: ["dragon"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "Canonical Creature and observed archetype.",
      },
    }),
    character({
      id: "monster-skeleton",
      subject: "monster",
      characters: [
        fact("A skeleton rattles towards you", ["undead", "skeleton"]),
      ],
      expected: {
        required: ["skeleton"],
        optional: ["undead"],
        suitable: [],
        gap: "catalogue-gap",
        reason:
          "Undead alone is not enough to prioritise a species-specific image.",
      },
    }),
    character({
      id: "npc-goblin-merchant",
      characters: [fact("Orel, a goblin merchant", ["goblin", "merchant"])],
      expected: {
        required: ["goblin", "merchant"],
        suitable: [],
        incompatibleCues: ["human", "elf"],
        gap: "catalogue-gap",
        reason:
          "A humanoid merchant is an NPC, and a generic goblin or human merchant is not an exact visual match.",
      },
    }),
    environment({
      id: "scene-ritual",
      subject: "scene",
      name: "Temple",
      cues: ["temple", "ruins"],
      situation: "A ritual begins in the temple ruins.",
      expected: {
        required: ["ritual", "temple"],
        suitable: ["scene-fantasy-ritual-01"],
        gap: "none",
        reason: "Specific ritual, not merely the location.",
      },
    }),
    environment({
      id: "scene-ordinary-temple",
      subject: "scene",
      name: "Temple",
      cues: ["temple"],
      situation: "You read an inscription. No event occurs.",
      expected: {
        count: 0,
        required: [],
        suitable: [],
        gap: "not-applicable",
        reason: "Ordinary temple visit does not establish a ritual.",
      },
    }),
    environment({
      id: "scene-ambush",
      subject: "scene",
      name: "Forest road",
      cues: ["forest", "road"],
      situation: "An ambush erupts on the forest road.",
      expected: {
        required: ["ambush", "road"],
        suitable: ["scene-fantasy-ambush-01"],
        gap: "none",
        reason: "Existing ambush scene.",
      },
    }),
    environment({
      id: "scene-town-fallback",
      subject: "scene",
      name: "Foundry",
      cues: ["industrial", "town", "interior"],
      situation: "An official makes a public announcement.",
      expected: {
        required: ["announcement"],
        optional: ["town"],
        suitable: [],
        fallbacks: ["loc-fantasy-industrial-01"],
        gap: "vocabulary-gap",
        reason:
          "No announcement scene; location selection is only a fallback, not a scene hit.",
      },
    }),
    environment({
      id: "atmosphere-neutral-fog",
      subject: "atmosphere",
      theme: "workspace",
      genre: "neutral",
      name: "River crossing",
      cues: ["river", "fog", "dawn"],
      expected: {
        required: ["fog", "dawn"],
        suitable: ["atmo-neutral-fog-01"],
        gap: "none",
        reason: "Existing neutral fog illustration.",
      },
    }),
    environment({
      id: "atmosphere-fantasy-fog-night",
      subject: "atmosphere",
      name: "Road",
      cues: ["road", "fog", "night"],
      expected: {
        required: ["fog", "night"],
        suitable: [],
        fallbacks: ["atmo-neutral-fog-01", "atmo-neutral-night-01"],
        gap: "catalogue-gap",
        reason:
          "No specific fantasy fog-night variant; neutral alternatives may be usable.",
      },
    }),
    environment({
      id: "atmosphere-horror-fog",
      subject: "atmosphere",
      theme: "horror",
      genre: "horror",
      name: "Swamp",
      cues: ["swamp", "fog", "night"],
      expected: {
        required: ["fog", "night"],
        suitable: ["atmo-horror-fog-01"],
        gap: "none",
        reason: "Existing horror fog illustration.",
      },
    }),
    environment({
      id: "atmosphere-busy-day",
      subject: "atmosphere",
      name: "Square",
      cues: ["market", "busy", "day"],
      expected: {
        required: ["busy", "day"],
        suitable: [],
        gap: "catalogue-gap",
        reason: "No dedicated busy daytime atmosphere.",
      },
    }),
    environment({
      id: "atmosphere-modern-rain",
      subject: "atmosphere",
      theme: "modern",
      genre: "contemporary",
      name: "Street",
      cues: ["city", "rain", "night"],
      expected: {
        required: ["rain", "night"],
        suitable: ["atmo-contemporary-rain-01"],
        gap: "none",
        reason: "Existing contemporary rain artwork.",
      },
    }),
    environment({
      id: "atmosphere-not-present",
      subject: "atmosphere",
      name: "Town",
      cues: ["town"],
      expected: {
        count: 0,
        required: [],
        suitable: [],
        gap: "not-applicable",
        reason: "No known visual atmosphere.",
      },
    }),
  ];
