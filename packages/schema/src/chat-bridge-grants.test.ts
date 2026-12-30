import { describe, expect, it } from "vitest";
import {
  MAX_VAULT_GRANTS,
  parseGrantRegistryState,
  parseRelayGrantSummary,
  parseRelayGrantSyncPayload,
  type GrantRegistryState,
  type RelayGrantSyncPayload,
} from "./chat-bridge-grants";

function makeValidState(): GrantRegistryState {
  return {
    schemaVersion: 1,
    migratedFromLegacy: true,
    syncVersion: 1,
    connections: {
      "conn-1": {
        connectionId: "conn-1",
        sessionKey: "conn-1." + "a".repeat(64),
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        createdAt: 1_000,
        expiresAt: 10_000,
        version: 1,
      },
    },
    grants: {
      "grant-1": {
        grantId: "grant-1",
        connectionId: "conn-1",
        vaultId: "vault-a",
        scope: "read",
        createdAt: 1_000,
        updatedAt: 1_000,
        expiresAt: 10_000,
        consentVersion: 1,
        imagesConsented: true,
        version: 1,
      },
    },
  };
}

describe("chat-bridge-grants schema", () => {
  it("parses valid GrantRegistryState and RelayGrantSyncPayload", () => {
    const state = makeValidState();
    expect(parseGrantRegistryState(state)).toEqual(state);

    const payload: RelayGrantSyncPayload = {
      version: 2,
      grants: [
        {
          grantId: "grant-1",
          vaultId: "vault-a",
          scope: "read_write",
          expiresAt: 10_000,
        },
      ],
    };
    expect(parseRelayGrantSyncPayload(payload)).toEqual(payload);
  });

  it("rejects unknown keys on registry, connection, grant, and relay payloads", () => {
    const withUnknownRoot = { ...makeValidState(), extra: true };
    expect(parseGrantRegistryState(withUnknownRoot)).toBeNull();

    const withUnknownConn = makeValidState();
    (withUnknownConn.connections["conn-1"] as Record<string, unknown>).extra =
      1;
    expect(parseGrantRegistryState(withUnknownConn)).toBeNull();

    const withUnknownGrant = makeValidState();
    (withUnknownGrant.grants["grant-1"] as Record<string, unknown>).vaultName =
      "Secret";
    expect(parseGrantRegistryState(withUnknownGrant)).toBeNull();

    expect(
      parseRelayGrantSyncPayload({
        version: 1,
        grants: [
          {
            grantId: "grant-1",
            vaultId: "vault-a",
            scope: "read",
            expiresAt: 10_000,
            vaultName: "Do Not Leak",
          },
        ],
      }),
    ).toBeNull();

    expect(
      parseRelayGrantSummary({
        grantId: "grant-1",
        vaultId: "vault-a",
        scope: "read",
        expiresAt: 10_000,
        lore: "secret",
      }),
    ).toBeNull();
  });

  it("rejects empty IDs, control characters, and oversized vaultId", () => {
    const badIds = ["", "   ", "vault\nid", "vault\u0000id", "v".repeat(129)];
    for (const vaultId of badIds) {
      const state = makeValidState();
      state.grants["grant-1"] = { ...state.grants["grant-1"], vaultId };
      expect(parseGrantRegistryState(state)).toBeNull();

      expect(
        parseRelayGrantSyncPayload({
          version: 1,
          grants: [
            { grantId: "grant-1", vaultId, scope: "read", expiresAt: 10_000 },
          ],
        }),
      ).toBeNull();
    }
  });

  it("rejects non-finite timestamps and invalid version / syncVersion", () => {
    for (const badTs of [NaN, Infinity, -1, "1000"]) {
      const state = makeValidState();
      state.grants["grant-1"] = {
        ...state.grants["grant-1"],
        expiresAt: badTs as number,
      };
      expect(parseGrantRegistryState(state)).toBeNull();

      expect(
        parseRelayGrantSyncPayload({
          version: 1,
          grants: [
            {
              grantId: "grant-1",
              vaultId: "vault-a",
              scope: "read",
              expiresAt: badTs as number,
            },
          ],
        }),
      ).toBeNull();
    }

    for (const badVersion of [0, -1, 1.5, NaN, Infinity, "1"]) {
      expect(
        parseRelayGrantSyncPayload({
          version: badVersion as number,
          grants: [],
        }),
      ).toBeNull();
    }

    const badSync = makeValidState();
    badSync.syncVersion = -1;
    expect(parseGrantRegistryState(badSync)).toBeNull();
  });

  it("rejects duplicate active vaultId within the same connection and in relay payloads", () => {
    const state = makeValidState();
    state.grants["grant-2"] = {
      ...state.grants["grant-1"],
      grantId: "grant-2",
    };
    expect(parseGrantRegistryState(state)).toBeNull();

    // Revoked sibling for the same vaultId is allowed.
    state.grants["grant-2"] = {
      ...state.grants["grant-2"],
      revokedAt: 2_000,
      revokedReason: "user_revoked",
    };
    expect(parseGrantRegistryState(state)).not.toBeNull();

    expect(
      parseRelayGrantSyncPayload({
        version: 1,
        grants: [
          { grantId: "g1", vaultId: "vault-a", scope: "read", expiresAt: 5000 },
          {
            grantId: "g2",
            vaultId: "vault-a",
            scope: "read_write",
            expiresAt: 5000,
          },
        ],
      }),
    ).toBeNull();
  });

  it("rejects oversized grant lists (> 64)", () => {
    const tooManyRelay = Array.from(
      { length: MAX_VAULT_GRANTS + 1 },
      (_, i) => ({
        grantId: `g-${i}`,
        vaultId: `vault-${i}`,
        scope: "read" as const,
        expiresAt: 10_000,
      }),
    );
    expect(
      parseRelayGrantSyncPayload({ version: 1, grants: tooManyRelay }),
    ).toBeNull();

    const state = makeValidState();
    for (let i = 2; i <= MAX_VAULT_GRANTS + 1; i++) {
      state.grants[`grant-${i}`] = {
        ...state.grants["grant-1"],
        grantId: `grant-${i}`,
        vaultId: `vault-${i}`,
      };
    }
    expect(parseGrantRegistryState(state)).toBeNull();
  });

  it("rejects grant expiresAt exceeding connection expiresAt or missing connection", () => {
    const state = makeValidState();
    state.grants["grant-1"].expiresAt = 20_000;
    expect(parseGrantRegistryState(state)).toBeNull();

    const orphan = makeValidState();
    orphan.grants["grant-1"] = {
      ...orphan.grants["grant-1"],
      connectionId: "missing-conn",
    };
    expect(parseGrantRegistryState(orphan)).toBeNull();
  });
});
