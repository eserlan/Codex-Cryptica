import { describe, expect, it, vi } from "vitest";
import {
  emitOpfsMutation,
  onOpfsMutation,
  type OpfsMutationEvent,
} from "../src/index";

describe("OPFS mutation channel", () => {
  it("delivers put and delete events to subscribed listeners and unsubscribes cleanly", () => {
    const received: OpfsMutationEvent[] = [];
    const unsubscribe = onOpfsMutation((event) => {
      received.push(event);
    });

    const putEvent: OpfsMutationEvent = {
      type: "put",
      vaultId: "vault-1",
      filePath: "characters/hero.md",
    };
    const deleteEvent: OpfsMutationEvent = {
      type: "delete",
      vaultId: "vault-1",
      filePath: "characters/villain.md",
    };

    emitOpfsMutation(putEvent);
    unsubscribe();
    emitOpfsMutation(deleteEvent);

    expect(received).toEqual([putEvent]);
  });

  it("isolates listener errors so other listeners and callers never fail", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const afterThrow = vi.fn();

    const unsubBad = onOpfsMutation(() => {
      throw new Error("listener exploded");
    });
    const unsubGood = onOpfsMutation(afterThrow);

    try {
      const event: OpfsMutationEvent = {
        type: "put",
        vaultId: "vault-2",
        filePath: "notes/session.md",
      };

      expect(() => emitOpfsMutation(event)).not.toThrow();
      expect(afterThrow).toHaveBeenCalledWith(event);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      unsubBad();
      unsubGood();
      warnSpy.mockRestore();
    }
  });
});
