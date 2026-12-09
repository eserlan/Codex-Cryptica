import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import {
  ADVENTURE_JSON_V1_FORMAT_VERSION,
  AdventureJsonV1Schema,
  ActorSchema,
  ClueSchema,
  EncounterSchema,
  EndingSchema,
  FactionSchema,
  ItemSchema,
  LocationSchema,
  NON_REDACTABLE_FIELD_VISIBILITY_KEYS,
  REDACTABLE_FIELDS_BY_COLLECTION,
  RumourSchema,
  SceneSchema,
  getAdventureJsonV1JsonSchema,
  validateAdventureJson,
  type AdventureJsonV1,
} from "../../src/adventure-json";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");
const REFERENCE_FIXTURE_PATH = resolve(
  REPO_ROOT,
  "fixtures/adventures/reference-one-shot/adventure.v1.json",
);
const STATIC_SCHEMA_PATH = resolve(
  REPO_ROOT,
  "packages/adventure-engine/src/adventure-json/adventure-json-v1.schema.json",
);

function loadReferenceFixture(): AdventureJsonV1 {
  return JSON.parse(
    readFileSync(REFERENCE_FIXTURE_PATH, "utf8"),
  ) as AdventureJsonV1;
}

describe("Adventure JSON v1 schema & JSON Schema parity", () => {
  it("accepts the valid reference one-shot fixture", () => {
    const fixture = loadReferenceFixture();
    const result = AdventureJsonV1Schema.safeParse(fixture);
    expect(result.success).toBe(true);
  });

  it("accepts aliases and labels on locations, actors, factions and items", () => {
    const fixture = loadReferenceFixture();
    const withMetadata = {
      ...fixture,
      locations: fixture.locations.map((entry) => ({
        ...entry,
        aliases: ["The old road"],
        labels: ["north"],
      })),
      actors: fixture.actors.map((entry) => ({
        ...entry,
        aliases: ["The keeper"],
        labels: ["important"],
      })),
      factions: fixture.factions.map((entry) => ({
        ...entry,
        aliases: ["The society"],
        labels: ["secret"],
      })),
      items: fixture.items.map((entry) => ({
        ...entry,
        aliases: ["The key"],
        labels: ["clue"],
      })),
    };
    expect(AdventureJsonV1Schema.safeParse(withMetadata).success).toBe(true);
  });

  it("rejects invalid types, missing required fields, and unsupported formatVersion", () => {
    const base = loadReferenceFixture();

    const wrongVersion = { ...base, formatVersion: "adventure-json/v2" };
    expect(AdventureJsonV1Schema.safeParse(wrongVersion).success).toBe(false);

    const missingTitle = { ...base } as Record<string, unknown>;
    delete missingTitle.title;
    expect(AdventureJsonV1Schema.safeParse(missingTitle).success).toBe(false);

    const badId = { ...base, id: "x" };
    expect(AdventureJsonV1Schema.safeParse(badId).success).toBe(false);

    const badSemver = { ...base, version: "v1" };
    expect(AdventureJsonV1Schema.safeParse(badSemver).success).toBe(false);

    const extraTopLevelField = { ...base, extraField: true };
    expect(AdventureJsonV1Schema.safeParse(extraTopLevelField).success).toBe(
      false,
    );

    const invalidExtensionNamespace = {
      ...base,
      extensions: { unnamespaced: { vendor: "example" } },
    };
    expect(
      AdventureJsonV1Schema.safeParse(invalidExtensionNamespace).success,
    ).toBe(false);

    const executableExtensionValue = {
      ...base,
      extensions: { "com.example.tool": { callback: () => "code" } },
    };
    expect(
      AdventureJsonV1Schema.safeParse(executableExtensionValue).success,
    ).toBe(false);

    const playerVisibleSecret = {
      ...base,
      secrets: [
        {
          ...base.secrets[0]!,
          visibility: "player-visible",
        },
      ],
    };
    expect(AdventureJsonV1Schema.safeParse(playerVisibleSecret).success).toBe(
      false,
    );
  });

  it("generates a valid Draft 2020-12 JSON Schema matching the committed static file", () => {
    const generated = getAdventureJsonV1JsonSchema();
    expect(generated.$schema).toBe(
      "https://json-schema.org/draft/2020-12/schema",
    );
    expect(generated.$id).toBe(
      "https://codexcryptica.com/schemas/adventure-json/v1.json",
    );

    const committed = JSON.parse(
      readFileSync(STATIC_SCHEMA_PATH, "utf8"),
    ) as Record<string, unknown>;
    expect(committed).toEqual(generated);
  });

  it("maintains Ajv Draft 2020-12 parity with Zod on positive and negative cases", () => {
    const jsonSchema = getAdventureJsonV1JsonSchema();
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    const ajvValidate = ajv.compile(jsonSchema);

    const validFixture = loadReferenceFixture();
    const negativeCases: unknown[] = [
      { ...validFixture, formatVersion: "adventure-json/v99" },
      { ...validFixture, formatVersion: undefined },
      { ...validFixture, id: "!" },
      { ...validFixture, version: "1.0" },
      { ...validFixture, title: "" },
      {
        ...validFixture,
        locations: validFixture.locations.map((location, index) =>
          index === 0 ? { ...location, aliases: [" "] } : location,
        ),
      },
      { ...validFixture, extraUnknownProperty: 123 },
      {
        ...validFixture,
        extensions: { unnamespaced: { vendor: "example" } },
      },
      {
        ...validFixture,
        secrets: [
          {
            id: "s1",
            text: "Secret",
            visibility: "player-visible",
            epistemicStatus: "explicit",
          },
        ],
      },
      {
        ...validFixture,
        rumours: [
          {
            id: "r1",
            text: "A rumour",
            truth: "maybe",
            visibility: "player-visible",
            epistemicStatus: "inferred",
          },
        ],
      },
      {
        ...validFixture,
        source: {
          title: "Bad Hash",
          documentHash: "not-a-sha256",
        },
      },
    ];

    expect(ajvValidate(validFixture)).toBe(true);
    expect(AdventureJsonV1Schema.safeParse(validFixture).success).toBe(true);
    expect(validFixture.formatVersion).toBe(ADVENTURE_JSON_V1_FORMAT_VERSION);

    const mixedCaseIdFixture = { ...validFixture, id: "MyAdventure" };
    expect(AdventureJsonV1Schema.safeParse(mixedCaseIdFixture).success).toBe(
      true,
    );
    expect(ajvValidate(mixedCaseIdFixture)).toBe(true);

    const extensionFixture = {
      ...validFixture,
      extensions: {
        "com.example.publisher-tool": {
          tags: ["investigation", "mystery"],
          settings: { preferredMode: "offline", enabled: true },
        },
      },
    };
    expect(AdventureJsonV1Schema.safeParse(extensionFixture).success).toBe(
      true,
    );
    expect(ajvValidate(extensionFixture)).toBe(true);

    for (const testCase of negativeCases) {
      const zodOk = AdventureJsonV1Schema.safeParse(testCase).success;
      const ajvOk = Boolean(ajvValidate(testCase));
      expect(zodOk).toBe(false);
      expect(ajvOk).toBe(zodOk);
    }
  });

  describe("optional actor kind", () => {
    const SPARSE_PATH = resolve(
      REPO_ROOT,
      "fixtures/adventures/reference-one-shot/variants/sparse.v1.json",
    );
    const withKind = (kind: unknown): AdventureJsonV1 => {
      const base = loadReferenceFixture();
      return {
        ...base,
        actors: base.actors.map((a, i) => (i === 0 ? { ...a, kind } : a)),
      } as AdventureJsonV1;
    };
    const ajvValidate = new Ajv2020({
      strict: false,
      allErrors: true,
    }).compile(getAdventureJsonV1JsonSchema());

    it.each([
      ["character", true],
      ["creature", true],
      ["monster", false],
      [42, false],
    ])("Zod and Ajv agree on kind %j", (kind, expected) => {
      const candidate = withKind(kind);
      expect(AdventureJsonV1Schema.safeParse(candidate).success).toBe(expected);
      expect(Boolean(ajvValidate(candidate))).toBe(expected);
    });

    it("keeps a missing kind missing after parsing", () => {
      const sparse = JSON.parse(readFileSync(SPARSE_PATH, "utf8"));
      expect(Boolean(ajvValidate(sparse))).toBe(true);
      const parsed = AdventureJsonV1Schema.parse(sparse);
      expect(parsed.actors.length).toBeGreaterThan(0);
      for (const actor of parsed.actors) expect("kind" in actor).toBe(false);
    });

    it("reports an invalid kind at the actor kind path", () => {
      const result = validateAdventureJson(withKind("monster"));
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(
        result.errors.some(
          (e) =>
            e.code === "SCHEMA_VALIDATION_ERROR" &&
            JSON.stringify(e.path ?? "").includes("kind"),
        ),
      ).toBe(true);
    });
  });

  describe("optional fieldVisibility", () => {
    const ajvValidate = new Ajv2020({
      strict: false,
      allErrors: true,
    }).compile(getAdventureJsonV1JsonSchema());

    it("keeps REDACTABLE_FIELDS_BY_COLLECTION in exact sync with every record schema shape", () => {
      const schemas = {
        locations: LocationSchema,
        actors: ActorSchema,
        factions: FactionSchema,
        scenes: SceneSchema,
        encounters: EncounterSchema,
        clues: ClueSchema,
        rumours: RumourSchema,
        items: ItemSchema,
        endings: EndingSchema,
      } as const;
      const nonRedactable = new Set<string>(
        NON_REDACTABLE_FIELD_VISIBILITY_KEYS,
      );
      for (const [collection, schema] of Object.entries(schemas)) {
        const schemaContentKeys = Object.keys(schema.shape)
          .filter((key) => !nonRedactable.has(key))
          .sort();
        const configuredKeys = [
          ...REDACTABLE_FIELDS_BY_COLLECTION[
            collection as keyof typeof REDACTABLE_FIELDS_BY_COLLECTION
          ],
        ].sort();
        expect(configuredKeys).toEqual(schemaContentKeys);
      }
    });

    it("accepts valid fieldVisibility on all 9 supported collections in Zod and Ajv", () => {
      const base = loadReferenceFixture();
      const candidate: AdventureJsonV1 = {
        ...base,
        locations: base.locations.map((entry, idx) =>
          idx === 0
            ? { ...entry, fieldVisibility: { description: "gm-only" } }
            : entry,
        ),
        actors: base.actors.map((entry, idx) =>
          idx === 0
            ? {
                ...entry,
                fieldVisibility: {
                  summary: "player-visible",
                  motivation: "gm-only",
                },
              }
            : entry,
        ),
        factions: [
          {
            id: "fac-1",
            name: "Guild",
            summary: "Local guild",
            visibility: "player-visible",
            epistemicStatus: "explicit",
            fieldVisibility: { goals: "gm-only" },
          },
        ],
        scenes: base.scenes.map((entry, idx) =>
          idx === 0
            ? { ...entry, fieldVisibility: { conditions: "gm-only" } }
            : entry,
        ),
        encounters: base.encounters.map((entry, idx) =>
          idx === 0
            ? {
                ...entry,
                fieldVisibility: { alternativeSolutions: "gm-only" },
              }
            : entry,
        ),
        clues: base.clues.map((entry, idx) =>
          idx === 0
            ? { ...entry, fieldVisibility: { reveals: "gm-only" } }
            : entry,
        ),
        rumours: [
          {
            id: "rum-1",
            text: "The mill is cursed.",
            truth: "false",
            visibility: "player-visible",
            epistemicStatus: "explicit",
            fieldVisibility: { truth: "gm-only", sourceActorId: "gm-only" },
          },
        ],
        items: [
          {
            id: "item-1",
            name: "Brass Key",
            summary: "A tarnished key.",
            visibility: "player-visible",
            epistemicStatus: "explicit",
            fieldVisibility: { description: "gm-only" },
          },
        ],
        endings: [
          ...base.endings,
          {
            id: "end-extra",
            description: "The sluice breaks.",
            conditions: ["Lever forced"],
            epistemicStatus: "explicit",
            fieldVisibility: { conditions: "gm-only" },
          },
        ],
      };
      expect(AdventureJsonV1Schema.safeParse(candidate).success).toBe(true);
      expect(Boolean(ajvValidate(candidate))).toBe(true);
    });

    it("rejects unknown, structural, disallowed-collection, and weakening fieldVisibility entries in both Zod and Ajv", () => {
      const base = loadReferenceFixture();
      const badCases: unknown[] = [
        // Unknown key on actor
        {
          ...base,
          actors: base.actors.map((entry, idx) =>
            idx === 0
              ? { ...entry, fieldVisibility: { nonexistent: "gm-only" } }
              : entry,
          ),
        },
        // Structural keys on location
        ...NON_REDACTABLE_FIELD_VISIBILITY_KEYS.map((key) => ({
          ...base,
          locations: base.locations.map((entry, idx) =>
            idx === 0
              ? { ...entry, fieldVisibility: { [key]: "gm-only" } }
              : entry,
          ),
        })),
        // Invalid visibility value
        {
          ...base,
          locations: base.locations.map((entry, idx) =>
            idx === 0
              ? { ...entry, fieldVisibility: { summary: "hidden" } }
              : entry,
          ),
        },
        // Weakening inherently GM-only clue.reveals
        {
          ...base,
          clues: base.clues.map((entry, idx) =>
            idx === 0
              ? { ...entry, fieldVisibility: { reveals: "player-visible" } }
              : entry,
          ),
        },
        // Weakening inherently GM-only rumour.truth
        {
          ...base,
          rumours: [
            {
              id: "rum-1",
              text: "Whispers",
              truth: "true",
              visibility: "player-visible",
              epistemicStatus: "explicit",
              fieldVisibility: { truth: "player-visible" },
            },
          ],
        },
        // Disallowed on secrets
        {
          ...base,
          secrets: base.secrets.map((entry, idx) =>
            idx === 0
              ? { ...entry, fieldVisibility: { text: "gm-only" } }
              : entry,
          ),
        },
        // Disallowed on unresolved
        {
          ...base,
          unresolved: [
            {
              id: "unres-1",
              code: "UNKNOWN",
              message: "Unknown",
              epistemicStatus: "unresolved",
              fieldVisibility: { message: "gm-only" },
            },
          ],
        },
      ];
      for (const candidate of badCases) {
        expect(AdventureJsonV1Schema.safeParse(candidate).success).toBe(false);
        expect(Boolean(ajvValidate(candidate))).toBe(false);
      }
    });
  });
});
