import { describe, expect, it } from "vitest";
import { relayUrlFor } from "./chat-bridge";

describe("relayUrlFor", () => {
  it("never sends one site to the relay of the other", () => {
    expect(relayUrlFor(false)).toBe("https://mcp.codexcryptica.com");
    expect(relayUrlFor(true)).toContain("cc-mcp-staging");
  });
});
