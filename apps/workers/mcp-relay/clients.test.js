import { describe, expect, it } from "vitest";
import { clientFor, isClientOrigin } from "./clients.js";

const env = {
  CALLBACK: "https://chatgpt.com/connector_platform_oauth_redirect",
  ALLOW_CLAUDE: "true",
};

describe("Claude Code's callback (#6649)", () => {
  it.each([
    "http://localhost:3118/callback",
    "http://127.0.0.1:65535/callback",
    "http://localhost/callback",
  ])("accepts %s", (callback) => {
    expect(clientFor(env, callback)).toMatchObject({
      name: "Claude Code",
      isLocal: true,
    });
    // Off in production, together with Claude itself.
    expect(clientFor({ ...env, ALLOW_CLAUDE: undefined }, callback)).toBeNull();
  });

  it.each([
    "https://localhost:3118/callback",
    "http://localhost.evil.example/callback",
    "http://localhost:3118@evil.example/callback",
    "http://evil.example/callback",
    "http://evil.example/#http://localhost:3118/callback",
    "http://user@localhost:3118/callback",
    "http://localhost:3118/callback/x",
    "http://localhost:3118/callback?next=x",
    "http://localhost:3118/callback#x",
    "http://localhost:3118/callback\n",
    "http://localhost:3118/",
    "http://localhost:/callback",
    "http://0.0.0.0:3118/callback",
    "http://192.168.0.2:3118/callback",
    "http://[::1]:3118/callback",
    undefined,
    ["http://localhost:3118/callback"],
  ])("refuses %s", (callback) => {
    expect(clientFor(env, callback)).toBeNull();
  });

  it("opens /mcp to no web page on this computer", () => {
    expect(isClientOrigin(env, "https://claude.ai")).toBe(true);
    expect(isClientOrigin(env, "http://localhost:3118")).toBe(false);
  });
});
