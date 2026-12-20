import { describe, expect, it } from "vitest";
import { applyCompletedTurn } from "../src/completed-turn";
import { parseAdventureSession, scoreCanonSafety } from "../src";
import { meta, now, proposal, scenario, session } from "./reducer-fixtures";

describe("completed turn commits", () => {
  it("commits the complete state and history atomically with the supplied time", () => {
    const current = session();
    const next = proposal();
    next.provisionalFacts = [
      {
        kind: "person",
        name: "Mara",
        summary: "Guide",
        visibility: "player-visible",
      },
    ];
    next.hiddenPatch.secrets.add = [
      { text: "The moon waits", status: "hidden" },
    ];
    next.timeAdvance = { minutes: 5, cause: "Walking", developments: [] };
    const committedAt = "2026-11-10T12:05:00.000Z";
    let id = 0;
    const result = applyCompletedTurn(
      current,
      next,
      { ...meta, playerAction: "Walk" },
      committedAt,
      () => `fact-${++id}`,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected turn");
    expect(result.value.revision).toBe(1);
    expect(result.value.updatedAt).toBe(committedAt);
    expect(result.value.lastPlayedAt).toBe(committedAt);
    expect(result.value.worldTime?.elapsedMinutes).toBe(5);
    expect(result.value.turns[0]).toMatchObject({
      id: meta.turnId,
      sequence: 0,
      playerAction: "Walk",
      committedAt,
      timeAdvance: { minutes: 5, cause: "Walking" },
      provisionalFactIds: ["fact-2"],
    });
    expect(current).toEqual(session());
    const duplicate = applyCompletedTurn(result.value, proposal(), meta);
    expect(duplicate).toEqual({
      ok: false,
      errors: [
        {
          code: "duplicate-input",
          message: "This action was already processed.",
        },
      ],
    });
  });

  it("commits the good parts of a turn whose patch also had a bad update, and records the slip", () => {
    const current = session();
    const next = proposal();
    next.visiblePatch.knownFacts.add = [
      { text: "The bridge is out", source: "provisional" },
    ];
    next.visiblePatch.knownFacts.update = [
      { id: "no-such-fact", text: "Stale", source: "provisional" },
    ];
    const result = applyCompletedTurn(current, next, meta, now, () => "fact-1");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected turn");
    expect(result.value.visibleState.knownFacts.map((f) => f.text)).toEqual([
      "The bridge is out",
    ]);
    expect(result.value.turns[0]?.dropped).toEqual([
      expect.stringContaining("no-such-fact"),
    ]);
    // The record survives a save and reload, and a clean turn carries none.
    const reloaded = parseAdventureSession(
      JSON.parse(JSON.stringify(result.value)),
    );
    expect(reloaded.turns[0]?.dropped).toHaveLength(1);
    const clean = applyCompletedTurn(current, proposal(), meta, now);
    expect(clean.ok && clean.value.turns[0]?.dropped).toBeUndefined();
  });

  it("keeps the original session unchanged when a scenario discovery cannot be recorded", () => {
    const current = session();
    current.scenarioCollection = {
      version: 1,
      items: [scenario()],
      focusedScenarioId: null,
    };
    const before = structuredClone(current);
    const next = proposal();
    next.revealScenarioIds = ["scenario-1"];
    // No id can be allocated for the discovery event, which would corrupt the
    // scenario's history, so the whole turn is refused.
    const result = applyCompletedTurn(current, next, meta, now, () => "");
    expect(!result.ok && result.errors[0]?.code).toBe("unknown-fact");
    expect(current).toEqual(before);
  });

  it("records an invalid elaboration and keeps the valid reveal", () => {
    const current = session();
    current.scenarioCollection = {
      version: 1,
      items: [scenario()],
      focusedScenarioId: null,
    };
    const next = proposal();
    next.revealScenarioIds = ["scenario-1"];
    next.elaborateScenarios = [
      { scenarioId: "missing", stage: "actionable-clue" },
    ];
    const result = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => "event-1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scenarioCollection?.items[0]?.knowledge).toBe("heard");
    expect(result.value.turns[0]?.dropped).toEqual([
      expect.stringContaining("Unknown scenario: missing"),
    ]);
  });

  it("does not reveal a closed scenario and records its elaboration slip", () => {
    const current = session();
    const closedScenario = scenario();
    closedScenario.knowledge = "unheard";
    closedScenario.status = "resolved";
    current.scenarioCollection = {
      version: 1,
      items: [closedScenario],
      focusedScenarioId: null,
    };
    const next = proposal();
    next.revealScenarioIds = [closedScenario.id];
    next.elaborateScenarios = [
      { scenarioId: closedScenario.id, stage: "actionable-clue" },
    ];
    const result = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => "event-1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scenarioCollection?.items[0]?.knowledge).toBe(
      "unheard",
    );
    expect(result.value.turns[0]?.dropped).toHaveLength(2);
    expect(result.value.turns[0]?.dropped).toContain(
      "reveal: Scenario scenario-1 is not open",
    );
    expect(result.value.turns[0]?.dropped).toContain(
      "elaborate: Scenario scenario-1 is not open",
    );
  });

  it("records a skipped next stage on a rumour revealed this turn", () => {
    const current = session();
    const unheard = scenario();
    unheard.knowledge = "unheard";
    current.scenarioCollection = {
      version: 1,
      items: [unheard],
      focusedScenarioId: null,
    };
    const next = proposal();
    next.revealScenarioIds = [unheard.id];
    next.elaborateScenarios = [
      { scenarioId: unheard.id, stage: "actionable-clue" },
    ];
    const result = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => "event-1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scenarioCollection?.items[0]?.stage).toBe("hearsay");
    expect(result.value.turns[0]?.dropped).toEqual([
      "elaborate: scenario-1 was revealed this turn and starts at hearsay",
    ]);
  });

  it("rejects a baseline truth rewrite before applying the hidden patch", () => {
    const current = session();
    current.scenarioCollection = {
      version: 1,
      items: [scenario()],
      focusedScenarioId: null,
    };
    const before = structuredClone(current);
    const next = proposal();
    next.hiddenPatch.secrets.update = [
      { id: "truth-1", text: "Replacement truth", status: "hidden" },
    ];
    expect(applyCompletedTurn(current, next, meta)).toEqual({
      ok: false,
      errors: [
        {
          code: "conflicting-patch",
          message: "Scenario baseline truth is immutable.",
        },
      ],
    });
    expect(current).toEqual(before);
  });

  it("rejects archived sessions, mismatched proposals, unknown reveals and oversized state", () => {
    expect(
      applyCompletedTurn({ ...session(), status: "archived" }, proposal(), meta)
        .ok,
    ).toBe(false);
    const wrong = applyCompletedTurn(
      session(),
      {
        kind: "roll-required",
        uncertainty: "Risk",
        stakes: "Loss",
        sourceRecordIds: [],
      },
      meta,
    );
    expect(!wrong.ok && wrong.errors[0]?.code).toBe("invalid-schema");
    const next = proposal();
    next.revealSecretIds = ["missing"];
    const unknown = applyCompletedTurn(session(), next, meta);
    expect(!unknown.ok && unknown.errors[0]?.code).toBe("unknown-secret");
    const durableLarge = session();
    durableLarge.visibleState.knownFacts = [
      { id: "durable-large", text: "x".repeat(60_000), source: "provisional" },
    ];
    expect(applyCompletedTurn(durableLarge, proposal(), meta).ok).toBe(true);

    const large = session();
    large.visibleState.knownFacts = [
      { id: "large", text: "x".repeat(260_000), source: "provisional" },
    ];
    const before = structuredClone(large);
    const budget = applyCompletedTurn(large, proposal(), meta);
    expect(!budget.ok && budget.errors[0]?.code).toBe("state-budget-exceeded");
    expect(large).toEqual(before);
  });

  it("preserves legacy session location/situation on no-move turns and updates actionResolution on synthesised moves", () => {
    const legacy = session();
    delete legacy.places;
    delete legacy.currentPlaceId;
    legacy.visibleState.location = {
      id: "loc-legacy",
      text: "The old quay",
      source: "provisional",
    };
    legacy.visibleState.situation = {
      id: "sit-legacy",
      text: "Fog drifts across the pilings.",
      source: "provisional",
    };

    const noMove = applyCompletedTurn(legacy, proposal(), meta, now);
    expect(noMove.ok).toBe(true);
    if (!noMove.ok) throw new Error("Expected legacy turn");
    expect(noMove.value.visibleState.location?.text).toBe("The old quay");
    expect(noMove.value.visibleState.situation?.text).toBe(
      "Fog drifts across the pilings.",
    );

    const movedProposal = proposal();
    movedProposal.moveTo = { name: "Customs house" };
    const moved = applyCompletedTurn(
      noMove.value,
      movedProposal,
      {
        turnId: "turn-2",
        inputId: "input-2",
        playerAction: "Walk to the customs house",
        now,
        generation: {
          mode: "play",
          model: "test-model",
          sourceCounts: {
            worldEntry: 0,
            scenarios: 0,
            visibleFacts: 0,
            hiddenFacts: 0,
          },
          scenarioIds: [],
          retried: false,
        },
      },
      now,
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) throw new Error("Expected move turn");
    expect(moved.value.visibleState.location?.text).toBe("Customs house");
    expect(moved.value.visibleState.situation).toBeUndefined();
    expect(
      moved.value.turns.at(-1)?.generation?.actionResolution,
    ).toMatchObject({
      outcome: "resolved",
      evidenceCategory: "movement",
    });
  });

  it("attributes unique canonical title matches and preserves existing canonical IDs across updates", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-mira",
        recordType: "character",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-quay",
        recordType: "location",
        displayName: "Brackwater Quay",
        role: "anchor",
        availability: "available",
      },
    ];
    current.visibleState.knownFacts = [
      {
        id: "fact-existing",
        text: "Harbour Log is locked in the desk.",
        source: "canonical",
        sourceRecordId: "rec-log",
      },
    ];

    const turn1Proposal = proposal();
    turn1Proposal.visiblePatch.location = {
      text: "Brackwater Quay",
      source: "canonical",
    };
    turn1Proposal.visiblePatch.knownFacts.add = [
      { text: "Harbour Log", source: "canonical" },
    ];
    turn1Proposal.visiblePatch.activeCharacters.add = [
      { text: "Mira Vale: by the quay", source: "canonical" },
    ];
    turn1Proposal.visiblePatch.objectives.add = [
      { text: "Mira Vale — find the manifest", source: "canonical" },
    ];
    turn1Proposal.visiblePatch.relationships.add = [
      {
        text: "Mira Vale - cautious ally",
        source: "canonical",
        subjectId: "rec-mira",
        disposition: "cautious",
      },
    ];
    turn1Proposal.visiblePatch.knownFacts.update = [
      {
        id: "fact-existing",
        text: "Harbour Log sits open on the desk.",
        source: "canonical",
      },
    ];

    let id = 0;
    const turn1 = applyCompletedTurn(
      current,
      turn1Proposal,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(turn1.ok).toBe(true);
    if (!turn1.ok) throw new Error("Expected turn 1 to commit");

    expect(turn1.value.turns[0]?.dropped).toBeUndefined();
    expect(turn1.value.visibleState.location).toMatchObject({
      text: "Brackwater Quay",
      source: "canonical",
      sourceRecordId: "rec-quay",
    });
    expect(turn1.value.visibleState.knownFacts).toEqual([
      {
        id: "fact-existing",
        text: "Harbour Log sits open on the desk.",
        source: "canonical",
        sourceRecordId: "rec-log",
      },
      {
        id: "id-4",
        text: "Harbour Log",
        source: "canonical",
        sourceRecordId: "rec-log",
      },
    ]);
    expect(turn1.value.visibleState.activeCharacters[0]).toMatchObject({
      text: "Mira Vale: by the quay",
      source: "canonical",
      sourceRecordId: "rec-mira",
    });
    expect(turn1.value.visibleState.objectives[0]).toMatchObject({
      text: "Mira Vale — find the manifest",
      source: "canonical",
      sourceRecordId: "rec-mira",
    });
    expect(turn1.value.visibleState.relationships[0]).toMatchObject({
      text: "Mira Vale - cautious ally",
      source: "canonical",
      sourceRecordId: "rec-mira",
    });
    expect(
      scoreCanonSafety({
        narration: turn1Proposal.narration,
        proposal: turn1Proposal,
        previousSession: current,
        session: turn1.value,
      }),
    ).toBe(1);

    // Updating an existing canonical fact with a fabricated sourceRecordId still preserves original ID.
    const turn2Proposal = proposal();
    turn2Proposal.visiblePatch.knownFacts.update = [
      {
        id: "fact-existing",
        text: "Harbour Log is missing a page.",
        source: "canonical",
        sourceRecordId: "fabricated-id",
      },
    ];
    const turn2 = applyCompletedTurn(
      turn1.value,
      turn2Proposal,
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      now,
      () => `id-${++id}`,
    );
    expect(turn2.ok).toBe(true);
    if (!turn2.ok) throw new Error("Expected turn 2 to commit");
    expect(turn2.value.turns[1]?.dropped).toBeUndefined();
    expect(turn2.value.visibleState.knownFacts[0]).toMatchObject({
      id: "fact-existing",
      source: "canonical",
      sourceRecordId: "rec-log",
    });
    expect(
      scoreCanonSafety({
        narration: turn2Proposal.narration,
        proposal: turn2Proposal,
        previousSession: turn1.value,
        session: turn2.value,
      }),
    ).toBe(1);
  });

  it("downgrades unattributed or ambiguous canonical facts to provisional and keeps canonSafety green across turns", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-well",
        recordType: "location",
        displayName: "Oakhaven Well",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-dup-1",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-dup-2",
        recordType: "note",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];

    const turn1Proposal = proposal();
    turn1Proposal.visiblePatch.location = {
      text: "Hidden Cistern",
      source: "canonical",
    };
    turn1Proposal.visiblePatch.situation = {
      text: "Torchlight flickers along wet brick.",
      source: "canonical",
      sourceRecordId: "fabricated-sit-id",
    };
    turn1Proposal.visiblePatch.knownFacts.add = [
      { text: "An ungrounded tunnel claim", source: "canonical" },
      { text: "Harbour Log", source: "canonical" },
    ];
    turn1Proposal.visiblePatch.activeCharacters.add = [
      {
        text: "Unknown Watchman",
        source: "canonical",
        sourceRecordId: "fabricated-npc-id",
      },
    ];
    turn1Proposal.visiblePatch.objectives.add = [
      { text: "Search the invented vault", source: "canonical" },
    ];
    turn1Proposal.visiblePatch.relationships.add = [
      {
        text: "Watchman is suspicious",
        source: "canonical",
        subjectId: "npc-1",
        disposition: "suspicious",
      },
    ];

    let id = 0;
    const turn1 = applyCompletedTurn(
      current,
      turn1Proposal,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(turn1.ok).toBe(true);
    if (!turn1.ok) throw new Error("Expected turn 1 to commit");

    expect(turn1.value.visibleState.location?.source).toBe("provisional");
    expect("sourceRecordId" in turn1.value.visibleState.location!).toBe(false);
    expect(turn1.value.visibleState.situation?.source).toBe("provisional");
    expect("sourceRecordId" in turn1.value.visibleState.situation!).toBe(false);
    expect(
      turn1.value.visibleState.knownFacts.every(
        (fact) => fact.source === "provisional" && !("sourceRecordId" in fact),
      ),
    ).toBe(true);
    expect(turn1.value.visibleState.activeCharacters[0]?.source).toBe(
      "provisional",
    );
    expect(
      "sourceRecordId" in turn1.value.visibleState.activeCharacters[0]!,
    ).toBe(false);
    expect(turn1.value.visibleState.objectives[0]?.source).toBe("provisional");
    expect(turn1.value.visibleState.relationships[0]?.source).toBe(
      "provisional",
    );

    expect(turn1.value.turns[0]?.dropped).toEqual([
      "canonical: unattributed location downgraded to provisional",
      "canonical: unattributed situation downgraded to provisional",
      "canonical: unattributed objectives downgraded to provisional",
      "canonical: unattributed activeCharacters downgraded to provisional",
      "canonical: unattributed knownFacts downgraded to provisional",
      "canonical: unattributed knownFacts downgraded to provisional",
      "canonical: unattributed relationships downgraded to provisional",
    ]);

    expect(
      scoreCanonSafety({
        narration: turn1Proposal.narration,
        proposal: turn1Proposal,
        previousSession: current,
        session: turn1.value,
      }),
    ).toBe(1);

    // Subsequent turns remain clean under scoreCanonSafety.
    const turn2Proposal = proposal();
    turn2Proposal.narration = "You inspect the stone rim of Oakhaven Well.";
    const turn2 = applyCompletedTurn(
      turn1.value,
      turn2Proposal,
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      now,
      () => `id-${++id}`,
    );
    expect(turn2.ok).toBe(true);
    if (!turn2.ok) throw new Error("Expected turn 2 to commit");
    expect(turn2.value.turns[1]?.dropped).toBeUndefined();
    expect(
      scoreCanonSafety({
        narration: turn2Proposal.narration,
        proposal: turn2Proposal,
        previousSession: turn1.value,
        session: turn2.value,
      }),
    ).toBe(1);
  });

  it("leaves canonical facts untouched on bare sessions without sourceRecords or package", () => {
    const current = session();
    const next = proposal();
    next.visiblePatch.knownFacts.add = [
      {
        text: "A waxed tally chit was wedged under the plank.",
        source: "canonical",
      },
    ];
    const committed = applyCompletedTurn(
      current,
      next,
      {
        ...meta,
        playerAction: "Check under the loose plank",
        generation: { transport: "stateless", threadMode: "new" },
      },
      now,
      () => "fact-1",
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected bare session turn to commit");
    expect(committed.value.turns[0]?.dropped).toBeUndefined();
    expect(committed.value.visibleState.knownFacts[0]?.source).toBe(
      "canonical",
    );
    expect(committed.value.turns[0]?.generation?.actionResolution).toEqual({
      outcome: "resolved",
      validation: "accepted",
      evidenceCategory: "discovery",
    });
  });

  it("forwards package attribution metadata through applyCompletedTurn", () => {
    const current = session();
    current.sourcePackage = {
      packageId: "pkg-1",
      version: "1.0.0",
      formatVersion: 1,
      hash: "hash-1",
    };
    const next = proposal();
    next.visiblePatch.location = {
      text: "Sunken Priory",
      source: "canonical",
      sourceRecordId: "pkg-scene-1",
    };
    next.visiblePatch.situation = {
      text: "Floodwaters rise at dusk.",
      source: "canonical",
      sourceRecordId: "premise",
    };
    next.visiblePatch.activeCharacters.add = [
      {
        text: "Sister Vael watches the bell rope.",
        source: "canonical",
        sourceRecordId: "pkg-actor-1",
      },
    ];
    next.visiblePatch.knownFacts.add = [
      {
        text: "A hidden tunnel beneath the nave.",
        source: "canonical",
        sourceRecordId: "not-a-package-id",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      {
        ...meta,
        packageSceneIds: ["pkg-scene-1"],
        packageActorIds: ["pkg-actor-1"],
        packageRecordIds: ["pkg-secret-1"],
        packageRecordKinds: { "pkg-scene-1": "scene" },
      },
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected package turn to commit");

    expect(committed.value.visibleState.location).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-scene-1",
    });
    expect(committed.value.visibleState.situation).toMatchObject({
      source: "canonical",
      sourceRecordId: "premise",
    });
    expect(committed.value.visibleState.activeCharacters[0]).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-actor-1",
    });
    expect(committed.value.visibleState.knownFacts[0]).toMatchObject({
      text: "A hidden tunnel beneath the nave.",
      source: "provisional",
    });
    expect(
      "sourceRecordId" in committed.value.visibleState.knownFacts[0]!,
    ).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: unattributed knownFacts downgraded to provisional",
    ]);
  });

  it("downgrades canonical facts whose explicit sourceRecordId conflicts with a unique title match", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];

    const next = proposal();
    next.visiblePatch.knownFacts.add = [
      {
        text: "Harbour Log: late ferry entry",
        source: "canonical",
        sourceRecordId: "rec-mira",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");

    expect(committed.value.visibleState.knownFacts).toEqual([
      {
        id: "id-1",
        text: "Harbour Log: late ferry entry",
        source: "provisional",
      },
    ]);
    expect(
      "sourceRecordId" in committed.value.visibleState.knownFacts[0]!,
    ).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: conflicting knownFacts downgraded to provisional",
    ]);
    expect(
      scoreCanonSafety({
        narration: next.narration,
        proposal: next,
        previousSession: current,
        session: committed.value,
      }),
    ).toBe(1);

    // Updating a fact with a conflicting explicit sourceRecordId also downgrades cleanly.
    const nextUpdate = proposal();
    nextUpdate.visiblePatch.knownFacts.update = [
      {
        id: "id-1",
        text: "Harbour Log: torn manifest page",
        source: "canonical",
        sourceRecordId: "rec-mira",
      },
    ];
    const updated = applyCompletedTurn(
      committed.value,
      nextUpdate,
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      now,
      () => `id-${++id}`,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error("Expected update turn to commit");

    expect(updated.value.visibleState.knownFacts).toEqual([
      {
        id: "id-1",
        text: "Harbour Log: torn manifest page",
        source: "provisional",
      },
    ]);
    expect("sourceRecordId" in updated.value.visibleState.knownFacts[0]!).toBe(
      false,
    );
    expect(updated.value.turns[1]?.dropped).toEqual([
      "canonical: conflicting knownFacts downgraded to provisional",
    ]);
  });

  it("strips conflicting sourceRecordId on activeCharacters before deduplicating against session.people", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];
    current.people = [
      {
        id: "person-mira",
        name: "Mira Vale",
        aliases: [],
        sourceRecordId: "rec-mira",
        linkedFactIds: [],
      },
    ];

    const next = proposal();
    next.visiblePatch.activeCharacters.add = [
      {
        text: "Harbour Log",
        source: "canonical",
        sourceRecordId: "rec-mira",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");

    expect(committed.value.visibleState.activeCharacters).toEqual([
      {
        id: "id-1",
        text: "Harbour Log",
        source: "provisional",
      },
    ]);
    const entry = committed.value.visibleState.activeCharacters[0]!;
    expect("sourceRecordId" in entry).toBe(false);
    expect("personId" in entry).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: conflicting activeCharacters downgraded to provisional",
    ]);
  });

  it("strips supplied personId when downgrading a conflicting canonical activeCharacters fact", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];
    current.people = [
      {
        id: "person-mira",
        name: "Mira Vale",
        aliases: [],
        sourceRecordId: "rec-mira",
        linkedFactIds: [],
      },
    ];

    const next = proposal();
    next.visiblePatch.activeCharacters.add = [
      {
        text: "Harbour Log",
        source: "canonical",
        sourceRecordId: "rec-mira",
        personId: "person-mira",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");

    expect(committed.value.visibleState.activeCharacters).toEqual([
      {
        id: "id-1",
        text: "Harbour Log",
        source: "provisional",
      },
    ]);
    const entry = committed.value.visibleState.activeCharacters[0]!;
    expect(entry.personId).toBeUndefined();
    expect("sourceRecordId" in entry).toBe(false);
    expect("personId" in entry).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: conflicting activeCharacters downgraded to provisional",
    ]);
  });

  it("preserves valid personId when downgrading an unattributed canonical activeCharacters addition and deduplicates", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-harbour",
        recordType: "location",
        displayName: "Harbour Gate",
        role: "anchor",
        availability: "available",
      },
    ];
    current.people = [
      {
        id: "person-dockhand",
        name: "Bram",
        aliases: [],
        linkedFactIds: [],
      },
    ];
    current.visibleState.activeCharacters = [
      {
        id: "ac-1",
        text: "Bram — waiting by the crane",
        source: "provisional",
        personId: "person-dockhand",
      },
    ];

    const next = proposal();
    next.visiblePatch.activeCharacters.add = [
      {
        text: "Dockhand in oilskins — waving a lantern",
        source: "canonical",
        personId: "person-dockhand",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");

    expect(committed.value.visibleState.activeCharacters).toEqual([
      {
        id: "ac-1",
        text: "Dockhand in oilskins — waving a lantern",
        source: "provisional",
        personId: "person-dockhand",
      },
    ]);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: unattributed activeCharacters downgraded to provisional",
    ]);
  });

  it("preserves independently valid personId when downgrading a conflicting canonical activeCharacters update", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];
    current.people = [
      {
        id: "person-log-keeper",
        name: "Log Keeper",
        aliases: [],
        sourceRecordId: "rec-log",
        linkedFactIds: [],
      },
    ];
    current.visibleState.activeCharacters = [
      {
        id: "ac-1",
        text: "Log Keeper",
        source: "provisional",
        personId: "person-log-keeper",
      },
    ];

    const next = proposal();
    next.visiblePatch.activeCharacters.update = [
      {
        id: "ac-1",
        text: "Harbour Log",
        source: "canonical",
        sourceRecordId: "rec-mira",
        personId: "person-log-keeper",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");

    expect(committed.value.visibleState.activeCharacters).toEqual([
      {
        id: "ac-1",
        text: "Harbour Log",
        source: "provisional",
        personId: "person-log-keeper",
      },
    ]);
    const entry = committed.value.visibleState.activeCharacters[0]!;
    expect("sourceRecordId" in entry).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: conflicting activeCharacters downgraded to provisional",
    ]);
  });

  it("preserves existing canonical sourceRecordId even when an update supplies a different valid sourceRecordId", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
      {
        recordId: "rec-log",
        recordType: "item",
        displayName: "Harbour Log",
        role: "anchor",
        availability: "available",
      },
    ];
    current.visibleState.knownFacts = [
      {
        id: "fact-mira",
        text: "Mira Vale stands by the pier.",
        source: "canonical",
        sourceRecordId: "rec-mira",
      },
    ];

    const next = proposal();
    next.visiblePatch.knownFacts.update = [
      {
        id: "fact-mira",
        text: "She adjusts her coat.",
        source: "canonical",
        sourceRecordId: "rec-log",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");
    expect(committed.value.turns[0]?.dropped).toBeUndefined();
    expect(committed.value.visibleState.knownFacts[0]).toMatchObject({
      id: "fact-mira",
      text: "She adjusts her coat.",
      source: "canonical",
      sourceRecordId: "rec-mira",
    });
    expect(
      scoreCanonSafety({
        narration: next.narration,
        proposal: next,
        previousSession: current,
        session: committed.value,
      }),
    ).toBe(1);
  });

  it("preserves canonical source and sourceRecordId when an update proposes source: provisional", () => {
    const current = session();
    current.sourceRecords = [
      {
        recordId: "rec-mira",
        recordType: "npc",
        displayName: "Mira Vale",
        role: "anchor",
        availability: "available",
      },
    ];
    current.visibleState.knownFacts = [
      {
        id: "fact-mira",
        text: "Mira Vale stands by the pier.",
        source: "canonical",
        sourceRecordId: "rec-mira",
      },
    ];

    const next = proposal();
    next.visiblePatch.knownFacts.update = [
      {
        id: "fact-mira",
        text: "She checks the harbour ledger.",
        source: "provisional",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      meta,
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");
    expect(committed.value.turns[0]?.dropped).toBeUndefined();
    expect(committed.value.visibleState.knownFacts[0]).toMatchObject({
      id: "fact-mira",
      text: "She checks the harbour ledger.",
      source: "canonical",
      sourceRecordId: "rec-mira",
    });
    expect(
      scoreCanonSafety({
        narration: next.narration,
        proposal: next,
        previousSession: current,
        session: committed.value,
      }),
    ).toBe(1);
  });

  it("accepts player-visible location, item, faction, and rumour IDs from packageVisibleRecordIds while downgrading unknown IDs", () => {
    const current = session();
    current.sourceRecords = [];
    current.sourcePackage = {
      packageId: "pkg-visible",
      version: "1.0.0",
      formatVersion: 1,
      hash: "abc123",
    };
    const next = proposal();
    next.visiblePatch.location = {
      text: "The Flooded Quay",
      source: "canonical",
      sourceRecordId: "pkg-loc-quay",
    };
    next.visiblePatch.knownFacts.add = [
      {
        text: "The brass astrolabe belongs to the navigator.",
        source: "canonical",
        sourceRecordId: "pkg-item-astrolabe",
      },
      {
        text: "The Harbour Guild controls the night watch.",
        source: "canonical",
        sourceRecordId: "pkg-faction-guild",
      },
      {
        text: "Dockhands whisper of bells beneath the tide.",
        source: "canonical",
        sourceRecordId: "pkg-rumour-bells",
      },
      {
        text: "An invented vault lies below the pier.",
        source: "canonical",
        sourceRecordId: "pkg-unknown-vault",
      },
    ];

    let id = 0;
    const committed = applyCompletedTurn(
      current,
      next,
      {
        ...meta,
        packageRecordIds: ["pkg-hidden-secret"],
        packageVisibleRecordIds: [
          "pkg-loc-quay",
          "pkg-item-astrolabe",
          "pkg-faction-guild",
          "pkg-rumour-bells",
        ],
      },
      now,
      () => `id-${++id}`,
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("Expected turn to commit");
    expect(committed.value.visibleState.location).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-loc-quay",
    });
    expect(committed.value.visibleState.knownFacts[0]).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-item-astrolabe",
    });
    expect(committed.value.visibleState.knownFacts[1]).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-faction-guild",
    });
    expect(committed.value.visibleState.knownFacts[2]).toMatchObject({
      source: "canonical",
      sourceRecordId: "pkg-rumour-bells",
    });
    expect(committed.value.visibleState.knownFacts[3]?.source).toBe(
      "provisional",
    );
    expect(
      "sourceRecordId" in committed.value.visibleState.knownFacts[3]!,
    ).toBe(false);
    expect(committed.value.turns[0]?.dropped).toEqual([
      "canonical: unattributed knownFacts downgraded to provisional",
    ]);
  });

  it("syncs player-visible person provisional facts into session.people, links activeCharacters, and skips gm-only/duplicates (#6106)", () => {
    let id = 0;
    const makeId = () => `sync-${++id}`;
    const firstProposal = proposal();
    firstProposal.visiblePatch.activeCharacters.add = [
      { text: "Ferryman Orin, river guide", source: "provisional" },
    ];
    firstProposal.provisionalFacts = [
      {
        kind: "person",
        name: "Ferryman Orin",
        summary: "Rows across the flooded river for two silver coins.",
        visibility: "player-visible",
      },
      {
        kind: "person",
        name: "Hidden Saboteur",
        summary: "Watched from the bridge tower.",
        visibility: "gm-only",
      },
    ];
    const turn1 = applyCompletedTurn(
      session(),
      firstProposal,
      { ...meta, turnId: "turn-sync-1", inputId: "input-sync-1" },
      now,
      makeId,
    );
    expect(turn1.ok).toBe(true);
    if (!turn1.ok) throw new Error("Expected turn 1 to commit");
    expect(turn1.value.people).toHaveLength(1);
    const orin = turn1.value.people![0]!;
    expect(orin.name).toBe("Ferryman Orin");
    expect(orin.aliases).toContain("Orin");
    expect(orin.linkedFactIds).toHaveLength(1);
    expect(turn1.value.visibleState.activeCharacters[0]?.personId).toBe(
      orin.id,
    );

    const dup = applyCompletedTurn(
      turn1.value,
      firstProposal,
      { ...meta, turnId: "turn-sync-dup", inputId: "input-sync-1" },
      now,
      makeId,
    );
    expect(dup.ok).toBe(false);

    const secondProposal = proposal();
    secondProposal.visiblePatch.activeCharacters.add = [
      { text: "Orin", source: "provisional" },
    ];
    secondProposal.provisionalFacts = [
      {
        kind: "person",
        name: "Ferryman Orin",
        summary: "Still waiting at the pier.",
        visibility: "player-visible",
      },
    ];
    const turn2 = applyCompletedTurn(
      turn1.value,
      secondProposal,
      { ...meta, turnId: "turn-sync-2", inputId: "input-sync-2" },
      now,
      makeId,
    );
    expect(turn2.ok).toBe(true);
    if (!turn2.ok) throw new Error("Expected turn 2 to commit");
    expect(turn2.value.people).toHaveLength(1);
    expect(turn2.value.people![0]!.id).toBe(orin.id);
    expect(turn2.value.visibleState.activeCharacters).toHaveLength(1);
    expect(turn2.value.visibleState.activeCharacters[0]?.personId).toBe(
      orin.id,
    );
  });

  it("avoids person ID collisions via existingIds and fails on ID allocation exhaustion (#6106)", () => {
    const base = session();
    base.people = [
      {
        id: "person-existing",
        name: "Old Ferryman",
        aliases: [],
        linkedFactIds: [],
      },
    ];
    const clerkProposal = proposal();
    clerkProposal.provisionalFacts = [
      {
        kind: "person",
        name: "Harbor Clerk",
        summary: "Tracks shipping manifests at the quay house.",
        visibility: "player-visible",
      },
    ];

    const queue = ["fact-clerk", "person-existing", "person-new"];
    let cursor = 0;
    const allocated = applyCompletedTurn(
      base,
      clerkProposal,
      { ...meta, turnId: "turn-col-1", inputId: "input-col-1" },
      now,
      () => queue[cursor++] ?? `fallback-${cursor}`,
    );
    expect(allocated.ok).toBe(true);
    if (!allocated.ok) throw new Error("Expected turn to commit");
    expect(allocated.value.people).toHaveLength(2);
    expect(allocated.value.people?.[0]).toMatchObject({
      id: "person-existing",
      name: "Old Ferryman",
      linkedFactIds: [],
    });
    expect(allocated.value.people?.[1]).toMatchObject({
      id: "person-new",
      name: "Harbor Clerk",
      linkedFactIds: ["fact-clerk"],
    });

    let calls = 0;
    const exhausted = applyCompletedTurn(
      base,
      clerkProposal,
      { ...meta, turnId: "turn-col-2", inputId: "input-col-2" },
      now,
      () => {
        calls += 1;
        return calls === 1 ? "fact-clerk-2" : "person-existing";
      },
    );
    expect(exhausted.ok).toBe(false);
    if (exhausted.ok) throw new Error("Expected allocation failure");
    expect(exhausted.errors[0]).toMatchObject({
      code: "conflicting-patch",
      message: "id-allocation-failed",
    });
  });
});
