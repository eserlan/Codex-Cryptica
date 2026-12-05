import { describe, expect, it } from "vitest";
import type { OracleTurnDiagnostic } from "@codex/oracle-engine";
import {
  MAX_ORACLE_DIAGNOSTIC_TURNS,
  OracleDiagnosticBuffer,
  oracleDiagnosticJson,
} from "./oracle-diagnostic-snapshot";

function makeTurn(
  index: number,
  overrides: Partial<OracleTurnDiagnostic> = {},
): OracleTurnDiagnostic {
  return {
    timestamp: `2026-12-05T10:00:${String(index).padStart(2, "0")}.000Z`,
    vaultId: "vault-1",
    rawQuery: `Question ${index}`,
    effectiveSearchQuery: `Question ${index}`,
    queryExpanded: false,
    primaryEntityId: `entity-${index}`,
    noRelevantMatch: false,
    candidates: [
      {
        id: `entity-${index}`,
        matchType: "title",
        score: 0.95,
        status: "delivered",
      },
    ],
    adventureContext: {
      included: false,
      mode: "auto",
      sessionIds: [],
      charCount: 0,
      blockedReason: "empty",
    },
    generation: {
      model: "gemini-2.5-flash",
      transport: "stateless",
      conversationId: "oracle:vault-1",
      inputChars: 420,
      latencyMs: 120 + index,
      usage: null,
    },
    ...overrides,
  };
}

describe("OracleDiagnosticBuffer", () => {
  it("caps stored turns at MAX_ORACLE_DIAGNOSTIC_TURNS and evicts oldest first", () => {
    const buffer = new OracleDiagnosticBuffer();
    for (let i = 1; i <= MAX_ORACLE_DIAGNOSTIC_TURNS + 5; i++) {
      buffer.record(makeTurn(i));
    }

    expect(buffer.count).toBe(MAX_ORACLE_DIAGNOSTIC_TURNS);
    expect(buffer.evictedTurns).toBe(5);

    const turns = buffer.getTurns();
    expect(turns[0].rawQuery).toBe("Question 6");
    expect(turns[turns.length - 1].rawQuery).toBe(
      `Question ${MAX_ORACLE_DIAGNOSTIC_TURNS + 5}`,
    );
  });

  it("clears all turns and evicted count on reset", () => {
    const buffer = new OracleDiagnosticBuffer(2);
    buffer.record(makeTurn(1));
    buffer.record(makeTurn(2));
    buffer.record(makeTurn(3));
    expect(buffer.count).toBe(2);
    expect(buffer.evictedTurns).toBe(1);

    buffer.clear();
    expect(buffer.count).toBe(0);
    expect(buffer.evictedTurns).toBe(0);
    expect(buffer.getTurns()).toEqual([]);
  });
});

describe("oracleDiagnosticJson", () => {
  it("formats _readme, summary roll-up, and turns", () => {
    const turns = [
      makeTurn(1, {
        noRelevantMatch: true,
        adventureContext: {
          included: true,
          mode: "custom",
          sessionIds: ["adv-1"],
          charCount: 350,
        },
        generation: {
          model: "gemini-2.5-flash",
          transport: "interaction",
          conversationId: "oracle:vault-1:adv:adv-1",
          inputChars: 800,
          latencyMs: 200,
          usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
        },
      }),
      makeTurn(2, {
        generation: {
          model: "gemini-2.5-pro",
          transport: "stateless",
          conversationId: "oracle:vault-1",
          inputChars: 500,
          latencyMs: 400,
          usage: null,
          error: "Network timeout",
        },
      }),
    ];

    const raw = oracleDiagnosticJson(turns, { evictedTurns: 3 });
    expect(raw).not.toBeNull();

    const parsed = JSON.parse(raw!);
    expect(parsed._readme).toContain("GM-only");
    expect(parsed.summary).toEqual({
      turnCount: 2,
      evictedTurns: 3,
      failedTurns: 1,
      noRelevantMatchTurns: 1,
      adventureContextIncludedTurns: 1,
      transports: {
        interaction: 1,
        stateless: 1,
      },
      avgLatencyMs: 300,
      models: ["gemini-2.5-flash", "gemini-2.5-pro"],
    });
    expect(parsed.turns).toHaveLength(2);
  });

  it("refuses export and returns null in Guest mode", () => {
    const raw = oracleDiagnosticJson([makeTurn(1)], { isGuest: true });
    expect(raw).toBeNull();
  });

  it("returns valid JSON with 0 turns when empty in non-Guest mode", () => {
    const raw = oracleDiagnosticJson([]);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.summary.turnCount).toBe(0);
    expect(parsed.summary.avgLatencyMs).toBe(0);
    expect(parsed.turns).toEqual([]);
  });
});
