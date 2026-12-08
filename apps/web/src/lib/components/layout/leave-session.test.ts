/** @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import { createLeaveSession } from "./leave-session";

const deps = (confirmed = true, restore = vi.fn()) => ({
  confirm: vi.fn(async () => confirmed),
  restore,
  rememberFocus: vi.fn(() => restore),
  leave: vi.fn(async () => {}),
  reload: vi.fn(),
  warn: vi.fn(),
});

describe("leave session (#5461)", () => {
  it("confirms, leaves, then loads the front page afresh", async () => {
    const d = deps();
    const order: string[] = [];
    d.leave.mockImplementation(async () => void order.push("leave"));
    d.reload.mockImplementation(() => order.push("reload"));

    await createLeaveSession(d)();

    expect(d.confirm).toHaveBeenCalledOnce();
    expect(order).toEqual(["leave", "reload"]);
    expect(d.restore).not.toHaveBeenCalled();
  });

  it("does nothing when the player cancels, and can be asked again", async () => {
    const d = deps(false);
    const run = createLeaveSession(d);

    await run();
    await run();

    expect(d.confirm).toHaveBeenCalledTimes(2);
    expect(d.restore).toHaveBeenCalledTimes(2);
    expect(d.leave).not.toHaveBeenCalled();
    expect(d.reload).not.toHaveBeenCalled();
  });

  it("still lands on the front page when saying goodbye fails", async () => {
    const d = deps();
    d.leave.mockRejectedValue(new Error("channel closed"));

    await createLeaveSession(d)();

    expect(d.warn).toHaveBeenCalled();
    expect(d.reload).toHaveBeenCalledOnce();
  });

  it("leaves once when tapped twice", async () => {
    const d = deps();
    const run = createLeaveSession(d);

    await Promise.all([run(), run()]);
    await run();

    expect(d.confirm).toHaveBeenCalledOnce();
    expect(d.leave).toHaveBeenCalledOnce();
    expect(d.reload).toHaveBeenCalledOnce();
  });
});
