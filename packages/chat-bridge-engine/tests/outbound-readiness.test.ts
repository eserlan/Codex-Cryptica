import { describe, expect, it } from "vitest";
import type { RequestEnvelope } from "schema";
import {
  buildImageReadinessAck,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  resolveScopedImageProbeReply,
} from "../src/outbound-readiness";

const makeEnvelope = (
  vaultId: string,
  expiresAt = 10_000,
): RequestEnvelope => ({
  contractVersion: 2,
  requestId: "req-1",
  connectionId: "conn-1",
  clientId: "client-1",
  grantId: `grant-${vaultId}`,
  vaultId,
  scope: "read",
  grantVersion: 1,
  admittedAt: 100,
  expiresAt,
});

describe("outbound-readiness", () => {
  it("keeps OUTBOUND_TAB_OFFLINE_MESSAGE aligned with live-tab policy", () => {
    expect(OUTBOUND_TAB_OFFLINE_MESSAGE).toContain(
      "browser tab with the paired vault",
    );
    expect(OUTBOUND_TAB_OFFLINE_MESSAGE).toContain("behind another tab");
    expect(OUTBOUND_TAB_OFFLINE_MESSAGE).not.toMatch(
      /in the foreground|open in front/i,
    );
  });

  it("builds image readiness acks with consent-first ordering and wrong_vault_active signal", () => {
    expect(
      buildImageReadinessAck("outbound_image", {
        tabVisible: false,
        directTransferConsented: false,
        outboundImageConsented: true,
      }),
    ).toEqual({
      visible: true,
      tabLive: true,
      tabVisible: false,
      outboundImageConsented: true,
    });

    // Consent-first: when unconsented on wrong vault, never leaks wrongVaultActive.
    expect(
      buildImageReadinessAck("outbound_image", {
        tabVisible: true,
        directTransferConsented: false,
        outboundImageConsented: false,
        wrongVaultActive: true,
      }),
    ).toEqual({
      visible: false,
      tabLive: false,
      tabVisible: true,
      outboundImageConsented: false,
    });

    expect(
      buildImageReadinessAck("outbound_image", {
        tabVisible: true,
        directTransferConsented: false,
        outboundImageConsented: true,
        wrongVaultActive: true,
      }),
    ).toEqual({
      visible: false,
      tabLive: false,
      tabVisible: true,
      outboundImageConsented: true,
      wrongVaultActive: true,
      reason: "wrong_vault_active",
    });

    expect(
      buildImageReadinessAck("direct_image", {
        tabVisible: false,
        directTransferConsented: true,
        outboundImageConsented: false,
      }),
    ).toEqual({
      visible: true,
      tabLive: true,
      tabVisible: false,
      directTransferConsented: true,
    });

    expect(
      buildImageReadinessAck("", {
        tabVisible: true,
        directTransferConsented: true,
        outboundImageConsented: true,
      }),
    ).toBeNull();
  });

  it("resolves multi-vault scoped awake probes with fail-closed auth and consent-first ordering", () => {
    const authorised = new Set(["vault-a", "vault-b"]);

    // Ready on active vault-b
    const ready = resolveScopedImageProbeReply({
      kind: "outbound_image",
      envelope: makeEnvelope("vault-b"),
      activeVaultId: "vault-b",
      authorisedVaultIds: authorised,
      now: 1_000,
      tabVisible: false,
      directTransferConsented: false,
      outboundImageConsented: true,
    });
    expect(JSON.parse((ready as { text: string }).text)).toEqual({
      visible: true,
      tabLive: true,
      tabVisible: false,
      outboundImageConsented: true,
    });

    // Wrong vault active when vault-a is active and consent is enabled
    const wrongVault = resolveScopedImageProbeReply({
      kind: "outbound_image",
      envelope: makeEnvelope("vault-b"),
      activeVaultId: "vault-a",
      authorisedVaultIds: authorised,
      now: 1_000,
      tabVisible: true,
      directTransferConsented: false,
      outboundImageConsented: true,
    });
    expect(JSON.parse((wrongVault as { text: string }).text)).toEqual({
      visible: false,
      tabLive: false,
      tabVisible: true,
      outboundImageConsented: true,
      wrongVaultActive: true,
      reason: "wrong_vault_active",
    });

    // Consent off wins over wrong_vault_active
    const noConsent = resolveScopedImageProbeReply({
      kind: "outbound_image",
      envelope: makeEnvelope("vault-b"),
      activeVaultId: "vault-a",
      authorisedVaultIds: authorised,
      now: 1_000,
      tabVisible: true,
      directTransferConsented: false,
      outboundImageConsented: false,
    });
    const parsedNoConsent = JSON.parse((noConsent as { text: string }).text);
    expect(parsedNoConsent.outboundImageConsented).toBe(false);
    expect(parsedNoConsent.wrongVaultActive).toBeUndefined();
    expect(parsedNoConsent.reason).toBeUndefined();

    // Unauthorised vault fails closed even when that vault is active
    expect(
      resolveScopedImageProbeReply({
        kind: "outbound_image",
        envelope: makeEnvelope("vault-secret"),
        activeVaultId: "vault-secret",
        authorisedVaultIds: authorised,
        now: 1_000,
        tabVisible: true,
        directTransferConsented: true,
        outboundImageConsented: true,
      }),
    ).toEqual({ refused: true });

    // Expired envelope fails closed
    expect(
      resolveScopedImageProbeReply({
        kind: "outbound_image",
        envelope: makeEnvelope("vault-b", 1_000),
        activeVaultId: "vault-b",
        authorisedVaultIds: authorised,
        now: 1_000,
        tabVisible: true,
        directTransferConsented: true,
        outboundImageConsented: true,
      }),
    ).toEqual({ refused: true });

    // Empty probe returns null
    expect(
      resolveScopedImageProbeReply({
        kind: "",
        envelope: makeEnvelope("vault-b"),
        activeVaultId: "vault-b",
        authorisedVaultIds: authorised,
        now: 1_000,
        tabVisible: true,
        directTransferConsented: true,
        outboundImageConsented: true,
      }),
    ).toBeNull();
  });
});
