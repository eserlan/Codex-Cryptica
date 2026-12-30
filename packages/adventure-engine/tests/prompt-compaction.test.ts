import { describe, expect, it } from "vitest";
import {
  MAX_GENERATION_INPUT_CHARS,
  MAX_SERIALIZED_STATE_CHARS,
  boundPromptState,
  buildAdventurePrompt,
  compactHotPromptState,
  parseAdventureSession,
} from "../src";
import { now, scenario, session } from "./reducer-fixtures";

const EMPTY_BUCKET = { add: [], update: [], removeIds: [] };

function buildLongInvestigationSession() {
  const s = session();
  s.visibleState.knownFacts = Array.from({ length: 60 }, (_, i) => ({
    id: `fact-${i}`,
    text: `Witness ${i} testified about the ledger discrepancy in district ${i % 5}: ${"x".repeat(420)}`,
    source: "provisional" as const,
  }));
  s.visibleState.objectives = Array.from({ length: 20 }, (_, i) => ({
    id: `obj-${i}`,
    text: `Objective ${i}: ${"y".repeat(320)}`,
    source: "provisional" as const,
  }));
  s.hiddenState.secrets = Array.from({ length: 40 }, (_, i) => ({
    id: `secret-${i}`,
    text: `Secret ${i}: ${"s".repeat(420)}`,
    revealCondition: `Condition ${i}: ${"c".repeat(200)}`,
    status: i < 30 ? ("revealed" as const) : ("hidden" as const),
    ...(i < 30 ? { revealedOnTurnId: `turn-${i}` } : {}),
  }));
  s.scenarioCollection = {
    version: 1,
    focusedScenarioId: "scenario-active",
    items: [
      {
        ...scenario(),
        id: "scenario-active",
        status: "open",
        knowledge: "heard",
        secretBindings: { truth: "truth-active", eventIds: {} },
        revealedSecretIds: [],
        events: Array.from({ length: 24 }, (_, i) => ({
          id: `ev-a-${i}`,
          kind: "discovery" as const,
          visibility: "player" as const,
          text: `Active event ${i}: ${"e".repeat(260)}`,
          at: now,
        })),
      },
      ...Array.from({ length: 5 }, (_, idx) => ({
        ...scenario(),
        id: `scenario-cold-${idx}`,
        status: idx % 2 === 0 ? ("resolved" as const) : ("abandoned" as const),
        knowledge: "heard" as const,
        secretBindings: { truth: `truth-cold-${idx}`, eventIds: {} },
        revealedSecretIds: [],
        events: Array.from({ length: 20 }, (_, i) => ({
          id: `ev-c-${idx}-${i}`,
          kind: "discovery" as const,
          visibility: "player" as const,
          text: `Cold event ${idx}-${i}: ${"z".repeat(240)}`,
          at: now,
        })),
      })),
    ],
  };
  s.turns = Array.from({ length: 105 }, (_, i) => ({
    id: `turn-${i}`,
    inputId: `input-${i}`,
    sequence: i,
    playerAction: `Investigate clue ${i}`,
    narration: `You uncover detail ${i}.`,
    visiblePatch: {
      objectives: EMPTY_BUCKET,
      activeCharacters: EMPTY_BUCKET,
      knownFacts: EMPTY_BUCKET,
      relationships: EMPTY_BUCKET,
    },
    hiddenPatch: {
      secrets: EMPTY_BUCKET,
      gmThreads: EMPTY_BUCKET,
    },
    revealedSecretIds: [],
    sourceRecordIds: [],
    provisionalFactIds: [],
    committedAt: now,
  }));
  return s;
}

describe("prompt-compaction (#5204)", () => {
  it("keeps a 100+ turn investigation within MAX_SERIALIZED_STATE_CHARS without mutating durable state", () => {
    const longSession = buildLongInvestigationSession();
    const before = structuredClone(longSession);
    expect(parseAdventureSession(longSession)).toEqual(longSession);

    const prompt = buildAdventurePrompt({
      session: longSession,
      phase: "play",
      playerAction: "Inspect the final ledger",
      anchors: [],
      relevant: [],
    });

    expect(prompt.state.length).toBeLessThanOrEqual(MAX_SERIALIZED_STATE_CHARS);
    expect(prompt.serialized.length).toBeLessThanOrEqual(
      MAX_GENERATION_INPUT_CHARS,
    );
    expect(prompt.serialized).toContain("Inspect the final ledger");
    // Durable session remains untouched and lossless
    expect(longSession).toEqual(before);
    // Active hidden secrets stay intact while cold scenario prose is compacted
    expect(prompt.state).toContain("secret-39");
    // Cold candidate scenarios retain baselineTruth, secretBindings, and structured playerVisible
    expect(prompt.state).toContain("truth-cold-0");
    expect(prompt.state).toContain(scenario().gmOnly.truth);
    const parsedLongState = JSON.parse(prompt.state) as {
      playerScenarios: {
        items: Array<{
          id: string;
          playerVisible?: { rumour?: string; lead?: string };
        }>;
      };
    };
    const coldPlayerScenario = parsedLongState.playerScenarios.items.find(
      (item) => item.id === "scenario-cold-0",
    );
    expect(coldPlayerScenario?.playerVisible?.rumour).toBe(
      scenario().playerVisible.rumour,
    );
    expect(coldPlayerScenario?.playerVisible?.lead).toBe(
      scenario().playerVisible.lead,
    );
    // Revealed secrets without a visible copy retain their revealed text
    expect(prompt.state).toContain("Secret 0:");
  });

  it("compacts oversized provisionalFacts (up to 60) while preserving IDs and provenance", () => {
    const s = session();
    s.provisionalFacts = Array.from({ length: 60 }, (_, i) => ({
      id: `prov-${i}`,
      kind: "clue" as const,
      name: `Provisional Clue ${i}: ${"n".repeat(550)}`,
      summary: `Detailed summary for clue ${i}: ${"d".repeat(550)}`,
      introducedOnTurnId: `turn-${i}`,
      provenance: i % 2 === 0 ? ("play" as const) : ("ooc" as const),
      ...(i % 2 === 1 ? { sourceOocExchangeId: `ooc-${i}` } : {}),
      ...(i < 20 ? { supersededById: `prov-${i + 20}` } : {}),
      visibility: "player-visible" as const,
      scenarioId: "scenario-1",
    }));

    const before = structuredClone(s);
    expect(parseAdventureSession(s)).toEqual(s);

    const prompt = buildAdventurePrompt({
      session: s,
      phase: "play",
      playerAction: "Review all clues",
      anchors: [],
      relevant: [],
    });

    expect(prompt.state.length).toBeLessThanOrEqual(MAX_SERIALIZED_STATE_CHARS);
    expect(s).toEqual(before);

    const parsedState = JSON.parse(prompt.state) as {
      provisionalFacts: Array<Record<string, unknown>>;
    };
    expect(parsedState.provisionalFacts).toHaveLength(60);
    // Superseded fact preserves id, supersededById, and provenance
    expect(parsedState.provisionalFacts[0]).toMatchObject({
      id: "prov-0",
      supersededById: "prov-20",
      introducedOnTurnId: "turn-0",
      provenance: "play",
      scenarioId: "scenario-1",
    });
    expect(parsedState.provisionalFacts[0].summary).toBeUndefined();
    // Most recent active fact stays intact
    expect(parsedState.provisionalFacts[59].summary).toContain(
      "Detailed summary for clue 59",
    );
  });

  it("omits revealed secret text only when an equivalent player-visible copy is present", () => {
    const s = buildLongInvestigationSession();
    s.visibleState.knownFacts.push({
      id: "fact-copy",
      text: s.hiddenState.secrets[1]!.text,
      source: "canonical",
    });

    const prompt = buildAdventurePrompt({
      session: s,
      phase: "play",
      playerAction: "Check revealed secrets",
      anchors: [],
      relevant: [],
    });

    const parsedState = JSON.parse(prompt.state) as {
      "GM-ONLY state": {
        secrets: Array<{ id: string; status: string; text?: string }>;
      };
    };
    const secret0 = parsedState["GM-ONLY state"].secrets.find(
      (sec) => sec.id === "secret-0",
    );
    const secret1 = parsedState["GM-ONLY state"].secrets.find(
      (sec) => sec.id === "secret-1",
    );
    expect(secret0?.text).toContain("Secret 0:");
    expect(secret1?.text).toBeUndefined();
  });

  it("is deterministic and idempotent", () => {
    const longSession = buildLongInvestigationSession();
    const rawState = {
      playerVisibleState: longSession.visibleState,
      playerScenarios: {
        items: longSession.scenarioCollection!.items.map((item) => ({
          id: item.id,
          status: item.status,
          knowledge: item.knowledge,
          playerVisible: item.playerVisible,
          events: item.events,
        })),
      },
      "GM-ONLY scenarios": longSession.scenarioCollection!.items.map(
        (item) => ({
          id: item.id,
          status: item.status,
          knowledge: item.knowledge,
          focused: item.id === "scenario-active",
          stage: item.stage,
          revealedSecretIds: item.revealedSecretIds,
          hiddenEvents: item.events.filter((e) => e.visibility === "gm"),
        }),
      ),
      "GM-ONLY state": longSession.hiddenState,
    };

    const once = compactHotPromptState(rawState);
    const twice = compactHotPromptState(once);
    expect(twice).toEqual(once);
  });

  it("leaves small states untouched below targetChars", () => {
    const small = {
      playerVisibleState: session().visibleState,
    };
    expect(compactHotPromptState(small)).toBe(small);
  });

  it("still throws state-budget-exceeded if non-compactable state exceeds 48k", () => {
    const huge = session();
    huge.visibleState.location = {
      id: "loc-1",
      text: "w".repeat(MAX_SERIALIZED_STATE_CHARS + 500),
      source: "canonical",
    };

    expect(() =>
      buildAdventurePrompt({
        session: huge,
        phase: "play",
        playerAction: "Look around",
        anchors: [],
        relevant: [],
      }),
    ).toThrow("state-budget-exceeded");
  });

  it("preserves a previously met NPC's linked promise in full when referenced by alias under compaction (#6106)", () => {
    const s = session();
    const promiseText =
      "Promised two silver coins for crossing once the storm subsides at dusk. " +
      "p".repeat(260);
    s.people = [
      {
        id: "person-orin",
        name: "Ferryman Orin",
        aliases: ["Silver-Oar"],
        linkedFactIds: ["prov-orin-promise"],
      },
    ];
    s.visibleState.activeCharacters = [];
    s.provisionalFacts = [
      {
        id: "prov-orin-promise",
        kind: "event",
        name: "Crossing agreement",
        summary: promiseText,
        visibility: "player-visible",
      },
      ...Array.from({ length: 45 }, (_, i) => ({
        id: `prov-filler-${i}`,
        kind: "clue" as const,
        name: `Unrelated rumor ${i}: ${"n".repeat(450)}`,
        summary: `Filler detail ${i}: ${"d".repeat(520)}`,
        introducedOnTurnId: `turn-${i}`,
        provenance: "play" as const,
        visibility: "player-visible" as const,
      })),
    ];

    const prompt = buildAdventurePrompt({
      session: s,
      phase: "action",
      playerAction: "Find Silver-Oar to settle the fare",
      anchors: [],
      relevant: [],
    });

    const parsedState = JSON.parse(prompt.state) as {
      provisionalFacts: Array<{ id: string; summary: string }>;
    };
    const retained = parsedState.provisionalFacts.find(
      (fact) => fact.id === "prov-orin-promise",
    );
    expect(retained?.summary).toBe(promiseText);
  });

  it("splits gm-only provisionalFacts under 'GM-ONLY provisionalFacts', omits when empty, and preserves provenance under compaction/bounding (#6443)", () => {
    // Omitted when empty
    const emptyPrompt = buildAdventurePrompt({
      session: session(),
      phase: "action",
      playerAction: "Look around",
      anchors: [],
      relevant: [],
    });
    const parsedEmpty = JSON.parse(emptyPrompt.state) as Record<
      string,
      unknown
    >;
    expect("GM-ONLY provisionalFacts" in parsedEmpty).toBe(false);
    expect(parsedEmpty.provisionalFacts).toEqual([]);

    // Splits gm-only vs player-visible and compacts oversized GM-ONLY provisionalFacts while preserving provenance & relevance
    const s = session();
    const relevantGmSummary =
      "Blacksmith Varn secretly melted the toll bell into ingots. " +
      "g".repeat(260);
    s.provisionalFacts = [
      {
        id: "prov-vis-1",
        kind: "clue",
        name: "Public Toll Notice",
        summary: "Toll fees doubled this spring.",
        visibility: "player-visible",
      },
      {
        id: "prov-gm-relevant",
        kind: "person",
        name: "Blacksmith Varn",
        summary: relevantGmSummary,
        introducedOnTurnId: "turn-0",
        provenance: "play",
        visibility: "gm-only",
        scenarioId: "scenario-1",
      },
      ...Array.from({ length: 50 }, (_, i) => ({
        id: `prov-gm-${i}`,
        kind: "clue" as const,
        name: `Hidden GM Clue ${i}: ${"n".repeat(450)}`,
        summary: `Secret GM summary ${i}: ${"s".repeat(550)}`,
        introducedOnTurnId: `turn-${i}`,
        provenance: i % 2 === 0 ? ("play" as const) : ("ooc" as const),
        ...(i % 2 === 1 ? { sourceOocExchangeId: `ooc-${i}` } : {}),
        ...(i < 10 ? { supersededById: `prov-gm-${i + 10}` } : {}),
        visibility: "gm-only" as const,
        scenarioId: "scenario-1",
      })),
    ];

    const prompt = buildAdventurePrompt({
      session: s,
      phase: "action",
      playerAction: "Question Blacksmith Varn about the bell",
      anchors: [],
      relevant: [],
    });
    expect(prompt.state.length).toBeLessThanOrEqual(MAX_SERIALIZED_STATE_CHARS);

    const parsed = JSON.parse(prompt.state) as {
      provisionalFacts: Array<Record<string, unknown>>;
      "GM-ONLY provisionalFacts": Array<Record<string, unknown>>;
    };
    expect(parsed.provisionalFacts.map((f) => f.id)).toEqual(["prov-vis-1"]);
    expect(parsed["GM-ONLY provisionalFacts"]).toHaveLength(51);
    expect(parsed["GM-ONLY provisionalFacts"][1]).toMatchObject({
      id: "prov-gm-0",
      supersededById: "prov-gm-10",
      introducedOnTurnId: "turn-0",
      provenance: "play",
      visibility: "gm-only",
      scenarioId: "scenario-1",
    });
    expect(parsed["GM-ONLY provisionalFacts"][1]!.summary).toBeUndefined();
    const keptRelevant = parsed["GM-ONLY provisionalFacts"].find(
      (f) => f.id === "prov-gm-relevant",
    );
    expect(keptRelevant?.summary).toBe(relevantGmSummary);

    // boundPromptState caps and keeps GM-ONLY provisionalFacts ahead of lower-priority player collections
    const hugeState = {
      playerVisibleState: {
        knownFacts: Array.from({ length: 10 }, (_, i) => ({
          id: `kf-${i}`,
          text: `Known fact ${i}: ${"k".repeat(400)}`,
          source: "provisional",
        })),
        objectives: [],
        activeCharacters: [],
        relationships: [],
      },
      provisionalFacts: [
        {
          id: "pv-1",
          kind: "clue",
          name: "Player clue",
          summary: "v".repeat(600),
          visibility: "player-visible",
        },
      ],
      "GM-ONLY provisionalFacts": [
        {
          id: "gm-old",
          kind: "clue",
          name: "Old hidden clue",
          summary: "o".repeat(1_500),
          visibility: "gm-only",
        },
        {
          id: "gm-varn",
          kind: "person",
          name: "Blacksmith Varn",
          summary: "h".repeat(1_500),
          visibility: "gm-only",
        },
      ],
    };
    const bounded = boundPromptState(hugeState, 3_500);
    expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(3_500);
    expect(
      (bounded["GM-ONLY provisionalFacts"] as Array<{ summary: string }>).every(
        (item) => item.summary.length <= 1_200,
      ),
    ).toBe(true);
    expect(bounded["GM-ONLY provisionalFacts"].length).toBeGreaterThan(0);
  });
});
