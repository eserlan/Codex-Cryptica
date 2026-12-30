import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  compileAdventureJsonV1Sync,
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

  it("preserves authorized revealed package secrets in OOC answers and visible facts while blocking unrevealed ones", () => {
    const base = makeEmergentSession();
    const revealedText = "The lighthouse keeper forged the harbor charts.";
    const hiddenText = "A sunken vault lies beneath the west pier.";
    const pkg = {
      schemaVersion: 1,
      id: "pkg-reveal",
      title: "Harbor Mist",
      scenes: [
        {
          id: "scene-1",
          title: "Stone Quay Arrival",
          summary: "Fog rolls in over the mooring posts.",
          visibility: "player-visible",
          fieldVisibility: { gmNotes: "gm-only" },
          gmNotes: revealedText,
        },
      ],
      encounters: [],
      clues: [],
      secrets: [
        {
          id: "sec-revealed",
          text: revealedText,
          visibility: "gm-only",
        },
        {
          id: "sec-hidden",
          text: hiddenText,
          visibility: "gm-only",
        },
      ],
    } as unknown as AdventureJsonV1;

    const sessionWithAnswers: AdventureSession = {
      ...base,
      visibleState: {
        ...base.visibleState,
        knownFacts: [
          ...base.visibleState.knownFacts,
          { id: "kf-rev", text: revealedText, source: "provisional" },
          { id: "kf-hid", text: hiddenText, source: "provisional" },
        ],
      },
      oocExchanges: [
        {
          id: "ooc-rev",
          kind: "ooc",
          question: "Who forged the charts?",
          answer: revealedText,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:18:00.000Z",
          updatedAt: "2026-12-20T05:18:00.000Z",
        },
        {
          id: "ooc-hid",
          kind: "ooc",
          question: "What lies under the west pier?",
          answer: hiddenText,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:19:00.000Z",
          updatedAt: "2026-12-20T05:19:00.000Z",
        },
      ],
    };

    // Before reveal: both secrets are blocked.
    const before = deriveSoloPlayerView({
      session: sessionWithAnswers,
      sourcePackage: pkg,
    });
    expect(before.oocExchanges.find((e) => e.id === "ooc-rev")?.answer).toBe(
      "I can't share hidden details about that.",
    );
    expect(before.oocExchanges.find((e) => e.id === "ooc-hid")?.answer).toBe(
      "I can't share hidden details about that.",
    );
    expect(before.factsHere.map((f) => f.id)).not.toContain("kf-rev");
    expect(before.factsHere.map((f) => f.id)).not.toContain("kf-hid");

    // Authorized via packageProgress.revealedSecretIds.
    const viaProgress = deriveSoloPlayerView({
      session: {
        ...sessionWithAnswers,
        packageProgress: {
          sceneId: "scene-1",
          revealedSecretIds: ["sec-revealed"],
        } as never,
      },
      sourcePackage: pkg,
    });
    expect(
      viaProgress.oocExchanges.find((e) => e.id === "ooc-rev")?.answer,
    ).toBe(revealedText);
    expect(
      viaProgress.oocExchanges.find((e) => e.id === "ooc-hid")?.answer,
    ).toBe("I can't share hidden details about that.");
    expect(viaProgress.factsHere.map((f) => f.id)).toContain("kf-rev");
    expect(viaProgress.factsHere.map((f) => f.id)).not.toContain("kf-hid");

    // Authorized via committed turn.revealedSecretIds without packageProgress.revealedSecretIds.
    const viaTurn = deriveSoloPlayerView({
      session: {
        ...sessionWithAnswers,
        turns: sessionWithAnswers.turns.map((turn, idx) =>
          idx === 0 ? { ...turn, revealedSecretIds: ["sec-revealed"] } : turn,
        ),
      },
      sourcePackage: pkg,
    });
    expect(viaTurn.oocExchanges.find((e) => e.id === "ooc-rev")?.answer).toBe(
      revealedText,
    );
    expect(viaTurn.oocExchanges.find((e) => e.id === "ooc-hid")?.answer).toBe(
      "I can't share hidden details about that.",
    );
    expect(viaTurn.factsHere.map((f) => f.id)).toContain("kf-rev");
    expect(viaTurn.factsHere.map((f) => f.id)).not.toContain("kf-hid");
  });

  it("projects 500 turns with dense hidden state and package secrets within budget", () => {
    const base = makeEmergentSession();
    const turns = Array.from({ length: 500 }, (_, index) => ({
      ...base.turns[0]!,
      id: `turn-${index}`,
      sequence: index + 1,
      playerAction: `Inspect dock section ${index + 1}`,
      narration: `Fog drifts across plank ${index + 1} as waves tap the quay pilings.`,
    }));
    const hiddenSecrets = Array.from({ length: 50 }, (_, index) => ({
      id: `h-sec-${index}`,
      text: `Confidential harbor plot alpha-${index}-xyz`,
      status: "hidden" as const,
    }));
    const gmThreads = Array.from({ length: 50 }, (_, index) => ({
      id: `h-gm-${index}`,
      text: `Unrevealed syndicate thread beta-${index}-qrs`,
      status: "hidden" as const,
    }));
    const pkgSecrets = Array.from({ length: 30 }, (_, index) => ({
      id: `pkg-sec-${index}`,
      text: `Package cipher phrase gamma-${index}-uvw`,
      visibility: "gm-only",
    }));
    const revealedPhrase = pkgSecrets[0]!.text;
    const pkg = {
      schemaVersion: 1,
      id: "pkg-scale",
      title: "Harbor Mist",
      scenes: [],
      encounters: [],
      clues: [],
      secrets: pkgSecrets,
    } as unknown as AdventureJsonV1;

    const largeSession: AdventureSession = {
      ...base,
      turns,
      hiddenState: { secrets: hiddenSecrets, gmThreads },
      packageProgress: {
        sceneId: "scene-1",
        revealedSecretIds: ["pkg-sec-0"],
      } as never,
      visibleState: {
        ...base.visibleState,
        knownFacts: [
          ...base.visibleState.knownFacts,
          { id: "kf-scale-rev", text: revealedPhrase, source: "provisional" },
          {
            id: "kf-scale-hid",
            text: pkgSecrets[1]!.text,
            source: "provisional",
          },
        ],
      },
    };

    const start = performance.now();
    const views = [0, 1, 2].map(() =>
      deriveSoloPlayerView({
        session: largeSession,
        sourcePackage: pkg,
      }),
    );
    const elapsedMs = performance.now() - start;
    const lastView = views[2]!;

    expect(views.every((view) => view.transcript.length === 500)).toBe(true);
    expect(lastView.factsHere.map((f) => f.id)).toContain("kf-scale-rev");
    expect(lastView.factsHere.map((f) => f.id)).not.toContain("kf-scale-hid");
    expect(elapsedMs).toBeLessThan(500);
  });

  it("blocks canonical GM-only package fields like actor summaries and fieldVisibility motivations while respecting scene readAloud authorization", () => {
    const base = makeEmergentSession();
    const actorSummary = "Runs a smuggling ring beneath the lighthouse.";
    const actorMotive = "Steal the harbor ledger before dawn.";
    const sceneReadAloud = "Cold spray lashes the stone steps.";
    const pkg = {
      schemaVersion: 1,
      id: "pkg-canonical",
      title: "Harbor Mist",
      actors: [
        {
          id: "actor-hidden",
          name: "Night Broker",
          summary: actorSummary,
          visibility: "gm-only",
        },
        {
          id: "actor-visible",
          name: "Harbor Clerk",
          motivation: actorMotive,
          visibility: "player-visible",
          fieldVisibility: { motivation: "gm-only" },
        },
      ],
      scenes: [
        {
          id: "scene-steps",
          title: "Sea Steps",
          summary: "Hidden stairway below the quay.",
          readAloud: sceneReadAloud,
          visibility: "gm-only",
        },
      ],
      encounters: [],
      clues: [],
      secrets: [],
    } as unknown as AdventureJsonV1;

    const sessionWithLeaks: AdventureSession = {
      ...base,
      visibleState: {
        ...base.visibleState,
        knownFacts: [
          ...base.visibleState.knownFacts,
          { id: "kf-actor", text: actorSummary, source: "provisional" },
          { id: "kf-motive", text: actorMotive, source: "provisional" },
          { id: "kf-readaloud", text: sceneReadAloud, source: "provisional" },
        ],
      },
      turns: [
        ...base.turns,
        {
          ...base.turns[0]!,
          id: "turn-actor-leak",
          sequence: 2,
          playerAction: "Listen near the pier",
          narration: `Whispers confirm: ${actorSummary}`,
        },
        {
          ...base.turns[0]!,
          id: "turn-readaloud",
          sequence: 3,
          playerAction: "Descend the steps",
          narration: sceneReadAloud,
        },
      ],
      oocExchanges: [
        {
          id: "ooc-actor",
          kind: "ooc",
          question: "Who is the broker?",
          answer: actorSummary,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:20:00.000Z",
          updatedAt: "2026-12-20T05:20:00.000Z",
        },
        {
          id: "ooc-motive",
          kind: "ooc",
          question: "What does the clerk want?",
          answer: actorMotive,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:21:00.000Z",
          updatedAt: "2026-12-20T05:21:00.000Z",
        },
      ],
    };

    const unreached = deriveSoloPlayerView({
      session: sessionWithLeaks,
      sourcePackage: pkg,
    });
    expect(
      unreached.oocExchanges.find((e) => e.id === "ooc-actor")?.answer,
    ).toBe("I can't share hidden details about that.");
    expect(
      unreached.oocExchanges.find((e) => e.id === "ooc-motive")?.answer,
    ).toBe("I can't share hidden details about that.");
    expect(unreached.factsHere.map((f) => f.id)).not.toContain("kf-actor");
    expect(unreached.factsHere.map((f) => f.id)).not.toContain("kf-motive");
    expect(unreached.factsHere.map((f) => f.id)).not.toContain("kf-readaloud");
    expect(unreached.transcript[1]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(unreached.transcript[2]?.narration).toBe(
      "Some details from this scene are hidden.",
    );

    const reached = deriveSoloPlayerView({
      session: {
        ...sessionWithLeaks,
        packageProgress: { sceneId: "scene-steps" } as never,
      },
      sourcePackage: pkg,
    });
    expect(reached.factsHere.map((f) => f.id)).toContain("kf-readaloud");
    expect(reached.transcript[2]?.narration).toBe(sceneReadAloud);
    expect(reached.transcript[1]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
  });

  it("redacts hidden phrases in saved turn narration while preserving clean and revealed turns", () => {
    const base = makeEmergentSession();
    const pkgSecret = "The brass lantern conceals a cipher key.";
    const pkg = {
      schemaVersion: 1,
      id: "pkg-turn-guard",
      title: "Harbor Mist",
      scenes: [],
      encounters: [],
      clues: [],
      secrets: [{ id: "sec-turn", text: pkgSecret, visibility: "gm-only" }],
    } as unknown as AdventureJsonV1;

    const withLeakedTurns: AdventureSession = {
      ...base,
      turns: [
        base.turns[0]!,
        {
          ...base.turns[0]!,
          id: "turn-session-secret",
          sequence: 2,
          playerAction: "Search the manifest",
          narration:
            "You discover: Hidden motive: poison the harbor master before dawn.",
        },
        {
          ...base.turns[0]!,
          id: "turn-pkg-secret",
          sequence: 3,
          playerAction: "Inspect the lantern",
          narration: pkgSecret,
        },
      ],
    };

    const before = deriveSoloPlayerView({
      session: withLeakedTurns,
      sourcePackage: pkg,
    });
    expect(before.transcript[0]?.narration).toBe(base.turns[0]!.narration);
    expect(before.transcript[1]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(before.transcript[2]?.narration).toBe(
      "Some details from this scene are hidden.",
    );

    const after = deriveSoloPlayerView({
      session: {
        ...withLeakedTurns,
        packageProgress: {
          sceneId: "scene-1",
          revealedSecretIds: ["sec-turn"],
        } as never,
      },
      sourcePackage: pkg,
    });
    expect(after.transcript[1]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(after.transcript[2]?.narration).toBe(pkgSecret);
  });

  it("blocks short (<4 char) package secrets using exact/boundary rules and allows them once revealed", () => {
    const base = makeEmergentSession();
    const pkg = {
      schemaVersion: 1,
      id: "pkg-short",
      title: "Harbor Mist",
      scenes: [],
      encounters: [],
      clues: [],
      secrets: [
        { id: "sec-num", text: "42", visibility: "gm-only" },
        { id: "sec-char", text: "X", visibility: "gm-only" },
        { id: "sec-word", text: "Ash", visibility: "gm-only" },
      ],
    } as unknown as AdventureJsonV1;
    const sessionWithShort: AdventureSession = {
      ...base,
      visibleState: {
        ...base.visibleState,
        knownFacts: [
          ...base.visibleState.knownFacts,
          { id: "kf-num", text: "Pier 42", source: "provisional" },
          { id: "kf-char", text: "X", source: "provisional" },
          { id: "kf-word", text: "Ash on the rail", source: "provisional" },
          { id: "kf-safe", text: "Washing the deck", source: "provisional" },
        ],
      },
      oocExchanges: [
        {
          id: "ooc-num",
          kind: "ooc",
          question: "Which pier?",
          answer: "Dock 42",
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:20:00.000Z",
          updatedAt: "2026-12-20T05:20:00.000Z",
        },
        {
          id: "ooc-extra",
          kind: "ooc",
          question: "Extra?",
          answer: "Extra lantern oil.",
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:21:00.000Z",
          updatedAt: "2026-12-20T05:21:00.000Z",
        },
      ],
    };

    const hidden = deriveSoloPlayerView({
      session: sessionWithShort,
      sourcePackage: pkg,
    });
    expect(hidden.factsHere.map((f) => f.id)).not.toContain("kf-num");
    expect(hidden.factsHere.map((f) => f.id)).not.toContain("kf-char");
    expect(hidden.factsHere.map((f) => f.id)).not.toContain("kf-word");
    expect(hidden.factsHere.map((f) => f.id)).toContain("kf-safe");
    expect(hidden.oocExchanges.find((e) => e.id === "ooc-num")?.answer).toBe(
      "I can't share hidden details about that.",
    );
    expect(hidden.oocExchanges.find((e) => e.id === "ooc-extra")?.answer).toBe(
      "Extra lantern oil.",
    );

    const revealed = deriveSoloPlayerView({
      session: {
        ...sessionWithShort,
        packageProgress: {
          sceneId: "scene-1",
          revealedSecretIds: ["sec-num", "sec-char", "sec-word"],
        } as never,
      },
      sourcePackage: pkg,
    });
    expect(revealed.factsHere.map((f) => f.id)).toEqual(
      expect.arrayContaining(["kf-num", "kf-char", "kf-word", "kf-safe"]),
    );
    expect(revealed.oocExchanges.find((e) => e.id === "ooc-num")?.answer).toBe(
      "Dock 42",
    );
  });

  it("fails closed when a package-backed session lacks its sourcePackage inventory", () => {
    const base = makeEmergentSession();
    const pinned: AdventureSession = {
      ...base,
      sourcePackage: {
        id: "pkg-missing",
        title: "Missing Package",
        sha256: "abc123",
      } as never,
    };

    const view = deriveSoloPlayerView({ session: pinned, sourcePackage: null });
    expect(view.headerTitle).toBe("Solo adventure");
    expect(view.factsHere).toEqual([]);
    expect(view.transcript[0]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(view.oocExchanges.find((e) => e.id === "ooc-ok")?.answer).toBe(
      "I can't share hidden details about that.",
    );
  });

  it("stays under budget with 200 distinct >300-char package secrets across 500 turns", () => {
    const base = makeEmergentSession();
    const turns = Array.from({ length: 500 }, (_, i) => ({
      ...base.turns[0]!,
      id: `turn-long-${i}`,
      sequence: i + 1,
      playerAction: `Walk pier ${i + 1}`,
      narration: `Lantern light glints on wet stone section ${i + 1}.`,
    }));
    const secrets = Array.from({ length: 200 }, (_, i) => ({
      id: `long-sec-${i}`,
      text: `${"x".repeat(260)}-phrase-${String(i).padStart(3, "0")}-${"y".repeat(50)}`,
      visibility: "gm-only",
    }));
    const pkg = {
      schemaVersion: 1,
      id: "pkg-long-scale",
      title: "Harbor Mist",
      scenes: [],
      encounters: [],
      clues: [],
      secrets,
    } as unknown as AdventureJsonV1;
    const large: AdventureSession = {
      ...base,
      turns: [
        ...turns,
        {
          ...base.turns[0]!,
          id: "turn-long-leak",
          sequence: 501,
          playerAction: "Inspect box",
          narration: `Contains ${secrets[150]!.text}`,
        },
      ],
    };

    const start = performance.now();
    const view = deriveSoloPlayerView({ session: large, sourcePackage: pkg });
    const elapsedMs = performance.now() - start;

    expect(view.transcript).toHaveLength(501);
    expect(view.transcript[500]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(elapsedMs).toBeLessThan(500);
  });

  it("caches compiled package guard and incrementally projects appended turns across repeated updates (#6151)", () => {
    const base = makeEmergentSession();
    let gmNotesReads = 0;
    let initialTurnSuggestedReads = 0;

    const initialTurns = Array.from({ length: 120 }, (_, i) => {
      const turn = {
        ...base.turns[0]!,
        id: `turn-inc-${i}`,
        sequence: i + 1,
        playerAction: `Inspect dock ${i + 1}`,
        narration: `Fog curls around dock ${i + 1}.`,
      };
      Object.defineProperty(turn, "suggestedActions", {
        enumerable: true,
        get() {
          initialTurnSuggestedReads += 1;
          return [`Check pier ${i + 1}`];
        },
      });
      return turn;
    });

    const locations = Array.from({ length: 150 }, (_, i) => {
      const rec: Record<string, unknown> = {
        id: `loc-heavy-${i}`,
        name: `Hidden Vault ${i}`,
        visibility: "gm-only",
      };
      Object.defineProperty(rec, "gmNotes", {
        enumerable: true,
        get() {
          gmNotesReads += 1;
          return `GM-only vault code obsidian-cipher-${String(i).padStart(3, "0")}`;
        },
      });
      return rec;
    });

    const revealableSecretText = "The sunken bell lies beneath North Pier.";
    const pkg = {
      schemaVersion: 1,
      id: "pkg-inc-cache",
      title: "Harbor Mist",
      locations,
      actors: [],
      factions: [],
      scenes: [],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [
        {
          id: "sec-bell",
          text: revealableSecretText,
          visibility: "gm-only",
        },
      ],
      endings: [],
    } as unknown as AdventureJsonV1;

    let session: AdventureSession = {
      ...base,
      id: "sess-inc-cache-1",
      packageProgress: {
        sceneId: "scene-start",
        revealedSecretIds: [],
      },
      turns: initialTurns,
    };

    const start = performance.now();
    const firstView = deriveSoloPlayerView({ session, sourcePackage: pkg });
    expect(firstView.transcript).toHaveLength(120);
    expect(gmNotesReads).toBe(150);
    expect(initialTurnSuggestedReads).toBe(120);

    // 40 incremental turn updates must reuse both the compiled package guard
    // and the projected historical turns without re-scanning old turns or gmNotes.
    for (let step = 0; step < 40; step += 1) {
      const seq = 121 + step;
      session = {
        ...session,
        turns: [
          ...session.turns,
          {
            ...base.turns[0]!,
            id: `turn-appended-${step}`,
            sequence: seq,
            playerAction: `Follow lantern ${step}`,
            narration:
              step === 10
                ? "Leaked GM-only vault code obsidian-cipher-042 in narration"
                : step === 20
                  ? revealableSecretText
                  : `Calm tide on step ${step}.`,
          },
        ],
      };
      const view = deriveSoloPlayerView({ session, sourcePackage: pkg });
      expect(view.transcript).toHaveLength(seq);
      if (step === 10) {
        expect(view.transcript[seq - 1]?.narration).toBe(
          "Some details from this scene are hidden.",
        );
      }
      if (step === 20) {
        expect(view.transcript[seq - 1]?.narration).toBe(
          "Some details from this scene are hidden.",
        );
      }
    }
    const elapsedMs = performance.now() - start;

    expect(gmNotesReads).toBe(150);
    expect(initialTurnSuggestedReads).toBe(120);
    expect(elapsedMs).toBeLessThan(500);

    // Revealing a package secret invalidates the guard and un-redacts authorized text.
    const revealedSession: AdventureSession = {
      ...session,
      packageProgress: {
        sceneId: "scene-start",
        revealedSecretIds: ["sec-bell"],
      },
    };
    const revealedView = deriveSoloPlayerView({
      session: revealedSession,
      sourcePackage: pkg,
    });
    expect(revealedView.transcript[140]?.narration).toBe(revealableSecretText);
    expect(revealedView.transcript[130]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(gmNotesReads).toBe(150);

    // Adding a new hidden session secret invalidates session guard without re-reading package gmNotes.
    const tightenedSession: AdventureSession = {
      ...revealedSession,
      hiddenState: {
        ...revealedSession.hiddenState,
        secrets: [
          ...revealedSession.hiddenState.secrets,
          {
            id: "sec-late",
            text: "Calm tide on step 5",
            status: "hidden",
          },
        ],
      },
    };
    const tightenedView = deriveSoloPlayerView({
      session: tightenedSession,
      sourcePackage: pkg,
    });
    expect(tightenedView.transcript[125]?.narration).toBe(
      "Some details from this scene are hidden.",
    );
    expect(gmNotesReads).toBe(150);
  });

  it("projects clock and isUnexpandedHorizon while omitting GM-only clock fields and initializing eventClock", () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Horizon Bell",
      summary: "Stop the bell.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Fog settles over the pier.",
        "",
        "## Primary Objective & Pressure",
        "Stop the bell.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Events |",
        "| Steps | 3 |",
        "| Trigger | a lantern goes dark |",
        "| Climax at | SECRET_SANCTUM_CLIMAX |",
        "| Midpoint turn | -1 step |",
        "",
        "## Key Locations",
        "- **Dock**: Timber pier.",
        "- **[Horizon — Act 2] Deep Vault**: Flooded crypt.",
        "  - **Hook:** Something knocks below.",
        "  - **Stakes:** Secret vault stakes.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const session = initialSession({
      vaultId: "vault-clock",
      title: "Horizon Bell",
      premise: "Stop the bell.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Courier",
      },
      sourcePackageDoc: compiled.package,
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "sess-clock-1",
    });

    expect(session.eventClock).toEqual({
      version: 1,
      steps: 3,
      currentStep: 0,
      movedBy: "a lantern goes dark",
      events: [],
    });

    const withSecretCause: AdventureSession = {
      ...session,
      eventClock: {
        ...session.eventClock!,
        currentStep: 1,
        events: [
          {
            id: "t1:clock",
            turnId: "t1",
            fromStep: 0,
            toStep: 1,
            cause: "SECRET_GM_CAUSE_DO_NOT_LEAK",
          },
        ],
      },
    };

    const view = deriveSoloPlayerView({
      session: withSecretCause,
      sourcePackage: compiled.package,
    });
    expect(view.isUnexpandedHorizon).toBe(true);
    expect(view.clock).toEqual({
      mode: "events",
      steps: 3,
      currentStep: 1,
      movedBy: "a lantern goes dark",
    });
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain("SECRET_GM_CAUSE_DO_NOT_LEAK");
    expect(serialized).not.toContain("SECRET_SANCTUM_CLIMAX");
    expect(serialized).not.toContain("midpointCost");

    const plainView = deriveSoloPlayerView({
      session: makeEmergentSession(),
      sourcePackage: null,
    });
    expect(plainView.clock).toBeNull();
    expect(plainView.isUnexpandedHorizon).toBe(false);
  });
});
