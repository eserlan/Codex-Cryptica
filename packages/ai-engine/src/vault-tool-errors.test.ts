import { describe, expect, it } from "vitest";
import { assertNotAborted } from "./vault-tool-errors";

describe("vault tool cancellation", () => {
  it("allows work without an aborted signal", () => {
    expect(() => assertNotAborted()).not.toThrow();
    expect(() => assertNotAborted(new AbortController().signal)).not.toThrow();
  });

  it("uses the same AbortError contract even if the signal has a custom reason", () => {
    const controller = new AbortController();
    controller.abort("custom reason");
    expect(() => assertNotAborted(controller.signal)).toThrowError(
      expect.objectContaining({
        name: "AbortError",
        message: "Vault tool execution aborted",
      }),
    );
  });
});
