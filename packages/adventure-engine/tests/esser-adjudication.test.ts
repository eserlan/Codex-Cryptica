import { describe, expect, it } from "vitest";
import {
  applyRollRequest,
  recordPendingRollOutcome,
  resolveRecordedRoll,
} from "../src/roll-reducer";
import {
  boundEsserDeclarations,
  esserCheckRequestSchema,
  esserEntriesNeedingConfirmation,
  esserNpcStrikeTally,
  pendingEsserEntries,
  MAX_ESSER_LEDGER_ENTRIES,
  recordEsserRest,
  resolveEsserLedgerEntry,
} from "../src/esser-adjudication";
import { applyCompletedTurn } from "../src/completed-turn";
import { parseTurnProposal } from "../src/turn-schemas";
import { adventureSessionSchema } from "../src/session-schema";
import { meta, now, proposal, session } from "./reducer-fixtures";
import type {
  EsserRollRecord,
  EsserStrikeDeclaration,
  RollRequiredProposal,
} from "../src/types";

const esserMeta = { ...meta, esserEnabled: true };

const checkRequest: RollRequiredProposal = {
  kind: "roll-required",
  uncertainty: "The guard may spot you",
  stakes: "Being caught",
  sourceRecordIds: [],
  esserCheck: {
    mode: "opposed",
    attribute: "agility",
    skill: "Stealth",
    label: "Slip past the guard",
    opponent: { name: "Guard", bonus: 3 },
  },
  // A model that sneaks dice in alongside the check is ignored.
  dice: { expression: "1d20+99", outcomeBands: [{ id: "w", label: "Win" }] },
};

function record(over: Partial<EsserRollRecord> = {}): EsserRollRecord {
  return {
    mode: "opposed",
    label: "Slip past the guard",
    attribute: "Agility",
    skill: "Stealth",
    roll: 4,
    bonus: 3,
    total: 7,
    outcome: "turned",
    outcomeLabel: "Turned",
    opponentName: "Guard",
    opponentTotal: 18,
    margin: -11,
    strikeRisk: true,
    mayInflictStrike: false,
    ...over,
  };
}

function withRolled(result: EsserRollRecord) {
  const pending = applyRollRequest(session(), checkRequest, esserMeta);
  if (!pending.ok) throw new Error("expected pending");
  const recorded = recordPendingRollOutcome(
    pending.value,
    meta.inputId,
    { kind: "numeric", value: result.total, label: "x", esser: result },
    esserMeta,
  );
  if (!recorded.ok) throw new Error("expected recorded");
  return recorded.value;
}

const strike = (over: Partial<EsserStrikeDeclaration> = {}) => ({
  target: "player" as const,
  action: "strike" as const,
  reason: "The guard's counter lands.",
  ...over,
});

describe("ESSER check requests", () => {
  it("stores the check and ignores any dice the model also sent", () => {
    const pending = applyRollRequest(session(), checkRequest, esserMeta);
    expect(pending.ok && pending.value.pendingRoll).toMatchObject({
      esserCheck: { mode: "opposed", attribute: "agility" },
    });
    expect(pending.ok && pending.value.pendingRoll?.dice).toBeUndefined();
  });

  it("drops the check outside ESSER vaults and keeps the dice roll", () => {
    const pending = applyRollRequest(session(), checkRequest, meta);
    expect(pending.ok && pending.value.pendingRoll?.esserCheck).toBeUndefined();
    expect(pending.ok && pending.value.pendingRoll?.dice?.expression).toBe(
      "1d20+99",
    );
  });

  it.each([
    ["opposed without an opponent", { mode: "opposed", opponent: undefined }],
    ["standard with an opponent", { mode: "standard", opponent: { bonus: 2 } }],
    ["a negative bonus", { opponent: { bonus: -1 } }],
    ["a huge bonus", { opponent: { bonus: 50 } }],
    ["extra keys such as a roll", { roll: 20 }],
    ["a fractional bonus", { opponent: { bonus: 1.5 } }],
  ])("rejects malformed requests: %s", (_name, patch) => {
    const result = esserCheckRequestSchema.safeParse({
      ...checkRequest.esserCheck,
      ...patch,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed check inside a proposal", () => {
    expect(() =>
      parseTurnProposal({ ...checkRequest, esserCheck: { mode: "opposed" } }),
    ).toThrow();
  });

  it("rejects GM-only text in the check copy", () => {
    const result = applyRollRequest(
      session(),
      {
        ...checkRequest,
        esserCheck: { ...checkRequest.esserCheck!, label: "Cut the rope" },
        stakes: "x",
      },
      { ...esserMeta, packageGmOnlyText: ["Cut the rope"] },
    );
    expect(result.ok).toBe(false);
  });
});

describe("ESSER ledger", () => {
  function resolveWith(
    result: EsserRollRecord,
    declarations: EsserStrikeDeclaration[],
    turnMeta = esserMeta,
  ) {
    const ready = withRolled(result);
    return resolveRecordedRoll(
      ready,
      { ...proposal(), esserStrikes: declarations },
      { ...turnMeta, turnId: "turn-2" },
    );
  }

  it("applies a player Strike only after a lost opposed check", () => {
    const lost = resolveWith(record(), [strike()]);
    expect(lost.ok && lost.value.esserLedger).toMatchObject([
      { id: "turn-2:esser:0", status: "pending", target: "player" },
    ]);
    const won = resolveWith(
      record({
        outcome: "decisive",
        strikeRisk: false,
        mayInflictStrike: true,
      }),
      [strike()],
    );
    expect(won.ok && won.value.esserLedger?.[0]?.status).toBe(
      "needs-confirmation",
    );
  });

  it("never auto-applies a tie", () => {
    const tie = resolveWith(
      record({ outcome: "stalemate", strikeRisk: false, margin: 0 }),
      [strike()],
    );
    expect(tie.ok && pendingEsserEntries(tie.value)).toEqual([]);
    expect(tie.ok && esserEntriesNeedingConfirmation(tie.value)).toHaveLength(
      1,
    );
  });

  it("records NPC strikes as story state and tallies them", () => {
    const result = resolveWith(
      record({
        outcome: "decisive",
        strikeRisk: false,
        mayInflictStrike: true,
      }),
      [strike({ target: "npc", npcName: "Guard", reason: "Struck down." })],
    );
    expect(result.ok && esserNpcStrikeTally(result.value)).toEqual({
      Guard: 1,
    });
  });

  it("requires an NPC name and bounds declarations per turn", () => {
    expect(
      boundEsserDeclarations([
        strike({ target: "npc" }),
        strike(),
        strike(),
        strike({ action: "recover" }),
      ]),
    ).toHaveLength(1);
    expect(
      boundEsserDeclarations(
        Array.from({ length: 4 }, (_, i) =>
          strike({ target: "npc", npcName: `N${i}` }),
        ),
      ),
    ).toHaveLength(4);
  });

  it("ignores declarations outside ESSER vaults", () => {
    const ready = withRolled(record());
    const result = resolveRecordedRoll(
      ready,
      { ...proposal(), esserStrikes: [strike()] },
      { ...meta, turnId: "turn-2" },
    );
    expect(result.ok && result.value.esserLedger).toBeUndefined();
  });

  it("does not double-record the same turn", () => {
    const first = resolveWith(record(), [strike()]);
    if (!first.ok) throw new Error("expected ok");
    const again = applyCompletedTurn(
      { ...first.value, turns: [] },
      { ...proposal(), esserStrikes: [strike()] },
      {
        ...esserMeta,
        turnId: "turn-2",
        inputId: "input-3",
        esserStrikeRisk: true,
      },
    );
    expect(again.ok && again.value.esserLedger).toHaveLength(1);
  });

  it("settles each entry exactly once, and confirmation precedes applying", () => {
    const base = resolveWith(
      record({
        outcome: "decisive",
        strikeRisk: false,
        mayInflictStrike: true,
      }),
      [strike()],
    );
    if (!base.ok) throw new Error("expected ok");
    const id = "turn-2:esser:0";
    expect(resolveEsserLedgerEntry(base.value, id, "applied", now).ok).toBe(
      false,
    );
    const confirmed = resolveEsserLedgerEntry(base.value, id, "confirmed", now);
    if (!confirmed.ok) throw new Error("expected confirmed");
    const applied = resolveEsserLedgerEntry(
      confirmed.value,
      id,
      "applied",
      now,
    );
    if (!applied.ok) throw new Error("expected applied");
    expect(applied.value.esserLedger?.[0]).toMatchObject({
      status: "applied",
      resolvedAt: now,
    });
    expect(resolveEsserLedgerEntry(applied.value, id, "applied", now).ok).toBe(
      false,
    );
    expect(
      resolveEsserLedgerEntry(applied.value, "missing", "dismissed", now).ok,
    ).toBe(false);
  });

  it("records a player rest once and persists through the schema", () => {
    const rested = recordEsserRest(session(), "rest-1", now);
    if (!rested.ok) throw new Error("expected ok");
    expect(pendingEsserEntries(rested.value)).toMatchObject([
      { action: "recover", source: "player" },
    ]);
    expect(recordEsserRest(rested.value, "rest-1", now).ok).toBe(false);
    expect(adventureSessionSchema.safeParse(rested.value).success).toBe(true);
  });

  it("bounds history by dropping settled entries, never unresolved ones", () => {
    const entry = (id: string, status: string) => ({
      id,
      turnId: id,
      target: "player" as const,
      action: "strike" as const,
      reason: "x",
      source: "gm" as const,
      status,
      createdAt: now,
    });
    const ledger = [
      entry("old-open", "needs-confirmation"),
      ...Array.from({ length: MAX_ESSER_LEDGER_ENTRIES }, (_, i) =>
        entry(`done-${i}`, "applied"),
      ),
    ];
    const base = { ...session(), esserLedger: ledger } as never;
    const result = recordEsserRest(base, "rest-1", now);
    const ids = result.ok ? result.value.esserLedger!.map((e) => e.id) : [];
    expect(ids).toContain("old-open");
    expect(ids).toContain("rest-1");
    expect(ids).not.toContain("done-0");
    expect(ids).toHaveLength(MAX_ESSER_LEDGER_ENTRIES);
  });

  it("keeps only the first declaration per target", () => {
    const kept = boundEsserDeclarations([
      { target: "player", action: "strike", reason: "Caught." },
      { target: "player", action: "recover", reason: "Patched up." },
      { target: "npc", npcName: "Guard", action: "strike", reason: "Hit." },
      { target: "npc", npcName: " guard ", action: "recover", reason: "Hm." },
    ]);
    expect(kept.map((d) => `${d.target}:${d.action}`)).toEqual([
      "player:strike",
      "npc:strike",
    ]);
  });

  it("never writes a ledger over the cap when every entry is unresolved", () => {
    const open = Array.from({ length: MAX_ESSER_LEDGER_ENTRIES }, (_, i) => ({
      id: `open-${i}`,
      turnId: `open-${i}`,
      target: "player" as const,
      action: "strike" as const,
      reason: "x",
      source: "gm" as const,
      status: "needs-confirmation" as const,
      createdAt: now,
    }));
    const base = { ...session(), esserLedger: open } as never;

    expect(recordEsserRest(base, "rest-1", now).ok).toBe(false);

    const ready = withRolled(record());
    const full = { ...ready, esserLedger: open } as never;
    const result = resolveRecordedRoll(
      full,
      { ...proposal(), esserStrikes: [strike()] },
      { ...esserMeta, turnId: "turn-9" },
    );
    // The turn is refused, never committed with its Strike silently lost.
    expect(result.ok).toBe(false);
  });

  it("treats every player declaration as one target, whatever npcName says", () => {
    const kept = boundEsserDeclarations([
      { target: "player", npcName: "A", action: "strike", reason: "1" },
      { target: "player", npcName: "B", action: "strike", reason: "2" },
    ]);
    expect(kept).toHaveLength(1);
  });

  it("tallies NPC Strikes case-insensitively and for prototype-like names", () => {
    const entry = (
      id: string,
      npcName: string,
      action: "strike" | "recover",
    ) => ({
      id,
      turnId: id,
      target: "npc" as const,
      npcName,
      action,
      reason: "x",
      source: "gm" as const,
      status: "applied" as const,
      createdAt: now,
    });
    const tally = esserNpcStrikeTally({
      esserLedger: [
        entry("a", "Guard", "strike"),
        entry("b", "guard ", "strike"),
        entry("c", "constructor", "strike"),
        entry("d", "__proto__", "strike"),
        entry("e", "Guard", "recover"),
      ],
    } as never);
    expect(tally.Guard).toBe(1);
    expect(tally.constructor).toBe(1);
    expect(Object.getOwnPropertyDescriptor(tally, "__proto__")?.value).toBe(1);
    expect(Object.keys(tally)).toHaveLength(3);
  });
});
