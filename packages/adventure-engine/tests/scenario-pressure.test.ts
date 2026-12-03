import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  applyScenarioTimePressures,
  buildAdventurePrompt,
  buildGMDirectorBriefWithPacing,
  createScenarioState,
  isScenarioPressureActive,
  parseAdventureSession,
  reconcileScenarioPressure,
  selectEligiblePressureActor,
  type AdventureSession,
  type AdventureTurnProposal,
  type ScenarioItem,
  type ScenarioState,
} from "../src";
import { session as baseSession } from "./reducer-fixtures";

function toScenarioItem(
  state: ScenarioState,
  knowledge: ScenarioItem["knowledge"] = "heard",
  stage: ScenarioItem["stage"] = "hearsay",
): ScenarioItem {
  return {
    ...state,
    knowledge,
    stage,
    anchorRefs: [],
    revealedSecretIds: [],
    secretBindings: {
      truth: `scenario-truth-${state.id}`,
      eventIds: {},
    },
  };
}

const now = "2026-12-03T10:00:00.000Z";

function makeProposal(
  overrides: Partial<Extract<AdventureTurnProposal, { kind: "complete" }>> = {},
): Extract<AdventureTurnProposal, { kind: "complete" }> {
  return {
    kind: "complete",
    narration:
      "You confer with the magistrates and review the settlement terms.",
    visiblePatch: {
      knownFacts: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      objectives: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    provisionalFacts: [],
    revealSecretIds: [],
    sourceRecordIds: [],
    suggestedActions: ["Continue", "Rest", "Inspect"],
    ...overrides,
  };
}

function sessionWithPrimaryAndSecondary(): AdventureSession {
  const s = baseSession();
  const civic = createScenarioState({
    id: "scen-civic",
    origin: { kind: "manual", manualId: "civic-1" },
    playerVisible: {
      rumour: "Witness Corin was murdered before the hearing.",
      lead: "Secure the civic settlement.",
      source: "Town Crier",
    },
    gmOnly: {
      truth:
        "The Pursuing Wardens silenced Witness Corin to block the charter.",
    },
    pressure: {
      actor: "Pursuing Wardens",
      goal: "Block the civic settlement",
      currentStance: "Active / Escalating",
      trigger: "Time passes without settlement",
      progression: "Wardens tighten patrols around the hall.",
      expectedConsequence: "The charter vote collapses.",
      triggerAfterMinutes: 60,
    },
  });
  const wardens = createScenarioState({
    id: "scen-wardens-hunt",
    origin: { kind: "manual", manualId: "wardens-2" },
    playerVisible: {
      rumour: "Wardens are hunting the courier along the north road.",
      lead: "Intercept the patrol.",
    },
    gmOnly: {
      truth: "Captain Vane leads a separate ambush on the north road.",
    },
    pressure: {
      actor: "Captain Vane",
      goal: "Capture the courier",
      currentStance: "Active / Escalating",
      trigger: "Evening patrol",
      progression: "Patrol closes the north gate.",
      expectedConsequence: "The courier is seized.",
      triggerAfterMinutes: 120,
    },
  });
  return parseAdventureSession({
    ...s,
    hiddenState: { secrets: [], gmThreads: [] },
    worldTime: {
      version: 1,
      elapsedMinutes: 0,
      events: [],
    },
    scenarioCollection: {
      version: 1,
      focusedScenarioId: null,
      items: [
        toScenarioItem(civic, "heard", "revelation-crisis"),
        toScenarioItem(wardens, "heard", "hearsay"),
      ],
    },
  });
}

describe("scenario pressure reconciliation (#5439)", () => {
  it("skips murdered/dead actors in favor of living factions and falls back to Unknown", () => {
    const actor = selectEligiblePressureActor(
      ["Witness Corin", "Pursuing Wardens"],
      [
        "Witness Corin was murdered in the archive.",
        "The Pursuing Wardens are searching for the ledger.",
      ],
    );
    expect(actor).toBe("Pursuing Wardens");

    const unknown = selectEligiblePressureActor(
      ["Murdered Witness", "Slain Envoy"],
      ["Both were found dead."],
    );
    expect(unknown).toBe("Unknown");

    // Unrelated ghost in a separate context must NOT exempt a dead actor
    const unrelatedGhost = selectEligiblePressureActor(
      ["Murdered Witness", "Living Warden"],
      [
        "Murdered Witness was found dead.",
        "A ghost haunts the distant belltower.",
      ],
    );
    expect(unrelatedGhost).toBe("Living Warden");
  });

  it("deactivates pressure on achieved outcome, preserves historical stance & unresolved consequences, and keeps living separate goals active", () => {
    const s = sessionWithPrimaryAndSecondary();

    const resolved = applyCompletedTurn(
      s,
      makeProposal({
        narration:
          "The magistrates ratify the civic settlement, though the missing ledger pages remain unaccounted for.",
        visiblePatch: {
          knownFacts: {
            add: [
              {
                text: "The civic settlement is ratified.",
                source: "provisional",
              },
            ],
            update: [],
            removeIds: [],
          },
          activeCharacters: { add: [], update: [], removeIds: [] },
          objectives: { add: [], update: [], removeIds: [] },
          relationships: { add: [], update: [], removeIds: [] },
        },
        threadOutcomes: [
          {
            scenarioId: "scen-civic",
            result: "achieved",
            reason: "The civic settlement was ratified by the magistrates.",
            supportingFactIds: [],
            unresolvedConsequences: [
              "Find who stole the missing ledger pages.",
            ],
          },
        ],
      }),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Ratify the settlement.",
      },
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const civic = resolved.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-civic",
    );
    expect(civic?.status).toBe("resolved");
    expect(civic?.pressure?.status).toBe("inactive");
    expect(civic?.pressure?.currentStance).toBe("Inactive (achieved)");
    expect(civic?.pressure?.historicalStance).toBe("Active / Escalating");
    expect(civic?.pressure?.deactivatedReason).toBe("outcome:achieved");
    expect(civic?.outcome?.unresolvedConsequences).toEqual([
      "Find who stole the missing ledger pages.",
    ]);

    // Rest / time advancement must NOT tick resolved scenario pressure, while living Captain Vane can tick at 120m
    const rest = applyCompletedTurn(
      resolved.value,
      makeProposal({
        narration: "You rest for two hours at the inn.",
        timeAdvance: { minutes: 120, cause: "Rest at inn", developments: [] },
      }),
      {
        turnId: "turn-2",
        inputId: "input-2",
        now,
        playerAction: "Rest for two hours.",
      },
    );
    expect(rest.ok).toBe(true);
    if (!rest.ok) return;

    const civicAfterRest = rest.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-civic",
    );
    const wardensAfterRest = rest.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-wardens-hunt",
    );
    expect(civicAfterRest?.pressure?.triggeredAtMinute).toBeUndefined();
    expect(wardensAfterRest?.pressure?.triggeredAtMinute).toBe(120);

    // Reload round-trip preserves inactive resolved pressure
    const reloaded = parseAdventureSession(
      JSON.parse(JSON.stringify(rest.value)),
    );
    const civicReloaded = reloaded.scenarioCollection?.items.find(
      (i) => i.id === "scen-civic",
    );
    expect(civicReloaded?.pressure?.status).toBe("inactive");
    expect(civicReloaded?.pressure?.currentStance).toBe("Inactive (achieved)");
  });

  it("deactivates pressure when actor dies in play unless supernatural agency applies, and handles legacy resolved sessions", () => {
    const s = sessionWithPrimaryAndSecondary();

    // Actor dies in play without supernatural mechanism
    const afterDeath = applyCompletedTurn(
      s,
      makeProposal({
        narration: "Captain Vane is slain at the north gate.",
        visiblePatch: {
          knownFacts: {
            add: [
              {
                text: "Captain Vane is dead at the north gate.",
                source: "provisional",
              },
            ],
            update: [],
            removeIds: [],
          },
          activeCharacters: { add: [], update: [], removeIds: [] },
          objectives: { add: [], update: [], removeIds: [] },
          relationships: { add: [], update: [], removeIds: [] },
        },
      }),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Defend the north gate.",
      },
    );
    expect(afterDeath.ok).toBe(true);
    if (!afterDeath.ok) return;

    const wardens = afterDeath.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-wardens-hunt",
    );
    expect(wardens?.pressure?.status).toBe("inactive");
    expect(wardens?.pressure?.deactivatedReason).toBe("actor-dead-or-inactive");

    // Supernatural actor exception stays active and can trigger
    const ghostScenario = createScenarioState({
      id: "scen-ghost",
      origin: { kind: "manual", manualId: "ghost-1" },
      playerVisible: {
        rumour: "The slain baron haunts the manor.",
        lead: "Manor",
      },
      gmOnly: { truth: "The ghost of Baron Malcor seeks vengeance." },
      pressure: {
        actor: "Slain Baron Malcor",
        goal: "Haunt the manor",
        currentStance: "Active / Escalating",
        trigger: "Midnight",
        progression: "The ghost chills the halls.",
        expectedConsequence: "The manor freezes.",
        supernaturalAgency: true,
        triggerAfterMinutes: 30,
      },
    });
    const ghostSession = parseAdventureSession({
      ...s,
      scenarioCollection: {
        version: 1,
        focusedScenarioId: null,
        items: [toScenarioItem(ghostScenario, "heard")],
      },
    });
    const ghostTriggered = applyScenarioTimePressures(
      ghostSession,
      30,
      "turn-ghost",
      now,
    );
    expect(ghostTriggered.ok).toBe(true);
    if (ghostTriggered.ok) {
      expect(ghostTriggered.events).toHaveLength(1);
    }

    // Legacy resolved session without `status` field reconciles cleanly in prompt & Director brief
    const legacy = structuredClone(s);
    const legacyCivic = legacy.scenarioCollection!.items[0]!;
    legacyCivic.status = "resolved";
    legacyCivic.outcome = {
      result: "achieved",
      reason: "Settled",
      sourceTurnId: "t0",
      supportingFactIds: [],
      supportingCommitmentIds: [],
      recordedAt: now,
      sequence: 0,
    };
    const reconciled = reconcileScenarioPressure(legacyCivic, legacy);
    expect(reconciled?.status).toBe("inactive");
    expect(reconciled?.currentStance).toBe("Inactive (achieved)");

    const prompt = buildAdventurePrompt({
      session: legacy,
      phase: "action",
      playerAction: "Look around.",
      anchors: [],
      relevant: [],
    });
    expect(prompt.state).toContain("Inactive (achieved)");
    const { brief } = buildGMDirectorBriefWithPacing({
      session: legacy,
      phase: "action",
      playerAction: "Look around.",
    });
    expect(
      brief?.pursuedScenarios.find((p) => p.scenarioId === "scen-civic"),
    ).toBeUndefined();
  });

  it("does not trigger timed pressure on the same turn that resolves the scenario", () => {
    const s = sessionWithPrimaryAndSecondary();
    const sameTurn = applyCompletedTurn(
      s,
      makeProposal({
        narration:
          "After an hour of debate, the magistrates ratify the civic settlement.",
        visiblePatch: {
          knownFacts: {
            add: [
              {
                text: "The civic settlement is ratified.",
                source: "provisional",
              },
            ],
            update: [],
            removeIds: [],
          },
          activeCharacters: { add: [], update: [], removeIds: [] },
          objectives: { add: [], update: [], removeIds: [] },
          relationships: { add: [], update: [], removeIds: [] },
        },
        timeAdvance: { minutes: 60, cause: "Council debate", developments: [] },
        threadOutcomes: [
          {
            scenarioId: "scen-civic",
            result: "achieved",
            reason: "The civic settlement was ratified.",
            supportingFactIds: [],
          },
        ],
      }),
      {
        turnId: "turn-same",
        inputId: "input-same",
        now,
        playerAction: "Debate and ratify.",
      },
    );
    expect(sameTurn.ok).toBe(true);
    if (!sameTurn.ok) return;

    const civic = sameTurn.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-civic",
    );
    expect(civic?.status).toBe("resolved");
    expect(civic?.pressure?.triggeredAtMinute).toBeUndefined();
    expect(
      civic?.events.some((e) => e.text === "The charter vote collapses."),
    ).toBe(false);
  });

  it("deactivates pressure when gmOnly.ifInvestigated is sole death evidence or packageProgress marks canonical actor dead without facts", () => {
    const s = sessionWithPrimaryAndSecondary();
    const investigatedOnly = createScenarioState({
      id: "scen-inv-dead",
      origin: { kind: "manual", manualId: "inv-dead-1" },
      playerVisible: {
        rumour: "Strange lights near the mill.",
        lead: "Old Mill",
      },
      gmOnly: {
        truth: "The mill is locked from inside.",
        ifInvestigated: "Miller Jon was murdered before midnight.",
      },
      pressure: {
        actor: "Miller Jon",
        goal: "Hide the grain",
        currentStance: "Active / Escalating",
        trigger: "Dawn",
        progression: "Jon moves the sacks.",
        expectedConsequence: "The grain vanishes.",
        triggerAfterMinutes: 30,
      },
    });
    const invItem = toScenarioItem(investigatedOnly, "heard");
    const invReconciled = reconcileScenarioPressure(invItem, s);
    expect(invReconciled?.status).toBe("inactive");
    expect(invReconciled?.deactivatedReason).toBe("actor-dead-or-inactive");

    const pkgSession = parseAdventureSession({
      ...s,
      people: [
        {
          id: "p-vane",
          name: "Captain Vane",
          aliases: [],
          sourceRecordId: "actor-vane",
          linkedFactIds: [],
        },
      ],
      packageProgress: {
        version: 1,
        sceneId: "scene-1",
        records: [],
        events: [],
        actors: [
          {
            actorId: "actor-vane",
            status: "dead",
            disposition: "hostile",
            facts: [],
          },
        ],
      },
    });
    const wardensItem = pkgSession.scenarioCollection!.items[1]!;
    const pkgReconciled = reconcileScenarioPressure(wardensItem, pkgSession);
    expect(pkgReconciled?.status).toBe("inactive");
    expect(pkgReconciled?.deactivatedReason).toBe("actor-dead-or-inactive");
  });

  it("keeps living killer faction active, supports Unicode accented names, and honors same-turn provisional death facts", () => {
    // 1. "murdered by Pursuing Wardens" marks Witness Corin dead, NOT Pursuing Wardens
    const killer = selectEligiblePressureActor(
      ["Witness Corin", "Pursuing Wardens"],
      ["Witness Corin was murdered by Pursuing Wardens."],
    );
    expect(killer).toBe("Pursuing Wardens");

    // 2. Accented name death and supernatural exception
    const s = sessionWithPrimaryAndSecondary();
    const accentedDead = toScenarioItem(
      createScenarioState({
        id: "scen-eowyn-dead",
        origin: { kind: "manual", manualId: "eowyn-1" },
        playerVisible: { rumour: "Éowyn was slain at the ford.", lead: "Ford" },
        gmOnly: { truth: "Éowyn was killed before dawn." },
        pressure: {
          actor: "Éowyn",
          goal: "Hold the ford",
          currentStance: "Active / Escalating",
          trigger: "Dawn",
          progression: "Forces gather.",
          expectedConsequence: "The ford falls.",
        },
      }),
      "heard",
    );
    expect(reconcileScenarioPressure(accentedDead, s)?.status).toBe("inactive");

    const accentedGhost = toScenarioItem(
      createScenarioState({
        id: "scen-eowyn-ghost",
        origin: { kind: "manual", manualId: "eowyn-2" },
        playerVisible: { rumour: "Éowyn was slain at the ford.", lead: "Ford" },
        gmOnly: { truth: "The ghost of Éowyn haunts the ford." },
        pressure: {
          actor: "Éowyn",
          goal: "Haunt the ford",
          currentStance: "Active / Escalating",
          trigger: "Midnight",
          progression: "Mist rises.",
          expectedConsequence: "Crossings freeze.",
        },
      }),
      "heard",
    );
    expect(isScenarioPressureActive(accentedGhost, s)).toBe(true);
    expect(reconcileScenarioPressure(accentedGhost, s)?.status).not.toBe(
      "inactive",
    );

    // 3. Same-turn provisionalFact death + timeAdvance must NOT fire timed pressure
    const sameTurnDeath = applyCompletedTurn(
      s,
      makeProposal({
        narration: "You find Captain Vane dead on the road as two hours pass.",
        timeAdvance: { minutes: 120, cause: "March north", developments: [] },
        provisionalFacts: [
          {
            kind: "person",
            name: "Captain Vane",
            summary: "Captain Vane is dead on the north road.",
            visibility: "player-visible",
          },
        ],
      }),
      {
        turnId: "turn-prov-death",
        inputId: "input-prov-death",
        now,
        playerAction: "Scout the north road.",
      },
    );
    expect(sameTurnDeath.ok).toBe(true);
    if (!sameTurnDeath.ok) return;
    const wardens = sameTurnDeath.value.scenarioCollection?.items.find(
      (i) => i.id === "scen-wardens-hunt",
    );
    expect(wardens?.pressure?.status).toBe("inactive");
    expect(wardens?.pressure?.triggeredAtMinute).toBeUndefined();

    // 4. Unsupported same-turn "achieved" outcome is dropped, so due pressure MUST still trigger
    const unsupportedOutcome = applyCompletedTurn(
      s,
      makeProposal({
        narration: "An hour passes with no settlement reached.",
        timeAdvance: {
          minutes: 60,
          cause: "Waiting in hall",
          developments: [],
        },
        threadOutcomes: [
          {
            scenarioId: "scen-civic",
            result: "achieved",
            reason: "Claimed achieved without any supporting fact.",
            supportingFactIds: [],
          },
        ],
      }),
      {
        turnId: "turn-unsupported",
        inputId: "input-unsupported",
        now,
        playerAction: "Wait in the hall.",
      },
    );
    expect(unsupportedOutcome.ok).toBe(true);
    if (!unsupportedOutcome.ok) return;
    const civicUnsupported =
      unsupportedOutcome.value.scenarioCollection?.items.find(
        (i) => i.id === "scen-civic",
      );
    expect(civicUnsupported?.status).toBe("open");
    expect(civicUnsupported?.pressure?.triggeredAtMinute).toBe(60);
  });
});
