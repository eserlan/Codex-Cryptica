import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseAdventureSession,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { AdventureFocusCompletion } from "./adventure-focus-completion.svelte.js";

const disposers: Array<() => void> = [];
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

function completedSession() {
  const now = "2026-11-27T00:00:00.000Z";
  const emptyPatch = () => ({ add: [], update: [], removeIds: [] });
  return parseAdventureSession({
    schemaVersion: 3,
    id: "session-1",
    vaultId: "vault-1",
    title: "The eastern gate",
    status: "active",
    createdAt: now,
    updatedAt: now,
    lastPlayedAt: now,
    revision: 1,
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "A guide",
    },
    premise: "Open the eastern gate",
    sourceRecords: [],
    visibleState: {
      objectives: [],
      activeCharacters: [],
      knownFacts: [
        {
          id: "impact-1",
          text: "The eastern gate is open.",
          source: "provisional",
        },
      ],
      relationships: [],
    },
    hiddenState: { secrets: [], gmThreads: [] },
    provisionalFacts: [],
    pendingRoll: null,
    turns: [
      {
        id: "turn-1",
        sequence: 1,
        inputId: "input-1",
        playerAction: "Open the gate",
        narration: "The eastern gate swings open.",
        visiblePatch: {
          objectives: emptyPatch(),
          activeCharacters: emptyPatch(),
          knownFacts: emptyPatch(),
          relationships: emptyPatch(),
        },
        hiddenPatch: { secrets: emptyPatch(), gmThreads: emptyPatch() },
        revealedSecretIds: [],
        sourceRecordIds: [],
        provisionalFactIds: [],
        committedAt: now,
      },
    ],
    emergentThreads: [
      {
        id: "thread-1",
        title: "Open the eastern gate",
        goal: "Open the eastern gate",
        status: "resolved",
        provenance: "play",
        topicTokens: [],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: ["impact-1"],
        linkedCommitmentIds: [],
        openQuestions: [],
        knownConsequences: [],
        gmOnlyDevelopments: [],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: "turn-1",
        turnCount: 1,
        outcome: {
          result: "achieved",
          reason: "The gate was opened.",
          sourceTurnId: "turn-1",
          supportingFactIds: ["impact-1"],
          supportingCommitmentIds: [],
          recordedAt: now,
          sequence: 1,
        },
      },
    ],
  });
}

function setup() {
  const manager = $state({
    session: completedSession(),
    phase: "ready",
    streamedNarration: "",
    readOnly: false,
    acknowledgeCompletion: vi.fn().mockResolvedValue(undefined),
  });
  let completion!: AdventureFocusCompletion;
  disposers.push(
    $effect.root(() => {
      completion = new AdventureFocusCompletion(
        () => manager as unknown as AdventureManager,
        vi.fn(),
        { notify: vi.fn() },
      );
      // The surface and story both consume these derived values.
      $effect(() => {
        void completion.pending;
        void completion.continuations;
      });
    }),
  );
  flushSync();
  return { manager, completion };
}

describe("AdventureFocusCompletion derived state", () => {
  it("shares completion and continuation selections until their session inputs change", () => {
    const { manager, completion } = setup();
    const pending = completion.pending;
    const continuations = completion.continuations;
    expect(pending?.eventId).toBe("emergent:thread-1:turn-1");
    expect(continuations?.sourceOutcomeId).toBe(pending?.eventId);
    expect(completion.pending).toBe(pending);
    expect(completion.continuations).toBe(continuations);

    manager.session.visibleState.knownFacts[0]!.text =
      "The eastern gate remains open.";
    manager.session.revision = 2;
    expect(completion.pending).not.toBe(pending);
    expect(completion.pending?.worldImpacts).toEqual([
      "The eastern gate remains open.",
    ]);
    expect(completion.continuations).not.toBe(continuations);
    expect(completion.continuations?.sourceRevision).toBe(2);
  });

  it.each(["generation", "streaming", "roll"] as const)(
    "hides cached completion choices during %s and restores them afterwards",
    (busy) => {
      const { manager, completion } = setup();
      expect(completion.pending).not.toBeNull();
      if (busy === "generation") manager.phase = "generating";
      if (busy === "streaming") manager.streamedNarration = "The gate opens";
      if (busy === "roll") {
        manager.session.pendingRoll = {
          id: "roll-1",
          inputId: "input-2",
          playerAction: "Hold the gate open",
          uncertainty: "Can the gate stay open?",
          stakes: "The gate might close",
          resolutionStatus: "awaiting-outcome",
          createdAt: manager.session.updatedAt,
        };
      }
      expect(completion.pending).toBeNull();
      expect(completion.continuations).toBeNull();
      manager.phase = "ready";
      manager.streamedNarration = "";
      manager.session.pendingRoll = null;
      expect(completion.pending?.eventId).toBe("emergent:thread-1:turn-1");
      expect(completion.continuations?.sourceOutcomeId).toBe(
        "emergent:thread-1:turn-1",
      );
    },
  );

  it("invalidates both selections after local dismissal even when saving fails", async () => {
    const { manager, completion } = setup();
    const eventId = completion.pending!.eventId;
    expect(completion.continuations).not.toBeNull();
    manager.acknowledgeCompletion.mockRejectedValueOnce(new Error("save"));
    await completion.continueExploring(eventId);
    expect(manager.acknowledgeCompletion).toHaveBeenCalledWith(eventId);
    expect(completion.pending).toBeNull();
    expect(completion.continuations).toBeNull();
  });

  it("surfaces an unacknowledged earlier-turn completion when the latest OOC exchange confirms finish-arc", () => {
    const { manager, completion } = setup();
    // Advance one turn beyond the resolved outcome without acknowledging it
    manager.session = {
      ...manager.session,
      revision: 2,
      turns: [
        ...manager.session.turns,
        {
          id: "turn-2",
          inputId: "input-2",
          sequence: 2,
          playerAction: "Thank the clerk",
          narration: "The clerk bows.",
          committedAt: "2026-11-20T12:01:00.000Z",
          visiblePatch: {
            objectives: { add: [], update: [], removeIds: [] },
            activeCharacters: { add: [], update: [], removeIds: [] },
            knownFacts: { add: [], update: [], removeIds: [] },
            relationships: { add: [], update: [], removeIds: [] },
          },
          hiddenPatch: {
            secrets: { add: [], update: [], removeIds: [] },
            gmThreads: { add: [], update: [], removeIds: [] },
          },
          revealedSecretIds: [],
          provisionalFactIds: [],
          sourceRecordIds: [],
        },
      ],
    };
    expect(completion.pending).toBeNull();

    manager.session = {
      ...manager.session,
      revision: 3,
      oocExchanges: [
        {
          id: "ooc-1",
          kind: "ooc",
          question: "We are done with this adventure.",
          answer: "The compact is ratified—ready to finish whenever you are.",
          status: "answered",
          classification: "established",
          lifecycleIntent: "finish-arc",
          afterTurnCount: 2,
          createdAt: "2026-11-20T12:02:00.000Z",
          updatedAt: "2026-11-20T12:02:01.000Z",
        },
      ],
    };
    expect(completion.pending?.eventId).toBe("emergent:thread-1:turn-1");
  });

  it("threads peekSourcePackage into selectPendingAdventureCompletion so pkg.endings[] auto-surface (#6446)", () => {
    const base = completedSession();
    const pkg = {
      locations: [],
      actors: [],
      factions: [],
      scenes: [],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [],
      unresolved: [],
      endings: [
        {
          id: "ending-1",
          title: "The Eastern Gate Opens",
          description: "Dawn spills across the eastern road.",
          conditions: ["Resolution of objective: Open the gate"],
          epistemicStatus: "explicit",
        },
      ],
    } as unknown as AdventureJsonV1;
    const pkgSession = parseAdventureSession({
      ...base,
      emergentThreads: [],
      sourcePackage: {
        packageId: "pkg-gate",
        hash: "a".repeat(64),
        version: "1.0.0",
        formatVersion: "1.0.0",
      },
      packageProgress: {
        version: 1,
        sceneId: "scene-1",
        records: [],
        events: [],
        reachedEndingIds: ["ending-1"],
      },
      turns: [
        {
          ...base.turns[0]!,
          reachedEndingId: "ending-1",
        },
      ],
    });
    const manager = $state({
      session: pkgSession,
      phase: "ready",
      streamedNarration: "",
      readOnly: false,
      peekSourcePackage: () => pkg,
      acknowledgeCompletion: vi.fn().mockResolvedValue(undefined),
    });
    let completion!: AdventureFocusCompletion;
    disposers.push(
      $effect.root(() => {
        completion = new AdventureFocusCompletion(
          () => manager as unknown as AdventureManager,
          vi.fn(),
          { notify: vi.fn() },
        );
        $effect(() => {
          void completion.pending;
        });
      }),
    );
    flushSync();

    expect(completion.pending).toMatchObject({
      source: "ending",
      heading: "The Eastern Gate Opens",
      epilogue: "Dawn spills across the eastern road.",
    });
  });
});
