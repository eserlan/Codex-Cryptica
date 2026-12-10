import { describe, expect, it } from "vitest";
import { assertNotAborted, createToolError } from "./vault-tool-errors";

describe("vault tool errors", () => {
  it("returns structured failures without entity provenance", () => {
    expect(createToolError("get_entity", "Not found")).toEqual({
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    });
    expect(
      createToolError("unknown", "Unknown tool: unknown").response,
    ).toEqual({ error: "Unknown tool: unknown" });
  });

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
