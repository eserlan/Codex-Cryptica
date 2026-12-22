import { describe, expect, it } from "vitest";
import {
  buildAdventureRecap,
  type AdventureJsonV1,
  type AdventureSession,
} from "@codex/adventure-engine";
import {
  projectPlayerCharacter,
  projectDiscoveries,
  projectLeads,
  projectCompletion,
} from "./solo-player-progress.js";
import {
  playerSession,
  playerGuard,
  playerTurn,
} from "./solo-player-test-fixtures.js";

describe("player progress", () => {
  it("preserves canonical links and hides unsafe character text", () => {
    expect(
      projectPlayerCharacter(
        { kind: "canonical", name: "Mara", recordId: "mara" },
        playerGuard(),
      ),
    ).toEqual({ kind: "canonical", name: "Mara", sourceRecordId: "mara" });
    expect(
      projectPlayerCharacter(
        {
          kind: "provisional",
          name: "Hidden name",
          description: "Hidden background",
        },
        playerGuard(),
      ),
    ).toEqual({ kind: "provisional", name: "Adventurer" });
    expect(
      projectPlayerCharacter(
        { kind: "provisional", name: "Mara", description: "Courier" },
        playerGuard(),
      ),
    ).toEqual({ kind: "provisional", name: "Mara", description: "Courier" });
  });
  it("filters unsafe lead fields without losing safe leads", () => {
    const recap: ReturnType<typeof buildAdventureRecap> = {
      ...buildAdventureRecap(playerSession()),
      knownLeads: [
        {
          id: "safe",
          lead: "Find the bell",
          goal: "Hidden goal",
          status: "active",
          focused: true,
          lastUpdate: "Keep looking",
        },
        { id: "hidden", lead: "Hidden lead", status: "active", focused: false },
      ],
    };
    expect(projectLeads(recap, playerGuard())).toEqual([
      {
        id: "safe",
        source: "scenario",
        title: "Find the bell",
        status: "active",
        focused: true,
        note: "Keep looking",
      },
    ]);
  });
  it("projects confirmed discoveries and filters hidden scene text", () => {
    const session = playerSession();
    const pkg = {
      scenes: [
        {
          id: "scene",
          title: "Arrival",
          summary: "Hidden scene",
          visibility: "player-visible",
        },
      ],
      clues: [],
      encounters: [],
      secrets: [],
    } as unknown as AdventureJsonV1;
    session.packageProgress = {
      packageId: "pkg",
      sceneId: "scene",
      records: [],
      events: [
        {
          id: "event",
          recordId: "scene",
          kind: "scene",
          turnId: "turn-1",
          from: "unvisited",
          to: "active",
          certainty: "confirmed",
          note: "Entered",
        },
      ],
    } as AdventureSession["packageProgress"];
    expect(projectDiscoveries(pkg, session, playerGuard())).toEqual([
      { id: "scene", kind: "scene", text: "Arrival", title: "Arrival" },
    ]);
  });
  it("projects completed outcomes and rejects unsafe headings", () => {
    const session = playerSession();
    session.turns = [playerTurn()];
    session.visibleState.knownFacts = [
      { id: "bell", text: "The bell rings", source: "provisional" },
    ];
    session.emergentThreads = [
      {
        id: "thread",
        title: "Restore the bell",
        goal: "Restore the bell",
        status: "resolved",
        outcome: {
          result: "achieved",
          reason: "The quay is safe.",
          sourceTurnId: "turn-1",
          supportingFactIds: ["bell"],
          supportingCommitmentIds: [],
          recordedAt: session.updatedAt,
          sequence: 1,
          unresolvedConsequences: ["Where is Orin?", "Hidden consequence"],
        },
        provenance: "play",
        topicTokens: ["bell"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: [],
        knownConsequences: [],
        gmOnlyDevelopments: [],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: "turn-1",
        turnCount: 1,
      },
    ];
    expect(projectCompletion(session, playerGuard())).toMatchObject({
      heading: "Restore the bell",
      epilogue: "The quay is safe.",
      worldImpacts: ["The bell rings"],
      unresolvedConsequences: ["Where is Orin?"],
    });
    session.emergentThreads[0].goal = "Hidden heading";
    expect(projectCompletion(session, playerGuard())).toBeNull();
  });
  it("has no discoveries without a package and no completion without an outcome", () => {
    expect(projectDiscoveries(null, playerSession(), playerGuard())).toEqual(
      [],
    );
    expect(projectCompletion(playerSession(), playerGuard())).toBeNull();
  });
});
