import { describe, expect, it } from "vitest";
import {
  completionEventId,
  fnv1a32,
} from "../src/adventure-completion-identity";

describe("completion event identity", () => {
  it("preserves seeded FNV-1a hashes, including UTF-16 input and unsigned seeds", () => {
    expect(fnv1a32("hello", 0x811c9dc5)).toBe("4f9f2cab");
    expect(fnv1a32("", 0)).toBe("00000000");
    expect(fnv1a32("", -1)).toBe("ffffffff");
    expect(fnv1a32("🌊王位", 0x811c9dc5)).toBe("f377712f");
  });

  it("keeps readable IDs through the 160-character boundary", () => {
    expect(
      completionEventId("emergent", "thread-1", { sourceTurnId: "turn-1" }),
    ).toBe("emergent:thread-1:turn-1");
    const target = "x".repeat(144);
    expect(
      completionEventId("emergent", target, { sourceTurnId: "turn-1" }),
    ).toBe(`emergent:${target}:turn-1`);
  });

  it("bounds long IDs without losing differences beyond the visible prefix", () => {
    const target = "sc-" + "x".repeat(152);
    const first = completionEventId("scenario", target, {
      sourceTurnId: "turn-a",
    });
    expect(first).toBe(`scenario:0374ab4322c4582f:sc-${"x".repeat(117)}`);
    expect(first.length).toBeLessThanOrEqual(160);
    expect(
      new Set([
        first,
        completionEventId("scenario", target, { sourceTurnId: "turn-b" }),
        completionEventId("scenario", `${target}y`, { sourceTurnId: "turn-a" }),
        completionEventId("emergent", target, { sourceTurnId: "turn-a" }),
      ]).size,
    ).toBe(4);
  });
});
