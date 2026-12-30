import { describe, expect, it } from "bun:test";
import {
  answerVaultAvailabilityProbe,
  createActiveOnlyVaultAccessProvider,
  handleGetActiveVault,
  handleListVaults,
  SessionVaultContextManager,
  type AuthorisedVaultGrant,
  type VaultAccessProvider,
} from "../src";

const NOW = 10_000;

function makeGrants(): AuthorisedVaultGrant[] {
  return [
    {
      grantId: "g-demo",
      vaultId: "vault-demo",
      scope: "read",
      expiresAt: NOW + 60_000,
    },
    {
      grantId: "g-pub",
      vaultId: "vault-publishing",
      scope: "read_write",
      expiresAt: NOW + 60_000,
    },
    {
      grantId: "g-revoked",
      vaultId: "vault-revoked",
      scope: "read_write",
      expiresAt: NOW + 60_000,
      revokedAt: NOW - 100,
    },
    {
      grantId: "g-expired",
      vaultId: "vault-expired",
      scope: "read",
      expiresAt: NOW - 1,
    },
  ];
}

function makeProvider(
  entries: Record<
    string,
    {
      displayName: string | null;
      availability:
        | "ready"
        | "paused"
        | "unavailable"
        | "permission_required"
        | "deleted";
      reason?: string;
    }
  >,
): VaultAccessProvider {
  return {
    async getAvailability(vaultId) {
      const hit = entries[vaultId];
      if (!hit) {
        return {
          vaultId,
          displayName: null,
          availability: "unavailable",
          reason: "inactive_vault_access_disabled",
        };
      }
      return { vaultId, ...hit };
    },
    async openScopedSource() {
      return null;
    },
  };
}

describe("vault-context engine (#6702)", () => {
  it("lists only active, non-revoked, non-expired grants and falls back displayName to vaultId", async () => {
    const grants = makeGrants();
    const provider = makeProvider({
      "vault-demo": { displayName: "Demo World", availability: "ready" },
      "vault-publishing": {
        displayName: null,
        availability: "unavailable",
        reason: "folder_permission_needed",
      },
      "vault-ungranted": {
        displayName: "Top Secret",
        availability: "ready",
      },
    });

    const listed = await handleListVaults({
      grants,
      selection: { selectedVaultId: null, selectionVersion: 0 },
      availability: provider,
      now: NOW,
    });

    expect(listed).toEqual({
      vaults: [
        {
          vaultId: "vault-demo",
          displayName: "Demo World",
          scope: "read",
          availability: "ready",
          active: false,
          expiresAt: NOW + 60_000,
        },
        {
          vaultId: "vault-publishing",
          displayName: "vault-publishing",
          scope: "read_write",
          availability: "unavailable",
          reason: "folder_permission_needed",
          active: false,
          expiresAt: NOW + 60_000,
        },
      ],
      activeVaultId: null,
      selectionState: "no_selection",
    });
  });

  it("stays at no_selection in multi-vault mode without silent fallback, while supporting legacy single-vault compatibility", async () => {
    const grants = makeGrants();
    const provider = makeProvider({
      "vault-demo": { displayName: "Demo World", availability: "ready" },
      "vault-publishing": { displayName: "Publishing", availability: "ready" },
    });

    const multiNoSel = await handleGetActiveVault({
      grants,
      selection: { selectedVaultId: null, selectionVersion: 0 },
      availability: provider,
      now: NOW,
    });
    expect(multiNoSel).toEqual({
      selected: false,
      vaultId: null,
      displayName: null,
      scope: null,
      state: "no_selection",
      reason: "No vault selected; call list_vaults then switch_vault.",
    });

    // Legacy single-vault session (1 active grant, selectionVersion 0) keeps implicit active vault
    const singleGrant = [grants[0]];
    const legacyActive = await handleGetActiveVault({
      grants: singleGrant,
      selection: { selectedVaultId: null, selectionVersion: 0 },
      availability: provider,
      now: NOW,
    });
    expect(legacyActive).toEqual({
      selected: true,
      vaultId: "vault-demo",
      displayName: "Demo World",
      scope: "read",
      state: "ready",
    });
  });

  it("switches demo -> publishing -> demo, persists across reconnect serialization, and keeps sessions isolated", async () => {
    const grants = makeGrants();
    const provider = makeProvider({
      "vault-demo": { displayName: "Demo World", availability: "ready" },
      "vault-publishing": { displayName: "Publishing", availability: "ready" },
    });

    const sessionA = new SessionVaultContextManager();
    const sessionB = new SessionVaultContextManager();

    const s1 = await sessionA.switchVault({
      vaultId: "vault-demo",
      grants,
      availability: provider,
      now: NOW,
    });
    expect(s1).toEqual({
      ok: true,
      selection: { selectedVaultId: "vault-demo", selectionVersion: 1 },
      response: {
        switched: true,
        vaultId: "vault-demo",
        displayName: "Demo World",
        scope: "read",
        availability: "ready",
        selectionVersion: 1,
      },
    });

    const s2 = await sessionA.switchVault({
      vaultId: "vault-publishing",
      grants,
      availability: provider,
      now: NOW,
    });
    expect(s2).toEqual({
      ok: true,
      selection: { selectedVaultId: "vault-publishing", selectionVersion: 2 },
      response: {
        switched: true,
        vaultId: "vault-publishing",
        displayName: "Publishing",
        scope: "read_write",
        availability: "ready",
        selectionVersion: 2,
      },
    });

    // Session B remains unaffected
    expect(
      await sessionB.getActiveVault({
        grants,
        availability: provider,
        now: NOW,
      }),
    ).toMatchObject({ selected: false, state: "no_selection" });

    // Reconnect persistence round-trip
    const saved = sessionA.serialize();
    const restoredA = new SessionVaultContextManager();
    restoredA.restore(saved);
    expect(
      await restoredA.getActiveVault({
        grants,
        availability: provider,
        now: NOW,
      }),
    ).toEqual({
      selected: true,
      vaultId: "vault-publishing",
      displayName: "Publishing",
      scope: "read_write",
      state: "ready",
    });

    const s3 = await restoredA.switchVault({
      vaultId: "vault-demo",
      grants,
      availability: provider,
      now: NOW,
    });
    expect(s3).toMatchObject({
      ok: true,
      selection: { selectedVaultId: "vault-demo", selectionVersion: 3 },
    });
  });

  it("serializes concurrent switchVault calls deterministically", async () => {
    const grants = makeGrants();
    const manager = new SessionVaultContextManager();
    let releaseFirst = () => {};
    const slowProvider: VaultAccessProvider = {
      async getAvailability(vaultId) {
        if (vaultId === "vault-demo") {
          await new Promise<void>((r) => {
            releaseFirst = r;
          });
        }
        return { vaultId, displayName: vaultId, availability: "ready" };
      },
      async openScopedSource() {
        return null;
      },
    };

    const p1 = manager.switchVault({
      vaultId: "vault-demo",
      grants,
      availability: slowProvider,
      now: NOW,
    });
    const p2 = manager.switchVault({
      vaultId: "vault-publishing",
      grants,
      availability: slowProvider,
      now: NOW,
    });
    await new Promise((r) => setTimeout(r, 5));
    releaseFirst();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toMatchObject({ ok: true, response: { selectionVersion: 1 } });
    expect(r2).toMatchObject({ ok: true, response: { selectionVersion: 2 } });
    expect(manager.currentSelection).toEqual({
      selectedVaultId: "vault-publishing",
      selectionVersion: 2,
    });
  });

  it("returns identical vault_not_authorised errors for unknown, ungranted, revoked, expired, and deleted vaults", async () => {
    const grants = makeGrants();
    const manager = new SessionVaultContextManager();

    const cases = [
      "unknown-vault",
      "vault-ungranted",
      "vault-revoked",
      "vault-expired",
      "vault-deleted",
    ];
    const errors = await Promise.all(
      cases.map((vaultId) =>
        manager.switchVault({ vaultId, grants, now: NOW }),
      ),
    );
    for (const outcome of errors) {
      expect(outcome).toEqual({
        ok: false,
        error: {
          isError: true,
          status: "unavailable",
          errorCode: "vault_not_authorised",
          message:
            "That vault is not available on this connection. Call list_vaults to see authorised vaults.",
        },
      });
    }
  });

  it("clears selection to null / no_selection when the selected vault is revoked or expires without falling back", async () => {
    const grants = makeGrants();
    const provider = makeProvider({
      "vault-demo": { displayName: "Demo World", availability: "ready" },
      "vault-publishing": { displayName: "Publishing", availability: "ready" },
    });
    const manager = new SessionVaultContextManager();

    await manager.switchVault({
      vaultId: "vault-publishing",
      grants,
      availability: provider,
      now: NOW,
    });

    // Revoke vault-publishing while vault-demo remains active
    const afterRevoke = grants.map((g) =>
      g.vaultId === "vault-publishing" ? { ...g, revokedAt: NOW + 1 } : g,
    );
    const activeAfterRevoke = await manager.getActiveVault({
      grants: afterRevoke,
      availability: provider,
      now: NOW + 10,
    });
    expect(activeAfterRevoke).toEqual({
      selected: false,
      vaultId: null,
      displayName: null,
      scope: null,
      state: "no_selection",
      reason: "No vault selected; call list_vaults then switch_vault.",
    });
    expect(manager.currentSelection).toEqual({
      selectedVaultId: null,
      selectionVersion: 2,
    });

    // Even when only vault-demo remains, it must NOT fall back silently
    const listAfterRevoke = await manager.listVaults({
      grants: afterRevoke,
      availability: provider,
      now: NOW + 10,
    });
    expect(listAfterRevoke.activeVaultId).toBeNull();
    expect(listAfterRevoke.selectionState).toBe("no_selection");
    expect(listAfterRevoke.vaults).toHaveLength(1);
    expect(listAfterRevoke.vaults[0].active).toBe(false);
  });

  it("reports safe pre-#6703 unavailable status via active-only stub and filters probe replies to authorised vaults", async () => {
    const grants = makeGrants();
    const stub = createActiveOnlyVaultAccessProvider(
      { activeVaultId: () => "vault-demo" },
      (id) => (id === "vault-demo" ? "Demo World" : null),
    );
    const manager = new SessionVaultContextManager();

    const switched = await manager.switchVault({
      vaultId: "vault-publishing",
      grants,
      availability: stub,
      now: NOW,
    });
    expect(switched).toEqual({
      ok: true,
      selection: { selectedVaultId: "vault-publishing", selectionVersion: 1 },
      response: {
        switched: true,
        vaultId: "vault-publishing",
        displayName: null,
        scope: "read_write",
        availability: "unavailable",
        selectionVersion: 1,
        reason: "inactive_vault_access_disabled",
      },
    });

    const probeReply = await answerVaultAvailabilityProbe(
      JSON.stringify({
        vaultIds: ["vault-demo", "vault-publishing", "vault-secret-ungranted"],
      }),
      new Set(["vault-demo", "vault-publishing"]),
      stub,
    );
    expect(JSON.parse(probeReply!)).toEqual({
      statuses: [
        {
          vaultId: "vault-demo",
          displayName: "Demo World",
          availability: "ready",
        },
        {
          vaultId: "vault-publishing",
          displayName: null,
          availability: "unavailable",
          reason: "inactive_vault_access_disabled",
        },
      ],
    });
  });
});
