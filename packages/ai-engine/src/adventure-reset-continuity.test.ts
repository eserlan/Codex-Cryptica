import { describe, expect, it } from "vitest";
import {
  attachStorySummary,
  buildAdventurePrompt,
  buildStorySummaryRequest,
  parseAdventureSession,
  PROMPT_TRANSCRIPT_TURNS,
  SUMMARY_TRIGGER_TURNS,
  unsummarisedTurns,
  type AdventureSession,
  type CommittedAdventureTurn,
  type ResolvedSourceExcerpt,
} from "@codex/adventure-engine";
import { AdventureInteractionContext } from "./adventure-interaction-context";
import { buildAdventureInteractionInput } from "./adventure-interaction-input";
import { AdventureTurnGenerationService } from "./adventure-turn-generation.service";
import { InteractionExpiredError } from "./client-manager";
import type { AdventureAIClient } from "./adventure-generation.types";
import { completeResponse } from "./adventure-generation.test-fixtures";

const BASE_TIME = "2026-12-06T12:00:00.000Z";

function makeAnchor(content: string): ResolvedSourceExcerpt {
  return {
    recordId: "town-oakhaven",
    displayName: "Oakhaven",
    role: "anchor",
    content,
  };
}

function makeRelevant(
  id: string,
  name: string,
  content: string,
): ResolvedSourceExcerpt {
  return {
    recordId: id,
    displayName: name,
    role: "relevant",
    content,
  };
}

function makeTurn(sequence: number): CommittedAdventureTurn {
  return {
    sequence,
    revision: sequence,
    createdAt: BASE_TIME,
    playerAction: `Turn ${sequence}: Mara inspects marker ${sequence} along the river road.`,
    narration: `Turn ${sequence}: The lantern reveals carved tally ${sequence} and dry reeds.`,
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
    sourceRecordIds: ["town-oakhaven"],
  };
}

/**
 * Builds a deterministic synthetic adventure session at `turnCount` turns,
 * attaching rolling `storySoFar` notes whenever `buildStorySummaryRequest`
 * triggers (every SUMMARY_TRIGGER_TURNS leaving PROMPT_TRANSCRIPT_TURNS).
 */
function buildSyntheticSession(turnCount: number): AdventureSession {
  let session = parseAdventureSession({
    schemaVersion: 1 as const,
    id: "continuity-5114",
    vaultId: "vault-5114",
    title: "The Oakhaven Crossing",
    status: "active" as const,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    lastPlayedAt: BASE_TIME,
    revision: 0,
    playerCharacter: {
      kind: "provisional" as const,
      name: "Mara",
      description: "River guide with a brass compass",
    },
    premise:
      "Escort the sealed ledger across Oakhaven before the autumn flood.",
    sourceRecords: [],
    visibleState: {
      objectives: [
        {
          id: "obj-deliver-ledger",
          text: "Deliver the sealed ledger to Elder Maren at North Mill",
          source: "canonical" as const,
        },
      ],
      activeCharacters: [
        {
          id: "char-maren",
          text: "Elder Maren, Keeper of North Mill",
          source: "canonical" as const,
        },
      ],
      knownFacts: [
        {
          id: "fact-oath-t10",
          text: "Mara swore on turn 10 to return Bren's silver whistle at North Mill.",
          source: "provisional" as const,
        },
      ],
      relationships: [
        {
          id: "rel-bren",
          subjectId: "npc-bren",
          disposition: "allied",
          text: "Ferryman Bren trusted Mara with his silver whistle at the south pier.",
          source: "provisional" as const,
        },
      ],
    },
    hiddenState: {
      secrets: [
        {
          id: "secret-mayor-betrayal",
          text: "GM_SECRET_TOKEN: Mayor Halden sold the floodgate keys to the smugglers.",
          status: "hidden" as const,
        },
      ],
      gmThreads: [
        {
          id: "thread-smugglers",
          text: "GM_THREAD_TOKEN: Smuggler ambush at the sluice triggers if the bell rings twice.",
          status: "hidden" as const,
        },
      ],
    },
    provisionalFacts: [],
    turns: [],
    pendingRoll: null,
    dicePresets: [],
    resourceCounters: [],
  });

  for (let seq = 1; seq <= turnCount; seq += 1) {
    const turns = [...session.turns, makeTurn(seq)];
    session = {
      ...session,
      revision: seq,
      turns,
    };
    const summaryReq = buildStorySummaryRequest(session);
    if (summaryReq) {
      const first = summaryReq.turns[0]!.sequence;
      const last = summaryReq.throughSequence;
      const prior = summaryReq.previous ? `${summaryReq.previous} ` : "";
      const attached = attachStorySummary(
        session,
        {
          text: `${prior}Turns ${first}-${last}: Mara tracked the river markers toward North Mill.`,
          throughSequence: last,
        },
        BASE_TIME,
      );
      if (attached.ok) {
        session = attached.value;
      }
    }
  }

  return session;
}

function createRecordingClient() {
  const calls: Array<{
    input: string;
    previousInteractionId: string | null | undefined;
    model: string;
  }> = [];
  let seq = 0;
  let expireNext = false;

  const client: AdventureAIClient = {
    async getModel() {
      return {
        async generateContent() {
          return { response: { text: () => completeResponse } };
        },
      };
    },
    async sendInteraction(params) {
      calls.push({
        input: params.input,
        previousInteractionId: params.previousInteractionId,
        model: params.model,
      });
      if (expireNext) {
        expireNext = false;
        throw new InteractionExpiredError("interaction expired");
      }
      seq += 1;
      return { id: `resp-${seq}`, text: completeResponse };
    },
  };

  return {
    client,
    calls,
    expireNextCall() {
      expireNext = true;
    },
  };
}

describe("issue #5114: conversation reset continuity (30/80/100 turns)", () => {
  it("runs a 100-turn synthetic session with 80-turn refresh and measures continued vs reconstructed wire size", async () => {
    const { client, calls } = createRecordingClient();
    const service = new AdventureTurnGenerationService(client);
    const anchor = makeAnchor(
      "Quiet riverside town guarding the North Mill sluice.",
    );
    const relevant = [
      makeRelevant("lore-toll", "Bridge Toll", "Two copper coins at dusk."),
    ];

    let session = buildSyntheticSession(0);
    const wireByTurn = new Map<
      number,
      {
        chars: number;
        bytes: number;
        threadMode?: string;
        resetReason?: string;
      }
    >();

    for (let turn = 1; turn <= 100; turn += 1) {
      const result = await service.generate({
        session,
        phase: turn === 1 ? "opening" : "action",
        playerAction:
          turn === 1
            ? undefined
            : `Turn ${turn}: Mara advances along the towpath.`,
        anchors: [anchor],
        relevant,
      });

      const lastCall = calls[calls.length - 1]!;
      wireByTurn.set(turn, {
        chars: lastCall.input.length,
        bytes: Buffer.byteLength(lastCall.input, "utf8"),
        threadMode: result.generationInfo?.threadMode,
        resetReason: result.generationInfo?.resetReason,
      });

      const nextSession = buildSyntheticSession(turn);
      service.confirmInteraction(session.id, nextSession.revision);
      session = nextSession;
    }

    // Turn 1: opening is a fresh thread
    expect(wireByTurn.get(1)?.threadMode).toBe("new");
    // Turn 30: continued thread with compact delta
    expect(wireByTurn.get(30)?.threadMode).toBe("continued");
    // Turn 80: still continued (successfulTurns is 79 before turn 80 commits)
    expect(wireByTurn.get(80)?.threadMode).toBe("continued");
    // Turn 81: 80-successful-turn refresh triggers clean reset
    expect(wireByTurn.get(81)?.threadMode).toBe("reset");
    expect(wireByTurn.get(81)?.resetReason).toBe("turn-refresh");
    expect(calls[80]!.previousInteractionId).toBeNull();
    // Turn 82..100: resumes continued mode cleanly
    expect(wireByTurn.get(82)?.threadMode).toBe("continued");
    expect(wireByTurn.get(100)?.threadMode).toBe("continued");

    // Reconstructed turn at turn 81 carries full state, storySoFar, and bounded 8-turn transcript
    const rebuiltPayload = JSON.parse(calls[80]!.input) as Record<
      string,
      unknown
    >;
    expect(rebuiltPayload.state).toBeDefined();
    expect(rebuiltPayload.stateDelta).toBeUndefined();
    expect(Array.isArray(rebuiltPayload.transcript)).toBe(true);
    expect((rebuiltPayload.transcript as unknown[]).length).toBe(
      PROMPT_TRANSCRIPT_TURNS,
    );
    expect(JSON.stringify(rebuiltPayload.state)).toContain(
      "Deliver the sealed ledger",
    );
    expect(JSON.stringify(rebuiltPayload.state)).toContain("silver whistle");
    expect(JSON.stringify(rebuiltPayload.state)).toContain("Turns 1-8:");
    expect(JSON.stringify(rebuiltPayload.state)).toContain("Turns 65-72:");

    // Continued turn 30 and turn 100 omit transcript and send stateDelta instead of full state
    const continued30 = JSON.parse(calls[29]!.input) as Record<string, unknown>;
    expect(continued30.transcript).toBeUndefined();
    expect(continued30.state).toBeUndefined();
    expect(continued30.stateDelta).toBeDefined();
    expect(continued30.retainedSourceIds).toEqual([
      "town-oakhaven",
      "lore-toll",
    ]);

    // Continued wire payload is substantially smaller than reconstructed wire payload
    const continued30Chars = wireByTurn.get(30)!.chars;
    const rebuilt81Chars = wireByTurn.get(81)!.chars;
    const continued100Chars = wireByTurn.get(100)!.chars;
    expect(continued30Chars).toBeLessThan(rebuilt81Chars * 0.5);
    expect(continued100Chars).toBeLessThan(rebuilt81Chars * 0.5);
  });

  it("handles new vs changed Vault sources without resurrecting stale source text", async () => {
    const { client, calls } = createRecordingClient();
    const service = new AdventureTurnGenerationService(client);
    const s1 = buildSyntheticSession(30);
    const oldAnchor = makeAnchor(
      "Quiet riverside town guarding the North Mill sluice.",
    );
    const extraRelevant = makeRelevant(
      "npc-bren",
      "Ferryman Bren",
      "Keeps a skiff.",
    );

    await service.generate({
      session: s1,
      phase: "action",
      playerAction: "Look around Oakhaven.",
      anchors: [oldAnchor],
      relevant: [],
    });
    service.confirmInteraction(s1.id, s1.revision + 1);

    // Adding a new Vault source keeps the thread continued and sends only the new source
    const s2 = { ...s1, revision: s1.revision + 1 };
    const addResult = await service.generate({
      session: s2,
      phase: "action",
      playerAction: "Hail Ferryman Bren.",
      anchors: [oldAnchor],
      relevant: [extraRelevant],
    });
    expect(addResult.generationInfo?.threadMode).toBe("continued");
    const addPayload = JSON.parse(calls[1]!.input) as Record<string, unknown>;
    expect(addPayload.retainedSourceIds).toEqual(["town-oakhaven"]);
    expect(
      (addPayload.relevant as ResolvedSourceExcerpt[]).map((r) => r.recordId),
    ).toEqual(["npc-bren"]);
    service.confirmInteraction(s2.id, s2.revision + 1);

    // Changing an existing Vault source forces a clean reset and never resurrects old text
    const s3 = { ...s2, revision: s2.revision + 1 };
    const updatedAnchor = makeAnchor(
      "Flooded ruin after the sluice gate broke.",
    );
    const changeResult = await service.generate({
      session: s3,
      phase: "action",
      playerAction: "Inspect the broken sluice.",
      anchors: [updatedAnchor],
      relevant: [extraRelevant],
    });
    expect(changeResult.generationInfo?.threadMode).toBe("reset");
    expect(changeResult.generationInfo?.resetReason).toBe("source-change");
    expect(calls[2]!.previousInteractionId).toBeNull();
    expect(calls[2]!.input).toContain(
      "Flooded ruin after the sluice gate broke.",
    );
    expect(calls[2]!.input).not.toContain("Quiet riverside town");
  });

  it("recovers from provider expiry, stateless fallback, and reload with identical canonical continuity", async () => {
    const { client, calls, expireNextCall } = createRecordingClient();
    const service = new AdventureTurnGenerationService(client);
    const session30 = buildSyntheticSession(30);
    const anchor = makeAnchor(
      "Quiet riverside town guarding the North Mill sluice.",
    );

    // Seed an active interaction
    await service.generate({
      session: session30,
      phase: "action",
      playerAction: "Check the compass.",
      anchors: [anchor],
      relevant: [],
    });
    service.confirmInteraction(session30.id, session30.revision + 1);

    // 1. Provider-expiry recovery
    const session31 = { ...session30, revision: session30.revision + 1 };
    expireNextCall();
    const expiryResult = await service.generate({
      session: session31,
      phase: "action",
      playerAction: "Cross the footbridge.",
      anchors: [anchor],
      relevant: [],
    });
    expect(expiryResult.generationInfo?.threadMode).toBe("reset");
    expect(expiryResult.generationInfo?.resetReason).toBe("provider-expiry");
    // Last call was the fresh retry with null previousInteractionId and full state
    const expiryRetryCall = calls[calls.length - 1]!;
    expect(expiryRetryCall.previousInteractionId).toBeNull();
    const expiryPayload = JSON.parse(expiryRetryCall.input) as Record<
      string,
      unknown
    >;
    expect(expiryPayload.state).toBeDefined();
    expect(Array.isArray(expiryPayload.transcript)).toBe(true);

    // 2. Stateless fallback (reconstructed mode)
    const statelessResult = await service.generate({
      session: session31,
      phase: "action",
      playerAction: "Cross the footbridge.",
      anchors: [anchor],
      relevant: [],
      contextMode: "reconstructed",
    });
    expect(statelessResult.generationInfo?.transport).toBe("stateless");
    expect(statelessResult.generationInfo?.threadMode).toBe("new");

    // 3. Reload (brand-new service instance at turn 31)
    const reloadRecorder = createRecordingClient();
    const reloadedService = new AdventureTurnGenerationService(
      reloadRecorder.client,
    );
    const reloadResult = await reloadedService.generate({
      session: session31,
      phase: "action",
      playerAction: "Cross the footbridge.",
      anchors: [anchor],
      relevant: [],
    });
    expect(reloadResult.generationInfo?.threadMode).toBe("new");
    const reloadPayload = JSON.parse(reloadRecorder.calls[0]!.input) as Record<
      string,
      unknown
    >;
    // Reloaded payload matches expiry-rebuilt payload in canonical state & transcript
    expect(reloadPayload.state).toEqual(expiryPayload.state);
    expect(reloadPayload.transcript).toEqual(expiryPayload.transcript);
  });

  it("distinguishes persisted commitments from uncommitted dialogue in the 1-7 turn unsummarized window", () => {
    // At turn 21:
    // - Transcript window holds turns 14..21 (8 turns)
    // - Turn 16 attached summary through turn 8 (turns 1..8)
    // - Turns 9..13 (5 turns) have left the transcript window and are < SUMMARY_TRIGGER_TURNS (8)
    const session21 = buildSyntheticSession(21);
    const unsummarised = unsummarisedTurns(session21);
    expect(unsummarised.length).toBeGreaterThanOrEqual(1);
    expect(unsummarised.length).toBeLessThan(SUMMARY_TRIGGER_TURNS);
    expect(unsummarised.map((t) => t.sequence)).toEqual([9, 10, 11, 12, 13]);

    // Simulate a clean reset/reload at turn 21
    const prompt = buildAdventurePrompt({
      session: session21,
      phase: "action",
      playerAction: "Ask Maren about the whistle.",
      anchors: [makeAnchor("Oakhaven.")],
      relevant: [],
    });
    const freshContext = new AdventureInteractionContext();
    const prepared = buildAdventureInteractionInput(
      prompt,
      freshContext.get(session21.id),
    );
    const payload = JSON.parse(prepared.input) as Record<string, unknown>;
    const stateJson = JSON.stringify(payload.state);
    const transcriptJson = JSON.stringify(payload.transcript);

    // Persisted commitment/fact/place/promise from turn 10 IS preserved in rebuilt state
    expect(stateJson).toContain("silver whistle");
    expect(stateJson).toContain("Deliver the sealed ledger");
    expect(stateJson).toContain("Ferryman Bren");

    // Uncommitted verbatim dialogue from turn 10 is absent from transcript & storySoFar
    expect(transcriptJson).not.toContain("marker 10");
    expect(session21.storySoFar?.text).not.toContain("Turns 9-13");
  });

  it("never leaks hidden scenario truth into story summaries and never chains rejected turns", async () => {
    const session30 = buildSyntheticSession(30);

    // Story summary requests only ever see playerAction + narration, never hiddenState
    const unsummarized16: AdventureSession = {
      ...buildSyntheticSession(16),
      storySoFar: undefined,
    };
    const summaryReq = buildStorySummaryRequest(unsummarized16);
    expect(summaryReq).toBeDefined();
    expect(JSON.stringify(summaryReq)).not.toContain("GM_SECRET_TOKEN");
    expect(JSON.stringify(summaryReq)).not.toContain("GM_THREAD_TOKEN");
    expect(session30.storySoFar?.text).not.toContain("GM_SECRET_TOKEN");
    expect(session30.storySoFar?.text).not.toContain("GM_THREAD_TOKEN");

    // Rejected/unconfirmed turn cannot be chained on retry
    const { client, calls } = createRecordingClient();
    const service = new AdventureTurnGenerationService(client);
    const anchor = makeAnchor("Oakhaven.");

    await service.generate({
      session: session30,
      phase: "action",
      playerAction: "Attempt risky jump.",
      anchors: [anchor],
      relevant: [],
    });
    // Intentionally DO NOT call confirmInteraction (simulates rejected/uncommitted turn)

    const retryResult = await service.generate({
      session: session30,
      phase: "action",
      playerAction: "Attempt risky jump.",
      anchors: [anchor],
      relevant: [],
    });
    expect(retryResult.generationInfo?.threadMode).toBe("reset");
    expect(retryResult.generationInfo?.resetReason).toBe("rejected-turn");
    expect(calls[1]!.previousInteractionId).toBeNull();
  });
});
