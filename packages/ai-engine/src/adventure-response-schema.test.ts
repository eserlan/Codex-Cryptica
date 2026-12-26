import { describe, expect, it } from "vitest";
import { turnProposalSchema } from "@codex/adventure-engine";
import {
  adventureTurnResponseSchema,
  buildAdventureContentInput,
  formatAdventureTurnResponseSchemaContract,
  isInvalidAdventureResponse,
  parseAdventureResponse,
} from "./adventure-response-schema";
import { completeResponse } from "./adventure-generation.test-fixtures";

describe("adventure structured response contract", () => {
  it("distinguishes repairable validation failures from provider errors", () => {
    expect(
      isInvalidAdventureResponse(new Error("invalid-adventure-response")),
    ).toBe(true);
    expect(isInvalidAdventureResponse(new Error("provider-failed"))).toBe(
      false,
    );
    expect(isInvalidAdventureResponse("invalid-adventure-response")).toBe(
      false,
    );
  });
  it("supplies the same schema for buffered and streamed content", () => {
    expect(buildAdventureContentInput("prompt")).toEqual({
      contents: [{ role: "user", parts: [{ text: "prompt" }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: adventureTurnResponseSchema,
      },
    });
    expect("reasoningEffort" in buildAdventureContentInput("prompt")).toBe(
      false,
    );
    expect(buildAdventureContentInput("prompt", "medium")).toEqual({
      contents: [{ role: "user", parts: [{ text: "prompt" }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: adventureTurnResponseSchema,
      },
      reasoningEffort: "medium",
    });
    expect(
      adventureTurnResponseSchema.oneOf.map(
        (schema) => schema.properties.kind.enum[0],
      ),
    ).toEqual(["complete", "roll-required"]);
    const [completeSchema, rollSchema] = adventureTurnResponseSchema.oneOf;
    expect(completeSchema.propertyOrdering.indexOf("hiddenPatch")).toBeLessThan(
      completeSchema.propertyOrdering.indexOf("narration"),
    );
    expect(
      completeSchema.propertyOrdering.indexOf("revealSecretIds"),
    ).toBeLessThan(completeSchema.propertyOrdering.indexOf("narration"));
    expect(rollSchema.propertyOrdering.indexOf("kind")).toBeLessThan(
      rollSchema.propertyOrdering.indexOf("setupNarration"),
    );
  });

  it("parses complete and roll-required proposals", () => {
    expect(parseAdventureResponse(completeResponse)).toMatchObject({
      kind: "complete",
      narration: "The road opens.",
    });
    expect(
      parseAdventureResponse(
        JSON.stringify({
          kind: "roll-required",
          uncertainty: "Can you cross?",
          stakes: "A fall",
          sourceRecordIds: [],
        }),
      ),
    ).toMatchObject({ kind: "roll-required" });
  });

  it("offers an optional packageSceneId in the complete visible patch", () => {
    const visiblePatch =
      adventureTurnResponseSchema.oneOf[0].properties.visiblePatch;
    expect(visiblePatch.properties.packageSceneId).toBeDefined();
    expect(visiblePatch.required).not.toContain("packageSceneId");
    const base = JSON.parse(completeResponse) as {
      visiblePatch: Record<string, unknown>;
    };
    expect(parseAdventureResponse(completeResponse)).toMatchObject({
      kind: "complete",
    });
    expect(
      parseAdventureResponse(
        JSON.stringify({
          ...base,
          visiblePatch: { ...base.visiblePatch, packageSceneId: "scene-2" },
        }),
      ),
    ).toMatchObject({ visiblePatch: { packageSceneId: "scene-2" } });
  });

  it("offers optional bounded packageEvents", () => {
    const complete = adventureTurnResponseSchema.oneOf[0];
    expect(complete.properties.packageEvents.maxItems).toBe(8);
    expect(complete.properties.packageEvents.items.additionalProperties).toBe(
      false,
    );
    expect(complete.required).not.toContain("packageEvents");
    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const event = {
      recordId: "enc-1",
      kind: "encounter",
      to: "resolved",
      certainty: "confirmed",
      note: "Done.",
    };
    const parse = (packageEvents: unknown) =>
      parseAdventureResponse(JSON.stringify({ ...base, packageEvents }));
    expect(parseAdventureResponse(completeResponse)).toMatchObject({
      kind: "complete",
    });
    expect(parse([event])).toMatchObject({ packageEvents: [event] });
    expect(() => parse(Array(9).fill(event))).toThrow(
      "invalid-adventure-response",
    );
    expect(() => parse([{ ...event, id: "x" }])).toThrow(
      "invalid-adventure-response",
    );
  });

  it("offers optional bounded causalCommitments", () => {
    const complete = adventureTurnResponseSchema.oneOf[0];
    expect(complete.properties.causalCommitments.maxItems).toBe(4);
    expect(complete.required).not.toContain("causalCommitments");
    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const entry = {
      kind: "motive",
      commitmentClass: "supporting-explanation",
      subject: "Mara",
      summary: "Guides travellers to fund the mill repairs.",
    };
    const parse = (causalCommitments: unknown) =>
      parseAdventureResponse(JSON.stringify({ ...base, causalCommitments }));
    expect(parse([entry])).toMatchObject({ causalCommitments: [entry] });
    expect(() => parse(Array(5).fill(entry))).toThrow(
      "invalid-adventure-response",
    );
    expect(() => parse([{ ...entry, kind: "unknown" }])).toThrow(
      "invalid-adventure-response",
    );
  });

  it("offers optional bounded actorEvents", () => {
    const complete = adventureTurnResponseSchema.oneOf[0];
    expect(complete.properties.actorEvents.maxItems).toBe(8);
    expect(complete.required).not.toContain("actorEvents");
    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const event = {
      actorId: "actor-maren-holt",
      status: "present",
      disposition: "hostile",
      fact: "Refused to talk.",
      certainty: "confirmed",
      note: "Maren turned hostile.",
    };
    const parse = (actorEvents: unknown) =>
      parseAdventureResponse(JSON.stringify({ ...base, actorEvents }));
    expect(parse([event])).toMatchObject({ actorEvents: [event] });
    expect(() => parse(Array(9).fill(event))).toThrow(
      "invalid-adventure-response",
    );
    expect(() => parse([{ ...event, id: "x" }])).toThrow(
      "invalid-adventure-response",
    );
    expect(() => parse([{ ...event, disposition: "angry" }])).toThrow(
      "invalid-adventure-response",
    );
    expect(() => parse([{ ...event, status: "unknown" }])).toThrow(
      "invalid-adventure-response",
    );
  });

  it("accepts optional bounded sceneTransition/personRefs and rejects oversized arrays", () => {
    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    expect(
      parseAdventureResponse(
        JSON.stringify({
          ...base,
          personRefs: ["person-1"],
          sceneTransition: { sceneId: "scene-1", title: "Harbour" },
          moveTo: { name: "Kettleford Mill", cues: ["river", "village"] },
          placeCues: ["market", "busy"],
        }),
      ),
    ).toMatchObject({
      kind: "complete",
      moveTo: { name: "Kettleford Mill", cues: ["river", "village"] },
      placeCues: ["market", "busy"],
    });
    const completeProps = adventureTurnResponseSchema.oneOf[0]
      .properties as unknown as {
      placeCues?: unknown;
      moveTo: { properties: { cues?: unknown } };
      visiblePatch: {
        properties: {
          activeCharacters: {
            properties: {
              add: { items: { properties: { cues?: unknown } } };
              update: { items: { properties: { cues?: unknown } } };
            };
          };
        };
      };
    };
    expect(completeProps.placeCues).toBeDefined();
    expect(completeProps.moveTo.properties.cues).toBeDefined();
    expect(
      completeProps.visiblePatch.properties.activeCharacters.properties.add
        .items.properties.cues,
    ).toBeDefined();
    expect(
      completeProps.visiblePatch.properties.activeCharacters.properties.update
        .items.properties.cues,
    ).toBeDefined();
    expect(() =>
      parseAdventureResponse(
        JSON.stringify({
          ...base,
          personRefs: Array.from({ length: 9 }, (_, i) => `p-${i}`),
        }),
      ),
    ).toThrow("invalid-adventure-response");
  });

  it.each(["not-json", '{"kind":"complete"}', '{"kind":"unknown"}'])(
    "rejects malformed or incomplete output: %s",
    (text) => {
      expect(() => parseAdventureResponse(text)).toThrow(
        "invalid-adventure-response",
      );
    },
  );
});

it("exposes sixteen visual cues for both NPC patch paths and scene context", () => {
  const visible =
    adventureTurnResponseSchema.oneOf[0].properties.visiblePatch.properties;
  const expected = {
    type: "array",
    maxItems: 16,
    items: { type: "string", minLength: 1, maxLength: 40 },
  };
  expect(visible.activeCharacters.properties.add.items).toMatchObject({
    properties: { cues: expected },
  });
  expect(visible.activeCharacters.properties.update.items).toMatchObject({
    properties: { cues: expected },
  });
  expect(visible.situation.anyOf[0]).toMatchObject({
    properties: { cues: expected },
  });
  expect(visible.location.anyOf[0]).toMatchObject({
    properties: { cues: expected },
  });
});

it("exposes the optional shared creature/NPC discriminator on active character add and update only", () => {
  const visible =
    adventureTurnResponseSchema.oneOf[0].properties.visiblePatch.properties;
  const expected = { type: "string", enum: ["npc", "monster"] };
  for (const item of [
    visible.activeCharacters.properties.add.items,
    visible.activeCharacters.properties.update.items,
  ]) {
    expect(item).toMatchObject({ properties: { visualSubject: expected } });
    expect(item).not.toMatchObject({
      required: expect.arrayContaining(["visualSubject"]),
    });
  }
  expect(visible.situation.anyOf[0]).not.toMatchObject({
    properties: { visualSubject: expected },
  });
});

it("exposes a bounded optional event only for visible situations and parses explicit clear", () => {
  const visible =
    adventureTurnResponseSchema.oneOf[0].properties.visiblePatch.properties;
  expect(visible.situation.anyOf[0].properties.sceneEvent).toEqual({
    anyOf: [{ type: "string", minLength: 1, maxLength: 40 }, { type: "null" }],
  });
  expect(visible.location.anyOf[0].properties).not.toHaveProperty("sceneEvent");
  for (const sceneEvent of ["ritual", null]) {
    const input = JSON.parse(completeResponse);
    input.visiblePatch.situation = {
      text: "A visible situation.",
      source: "provisional",
      sceneEvent,
    };
    expect(parseAdventureResponse(JSON.stringify(input))).toMatchObject({
      visiblePatch: { situation: { sceneEvent } },
    });
  }
});

const INVALID_PATCH_NORMALIZATION_CASES: ReadonlyArray<[string, string]> = [
  ["empty complete object", JSON.stringify({ kind: "complete" })],
  [
    "blank narration with empty visiblePatch",
    JSON.stringify({
      kind: "complete",
      narration: "   ",
      visiblePatch: {},
    }),
  ],
  ["empty roll-required object", JSON.stringify({ kind: "roll-required" })],
  ["non-object root null", "null"],
  ["non-object root array", "[]"],
  [
    "null visiblePatch",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: null,
    }),
  ],
  [
    "null visiblePatch.objectives",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: { objectives: null },
    }),
  ],
  [
    "string visiblePatch.objectives",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: { objectives: "bad" },
    }),
  ],
  [
    "array visiblePatch.objectives",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: { objectives: [] },
    }),
  ],
  [
    "malformed partial collection patch add field",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: { objectives: { add: "bad" } },
    }),
  ],
  [
    "null hiddenPatch",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      hiddenPatch: null,
    }),
  ],
  [
    "string hiddenPatch",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      hiddenPatch: "bad",
    }),
  ],
  [
    "null hiddenPatch.secrets",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      hiddenPatch: { secrets: null },
    }),
  ],
  [
    "string revealSecretIds",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      revealSecretIds: "bad",
    }),
  ],
  [
    "string provisionalFacts",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      provisionalFacts: "bad",
    }),
  ],
  [
    "string sourceRecordIds on complete",
    JSON.stringify({
      kind: "complete",
      narration: "The door swings wide.",
      visiblePatch: {},
      sourceRecordIds: "bad",
    }),
  ],
  [
    "string sourceRecordIds on roll-required",
    JSON.stringify({
      kind: "roll-required",
      uncertainty: "Can you leap the gap?",
      stakes: "A hard landing.",
      sourceRecordIds: "bad",
    }),
  ],
];

function expectInvalidWithHint(text: string) {
  let caught: unknown;
  try {
    parseAdventureResponse(text);
  } catch (error) {
    caught = error;
  }
  expect(isInvalidAdventureResponse(caught)).toBe(true);
  expect(
    isInvalidAdventureResponse(caught)
      ? (caught.validationHint?.trim().length ?? 0)
      : 0,
  ).toBeGreaterThan(0);
}

describe("response patch normalization", () => {
  const emptyPatch = { add: [], update: [], removeIds: [] };

  it("fills omitted visiblePatch.objectives and visiblePatch.activeCharacters while preserving sibling keys", () => {
    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const visiblePatch = {
      ...(base.visiblePatch as Record<string, unknown>),
    };
    delete visiblePatch.objectives;
    delete visiblePatch.activeCharacters;
    visiblePatch.packageSceneId = "scene-mill";
    visiblePatch.location = { text: "Kettleford Mill", source: "canonical" };
    visiblePatch.situation = null;

    const parsed = parseAdventureResponse(
      JSON.stringify({
        ...base,
        visiblePatch,
      }),
    );

    expect(parsed).toMatchObject({
      kind: "complete",
      visiblePatch: {
        packageSceneId: "scene-mill",
        location: { text: "Kettleford Mill", source: "canonical" },
        situation: null,
        objectives: emptyPatch,
        activeCharacters: emptyPatch,
        knownFacts: emptyPatch,
        relationships: emptyPatch,
      },
    });
  });

  it("fills omitted partial collection patch arrays, omitted hiddenPatch, and omitted empty metadata arrays", () => {
    const parsed = parseAdventureResponse(
      JSON.stringify({
        kind: "complete",
        narration: "Rain lashes the mill wheel.",
        visiblePatch: {
          knownFacts: {
            add: [
              { text: "The sluice gate is jammed.", source: "provisional" },
            ],
          },
        },
      }),
    );

    expect(parsed).toEqual({
      kind: "complete",
      narration: "Rain lashes the mill wheel.",
      visiblePatch: {
        objectives: emptyPatch,
        activeCharacters: emptyPatch,
        knownFacts: {
          add: [{ text: "The sluice gate is jammed.", source: "provisional" }],
          update: [],
          removeIds: [],
        },
        relationships: emptyPatch,
      },
      hiddenPatch: {
        secrets: emptyPatch,
        gmThreads: emptyPatch,
      },
      revealSecretIds: [],
      provisionalFacts: [],
      sourceRecordIds: [],
    });
  });
});

describe("response patch normalization edge cases", () => {
  const emptyPatch = { add: [], update: [], removeIds: [] };

  it("fills omitted buckets inside a partial hiddenPatch object", () => {
    const parsed = parseAdventureResponse(
      JSON.stringify({
        kind: "complete",
        narration: "The clerk glances toward the locked ledger.",
        visiblePatch: {},
        hiddenPatch: {
          secrets: {
            add: [{ text: "The clerk forged the tally.", status: "hidden" }],
          },
        },
      }),
    );

    expect(parsed).toMatchObject({
      kind: "complete",
      hiddenPatch: {
        secrets: {
          add: [{ text: "The clerk forged the tally.", status: "hidden" }],
          update: [],
          removeIds: [],
        },
        gmThreads: emptyPatch,
      },
    });
  });

  it("defaults omitted sourceRecordIds on roll-required proposals", () => {
    expect(
      parseAdventureResponse(
        JSON.stringify({
          kind: "roll-required",
          uncertainty: "Can you wrench open the jammed sluice?",
          stakes: "The wheel splinters if you slip.",
        }),
      ),
    ).toEqual({
      kind: "roll-required",
      uncertainty: "Can you wrench open the jammed sluice?",
      stakes: "The wheel splinters if you slip.",
      sourceRecordIds: [],
    });
  });

  it.each(INVALID_PATCH_NORMALIZATION_CASES)(
    "still rejects %s with invalid-adventure-response and a non-empty validationHint",
    (_label, input) => {
      expectInvalidWithHint(input);
    },
  );

  it("formats a compact TypeScript schema contract and prunes mode-only fields contextually", () => {
    const full = formatAdventureTurnResponseSchemaContract();
    expect(full.length).toBeLessThan(4_500);
    expect(full).toContain("type CompleteTurn = {");
    expect(full).toContain("type RollRequired = {");
    expect(full).toContain("type Response = CompleteTurn | RollRequired;");
    expect(full).toContain("packageEvents?:");
    expect(full).toContain("actorEvents?:");
    expect(full).toContain("causalCommitments?:");
    expect(full).toContain("threadOutcomes?:");

    const minimal = formatAdventureTurnResponseSchemaContract({
      phase: "roll-resolution",
      hasPackage: false,
      directorEnabled: false,
      hasScenariosOrThreads: false,
    });
    expect(minimal.length).toBeLessThan(3_000);
    expect(minimal).toContain("type Response = CompleteTurn;");
    expect(minimal).not.toContain("type RollRequired");
    expect(minimal).not.toContain("packageEvents?:");
    expect(minimal).not.toContain("actorEvents?:");
    expect(minimal).not.toContain("packageSceneId?:");
    expect(minimal).not.toContain("causalCommitments?:");
    expect(minimal).not.toContain("threadOutcomes?:");
  });

  it("offers ESSER checks and Strike declarations only to ESSER vaults", () => {
    const plain = formatAdventureTurnResponseSchemaContract();
    expect(plain).not.toContain("esserCheck");
    expect(plain).not.toContain("esserStrikes");
    const esser = formatAdventureTurnResponseSchemaContract({ esser: true });
    expect(esser).toContain("esserCheck?:");
    expect(esser).toContain("esserStrikes?:");
    // The model is never offered a field for dice results or bonuses of its own.
    expect(esser).not.toMatch(/esserRoll|roll:\s*number|total:\s*number/);
    const resolution = formatAdventureTurnResponseSchemaContract({
      esser: true,
      phase: "roll-resolution",
    });
    expect(resolution).not.toContain("esserCheck?:");
    expect(resolution).toContain("esserStrikes?:");
  });

  it("never requires ESSER-only fields in the static response schema", () => {
    for (const variant of adventureTurnResponseSchema.oneOf) {
      const required = (variant as { required?: readonly string[] }).required;
      expect(required ?? []).not.toContain("esserCheck");
      expect(required ?? []).not.toContain("esserStrikes");
    }
  });

  it("preserves escaped paragraph breaks alongside structured fields in parseAdventureResponse", () => {
    const narration = [
      '"Bring the petition to the west gate before dusk," the guard says, tapping the wax seal.',
      "He glances across the square at Ildra, who watches from beside the salt carts.",
      '"The sergeant signs the outer tally first. Without that mark, the ledger room stays shut."',
      '"And if the clerk is already inside?" the clerk calls back from the courthouse steps.',
    ].join("\n\n");
    const suggestedActions = [
      "Walk to the west gate.",
      "Speak with Ildra by the salt carts.",
      "Approach the clerk on the steps.",
    ];
    const parsed = parseAdventureResponse(
      JSON.stringify({
        kind: "complete",
        narration,
        visiblePatch: {
          knownFacts: {
            add: [
              {
                text: "Petitions require the sergeant's mark at the west gate.",
                source: "provisional",
              },
            ],
          },
        },
        suggestedActions,
      }),
    );

    expect(parsed.kind).toBe("complete");
    if (parsed.kind === "complete") {
      expect(parsed.narration).toBe(narration);
      expect(parsed.narration.split("\n\n")).toHaveLength(4);
      expect(parsed.visiblePatch.knownFacts.add).toEqual([
        {
          text: "Petitions require the sergeant's mark at the west gate.",
          source: "provisional",
        },
      ]);
      expect(parsed.suggestedActions).toEqual(suggestedActions);
    }
  });

  it("keeps custodyUpdates in 3-way lockstep across turnProposalSchema, adventureTurnResponseSchema, and contract formatter", () => {
    const completeJsonSchema = adventureTurnResponseSchema.oneOf[0];
    const custodySchema = completeJsonSchema.properties.custodyUpdates;
    expect(completeJsonSchema.required).not.toContain("custodyUpdates");
    expect(custodySchema.maxItems).toBe(8);
    expect(custodySchema.items).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["item", "action", "visibility"],
      properties: {
        item: { type: "string", minLength: 1, maxLength: 120 },
        action: { type: "string", enum: ["set", "clear"] },
        custodian: { type: "string", minLength: 1, maxLength: 120 },
        visibility: { type: "string", enum: ["player-visible", "gm-only"] },
      },
    });
    const order = completeJsonSchema.propertyOrdering;
    expect(order.indexOf("custodyUpdates")).toBeGreaterThan(
      order.indexOf("provisionalFacts"),
    );
    expect(order.indexOf("custodyUpdates")).toBeLessThan(
      order.indexOf("sourceRecordIds"),
    );

    const full = formatAdventureTurnResponseSchemaContract();
    const minimal = formatAdventureTurnResponseSchemaContract({
      phase: "roll-resolution",
      hasPackage: false,
      directorEnabled: false,
      hasScenariosOrThreads: false,
    });
    const expectedLine =
      'custodyUpdates?: Array<{ item: string /* <=120 */; action: "set" | "clear"; custodian?: string /* <=120 */; visibility: "player-visible" | "gm-only" }>; // <=8';
    expect(full).toContain(expectedLine);
    expect(minimal).toContain(expectedLine);
    expect(full.length).toBeLessThan(4_500);
    expect(minimal.length).toBeLessThan(3_000);

    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const validUpdates = [
      {
        item: "brass testimony seal",
        action: "set",
        custodian: "Envoy Mara",
        visibility: "player-visible",
      },
      {
        item: "obsidian crown",
        action: "clear",
        visibility: "gm-only",
      },
    ];
    expect(
      turnProposalSchema.parse({ ...base, custodyUpdates: validUpdates }),
    ).toMatchObject({
      custodyUpdates: validUpdates,
    });
    expect(
      parseAdventureResponse(
        JSON.stringify({ ...base, custodyUpdates: validUpdates }),
      ),
    ).toMatchObject({ custodyUpdates: validUpdates });

    for (const invalid of [
      Array(9).fill(validUpdates[0]),
      [{ ...validUpdates[0], extra: "nope" }],
      [{ ...validUpdates[0], action: "transfer" }],
      [{ ...validUpdates[0], visibility: "public" }],
      [{ ...validUpdates[0], item: "x".repeat(121) }],
      [{ ...validUpdates[0], custodian: "x".repeat(121) }],
    ]) {
      expect(() =>
        parseAdventureResponse(
          JSON.stringify({ ...base, custodyUpdates: invalid }),
        ),
      ).toThrow("invalid-adventure-response");
    }
  });

  it("keeps clockAdvance in 3-way lockstep and gates its contract line behind hasEventClock", () => {
    const completeJsonSchema = adventureTurnResponseSchema.oneOf[0];
    expect(completeJsonSchema.required).not.toContain("clockAdvance");
    expect(completeJsonSchema.properties.clockAdvance).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["steps", "cause"],
      properties: {
        steps: { type: "integer", minimum: 1, maximum: 4 },
        cause: { type: "string", minLength: 1, maxLength: 240 },
      },
    });
    const order = completeJsonSchema.propertyOrdering;
    expect(order.indexOf("clockAdvance")).toBeLessThan(
      order.indexOf("narration"),
    );

    const withoutClock = formatAdventureTurnResponseSchemaContract();
    const withClock = formatAdventureTurnResponseSchemaContract({
      hasEventClock: true,
    });
    const minimal = formatAdventureTurnResponseSchemaContract({
      phase: "roll-resolution",
      hasPackage: false,
      directorEnabled: false,
      hasScenariosOrThreads: false,
      hasEventClock: false,
    });
    const expectedLine =
      "  clockAdvance?: { steps: number /* int 1..4 */; cause: string /* <=240 */ };";
    expect(withoutClock).not.toContain("clockAdvance?:");
    expect(withClock).toContain(expectedLine);
    expect(withClock.length).toBeLessThan(4_500);
    expect(minimal.length).toBeLessThan(3_000);

    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    const validAdvance = { steps: 2, cause: "A floodgate ruptures." };
    expect(
      turnProposalSchema.parse({ ...base, clockAdvance: validAdvance }),
    ).toMatchObject({ clockAdvance: validAdvance });
    expect(
      parseAdventureResponse(
        JSON.stringify({ ...base, clockAdvance: validAdvance }),
      ),
    ).toMatchObject({ clockAdvance: validAdvance });

    for (const invalid of [
      { steps: 0, cause: "Too small" },
      { steps: 5, cause: "Too big" },
      { steps: 1.5, cause: "Not integer" },
      { steps: 1, cause: "" },
      { steps: 1, cause: "x".repeat(241) },
      { steps: 1, cause: "Valid", extra: true },
    ]) {
      expect(() =>
        parseAdventureResponse(
          JSON.stringify({ ...base, clockAdvance: invalid }),
        ),
      ).toThrow("invalid-adventure-response");
    }
  });

  it("keeps reachedEndingId in 3-way lockstep, gates behind hasPackage, and respects combined char budgets", () => {
    const completeJsonSchema = adventureTurnResponseSchema.oneOf[0];
    expect(completeJsonSchema.required).not.toContain("reachedEndingId");
    expect(completeJsonSchema.properties.reachedEndingId).toEqual({
      type: "string",
      minLength: 1,
    });
    const order = completeJsonSchema.propertyOrdering;
    expect(order.indexOf("reachedEndingId")).toBeGreaterThan(
      order.indexOf("threadOutcomes"),
    );
    expect(order.indexOf("reachedEndingId")).toBeLessThan(
      order.indexOf("narration"),
    );

    const withoutPackage = formatAdventureTurnResponseSchemaContract({
      hasPackage: false,
    });
    const withPackage = formatAdventureTurnResponseSchemaContract({
      hasPackage: true,
    });
    expect(withoutPackage).not.toContain("reachedEndingId?:");
    expect(withPackage).toContain("  reachedEndingId?: Id;");

    const fullCombined = formatAdventureTurnResponseSchemaContract({
      hasPackage: true,
      hasEventClock: true,
      esser: true,
    });
    const minimal = formatAdventureTurnResponseSchemaContract({
      phase: "roll-resolution",
      hasPackage: false,
      directorEnabled: false,
      hasScenariosOrThreads: false,
      hasEventClock: false,
    });
    expect(fullCombined.length).toBeLessThan(4_500);
    expect(minimal.length).toBeLessThan(3_000);
    expect(minimal).not.toContain("reachedEndingId?:");

    const base = JSON.parse(completeResponse) as Record<string, unknown>;
    expect(
      turnProposalSchema.parse({ ...base, reachedEndingId: "ending-restored" }),
    ).toMatchObject({ reachedEndingId: "ending-restored" });
    expect(
      parseAdventureResponse(
        JSON.stringify({ ...base, reachedEndingId: "ending-restored" }),
      ),
    ).toMatchObject({ reachedEndingId: "ending-restored" });

    expect(() =>
      parseAdventureResponse(JSON.stringify({ ...base, reachedEndingId: "" })),
    ).toThrow("invalid-adventure-response");
    expect(() =>
      turnProposalSchema.parse({ ...base, reachedEndingId: "" }),
    ).toThrow();
  });
});
