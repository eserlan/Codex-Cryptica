import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  parseAdventureSession,
  type AdventureJsonV1,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import { deriveSoloPlayerView } from "./solo-player-view.js";

function makeEmergentSession(): AdventureSession {
  const base = initialSession({
    vaultId: "vault-vis",
    title: "Harbor Mist",
    playerCharacter: {
      kind: "provisional",
      name: "Mara Vale",
      description: "Harbor inspector seeking the missing bell.",
    },
    premise: "Find the missing bell before high tide.",
    sourceRecords: [],
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-vis-1",
  });
  let seq = 0;
  const proposal: AdventureTurnProposal = {
    kind: "complete",
    narration: "Rain drums across Stone Quay as Captain Vane adjusts his coat.",
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: {
        text: "Captain Vane watches the tide.",
        source: "provisional",
      },
      objectives: {
        add: [{ text: "Find the brass bell", source: "provisional" }],
        update: [],
        removeIds: [],
      },
      activeCharacters: {
        add: [
          {
            text: "Captain Vane, harbor master",
            source: "provisional",
            personId: "person-vane",
          },
        ],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: [{ text: "A lantern burns at the quay.", source: "provisional" }],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: [
          {
            text: "Captain Vane is secretly the Red Ledger smugglers' boss.",
            status: "hidden",
          },
          {
            text: "Hidden motive: poison the harbor master before dawn.",
            status: "hidden",
          },
        ],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: [
          {
            text: "Sabotage begins inside Clockwork Sanctum at midnight.",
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
        kind: "clue",
        name: "Tide mark",
        summary: "Salt rings line the eastern mooring post.",
        visibility: "player-visible",
      },
      {
        kind: "clue",
        name: "Smuggler ledger",
        summary: "Secret alias Red Ledger signs every manifest.",
        visibility: "gm-only",
      },
    ],
    sourceRecordIds: [],
    suggestedActions: [
      "Speak with Captain Vane",
      "Inspect the mooring post",
      "Check the harbor lantern",
    ],
    timeAdvance: {
      minutes: 15,
      cause: "Walking the rain-slick quay",
      developments: [],
    },
  };
  const committed = applyCompletedTurn(
    base,
    proposal,
    {
      turnId: "t-1",
      inputId: "in-1",
      playerAction: "Look around Stone Quay",
      now: "2026-12-20T05:15:00.000Z",
    },
    "2026-12-20T05:15:00.000Z",
    () => `id-${++seq}`,
  );
  if (!committed.ok) {
    throw new Error(committed.error.map((e) => e.message).join("; "));
  }
  const parsed = parseAdventureSession({
    ...committed.value,
    people: [
      {
        id: "person-vane",
        name: "Captain Vane",
        aliases: ["Red Ledger"],
        linkedFactIds: ["id-1"],
      },
      {
        id: "person-secret",
        name: "Night Broker",
        aliases: ["Shadow Broker"],
        linkedFactIds: ["id-2"],
      },
    ],
    places: [
      {
        id: "place-quay",
        name: "Stone Quay",
        aliases: ["Old Pier", "Smuggler Vault Dock"],
      },
      {
        id: "place-future",
        name: "Clockwork Sanctum",
        relation: "beneath the harbor",
      },
    ],
    currentPlaceId: "place-quay",
    worldTime: {
      version: 1,
      elapsedMinutes: 90,
      events: [
        {
          id: "evt-priv",
          turnId: committed.value.turns[0]!.id,
          atMinute: 90,
          threadId: "gm-1",
          text: "Private event: poisoned wine arrives at Clockwork Sanctum.",
        },
      ],
    },
    causalCommitments: [
      {
        id: "cc-1",
        kind: "motive",
        commitmentClass: "speculative-plan",
        subject: "Captain Vane",
        summary: "GM commitment: poison the harbor master before dawn.",
        status: "committed",
        sourceTurnId: committed.value.turns[0]!.id,
        sourceRevision: committed.value.revision,
      },
    ],
    turns: committed.value.turns.map((turn) => ({
      ...turn,
      generation: {
        modelKey: "gemini-debug-internal",
        requestChars: 4200,
      },
      dropped: ["dropped-diag-future-place Clockwork Sanctum"],
    })),
    oocExchanges: [
      {
        id: "ooc-ok",
        kind: "ooc",
        question: "What did I see?",
        answer: "Salt rings line the eastern mooring post.",
        status: "answered",
        afterTurnCount: 1,
        createdAt: "2026-12-20T05:16:00.000Z",
        updatedAt: "2026-12-20T05:16:00.000Z",
      },
      {
        id: "ooc-fail",
        kind: "ooc",
        question: "Who really runs the quay?",
        status: "failed",
        errorMessage: "RAW_ERROR_STACK_SECRET: Red Ledger key mismatch",
        afterTurnCount: 1,
        createdAt: "2026-12-20T05:17:00.000Z",
        updatedAt: "2026-12-20T05:17:00.000Z",
      },
    ],
  });
  return {
    ...parsed,
    oocExchanges: (parsed.oocExchanges ?? []).map((exchange) =>
      exchange.id === "ooc-ok"
        ? {
            ...exchange,
            contextDiagnostics: {
              notes: ["diag-secret-token Red Ledger"],
            } as never,
          }
        : {
            ...exchange,
            retrievalFailure: {
              reason: "index-miss-poison-the-harbor-master",
            } as never,
          },
    ),
  };
}

describe("deriveSoloPlayerView (#6105)", () => {
  it("excludes secret aliases, motives, future places, diagnostics, and raw errors from emergent views", () => {
    const session = makeEmergentSession();
    const hiddenSnapshot = structuredClone(session.hiddenState);

    const artworkReveals = new Map<number, TurnArtworkReveal>([
      [
        0,
        {
          location: {
            name: "Stone Quay",
            selection: {
              kind: "vault",
              name: "Stone Quay",
              image: "quay.png",
              alt: "Stone Quay above Clockwork Sanctum",
              description: "Contains hidden motive: poison the harbor master",
              subjectKey: "place:quay",
            } as never,
          },
          npcs: [
            {
              id: "char-vane",
              name: "Captain Vane",
              reason: "entered",
              selection: {
                kind: "vault",
                name: "Captain Vane",
                image: "vane.png",
                alt: "Portrait of Captain Vane",
                subjectKey: "person:vane",
              },
            },
            {
              id: "char-secret",
              name: "Red Ledger",
              reason: "entered",
              selection: {
                kind: "vault",
                name: "Red Ledger",
                image: "secret.png",
                alt: "Unrevealed portrait of Red Ledger",
                subjectKey: "person:secret",
              },
            },
          ],
        },
      ],
    ]);

    const view = deriveSoloPlayerView({ session, artworkReveals });
    const serialized = JSON.stringify(view);

    for (const forbidden of [
      "Red Ledger",
      "poison the harbor master",
      "Clockwork Sanctum",
      "Smuggler Vault Dock",
      "Night Broker",
      "Shadow Broker",
      "Private event:",
      "GM commitment:",
      "gemini-debug-internal",
      "dropped-diag-future-place",
      "diag-secret-token",
      "RAW_ERROR_STACK_SECRET",
      "index-miss-poison-the-harbor-master",
      "secret.png",
      "Smuggler ledger",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    expect(view.headerTitle).toBe("Harbor Mist");
    expect(view.pageTitle).toBe("Harbor Mist | Codex Cryptica");
    expect(view.accessibleName).toBe("Harbor Mist — Stone Quay");
    expect(view.location).toBe("Stone Quay");
    expect(view.elapsedMinutes).toBe(90);
    expect(view.elapsedLabel).toBe("1h 30m");
    expect(view.knownPeople.map((p) => p.name)).toEqual(["Captain Vane"]);
    expect(view.knownPeople[0]?.aliases).toEqual([]);
    expect(view.knownPlaces.map((p) => p.name)).toEqual(["Stone Quay"]);
    expect(view.knownPlaces[0]?.aliases).toEqual([]);
    expect(view.provisionalFacts.map((f) => f.name)).toEqual(["Tide mark"]);
    expect(view.oocExchanges[1]?.errorMessage).toBe(
      "Couldn't answer that question right now.",
    );
    expect(view.artworkByTurn[0]?.npcs.map((n) => n.name)).toEqual([
      "Captain Vane",
    ]);
    expect(view.artworkByTurn[0]?.location?.alt).toBe("Stone Quay");
    expect(session.hiddenState).toEqual(hiddenSnapshot);
  });

  it("defaults missing or unknown visibility on older saves to hidden", () => {
    const base = makeEmergentSession();
    const legacy = {
      ...base,
      provisionalFacts: [
        {
          id: "pf-missing",
          kind: "clue",
          name: "Legacy unsigned clue",
          summary: "No visibility field present.",
        },
        {
          id: "pf-unknown",
          kind: "clue",
          name: "Unknown flag clue",
          summary: "Should stay hidden when flag is unrecognized.",
          visibility: "staff-only",
        },
        {
          id: "pf-visible",
          kind: "clue",
          name: "Confirmed harbor sign",
          summary: "Visible harbor marker.",
          visibility: "player-visible",
        },
      ],
      people: [
        {
          id: "p-legacy",
          name: "Unnamed Archivist",
          aliases: [],
          linkedFactIds: ["pf-missing"],
        },
      ],
    } as unknown as AdventureSession;

    const view = deriveSoloPlayerView({ session: legacy });
    expect(view.provisionalFacts.map((f) => f.id)).toEqual(["pf-visible"]);
    expect(view.knownPeople).toEqual([]);
  });

  it("reveals only confirmed player-visible package clues and hides claimed, gm-only, and secret records", () => {
    const base = makeEmergentSession();
    const pkg = {
      schemaVersion: 1,
      id: "pkg-harbor",
      title: "Harbor Mist",
      scenes: [
        {
          id: "scene-1",
          title: "Stone Quay Arrival",
          summary: "Fog rolls in over the mooring posts.",
          visibility: "player-visible",
          fieldVisibility: { gmNotes: "gm-only" },
          gmNotes: "Vane hides a dagger beneath the pier.",
        },
        {
          id: "scene-future",
          title: "Clockwork Sanctum",
          summary: "The secret clockwork chamber.",
          visibility: "gm-only",
        },
      ],
      encounters: [],
      clues: [
        {
          id: "clue-one",
          text: "Wax seal stamped with a raven.",
          visibility: "player-visible",
        },
        {
          id: "clue-two",
          text: "Secret tunnel beneath the inn.",
          visibility: "gm-only",
        },
        {
          id: "clue-unconfirmed",
          text: "Unconfirmed lantern note.",
          visibility: "player-visible",
        },
      ],
      secrets: [
        {
          id: "sec-pkg-1",
          text: "The guild master sold the bell to pirates.",
          visibility: "gm-only",
        },
      ],
    } as unknown as AdventureJsonV1;

    const before = deriveSoloPlayerView({
      session: {
        ...base,
        packageProgress: {
          packageId: pkg.id,
          sceneId: "scene-1",
          records: [],
          events: [
            {
              id: "ev-scene",
              recordId: "scene-1",
              kind: "scene",
              turnId: base.turns[0]!.id,
              from: "unvisited",
              to: "active",
              certainty: "confirmed",
              note: "Entered quay.",
            },
            {
              id: "ev-claimed",
              recordId: "clue-unconfirmed",
              kind: "clue",
              turnId: base.turns[0]!.id,
              from: "unvisited",
              to: "active",
              certainty: "claimed",
              note: "Maybe saw note.",
            },
          ],
        } as never,
      },
      sourcePackage: pkg,
    });
    expect(before.discoveries.map((d) => d.id)).toEqual(["scene-1"]);
    const beforeText = JSON.stringify(before);
    expect(beforeText).not.toContain("Wax seal stamped with a raven.");
    expect(beforeText).not.toContain("Secret tunnel beneath the inn.");
    expect(beforeText).not.toContain("Unconfirmed lantern note.");
    expect(beforeText).not.toContain("guild master sold the bell");
    expect(beforeText).not.toContain("dagger beneath the pier");

    const after = deriveSoloPlayerView({
      session: {
        ...base,
        packageProgress: {
          packageId: pkg.id,
          sceneId: "scene-1",
          records: [],
          events: [
            {
              id: "ev-scene",
              recordId: "scene-1",
              kind: "scene",
              turnId: base.turns[0]!.id,
              from: "unvisited",
              to: "active",
              certainty: "confirmed",
              note: "Entered quay.",
            },
            {
              id: "ev-clue-1",
              recordId: "clue-one",
              kind: "clue",
              turnId: base.turns[0]!.id,
              from: "unvisited",
              to: "active",
              certainty: "confirmed",
              note: "Found raven seal.",
            },
            {
              id: "ev-clue-gm",
              recordId: "clue-two",
              kind: "clue",
              turnId: base.turns[0]!.id,
              from: "unvisited",
              to: "active",
              certainty: "confirmed",
              note: "Should stay hidden.",
            },
          ],
        } as never,
      },
      sourcePackage: pkg,
    });
    expect(after.discoveries.map((d) => d.id)).toEqual(["scene-1", "clue-one"]);
    const afterText = JSON.stringify(after);
    expect(afterText).toContain("Wax seal stamped with a raven.");
    expect(afterText).not.toContain("Secret tunnel beneath the inn.");
    expect(afterText).not.toContain("guild master sold the bell");
  });
});
