import { describe, expect, it } from "vitest";
import {
  addVaultGrant,
  buildRelayGrantSyncPayload,
  createLegacyMigratedRegistry,
  effectiveGrantScope,
  GrantRegistryError,
  isGrantActive,
  registerConnectionWithGrant,
  revokeAllGrants,
  revokeConnection,
  revokeVaultAcrossConnections,
  revokeVaultGrant,
  updateVaultGrantScope,
  validateRelayGrantSummary,
} from "../src/grants";

const NOW = 10_000;
const EXPIRY = 100_000;
const SESSION_KEY = "11111111-1111-1111-1111-111111111111." + "a".repeat(64);
const CONN_ID = "11111111-1111-1111-1111-111111111111";

describe("grant registry state machine", () => {
  it("migrates legacy share losslessly, defaults missing canWrite to read, and never adds other vaults", () => {
    const empty = createLegacyMigratedRegistry({ legacyShare: null, now: NOW });
    expect(empty).toEqual({
      schemaVersion: 1,
      migratedFromLegacy: true,
      connections: {},
      grants: {},
      syncVersion: 0,
    });

    const missingWrite = createLegacyMigratedRegistry({
      legacyShare: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt: EXPIRY },
      },
      acceptedKeys: [],
      now: NOW,
      createGrantId: () => "g-legacy-ro",
    });
    expect(Object.keys(missingWrite.connections)).toEqual([CONN_ID]);
    expect(Object.keys(missingWrite.grants)).toEqual(["g-legacy-ro"]);
    expect(missingWrite.grants["g-legacy-ro"]).toMatchObject({
      vaultId: "vault-a",
      scope: "read",
      expiresAt: EXPIRY,
      imagesConsented: false,
    });
    expect(missingWrite.connections[CONN_ID].oauthScopeCeiling).toBe("read");

    const writable = createLegacyMigratedRegistry({
      legacyShare: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt: EXPIRY },
        canWrite: true,
        clientName: "ChatGPT",
      },
      acceptedKeys: [SESSION_KEY],
      now: NOW,
      createGrantId: () => "g-legacy-rw",
    });
    expect(writable.grants["g-legacy-rw"]).toMatchObject({
      vaultId: "vault-a",
      scope: "read_write",
      expiresAt: EXPIRY,
      imagesConsented: true,
    });
  });

  it("adds, updates, and revokes vault grants independently without disconnecting siblings", () => {
    let state = createLegacyMigratedRegistry({
      legacyShare: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt: EXPIRY },
        canWrite: true,
      },
      acceptedKeys: [SESSION_KEY],
      now: NOW,
      createGrantId: () => "grant-a",
    });

    state = addVaultGrant(
      state,
      {
        connectionId: CONN_ID,
        vaultId: "vault-b",
        scope: "read",
        consentVersion: 1,
        imagesConsented: true,
        grantId: "grant-b",
      },
      NOW + 100,
    );

    expect(Object.keys(state.grants)).toEqual(["grant-a", "grant-b"]);
    expect(state.syncVersion).toBe(1);

    // Update vault-b scope without affecting vault-a.
    state = updateVaultGrantScope(
      state,
      { grantId: "grant-b", scope: "read_write" },
      NOW + 200,
    );
    expect(state.grants["grant-b"].scope).toBe("read_write");
    expect(state.grants["grant-a"].scope).toBe("read_write");

    // Revoke vault-b; vault-a and connection stay active.
    state = revokeVaultGrant(state, { grantId: "grant-b" }, NOW + 300);
    const conn = state.connections[CONN_ID];
    expect(isGrantActive(state.grants["grant-b"], conn, NOW + 300)).toBe(false);
    expect(isGrantActive(state.grants["grant-a"], conn, NOW + 300)).toBe(true);
    expect(conn.revokedAt).toBeUndefined();

    const relayPayload = buildRelayGrantSyncPayload(state, CONN_ID, NOW + 300);
    expect(relayPayload.grants).toEqual([
      {
        grantId: "grant-a",
        vaultId: "vault-a",
        scope: "read_write",
        expiresAt: EXPIRY,
      },
    ]);
  });

  it("enforces effectiveGrantScope intersection and blocks privilege escalation", () => {
    let state = createLegacyMigratedRegistry({
      legacyShare: null,
      now: NOW,
    });
    state = registerConnectionWithGrant(
      state,
      {
        connectionId: CONN_ID,
        sessionKey: SESSION_KEY,
        clientId: "c1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read",
        expiresAt: EXPIRY,
        vaultId: "vault-a",
        scope: "read",
        consentVersion: 1,
        imagesConsented: true,
        grantId: "grant-a",
      },
      NOW,
    );

    expect(
      effectiveGrantScope(
        state.grants["grant-a"],
        state.connections[CONN_ID],
        NOW,
      ),
    ).toBe("read");

    // Even if a stored grant record somehow had read_write, ceiling caps it at read.
    const tamperedGrant = {
      ...state.grants["grant-a"],
      scope: "read_write" as const,
    };
    expect(
      effectiveGrantScope(tamperedGrant, state.connections[CONN_ID], NOW),
    ).toBe("read");

    expect(() =>
      addVaultGrant(
        state,
        {
          connectionId: CONN_ID,
          vaultId: "vault-b",
          scope: "read_write",
          consentVersion: 1,
          imagesConsented: true,
        },
        NOW + 10,
      ),
    ).toThrow(GrantRegistryError);

    expect(() =>
      updateVaultGrantScope(
        state,
        { grantId: "grant-a", scope: "read_write" },
        NOW + 10,
      ),
    ).toThrow(GrantRegistryError);
  });

  it("disconnects connection and revokes all child grants atomically", () => {
    let state = createLegacyMigratedRegistry({
      legacyShare: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt: EXPIRY },
        canWrite: true,
      },
      now: NOW,
      createGrantId: () => "grant-a",
    });
    state = addVaultGrant(
      state,
      {
        connectionId: CONN_ID,
        vaultId: "vault-b",
        scope: "read",
        consentVersion: 1,
        imagesConsented: true,
        grantId: "grant-b",
      },
      NOW + 10,
    );

    state = revokeConnection(state, { connectionId: CONN_ID }, NOW + 20);
    const conn = state.connections[CONN_ID];
    expect(conn.revokedReason).toBe("connection_disconnected");
    expect(isGrantActive(state.grants["grant-a"], conn, NOW + 20)).toBe(false);
    expect(isGrantActive(state.grants["grant-b"], conn, NOW + 20)).toBe(false);
    expect(state.grants["grant-a"].revokedReason).toBe(
      "connection_disconnected",
    );
    expect(state.grants["grant-b"].revokedReason).toBe(
      "connection_disconnected",
    );
  });

  it("invalidates grants on expiry, vault deletion, AI disabled, and detects concurrent version conflicts", () => {
    let state = createLegacyMigratedRegistry({
      legacyShare: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt: EXPIRY },
        canWrite: true,
      },
      now: NOW,
      createGrantId: () => "grant-a",
    });
    state = addVaultGrant(
      state,
      {
        connectionId: CONN_ID,
        vaultId: "vault-b",
        scope: "read",
        expiresAt: NOW + 5_000,
        consentVersion: 1,
        imagesConsented: true,
        grantId: "grant-b",
      },
      NOW,
    );

    // Expiry
    expect(
      effectiveGrantScope(
        state.grants["grant-b"],
        state.connections[CONN_ID],
        NOW + 5_000,
      ),
    ).toBeNull();
    expect(
      effectiveGrantScope(
        state.grants["grant-a"],
        state.connections[CONN_ID],
        NOW + 5_000,
      ),
    ).toBe("read_write");

    // Concurrent CAS version conflict
    expect(() =>
      revokeVaultGrant(
        state,
        { grantId: "grant-a", expectedGrantVersion: 99 },
        NOW + 100,
      ),
    ).toThrow(GrantRegistryError);

    // Vault deletion revokes only matching vault
    const afterDelete = revokeVaultAcrossConnections(
      state,
      "vault-a",
      "vault_deleted",
      NOW + 200,
    );
    expect(afterDelete.affectedConnectionIds).toEqual([CONN_ID]);
    expect(afterDelete.state.grants["grant-a"].revokedReason).toBe(
      "vault_deleted",
    );
    expect(afterDelete.state.grants["grant-b"].revokedAt).toBeUndefined();

    // AI disabled revokes everything
    const afterAiOff = revokeAllGrants(state, "ai_disabled", NOW + 300);
    expect(afterAiOff.connections[CONN_ID].revokedReason).toBe("ai_disabled");
    expect(afterAiOff.grants["grant-a"].revokedReason).toBe("ai_disabled");
    expect(afterAiOff.grants["grant-b"].revokedReason).toBe("ai_disabled");
  });

  it("validates RelayGrantSummary strictly", () => {
    expect(
      validateRelayGrantSummary({
        grantId: "g1",
        vaultId: "v1",
        scope: "read",
        expiresAt: 1000,
      }),
    ).toEqual({
      grantId: "g1",
      vaultId: "v1",
      scope: "read",
      expiresAt: 1000,
    });
    expect(
      validateRelayGrantSummary({
        grantId: "g1",
        vaultId: "v1",
        scope: "read",
        expiresAt: 1000,
        vaultName: "Secret Vault",
      }),
    ).toBeNull();
  });
});
