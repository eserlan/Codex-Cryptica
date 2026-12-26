import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { deriveSoloPlayerView } from "./solo-player-view.js";
import {
  deriveSoloPlayerJournal,
  formatSoloNumericValue,
} from "./solo-player-journal.js";

function makeProposal(
  overrides: Partial<AdventureTurnProposal> = {},
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration: "Rain drums on Stone Quay as Ferryman Orin waits.",
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "The ferry waits at dusk.", source: "provisional" },
      objectives: {
        add: [{ text: "Cross the harbor", source: "provisional" }],
        update: [],
        removeIds: [],
      },
      activeCharacters: {
        add: [
          {
            text: "Ferryman Orin",
            source: "provisional",
            personId: "person-orin",
          },
        ],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: [
          {
            text: "Mara carries the brass ferry token.",
            source: "provisional",
          },
        ],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: [
          {
            text: "Orin secretly works for the Crimson Mask cabal.",
            status: "hidden",
          },
        ],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: [
          {
            text: "Ambush scheduled at the Black Spire vault.",
            status: "hidden",
          },
        ],
        update: [],
        removeIds: [],
      },
    },
    revealSecretIds: [],
    provisionalFacts: [
      {
        kind: "person",
        name: "Ferryman Orin",
        summary: "Keeps the dusk skiff moored at Stone Quay.",
        visibility: "player-visible",
      },
      {
        kind: "clue",
        name: "Hidden ledger",
        summary: "Crimson Mask cabal pays double for silent passage.",
        visibility: "gm-only",
      },
    ],
    sourceRecordIds: [],
    suggestedActions: ["Board the skiff", "Question Orin", "Inspect the pier"],
    ...overrides,
  } as AdventureTurnProposal;
}

function buildJournalSession(): AdventureSession {
  const base = initialSession({
    vaultId: "vault-journal",
    title: "Dusk Crossing",
    premise: "Reach the island lighthouse before midnight.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Night courier carrying dispatches.",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-journal",
  });
  let seq = 0;
  const committed = applyCompletedTurn(
    base,
    makeProposal(),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Approach the ferry",
      now: "2026-12-20T05:05:00.000Z",
    },
    "2026-12-20T05:05:00.000Z",
    () => `id-${++seq}`,
  );
  if (!committed.ok) throw new Error(committed.error);
  return {
    ...committed.value,
    emergentThreads: [
      {
        id: "thread-open",
        title: "Find the lantern oil",
        status: "open",
        provenance: "play",
        topicTokens: ["lantern", "oil"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: ["Who stocked the boathouse?"],
        knownConsequences: [],
        gmOnlyDevelopments: ["Secret traitor emptied the cask."],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: "turn-1",
        turnCount: 1,
      },
      {
        id: "thread-done",
        title: "Secure dusk passage",
        status: "resolved",
        outcome: {
          result: "achieved",
          reason: "Orin agreed to ferry Mara.",
          sourceTurnId: "turn-1",
          supportingFactIds: [],
          supportingCommitmentIds: [],
          recordedAt: "2026-12-20T05:05:00.000Z",
          sequence: 1,
        },
        provenance: "play",
        topicTokens: ["passage"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: [],
        knownConsequences: ["Orin agreed to ferry Mara."],
        gmOnlyDevelopments: [],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: "turn-1",
        turnCount: 1,
      },
    ],
    causalCommitments: [
      {
        id: "comm-secret",
        commitmentClass: "supporting-explanation",
        summary: "Mara carries the poison vial.",
        status: "committed",
        sourceTurnIds: ["turn-1"],
        createdAt: "2026-12-20T05:05:00.000Z",
        updatedAt: "2026-12-20T05:05:00.000Z",
      },
    ],
  };
}

describe("solo-player-journal", () => {
  it("distinguishes explicit zero from unknown numeric values", () => {
    expect(formatSoloNumericValue(0)).toBe("0");
    expect(formatSoloNumericValue(4)).toBe("4");
    expect(formatSoloNumericValue(null)).toBe("Unknown");
    expect(formatSoloNumericValue(Number.NaN)).toBe("Unknown");
  });

  it("omits unsupported structured sheet sections and groups active vs resolved objectives", () => {
    const session = buildJournalSession();
    const view = deriveSoloPlayerView({ session });
    const journal = deriveSoloPlayerJournal({ session, view });

    expect(journal.character.hasStructuredSheet).toBe(false);
    expect(journal.character.abilities).toEqual([]);
    expect(journal.character.conditions).toEqual([]);
    expect(journal.character.resources).toEqual([]);
    expect(journal.activeObjectives.map((o) => o.text)).toEqual([
      "Cross the harbor",
    ]);
    expect(journal.activeLeads.map((l) => l.title)).toEqual([
      "Find the lantern oil",
    ]);
    expect(journal.resolvedLeads.map((l) => l.title)).toEqual([
      "Secure dusk passage",
    ]);
  });

  it("reflects player-visible item gain and later loss while excluding GM-only custody sources", () => {
    const session = buildJournalSession();
    const view = deriveSoloPlayerView({ session });
    const gained = deriveSoloPlayerJournal({ session, view });

    expect(gained.character.inventory.map((i) => i.name)).toEqual([
      "brass ferry token",
    ]);
    expect(gained.character.inventory[0]?.source).toBe("play");
    expect(JSON.stringify(gained)).not.toContain("poison vial");
    expect(JSON.stringify(gained)).not.toContain("Crimson Mask");
    expect(JSON.stringify(gained)).not.toContain("Black Spire");

    const afterLoss: AdventureSession = {
      ...session,
      visibleState: {
        ...session.visibleState,
        knownFacts: [
          ...session.visibleState.knownFacts,
          {
            id: "fact-loss",
            text: "Mara no longer has the brass ferry token.",
            source: "provisional",
          },
        ],
      },
    };
    const lostView = deriveSoloPlayerView({ session: afterLoss });
    const lost = deriveSoloPlayerJournal({
      session: afterLoss,
      view: lostView,
    });
    expect(lost.character.inventory).toEqual([]);
  });

  it("retains carried items from place-bound custody facts after moving elsewhere", () => {
    const base = buildJournalSession();
    const movedSession: AdventureSession = {
      ...base,
      places: [
        {
          id: "place-lantern-market",
          name: "Lantern Market",
          aliases: [],
          firstSeenTurnId: "turn-1",
          lastSeenTurnId: "turn-1",
        },
        {
          id: "place-pier",
          name: "Stone Pier",
          aliases: [],
          firstSeenTurnId: "turn-1",
          lastSeenTurnId: "turn-1",
        },
      ],
      currentPlaceId: "place-pier",
      visibleState: {
        ...base.visibleState,
        knownFacts: [
          {
            id: "fact-token-elsewhere",
            text: "Mara carries the brass ferry token.",
            source: "provisional",
            placeId: "place-lantern-market",
          },
        ],
      },
    };
    const view = deriveSoloPlayerView({ session: movedSession });
    expect(view.factsHere).toEqual([]);
    const journal = deriveSoloPlayerJournal({ session: movedSession, view });
    expect(journal.character.inventory.map((i) => i.name)).toContain(
      "brass ferry token",
    );
  });

  it("attaches only player-visible linked facts to known people", () => {
    const base = buildJournalSession();
    const orin = base.people?.[0];
    const hiddenFactId = base.provisionalFacts?.find(
      (f) => f.visibility === "gm-only",
    )?.id;
    expect(orin).toBeDefined();
    expect(hiddenFactId).toBeDefined();

    const session: AdventureSession = {
      ...base,
      people: [
        {
          ...orin!,
          linkedFactIds: [...orin!.linkedFactIds, hiddenFactId!],
        },
      ],
    };
    const view = deriveSoloPlayerView({ session });
    const journal = deriveSoloPlayerJournal({ session, view });
    const detail = journal.people[0];

    expect(detail?.linkedFacts.map((f) => f.name)).toEqual(["Ferryman Orin"]);
    expect(JSON.stringify(detail)).not.toContain("Hidden ledger");
    expect(JSON.stringify(detail)).not.toContain("Crimson Mask");
  });

  it("merges structured sheet values, applied player ledger entries, resource counters, and dice presets", () => {
    const base = buildJournalSession();
    const session: AdventureSession = {
      ...base,
      dicePresets: [
        {
          id: "dp-1",
          label: "Check",
          expression: "1d20",
          createdAt: "2026-12-20T05:00:00.000Z",
        },
      ],
      resourceCounters: [
        {
          id: "rc-1",
          label: "Silver",
          value: 0,
          createdAt: "2026-12-20T05:00:00.000Z",
          updatedAt: "2026-12-20T05:00:00.000Z",
        },
      ],
      esserLedger: [
        {
          id: "el-1",
          turnId: "turn-1",
          target: "player",
          action: "strike",
          reason: "Bruised ribs from the pier",
          source: "gm",
          status: "applied",
          createdAt: "2026-12-20T05:05:00.000Z",
          resolvedAt: "2026-12-20T05:05:00.000Z",
        },
        {
          id: "el-2",
          turnId: "turn-1",
          target: "npc",
          npcName: "Orin",
          action: "strike",
          reason: "NPC secret injury",
          source: "gm",
          status: "applied",
          createdAt: "2026-12-20T05:05:00.000Z",
          resolvedAt: "2026-12-20T05:05:00.000Z",
        },
        {
          id: "el-3",
          turnId: "turn-1",
          target: "player",
          action: "strike",
          reason: "Unconfirmed draft strike",
          source: "gm",
          status: "pending",
          createdAt: "2026-12-20T05:05:00.000Z",
        },
      ],
    };
    const view = deriveSoloPlayerView({ session });
    const journal = deriveSoloPlayerJournal({
      session,
      view,
      structuredCharacter: {
        abilities: [
          { id: "grit", label: "Grit", value: 0 },
          { id: "lore", label: "Lore", value: null },
        ],
        conditions: [{ id: "wet", label: "Soaked" }],
      },
    });

    expect(journal.character.hasStructuredSheet).toBe(true);
    expect(journal.character.abilities).toEqual([
      { id: "grit", label: "Grit", value: 0 },
      { id: "lore", label: "Lore", value: null },
    ]);
    expect(journal.character.resources).toEqual([
      { id: "counter:rc-1", label: "Silver", value: 0 },
    ]);
    expect(journal.character.conditions.map((c) => c.label)).toEqual([
      "Soaked",
      "Applied strike",
    ]);
    expect(journal.character.dicePresets).toEqual([
      { id: "dp-1", label: "Check", expression: "1d20" },
    ]);
    expect(JSON.stringify(journal.character)).not.toContain(
      "NPC secret injury",
    );
    expect(JSON.stringify(journal.character)).not.toContain(
      "Unconfirmed draft strike",
    );
  });

  it("clears applied strike conditions after a subsequent recovery and excludes abandoned leads from resolvedLeads", () => {
    const base = initialSession({
      vaultId: "vault-journal-test",
      title: "Harbor Echoes",
      premise: "Follow the bell.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Scout.",
      },
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "sess-recovery-test",
    });
    const session = {
      ...base,
      esserLedger: [
        {
          id: "el-strike",
          turnId: "turn-1",
          target: "player" as const,
          action: "strike" as const,
          reason: "Bruised ribs",
          source: "gm" as const,
          status: "applied" as const,
          createdAt: "2026-12-20T05:05:00.000Z",
          resolvedAt: "2026-12-20T05:05:00.000Z",
        },
        {
          id: "el-rest",
          turnId: "turn-2",
          target: "player" as const,
          action: "recovery" as const,
          reason: "Long rest at the inn",
          source: "player" as const,
          status: "applied" as const,
          createdAt: "2026-12-20T06:00:00.000Z",
          resolvedAt: "2026-12-20T06:00:00.000Z",
        },
      ],
    };
    const baseView = deriveSoloPlayerView({ session });
    const view = {
      ...baseView,
      leads: [
        { id: "l-open", label: "Check pier", status: "open" as const },
        { id: "l-done", label: "Find key", status: "resolved" as const },
        { id: "l-drop", label: "Ignore bell", status: "abandoned" as const },
      ],
    };
    const journal = deriveSoloPlayerJournal({ session, view });
    expect(journal.character.conditions).toEqual([]);
    expect(journal.activeLeads.map((l) => l.id)).toEqual(["l-open"]);
    expect(journal.resolvedLeads.map((l) => l.id)).toEqual(["l-done"]);
  });

  it("projects structured player-visible hero custody, honors clear tombstones over legacy facts, and excludes gm-only custody", () => {
    const session = buildJournalSession();
    const withStructured: AdventureSession = {
      ...session,
      itemCustody: [
        {
          item: "brass ferry token",
          itemKey: "brass ferry token",
          status: "cleared",
          visibility: "player-visible",
          updatedOnTurnId: "turn-2",
        },
        {
          item: "silver compass",
          itemKey: "silver compass",
          status: "held",
          custodian: "Mara",
          custodianKey: "hero:mara",
          visibility: "player-visible",
          updatedOnTurnId: "turn-2",
        },
        {
          item: "poisoned signet",
          itemKey: "poisoned signet",
          status: "held",
          custodian: "Mara",
          custodianKey: "hero:mara",
          visibility: "gm-only",
          updatedOnTurnId: "turn-2",
        },
      ],
    };
    const view = deriveSoloPlayerView({ session: withStructured });
    const journal = deriveSoloPlayerJournal({
      session: withStructured,
      view,
    });

    expect(journal.character.inventory).toEqual([
      {
        id: "play-item:silver compass",
        name: "silver compass",
        source: "play",
      },
    ]);
    expect(JSON.stringify(journal)).not.toContain("poisoned signet");
  });
});
