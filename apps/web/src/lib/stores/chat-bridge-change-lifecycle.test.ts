import { describe, expect, it } from "vitest";
import {
  enterCommitting,
  RequestLifecycle,
} from "./chat-bridge-change-lifecycle";

describe("RequestLifecycle", () => {
  it("allows discard during pre-mutation loading and blocks guard/commit afterwards", async () => {
    const lifecycle = new RequestLifecycle();
    await lifecycle.run(async () => {
      lifecycle.begin("req-1");
      const guard = lifecycle.createGuard("req-1", () => true);
      expect(lifecycle.phaseOf("req-1")).toBe("loading");
      expect(guard()).toBe(true);

      expect(lifecycle.markDiscarded("req-1")).toBe(true);
      expect(lifecycle.isDiscarded("req-1")).toBe(true);
      expect(guard()).toBe(false);
      expect(enterCommitting(guard)).toBe(false);
      expect(lifecycle.phaseOf("req-1")).toBe("loading");

      lifecycle.finish("req-1");
      expect(lifecycle.phaseOf("req-1")).toBeUndefined();
    });
    expect(lifecycle.isDiscarded("req-1")).toBe(false);
  });

  it("refuses discard once enterCommitting transitions request to committing", async () => {
    const lifecycle = new RequestLifecycle();
    await lifecycle.run(async () => {
      lifecycle.begin("req-2");
      const guard = lifecycle.createGuard("req-2", () => true);
      expect(enterCommitting(guard)).toBe(true);
      expect(lifecycle.phaseOf("req-2")).toBe("committing");

      expect(lifecycle.markDiscarded("req-2")).toBe(false);
      expect(lifecycle.isDiscarded("req-2")).toBe(false);
      expect(guard()).toBe(true);

      lifecycle.finish("req-2");
    });
  });

  it("falls back to calling current() when guard was not registered", () => {
    expect(enterCommitting(() => true)).toBe(true);
    expect(enterCommitting(() => false)).toBe(false);
  });
});
