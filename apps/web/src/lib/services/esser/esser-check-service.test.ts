import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RollResult } from "dice-engine";
import {
  EsserCheckService,
  type EsserCheckDependencies,
  ESSER_RECORD_FAILED,
  ESSER_ROLL_FAILED,
} from "./esser-check-service";

function d20(value: number): RollResult {
  return {
    total: value,
    formula: "1d20",
    timestamp: 0,
    parts: [{ type: "dice", sides: 20, rolls: [value], value }],
  };
}

describe("EsserCheckService (#5839)", () => {
  let rolls: number[];
  let deps: EsserCheckDependencies;
  let service: EsserCheckService;

  beforeEach(() => {
    rolls = [];
    deps = {
      rollD20: vi.fn(() => d20(rolls.shift() ?? 10)),
      recordRoll: vi.fn(async () => {}),
      vttEnabled: vi.fn(() => false),
      sendToVtt: vi.fn(),
      notify: vi.fn(),
    };
    service = new EsserCheckService(deps);
  });

  it("rolls a d20, resolves the band, records and announces it", async () => {
    rolls = [9];
    const result = await service.run({
      mode: "standard",
      label: "Stealth + Agility",
      actor: { bonus: 5 },
    });
    expect(result).toMatchObject({
      ok: true,
      mode: "standard",
      total: 14,
      band: "cost",
      actorRoll: { value: 9, typed: false },
    });
    expect(deps.recordRoll).toHaveBeenCalledWith(
      expect.objectContaining({ total: 9 }),
      "Stealth + Agility",
    );
    expect(deps.notify).toHaveBeenCalledWith(
      "Stealth + Agility: 9 +5 = 14, Success with Cost",
    );
    expect(deps.sendToVtt).not.toHaveBeenCalled();
  });

  it("holds back recording and announcing until publish() is called", async () => {
    rolls = [9];
    const result = await service.run(
      { mode: "standard", label: "Stealth", actor: { bonus: 5 } },
      { deferPublish: true },
    );
    expect(result).toMatchObject({ ok: true, total: 14 });
    expect(deps.recordRoll).not.toHaveBeenCalled();
    expect(deps.notify).not.toHaveBeenCalled();
    if (!result.ok || !result.publish) throw new Error("expected publish");
    await result.publish();
    expect(deps.recordRoll).toHaveBeenCalledOnce();
    expect(deps.notify).toHaveBeenCalledOnce();
  });

  it("returns a warning from publish() when recording fails", async () => {
    rolls = [9];
    vi.mocked(deps.recordRoll).mockRejectedValueOnce(new Error("boom"));
    const result = await service.run(
      { mode: "standard", label: "Stealth", actor: { bonus: 5 } },
      { deferPublish: true },
    );
    if (!result.ok || !result.publish) throw new Error("expected publish");
    expect(await result.publish()).toBe(ESSER_RECORD_FAILED);
  });

  it("uses a typed d20 without rolling or recording", async () => {
    const result = await service.run({
      mode: "standard",
      label: "Untrained + Might",
      actor: { bonus: 0, typedRoll: 20 },
    });
    expect(result).toMatchObject({
      ok: true,
      band: "epic",
      actorRoll: { value: 20, typed: true },
    });
    expect(deps.rollD20).not.toHaveBeenCalled();
    expect(deps.recordRoll).not.toHaveBeenCalled();
    expect(deps.notify).toHaveBeenCalledOnce();
  });

  it.each([0, 21, 2.5, Number.NaN])(
    "rejects a typed d20 of %s before rolling anything",
    async (typedRoll) => {
      const result = await service.run({
        mode: "opposed",
        label: "Melee + Might",
        actor: { bonus: 3, typedRoll },
        opponent: { bonus: 2 },
      });
      expect(result.ok).toBe(false);
      expect(deps.rollD20).not.toHaveBeenCalled();
      expect(deps.recordRoll).not.toHaveBeenCalled();
      expect(deps.notify).not.toHaveBeenCalled();
    },
  );

  it("rejects a bad opponent total before rolling the actor", async () => {
    const result = await service.run({
      mode: "opposed",
      label: "Melee + Might",
      actor: { bonus: 3 },
      opponent: { total: 4.5 },
    });
    expect(result.ok).toBe(false);
    expect(deps.rollD20).not.toHaveBeenCalled();
  });

  it("rolls both sides of an opposed check and labels the opponent roll", async () => {
    rolls = [12, 8];
    const result = await service.run({
      mode: "opposed",
      label: "Melee + Might",
      actor: { bonus: 4 },
      opponent: { bonus: 3 },
    });
    expect(result).toMatchObject({
      ok: true,
      mode: "opposed",
      actorTotal: 16,
      opponentTotal: 11,
      margin: 5,
      outcome: "decisive",
      opponentRoll: { value: 8, typed: false },
    });
    expect(deps.recordRoll).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      "Melee + Might (opponent)",
    );
    expect(deps.notify).toHaveBeenCalledWith(
      "Melee + Might: 16 vs 11 (+5), Decisive",
    );
  });

  it("takes an opponent total only and flags the strike risk on a loss", async () => {
    rolls = [3];
    const result = await service.run({
      mode: "opposed",
      label: "Persuasion + Charm",
      actor: { bonus: 2 },
      opponent: { total: 12 },
    });
    expect(result).toMatchObject({
      ok: true,
      outcome: "turned",
      strikeRisk: true,
      opponentRoll: null,
    });
    expect(deps.rollD20).toHaveBeenCalledOnce();
  });

  it("sends the result to the VTT feed instead of a notification", async () => {
    vi.mocked(deps.vttEnabled).mockReturnValue(true);
    rolls = [10];
    await service.run({
      mode: "standard",
      label: "Awareness + Mind",
      actor: { bonus: 1 },
    });
    expect(deps.notify).not.toHaveBeenCalled();
    expect(deps.sendToVtt).toHaveBeenCalledWith(
      "Awareness + Mind: 10 +1 = 11, Success with Cost",
      {
        total: 11,
        parts: [
          { type: "dice", sides: 20, rolls: [10], value: 10 },
          { type: "modifier", value: 1 },
        ],
      },
    );
  });

  describe("failures", () => {
    it("returns a safe error and saves nothing when the dice fail", async () => {
      deps.rollD20 = vi.fn(() => {
        throw new Error("rng unavailable");
      });
      const result = await service.run({
        mode: "standard",
        label: "Stealth",
        actor: { bonus: 2 },
      });
      expect(result).toEqual({ ok: false, reason: ESSER_ROLL_FAILED });
      expect(deps.recordRoll).not.toHaveBeenCalled();
      expect(deps.notify).not.toHaveBeenCalled();
    });

    it("rolls both sides before saving either", async () => {
      rolls = [12, 4];
      const order: string[] = [];
      deps.rollD20 = vi.fn(() => {
        order.push("roll");
        return d20(rolls.shift() ?? 10);
      });
      deps.recordRoll = vi.fn(async () => {
        order.push("record");
      });
      await service.run({
        mode: "opposed",
        label: "Duel",
        actor: { bonus: 1 },
        opponent: { bonus: 1 },
      });
      expect(order).toEqual(["roll", "roll", "record", "record"]);
    });

    it("still returns the result, with a warning, when saving fails", async () => {
      rolls = [15, 4];
      deps.recordRoll = vi.fn(async () => {
        throw new Error("IndexedDB closed");
      });
      const result = await service.run({
        mode: "opposed",
        label: "Duel",
        actor: { bonus: 1 },
        opponent: { bonus: 1 },
      });
      expect(result).toMatchObject({
        ok: true,
        mode: "opposed",
        actorTotal: 16,
        opponentTotal: 5,
        warning: ESSER_RECORD_FAILED,
      });
      // A failed save doesn't stop the other roll or the announcement.
      expect(deps.recordRoll).toHaveBeenCalledTimes(2);
      expect(deps.notify).toHaveBeenCalledWith("Duel: 16 vs 5 (+11), Decisive");
    });

    it("warns when the announcement fails but every roll was saved", async () => {
      deps.notify = vi.fn(() => {
        throw new Error("toast store gone");
      });
      const result = await service.run({
        mode: "standard",
        label: "Stealth",
        actor: { bonus: 2 },
      });
      expect(result).toMatchObject({ ok: true, warning: ESSER_RECORD_FAILED });
      expect(deps.recordRoll).toHaveBeenCalledOnce();
    });

    it("has no warning when everything is saved", async () => {
      const result = await service.run({
        mode: "standard",
        label: "Stealth",
        actor: { bonus: 2 },
      });
      expect(result.ok && result.warning).toBeUndefined();
    });
  });
});
