import { describe, expect, it } from "vitest";
import {
  MAX_GENERATION_INPUT_CHARS,
  MAX_SERIALIZED_STATE_CHARS,
  buildAdventurePrompt,
  compactHotPromptState,
  parseAdventureSession,
} from "../src";
import {
  buildPromptRelevanceContext,
  prioritizeCustodyEntries,
} from "../src/prompt-relevance";
import { boundPromptState } from "../src/prompt-state";
import {
  emptyHiddenPatch,
  emptyVisiblePatch,
  now,
  scenario,
  session,
} from "./reducer-fixtures";

function build105TurnCourierSession() {
  const s = session();
  s.playerCharacter = {
    kind: "provisional",
    name: "Rowan",
    description: "A careful courier and investigator.",
  };
  s.currentPlaceId = "place-capital";
  s.places = [
    { id: "place-harbour", name: "Harbour Quay" },
    { id: "place-road", name: "King's Road" },
    { id: "place-capital", name: "Silvergate Archive" },
  ];
  s.turns = Array.from({ length: 105 }, (_, i) => ({
    id: `t-${i + 1}`,
    inputId: `in-${i + 1}`,
    sequence: i,
    playerAction: `Turn ${i + 1} action`,
    narration: `Turn ${i + 1} narration.`,
    visiblePatch: emptyVisiblePatch(),
    hiddenPatch: emptyHiddenPatch(),
    revealedSecretIds: [],
    sourceRecordIds: [],
    provisionalFactIds: [],
    committedAt: now,
  }));
  s.storySoFar = {
    text: "Rowan investigated the harbour guild, received the ratified compact, and travelled to Silvergate Archive.",
    throughSequence: 96,
    updatedAt: now,
  };
  // Put PC custody early, followed by 15 unrelated custody facts to exceed the 12-item cap.
  s.visibleState.knownFacts = [
    {
      id: "fact-compact-custody",
      text: "Rowan holds the certified copy of the ratified compact sealed for the Archivist.",
      source: "provisional",
      placeId: "place-capital",
    },
    ...Array.from({ length: 15 }, (_, i) => ({
      id: `fact-custody-${i}`,
      text: `Quartermaster ${i} holds crate #${i} in the warehouse.`,
      source: "provisional" as const,
      placeId: "place-harbour",
    })),
    {
      id: "fact-linked-evidence",
      text: `The harbour bell was rung twice before the forged dispatch left the quay: ${"e".repeat(260)}`,
      source: "provisional",
      placeId: "place-capital",
    },
    ...Array.from({ length: 43 }, (_, i) => ({
      id: `fact-noise-${i}`,
      text: `Unrelated tavern gossip #${i}: ${"n".repeat(420)}`,
      source: "provisional" as const,
      placeId: "place-capital",
    })),
  ];
  s.emergentThreads = [
    {
      id: "thread-compact",
      title: "Deliver the ratified compact",
      goal: "Hand the certified copy to the Archivist at Silvergate Archive.",
      status: "open",
      provenance: "play",
      topicTokens: ["compact", "harbour", "archivist"],
      linkedPlaceIds: ["place-capital"],
      linkedFactIds: ["fact-compact-custody", "fact-linked-evidence"],
      linkedPersonIds: [],
      linkedCommitmentIds: [],
      openQuestions: [],
      knownConsequences: [],
      gmOnlyDevelopments: [],
      createdAtTurnId: "t-12",
      updatedAtTurnId: "t-90",
      turnCount: 8,
    },
  ];
  // Put active hidden secrets BEFORE 20 newer revealed secrets to verify boundPromptState never drops hidden first.
  s.hiddenState.secrets = [
    {
      id: "secret-hidden-archivist",
      text: "The Archivist secretly forged the duplicate harbour seal.",
      status: "hidden",
      revealCondition: "Compare the wax stamp against the guild register.",
    },
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `secret-revealed-${i}`,
      text: `Already revealed note ${i}: ${"r".repeat(380)}`,
      status: "revealed" as const,
      revealedOnTurnId: `t-${i + 20}`,
    })),
  ];
  s.scenarioCollection = {
    version: 1,
    focusedScenarioId: "sc-main",
    items: [
      {
        ...scenario(),
        id: "sc-main",
        origin: { kind: "manual", manualId: "seed-main" },
        secretBindings: { truth: "truth-main", eventIds: {} },
        knowledge: "heard",
        status: "open",
      },
      ...Array.from({ length: 5 }, (_, i) => ({
        ...scenario(),
        id: `sc-cold-${i}`,
        origin: { kind: "manual" as const, manualId: `seed-cold-${i}` },
        secretBindings: { truth: `truth-cold-${i}`, eventIds: {} },
        knowledge: "heard" as const,
        status: "resolved" as const,
      })),
    ],
  };
  return parseAdventureSession(s);
}

describe("105-turn relevance-based working memory and compaction (#5202)", () => {
  it("matches PC custody by full custodian name when the 12-entry cap overflows", () => {
    const longSession = build105TurnCourierSession();
    longSession.playerCharacter = {
      kind: "provisional",
      name: "Ann",
      description: "A traveller.",
    };
    const baseContext = buildPromptRelevanceContext(longSession, "");
    const context = {
      ...baseContext,
      linkedFactIds: new Set(
        Array.from({ length: 11 }, (_, index) => `linked-${index}`),
      ),
    };
    const entries = [
      { item: "the sealed letter", custodian: "Ann" },
      ...Array.from({ length: 11 }, (_, index) => ({
        item: `unrelated item ${index}`,
        custodian: `Keeper ${index}`,
        factId: `linked-${index}`,
      })),
      { item: "a different item", custodian: "Annabelle" },
    ];

    const selected = prioritizeCustodyEntries(entries, context, 12);

    expect(selected).toContain(entries[0]);
    expect(selected).not.toContain(entries.at(-1));
  });

  it("keeps an older action-targeted active character through tight state pruning", () => {
    const longSession = build105TurnCourierSession();
    longSession.people = [
      {
        id: "person-mirelle",
        name: "Mirelle Vey",
        aliases: ["Mirelle"],
        linkedFactIds: [],
      },
    ];
    const targetedCharacter = {
      personId: "person-mirelle",
      text: `A witness waits by the archive door. ${"m".repeat(260)}`,
    };
    const otherCharacters = Array.from({ length: 19 }, (_, index) => ({
      personId: `person-${index}`,
      text: `Guard ${index}. ${"g".repeat(260)}`,
    }));
    longSession.visibleState.activeCharacters = [
      { id: "fact-mirelle", source: "provisional", ...targetedCharacter },
      ...otherCharacters.map((character, index) => ({
        id: `fact-guard-${index}`,
        source: "provisional" as const,
        ...character,
      })),
    ];
    const relevance = buildPromptRelevanceContext(
      longSession,
      "Ask Mirelle about the missing ledger.",
    );
    expect(relevance.actionTargetPersonIds).toEqual(
      new Set(["person-mirelle"]),
    );
    const state = {
      playerVisibleState: {
        activeCharacters: [targetedCharacter, ...otherCharacters],
      },
    };

    const bounded = boundPromptState(state, 2_000, relevance) as {
      playerVisibleState: { activeCharacters: Array<{ text: string }> };
    };

    expect(
      bounded.playerVisibleState.activeCharacters.some((character) =>
        character.text.startsWith("A witness waits"),
      ),
    ).toBe(true);
    expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(2_000);
  });

  it("does not resolve an ambiguous active-person name as an action target", () => {
    const longSession = build105TurnCourierSession();
    longSession.people = [
      {
        id: "person-mirelle-one",
        name: "Mirelle Vey",
        aliases: ["Mirelle"],
        linkedFactIds: [],
      },
      {
        id: "person-mirelle-two",
        name: "Mirelle Rook",
        aliases: ["Mirelle"],
        linkedFactIds: [],
      },
    ];
    longSession.visibleState.activeCharacters = longSession.people.map(
      (person) => ({
        id: `fact-${person.id}`,
        personId: person.id,
        text: "A witness waits by the archive door.",
        source: "provisional",
      }),
    );

    const relevance = buildPromptRelevanceContext(
      longSession,
      "Ask Mirelle about the missing ledger.",
    );

    expect(relevance.actionTargetPersonIds).toEqual(new Set());
  });

  it("preserves PC custody, active hidden secrets, and linked evidence within budget at 105 turns", () => {
    const longSession = build105TurnCourierSession();
    const beforeSnapshot = JSON.stringify(longSession);

    const prompt = buildAdventurePrompt({
      session: longSession,
      phase: "play",
      playerAction:
        "Who holds the ratified compact and what did the harbour bell mean?",
      anchors: [],
      relevant: [],
    });

    expect(JSON.stringify(longSession)).toBe(beforeSnapshot);
    expect(prompt.serialized.length).toBeLessThanOrEqual(
      MAX_GENERATION_INPUT_CHARS,
    );

    const parsed = JSON.parse(prompt.serialized) as {
      state: {
        playerVisibleState: {
          establishedCustody?: Array<{ item: string; custodian: string }>;
          knownFacts: Array<{ id: string; text: string }>;
        };
        "GM-ONLY state": {
          secrets: Array<{ id: string; status: string }>;
        };
      };
    };

    expect(JSON.stringify(parsed.state).length).toBeLessThanOrEqual(
      MAX_SERIALIZED_STATE_CHARS,
    );

    // PC courier custody is prioritized even with 16+ custody entries.
    const custody = parsed.state.playerVisibleState.establishedCustody ?? [];
    expect(custody.length).toBeLessThanOrEqual(12);
    expect(
      custody.some(
        (c) =>
          c.custodian === "Rowan" &&
          c.item.toLowerCase().includes("ratified compact"),
      ),
    ).toBe(true);

    // Older linked evidence stays full (not clipped) under hot compaction.
    const linked = parsed.state.playerVisibleState.knownFacts.find(
      (f) => f.id === "fact-linked-evidence",
    );
    expect(linked).toBeDefined();
    expect(linked?.text.endsWith("…")).toBe(false);

    // Active hidden secrets are never dropped before revealed secrets.
    expect(
      parsed.state["GM-ONLY state"].secrets.some(
        (s) => s.id === "secret-hidden-archivist" && s.status === "hidden",
      ),
    ).toBe(true);
  });

  it("is idempotent under compactHotPromptState and protects hidden secrets under tight boundPromptState", () => {
    const longSession = build105TurnCourierSession();
    const relevance = buildPromptRelevanceContext(
      longSession,
      "Ask the Archivist about the compact.",
    );
    const once = compactHotPromptState(
      {
        playerVisibleState: longSession.visibleState,
        "GM-ONLY state": longSession.hiddenState,
        provisionalFacts: longSession.provisionalFacts,
      },
      undefined,
      undefined,
      relevance,
    );
    const twice = compactHotPromptState(once, undefined, undefined, relevance);
    expect(twice).toEqual(once);

    const tightlyBounded = boundPromptState(
      {
        playerVisibleState: { knownFacts: longSession.visibleState.knownFacts },
        "GM-ONLY state": longSession.hiddenState,
      },
      6_000,
      relevance,
    ) as {
      "GM-ONLY state": { secrets: Array<{ id: string; status: string }> };
    };
    expect(
      tightlyBounded["GM-ONLY state"].secrets.some(
        (s) => s.id === "secret-hidden-archivist",
      ),
    ).toBe(true);
  });

  it("ignores articles and prepositions in name/alias tokens when resolving actionTargetPersonIds under tight bounds", () => {
    const s = build105TurnCourierSession();
    s.people = [
      {
        id: "person-mirelle",
        name: "Mirelle",
        aliases: [],
        source: "play",
        firstSeenTurnId: "t-1",
      },
      {
        id: "person-barnaby",
        name: "Barnaby the Shepherd",
        aliases: ["Barnaby", "the", "Shepherd"],
        source: "play",
        firstSeenTurnId: "t-2",
      },
    ];
    s.visibleState.activeCharacters = [
      {
        id: "ac-mirelle",
        personId: "person-mirelle",
        text: "A quiet clerk sorting ledgers.",
        source: "provisional",
      },
      ...Array.from({ length: 18 }, (_, i) => ({
        id: `ac-filler-${i}`,
        text: `Bystander ${i}: ${"b".repeat(320)}`,
        source: "provisional" as const,
      })),
      {
        id: "ac-barnaby",
        personId: "person-barnaby",
        text: "Leaning on a crook by the doorway.",
        source: "provisional",
      },
    ];
    const parsed = parseAdventureSession(s);
    const relevance = buildPromptRelevanceContext(
      parsed,
      "Ask Mirelle about the missing ledger.",
    );
    expect([...relevance.actionTargetPersonIds]).toEqual(["person-mirelle"]);

    const tightlyBounded = boundPromptState(
      {
        playerVisibleState: {
          activeCharacters: parsed.visibleState.activeCharacters,
        },
      },
      2_000,
      relevance,
    ) as {
      playerVisibleState: {
        activeCharacters: Array<{ id: string; personId?: string }>;
      };
    };
    expect(
      tightlyBounded.playerVisibleState.activeCharacters.some(
        (c) => c.personId === "person-mirelle",
      ),
    ).toBe(true);
  });
});
