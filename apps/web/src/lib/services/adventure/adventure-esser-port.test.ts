import { describe, expect, it } from "vitest";
import type { Entity, StatSheetField } from "schema";
import { ESSER_CHARACTER_TEMPLATE_ID } from "@codex/stat-sheet-engine";
import type { AdventureSession } from "@codex/adventure-engine";
import { EsserCheckService } from "#lib/services/esser/esser-check-service.js";
import {
  createAdventureEsserPort,
  inactiveAdventureEsserPort,
} from "./adventure-esser-port";

const num = (id: string, value: number): StatSheetField => ({
  id,
  label: id,
  type: "number",
  value,
});

function entity(
  attributes: Record<string, number>,
  skills: Record<string, string>[] = [],
  strikes = 0,
): Entity {
  return {
    id: "pc-1",
    statSheet: {
      templateId: ESSER_CHARACTER_TEMPLATE_ID,
      fields: [
        ...Object.entries(attributes).map(([k, v]) => num(k, v)),
        { id: "skills", label: "Skills", type: "item-table", rows: skills },
        {
          id: "strikes",
          label: "Strikes",
          type: "counter",
          value: strikes,
          max: 3,
        },
      ],
    },
  } as unknown as Entity;
}

const session = {
  playerCharacter: { kind: "canonical", recordId: "pc-1", name: "Mara" },
  esserLedger: [],
} as unknown as AdventureSession;

function port(
  d20: number,
  pc: Entity | undefined,
  active = true,
  failFirstWrite = false,
) {
  const service = new EsserCheckService({
    rollD20: () =>
      ({
        total: d20,
        parts: [{ type: "dice", sides: 20, rolls: [d20], value: d20 }],
      }) as never,
    recordRoll: async () => {},
    vttEnabled: () => false,
    sendToVtt: () => {},
    notify: () => {},
  });
  const writes: unknown[] = [];
  return {
    writes,
    port: createAdventureEsserPort({
      isActive: () => active,
      getPlayerEntity: () => pc,
      writeSheet: async (_id, sheet) => {
        writes.push(sheet);
        if (failFirstWrite && writes.length === 1) throw new Error("disk full");
      },
      runCheck: (request, options) => service.run(request, options),
    }),
  };
}

const standard = (over = {}) => ({
  mode: "standard" as const,
  attribute: "Might",
  label: "Force the door",
  ...over,
});

describe("standard checks resolve to every band deterministically", () => {
  it.each([
    [3, "failure", "Failure"],
    [8, "cost", "Success with Cost"],
    [13, "full", "Full Success"],
    [18, "epic", "Epic Success"],
  ])("d20 %i with +2 is %s", async (d20, band, label) => {
    const { port: p } = port(d20, entity({ might: 2 }));
    const result = await p.runCheck(session, standard());
    expect(result.ok && result.outcome.esser).toMatchObject({
      band,
      outcomeLabel: label,
      total: d20 + 2,
      bonus: 2,
      strikeRisk: false,
    });
    expect(result.ok && result.outcome.value).toBe(d20 + 2);
  });
});

describe("deferred publication", () => {
  it("exposes publish() so the caller can save before announcing", async () => {
    const { port: p } = port(13, entity({ might: 2 }));
    const result = await p.runCheck(session, standard());
    expect(result.ok && typeof result.publish).toBe("function");
  });
});

describe("opposed checks", () => {
  const opposed = (bonus: number) => ({
    mode: "opposed" as const,
    attribute: "Might",
    label: "Arm wrestle",
    opponent: { name: "Brute", bonus },
  });

  it("a tie is a Stalemate with no Strike risk", async () => {
    const { port: p } = port(10, entity({ might: 2 }));
    const result = await p.runCheck(session, opposed(2));
    expect(result.ok && result.outcome.esser).toMatchObject({
      outcome: "stalemate",
      margin: 0,
      strikeRisk: false,
      mayInflictStrike: false,
    });
  });

  it("a narrow loss risks a Strike; a narrow win does not inflict one", async () => {
    const lose = await port(10, entity({ might: 0 })).port.runCheck(
      session,
      opposed(3),
    );
    expect(lose.ok && lose.outcome.esser).toMatchObject({
      outcome: "turned",
      strikeRisk: true,
    });
    const win = await port(10, entity({ might: 3 })).port.runCheck(
      session,
      opposed(2),
    );
    expect(win.ok && win.outcome.esser).toMatchObject({
      outcome: "partial",
      mayInflictStrike: false,
    });
  });

  it("a win by 5 or more may inflict a Strike", async () => {
    const pc = entity({ might: 3 }, [
      { skill: "Athletics", tier: "2", attribute: "might", alias: "" },
    ]);
    const { port: p } = port(10, pc);
    const result = await p.runCheck(session, {
      ...opposed(0),
      skill: "Athletics",
    });
    expect(result.ok && result.outcome.esser).toMatchObject({
      outcome: "decisive",
      mayInflictStrike: true,
    });
  });

  it("rejects an opponent bonus the model should not set", async () => {
    const { port: p } = port(10, entity({ might: 1 }));
    expect(await p.runCheck(session, opposed(40))).toMatchObject({
      ok: false,
    });
  });
});

describe("sheet reading", () => {
  it("pairs Interface with Mind and scales with mastery, through genre aliases", async () => {
    const pc = entity({ might: 0, mind: 1, charm: 3 }, [
      { skill: "Interface", tier: "3", attribute: "", alias: "Netrunning" },
    ]);
    const { port: p } = port(10, pc);
    const result = await p.runCheck(
      session,
      standard({ attribute: "Charm", skill: "netrunning" }),
    );
    expect(result.ok && result.outcome.esser).toMatchObject({
      attribute: "Mind",
      skill: "Netrunning",
      bonus: 4,
    });
  });

  it("counts an unknown skill as untrained", async () => {
    const { port: p } = port(10, entity({ might: 2 }));
    const result = await p.runCheck(session, standard({ skill: "Archery" }));
    expect(result.ok && result.outcome.esser).toMatchObject({
      bonus: 2,
      skill: "Untrained",
    });
  });

  it("still resolves for a character with no sheet, at +0", async () => {
    const { port: p } = port(12, undefined);
    const result = await p.runCheck(session, standard());
    expect(result.ok && result.outcome.esser).toMatchObject({
      bonus: 0,
      band: "cost",
    });
  });

  it("refuses an unknown attribute and inactive vaults", async () => {
    const { port: p } = port(12, entity({ might: 1 }));
    expect(
      await p.runCheck(session, standard({ attribute: "Luck" })),
    ).toMatchObject({ ok: false });
    expect(
      await port(12, entity({}), false).port.runCheck(session, standard()),
    ).toMatchObject({ ok: false });
  });
});

describe("prompt context", () => {
  it("is built only for ESSER vaults and from the player's sheet", () => {
    const pc = entity({ might: 2, agility: 1 }, [], 2);
    const text = port(10, pc).port.promptContext(session);
    expect(text).toContain("Mara");
    expect(text).toContain("Strikes taken 2 of 3");
    expect(port(10, pc, false).port.promptContext(session)).toBeUndefined();
  });
});

describe("applying Strikes to the sheet", () => {
  const entry = (action: "strike" | "recover") =>
    ({
      id: "e1",
      turnId: "t1",
      target: "player",
      action,
      reason: "x",
      source: "gm",
      status: "pending",
      createdAt: "2026-12-12T00:00:00.000Z",
    }) as never;

  it("writes the new count and reports out at capacity", async () => {
    const { port: p, writes } = port(10, entity({ might: 1 }, [], 2));
    expect(await p.applyLedgerEntry(session, entry("strike"))).toEqual({
      ok: true,
      note: "Strikes now 3: out.",
    });
    expect(writes).toHaveLength(1);
  });

  it("does not write when already out or with nothing to recover", async () => {
    const out = port(10, entity({ might: 1 }, [], 3));
    expect(
      await out.port.applyLedgerEntry(session, entry("strike")),
    ).toMatchObject({
      ok: true,
    });
    expect(out.writes).toHaveLength(0);
    const clear = port(10, entity({ might: 1 }, [], 0));
    await clear.port.applyLedgerEntry(session, entry("recover"));
    expect(clear.writes).toHaveLength(0);
  });

  it("restores the original sheet and rethrows when the write fails", async () => {
    const pc = entity({ might: 1 }, [], 1);
    const { port: p, writes } = port(10, pc, true, true);
    await expect(p.applyLedgerEntry(session, entry("strike"))).rejects.toThrow(
      "disk full",
    );
    expect(writes).toHaveLength(2);
    expect(writes[1]).toBe(pc.statSheet);
  });

  it("fails without an ESSER sheet", async () => {
    const { port: p } = port(10, undefined);
    expect(await p.applyLedgerEntry(session, entry("strike"))).toMatchObject({
      ok: false,
    });
  });
});

describe("previewCheck", () => {
  it("returns resolved player bonus for standard and opposed checks", () => {
    const pc = entity({ agility: 2, mind: 1 }, [
      { skill: "Stealth", tier: "2", attribute: "agility", alias: "" },
    ]);
    const { port: p } = port(10, pc);
    expect(
      p.previewCheck?.(session, {
        mode: "standard",
        attribute: "Agility",
        skill: "Stealth",
        label: "Slip past",
      }),
    ).toEqual({
      ok: true,
      bonus: 4,
      attributeLabel: "Agility",
      skillLabel: "Stealth",
    });
    expect(
      p.previewCheck?.(session, {
        mode: "opposed",
        attribute: "Agility",
        skill: "Stealth",
        label: "Shadow the guard",
        opponent: { name: "Guard", bonus: 3 },
      }),
    ).toEqual({
      ok: true,
      bonus: 4,
      attributeLabel: "Agility",
      skillLabel: "Stealth",
    });
  });

  it("falls back to Untrained for unknown skills and rejects missing sheets, bad attributes, or inactive ports", () => {
    const { port: activePort } = port(10, entity({ might: 2 }));
    expect(
      activePort.previewCheck?.(
        session,
        standard({ skill: "Archery" }) as never,
      ),
    ).toEqual({
      ok: true,
      bonus: 2,
      attributeLabel: "Might",
      skillLabel: "Untrained",
    });
    expect(
      activePort.previewCheck?.(
        session,
        standard({ attribute: "Luck" }) as never,
      ),
    ).toMatchObject({ ok: false });

    const { port: missingSheet } = port(10, undefined);
    expect(missingSheet.previewCheck?.(session, standard())).toEqual({
      ok: false,
      reason: "The player character has no ESSER sheet.",
    });

    const { port: disabledPort } = port(10, entity({ might: 2 }), false);
    expect(disabledPort.previewCheck?.(session, standard())).toEqual({
      ok: false,
      reason: "This vault does not use ESSER.",
    });
    expect(inactiveAdventureEsserPort.previewCheck?.(session, standard())).toEqual(
      {
        ok: false,
        reason: "This vault does not use ESSER.",
      },
    );
  });
});
