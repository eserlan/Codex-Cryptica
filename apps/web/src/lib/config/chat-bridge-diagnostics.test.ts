import { describe, expect, it } from "vitest";
import { buildChatBridgeDiagnostics } from "./chat-bridge-diagnostics";

describe("buildChatBridgeDiagnostics", () => {
  it("reports production environment and production relay origin with no mismatch", () => {
    const diag = buildChatBridgeDiagnostics({
      activeVaultId: "vault-1",
      activeVaultName: "Dalespire",
      sessionStatus: "paired",
      isDev: false,
      isStagingEnv: false,
      relayOverrideUrl: null,
      location: { hostname: "codexcryptica.com", pathname: "/app" },
    });

    expect(diag).toEqual({
      activeVaultId: "vault-1",
      activeVaultName: "Dalespire",
      environment: "production",
      expectedRelayOrigin: "https://mcp.codexcryptica.com",
      relayOrigin: "https://mcp.codexcryptica.com",
      sessionStatus: "paired",
      mismatchWarning: null,
    });
  });

  it("does not misclassify a production path containing a /staging substring as staging", () => {
    const diag = buildChatBridgeDiagnostics({
      activeVaultId: "vault-1",
      activeVaultName: "Dalespire",
      sessionStatus: "off",
      isDev: false,
      relayOverrideUrl: null,
      location: {
        hostname: "codexcryptica.com",
        pathname: "/vault/staging/notes",
      },
    });

    expect(diag.environment).toBe("production");
    expect(diag.relayOrigin).toBe("https://mcp.codexcryptica.com");
    expect(diag.mismatchWarning).toBeNull();
  });

  it("reports staging environment for staging hostname or leading /staging path", () => {
    const byHost = buildChatBridgeDiagnostics({
      isDev: false,
      relayOverrideUrl: null,
      location: { hostname: "staging.codexcryptica.com", pathname: "/" },
    });
    expect(byHost.environment).toBe("staging");
    expect(byHost.relayOrigin).toBe(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(byHost.mismatchWarning).toBeNull();

    const byPath = buildChatBridgeDiagnostics({
      isDev: false,
      relayOverrideUrl: null,
      location: { hostname: "codexcryptica.com", pathname: "/staging/app" },
    });
    expect(byPath.environment).toBe("staging");
    expect(byPath.mismatchWarning).toBeNull();
  });

  it("reports development environment when isDev is true", () => {
    const diag = buildChatBridgeDiagnostics({
      isDev: true,
      isStagingEnv: false,
      relayOverrideUrl: null,
      sessionStatus: "waiting-for-client",
    });

    expect(diag.environment).toBe("development");
    expect(diag.relayOrigin).toBe(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(diag.mismatchWarning).toBeNull();
  });

  it("flags paused paired sessions clearly", () => {
    const diag = buildChatBridgeDiagnostics({
      activeVaultId: "vault-2",
      activeVaultName: "Irondeep",
      sessionStatus: "paired",
      paused: true,
      isDev: false,
      relayOverrideUrl: null,
      location: { hostname: "codexcryptica.com", pathname: "/" },
    });

    expect(diag.sessionStatus).toBe("paired (paused)");
  });

  it("surfaces a mismatch warning when VITE_CHAT_BRIDGE_URL overrides the expected environment relay", () => {
    const diag = buildChatBridgeDiagnostics({
      activeVaultId: "vault-1",
      activeVaultName: "Dalespire",
      sessionStatus: "paired",
      isDev: false,
      isStagingEnv: false,
      relayOverrideUrl: "https://cc-mcp-staging.espen-erlandsen.workers.dev",
      location: { hostname: "codexcryptica.com", pathname: "/" },
    });

    expect(diag.environment).toBe("production");
    expect(diag.expectedRelayOrigin).toBe("https://mcp.codexcryptica.com");
    expect(diag.relayOrigin).toBe(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(diag.mismatchWarning).toContain("production");
    expect(diag.mismatchWarning).toContain(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(diag.mismatchWarning).toContain("https://mcp.codexcryptica.com");
  });

  it("strips credentials, paths, queries, and rejects leaking secrets in diagnostics output", () => {
    const diag = buildChatBridgeDiagnostics({
      activeVaultId: "vault-1",
      activeVaultName: "Dalespire",
      sessionStatus: "paired",
      isDev: false,
      isStagingEnv: false,
      relayOverrideUrl:
        "https://user:secret-password@cc-mcp-staging.espen-erlandsen.workers.dev/mcp?token=relay-secret-tok&pair=pair-secret#frag",
      location: { hostname: "codexcryptica.com", pathname: "/" },
    });

    const serialized = JSON.stringify(diag);
    expect(diag.relayOrigin).toBe(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(serialized).not.toMatch(
      /secret-password|relay-secret-tok|pair-secret|frag|sessionKey|pairingCode/i,
    );

    const malformed = buildChatBridgeDiagnostics({
      isDev: false,
      isStagingEnv: false,
      relayOverrideUrl: "not-a-valid-url?secret=super-secret",
      location: { hostname: "codexcryptica.com", pathname: "/" },
    });
    expect(malformed.relayOrigin).toBe("(invalid URL)");
    expect(malformed.mismatchWarning).toBeTruthy();
    expect(JSON.stringify(malformed)).not.toContain("super-secret");
  });
});
