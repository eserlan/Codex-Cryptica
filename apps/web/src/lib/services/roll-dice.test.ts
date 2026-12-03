import { describe, expect, it, vi } from "vitest";
import { rollDice } from "./roll-dice";

const deps = (vttEnabled = false) => ({
  history: { addResult: vi.fn(async () => {}) },
  session: { vttEnabled, sendResolvedRollMessage: vi.fn() },
});

describe("rollDice (#5456)", () => {
  it("rolls and records the roll in the shared history", () => {
    const d = deps();
    const result = rollDice("1d20", d);
    expect(result.total).toBeGreaterThanOrEqual(1);
    expect(result.total).toBeLessThanOrEqual(20);
    expect(d.history.addResult).toHaveBeenCalledWith(
      expect.objectContaining({ total: result.total }),
      "modal",
      { label: "Quick roll" },
    );
    expect(d.session.sendResolvedRollMessage).not.toHaveBeenCalled();
  });

  it("shares the roll with session chat when VTT mode is on", () => {
    const d = deps(true);
    const result = rollDice("1d6", d);
    expect(d.session.sendResolvedRollMessage).toHaveBeenCalledWith(
      "1d6",
      expect.objectContaining({ total: result.total }),
    );
  });

  it("still returns the result when saving the history fails", async () => {
    const d = deps();
    d.history.addResult.mockRejectedValue(new Error("idb closed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(rollDice("1d4", d).total).toBeGreaterThanOrEqual(1);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    warn.mockRestore();
  });

  it("throws on a bad formula and records nothing", () => {
    const d = deps(true);
    expect(() => rollDice("not dice", d)).toThrow();
    expect(d.history.addResult).not.toHaveBeenCalled();
    expect(d.session.sendResolvedRollMessage).not.toHaveBeenCalled();
  });
});
