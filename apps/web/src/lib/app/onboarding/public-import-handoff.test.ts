import { describe, expect, it } from "vitest";
import { handoffAfterPublicImport } from "./public-import-handoff.js";

describe("public import onboarding handoff", () => {
  it("keeps the blocker active while a failed or deferred vault-picker import remains pending", () => {
    expect(
      handoffAfterPublicImport({
        status: "failed",
        message: "temporary error",
      }),
    ).toBe("pending");
    expect(
      handoffAfterPublicImport({
        status: "needs_vault_selection",
        vaults: [{ id: "v1", name: "Vault 1" }],
        draftSummary: { count: 1, rootTitle: "Npc" },
      }),
    ).toBe("pending");
    expect(
      handoffAfterPublicImport({
        status: "needs_adventure_confirmation",
        envelope: {
          kind: "codex-pending-adventure",
          version: 1,
          packageId: "pkg-1",
          sourceGeneratorType: "one-shot-adventure-generator",
          adventureKind: "one-shot",
          data: { title: "The Millrace Ultimatum" },
        },
        vaults: [{ id: "v1", name: "Vault 1" }],
        activeVaultId: "v1",
        activeVaultName: "Vault 1",
        fingerprint: "fp-1",
      }),
    ).toBe("pending");
    expect(handoffAfterPublicImport({ status: "claimed" })).toBeNull();
  });

  it("tracks the imported root and clears the blocker when no draft remains", () => {
    expect(
      handoffAfterPublicImport({
        status: "imported",
        rootId: "root-1",
        count: 1,
        vaultName: "Test Vault",
        rootTitle: "The Millrace Ultimatum",
      }),
    ).toEqual({ rootId: "root-1" });
    expect(handoffAfterPublicImport({ status: "invalid" })).toBeNull();
  });
});
