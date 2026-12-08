import { describe, expect, it } from "bun:test";
import {
  applyCompletedTurn,
  buildAdventureOocPrompt,
  buildAdventurePrompt,
  createPlayerTranscript,
  parseAdventureSession,
  contextDiagnosticsSchema,
  type ContextDiagnostics,
} from "../src";
import { meta, now, proposal, session } from "./reducer-fixtures";

const diagnostic: ContextDiagnostics = {
  version: 1,
  logicalInputChars: 20,
  behaviorChars: 10,
  logicalSections: {
    state: 2,
    anchors: 2,
    relevant: 2,
    transcript: 2,
    director: 0,
    package: 0,
    action: 2,
    repair: 0,
  },
  validationRetry: false,
  attempts: [],
  attemptCount: 0,
  retrieval: {
    purpose: "action",
    search: "returned",
    candidates: [
      {
        recordId: "GM_ONLY_DIAGNOSTIC_CANARY",
        origin: "search",
        disposition: "limit",
      },
    ],
    selected: [],
    selectedSources: [],
    candidateCount: 1,
  },
};

describe("local context diagnostics", () => {
  it("survives commit and reload but never appears in model or player projections", () => {
    const metadata = structuredClone(diagnostic);
    const result = applyCompletedTurn(session(), proposal(), {
      ...meta,
      generation: { contextDiagnostics: metadata },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("commit failed");
    metadata.retrieval!.candidates[0]!.recordId = "mutated";
    const saved = parseAdventureSession({
      ...result.value,
      oocExchanges: [
        {
          id: "ooc-1",
          kind: "ooc",
          question: "Hello",
          answer: "Hello.",
          status: "answered",
          afterTurnCount: 1,
          createdAt: now,
          updatedAt: now,
          contextDiagnostics: diagnostic,
        },
      ],
    });
    expect(saved.turns[0]!.generation?.contextDiagnostics).toEqual(diagnostic);
    expect(saved.oocExchanges?.[0]?.contextDiagnostics).toEqual(diagnostic);
    expect(JSON.stringify(createPlayerTranscript(saved))).not.toContain(
      "GM_ONLY_DIAGNOSTIC_CANARY",
    );
    expect(
      buildAdventurePrompt({
        session: saved,
        phase: "action",
        playerAction: "Look",
        anchors: [],
        relevant: [],
      }).serialized,
    ).not.toContain("GM_ONLY_DIAGNOSTIC_CANARY");
    expect(
      buildAdventureOocPrompt({
        session: saved,
        question: "Hello",
        anchors: [],
        relevant: [],
      }).serializedPrompt,
    ).not.toContain("GM_ONLY_DIAGNOSTIC_CANARY");
  });

  it("rejects unexpected raw text and over-limit trace entries", () => {
    expect(
      contextDiagnosticsSchema.safeParse({ ...diagnostic, rawPrompt: "secret" })
        .success,
    ).toBe(false);
    expect(
      contextDiagnosticsSchema.safeParse({
        ...diagnostic,
        retrieval: {
          ...diagnostic.retrieval,
          candidates: Array(97).fill(diagnostic.retrieval!.candidates[0]),
        },
      }).success,
    ).toBe(false);
  });
});
