import { describe, expect, it, vi } from "vitest";
import {
  claimSession,
  openSession,
  parseCredential,
  readThrough,
} from "./relay-client.js";
import { parseOutboundProbeAck } from "./outbound-export.js";
import {
  buildOutboundDiagnostics,
  OUTBOUND_FAILURE_REASONS,
  parseOutboundProbeAckWithReason,
} from "./outbound-diagnostics.js";
import {
  partitionTakeItems,
  parseDirectProbeAck,
  refusal,
  createTransferTelemetry,
} from "./relay-protocol.js";

const sessionId = "00000000-0000-0000-0000-000000000001";
const secret = "a".repeat(64);
function environment(handler) {
  const fetch = vi.fn(handler);
  return {
    env: { SESSIONS: { idFromName: (id) => id, get: () => ({ fetch }) } },
    fetch,
  };
}

describe("relay client API", () => {
  it("opens a session with credentials that retain the public format", async () => {
    const { env, fetch } = environment(() => Response.json({ expiresAt: 123 }));
    const result = await openSession(env);
    const browser = parseCredential(result.browserKey);
    const pairing = parseCredential(result.pairingCode);
    expect(browser.session).toBe(pairing.session);
    expect(browser.secret).not.toBe(pairing.secret);
    expect(result.expiresAt).toBe(123);
    expect(fetch.mock.calls[0][0]).toBe("https://relay/open");
  });
  it("refuses malformed credentials before contacting storage", async () => {
    const { env, fetch } = environment(() => new Response(null));
    expect(parseCredential(` ${sessionId}.${secret} `)).toEqual({
      session: sessionId,
      secret,
    });
    expect(parseCredential(null)).toBeNull();
    expect(await claimSession(env, "bad", {})).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("retries reads after restart but does not retry writes", async () => {
    const { env, fetch } = environment(async () => {
      throw new Error("restart");
    });
    expect(
      (await readThrough(env, { session: sessionId }, { name: "get_entity" }))
        .status,
    ).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockClear();
    expect(
      (
        await readThrough(
          env,
          { session: sessionId },
          { name: "create_entity" },
        )
      ).status,
    ).toBe(504);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("relay protocol policy", () => {
  it("keeps image operations in the foreground when the worker can save changes", () => {
    const item = (name) => ({ command: { name } });
    const read = item("get_entity");
    const write = item("create_entity");
    const image = item("add_entity_image");
    const preview = item("get_entity_image_preview");
    expect(partitionTakeItems([read, write, image, preview], true)).toEqual({
      reads: [read],
      workerWrites: [write],
      pageWrites: [image],
      pictures: [preview],
    });
    expect(partitionTakeItems([write], false).pageWrites).toEqual([write]);
  });
  it("accepts tabLive or legacy visible probes and enforces consent ordering", () => {
    // New app in live background tab
    expect(
      parseDirectProbeAck({
        text: JSON.stringify({
          tabLive: true,
          tabVisible: false,
          directTransferConsented: true,
        }),
      }).ok,
    ).toBe(true);
    // New app with explicit visible: false still passes when tabLive: true
    expect(
      parseDirectProbeAck({
        text: JSON.stringify({
          tabLive: true,
          visible: false,
          directTransferConsented: true,
        }),
      }).ok,
    ).toBe(true);
    // Legacy app in foreground
    expect(
      parseDirectProbeAck({
        text: JSON.stringify({ visible: true, directTransferConsented: true }),
      }).ok,
    ).toBe(true);
    // Legacy app in background (no tabLive, visible: false) fails fast with 503
    expect(
      parseDirectProbeAck({
        text: JSON.stringify({
          visible: false,
          directTransferConsented: true,
        }),
      }).status,
    ).toBe(503);
    expect(
      parseDirectProbeAck({ text: JSON.stringify({ visible: true }) }).status,
    ).toBe(403);
    for (const text of [undefined, "{", "null", "{}"])
      expect(parseDirectProbeAck({ text }).status).toBe(503);

    // Outbound probe compatibility matrix + consent-first ordering
    expect(
      parseOutboundProbeAck({
        text: JSON.stringify({
          tabLive: true,
          tabVisible: false,
          outboundImageConsented: true,
        }),
      }).ok,
    ).toBe(true);
    expect(
      parseOutboundProbeAck({
        text: JSON.stringify({
          tabLive: true,
          visible: false,
          outboundImageConsented: true,
        }),
      }).ok,
    ).toBe(true);
    expect(
      parseOutboundProbeAck({
        text: JSON.stringify({ visible: true, outboundImageConsented: true }),
      }).ok,
    ).toBe(true);
    expect(
      parseOutboundProbeAck({
        text: JSON.stringify({ visible: false, outboundImageConsented: true }),
      }).status,
    ).toBe(503);
    // Consent false checked BEFORE liveness
    expect(
      parseOutboundProbeAck({
        text: JSON.stringify({
          visible: false,
          tabLive: false,
          outboundImageConsented: false,
        }),
      }).status,
    ).toBe(403);
    for (const text of [undefined, "{", "null", "{}"])
      expect(parseOutboundProbeAck({ text }).status).toBe(503);
  });
  it("checks the paired client and write permission before allowing a command", () => {
    const session = { client: { id: "client" } };
    const request = { client: "client", command: { name: "get_entity" } };
    expect(refusal(session, request)).toBeNull();
    expect(refusal(null, request)).toBe(410);
    expect(refusal(session, { ...request, client: "other" })).toBe(403);
    expect(
      refusal(session, { ...request, command: { name: "create_entity" } }),
    ).toBe(403);
  });
});

describe("shared transfer telemetry", () => {
  it("retains versioned failure responses while logging only the telemetry allowlist", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const telemetry = createTransferTelemetry(
        "direct_image",
        { contractVersion: 2, vaultId: "private-vault" },
        { transferState: "failed" },
      );
      const response = telemetry.failJson(
        403,
        "consent_required",
        "Consent is required",
        true,
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        status: "unavailable",
        transferState: "failed",
        errorCode: "consent_required",
        vaultId: "private-vault",
        message: "Consent is required",
      });
      expect(Object.keys(log.mock.calls[0][0]).sort()).toEqual(
        [
          "request",
          "kind",
          "status",
          "ms",
          "hadPage",
          "byteLengthBucket",
        ].sort(),
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain("private-vault");
    } finally {
      log.mockRestore();
    }
  });
  it("omits vault identity for the legacy contract and preserves export mode", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const telemetry = createTransferTelemetry("outbound_export", {
        contractVersion: 1,
        vaultId: "private",
      });
      expect(
        await telemetry
          .failJson(503, "tab_offline", "Open the app", false, "url")
          .json(),
      ).toEqual({
        status: "unavailable",
        errorCode: "tab_offline",
        message: "Open the app",
      });
      expect(log.mock.calls[0][0].mode).toBe("url");
    } finally {
      log.mockRestore();
    }
  });

  it("emits allowlisted reasons and sanitized diagnostics without leaking secrets", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const telemetry = createTransferTelemetry("outbound_preview", {
        contractVersion: 2,
        vaultId: "secret-vault-id",
      });
      const res = telemetry.failJson(
        503,
        "tab_offline",
        "Probe timed out",
        true,
        undefined,
        {
          reason: OUTBOUND_FAILURE_REASONS.PROBE_TIMEOUT,
          diagnostics: buildOutboundDiagnostics({
            hadSocket: true,
            socketCount: 1,
            tabVisible: false,
            responderMeta: {
              protocolVersion: 2,
              clientVersion: "0.42.0+abc",
              capabilities: ["tab_live_media"],
            },
            waitedMs: 25000,
            secretLeak: "bearer-token-should-be-dropped",
          }),
        },
      );
      const body = await res.json();
      expect(body).toEqual({
        status: "unavailable",
        errorCode: "tab_offline",
        reason: "probe_timeout",
        vaultId: "secret-vault-id",
        message: "Probe timed out",
        diagnostics: {
          hadSocket: true,
          socketCount: 1,
          tabVisible: false,
          responderProtocolVersion: 2,
          responderClientVersion: "0.42.0+abc",
          waitedMs: 25000,
        },
      });
      expect(JSON.stringify(body)).not.toContain(
        "bearer-token-should-be-dropped",
      );
      expect(log.mock.calls[0][0].reason).toBe("probe_timeout");
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret-vault-id");

      // Non-allowlisted reason is dropped from both response and telemetry.
      const dropped = await telemetry
        .failJson(503, "tab_offline", "msg", false, "url", {
          reason: "entity-secret-name",
        })
        .json();
      expect(dropped.reason).toBeUndefined();
      expect(log.mock.calls[1][0].reason).toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });
});

describe("outbound probe ack classification", () => {
  it("classifies legacy background tabs, wrong_vault_active, invalid acks, and consent-first ordering", () => {
    expect(
      parseOutboundProbeAckWithReason({
        text: JSON.stringify({
          tabLive: true,
          tabVisible: false,
          outboundImageConsented: true,
        }),
      }),
    ).toEqual({ ok: true, status: 200, tabVisible: false });

    expect(
      parseOutboundProbeAckWithReason({
        text: JSON.stringify({
          visible: false,
          outboundImageConsented: true,
        }),
      }),
    ).toEqual({
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: "legacy_background_tab",
      tabVisible: false,
    });

    expect(
      parseOutboundProbeAckWithReason({
        text: JSON.stringify({
          wrongVaultActive: true,
          outboundImageConsented: true,
        }),
      }),
    ).toEqual({
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: "wrong_vault_active",
    });

    // Consent false still wins ahead of wrongVaultActive / background state.
    expect(
      parseOutboundProbeAckWithReason({
        text: JSON.stringify({
          wrongVaultActive: true,
          visible: false,
          outboundImageConsented: false,
        }),
      }),
    ).toEqual({
      ok: false,
      status: 403,
      errorCode: "consent_required",
      reason: "consent_required",
      tabVisible: false,
    });

    for (const bad of [undefined, "{", "null", "{}", "[]"]) {
      expect(parseOutboundProbeAckWithReason({ text: bad })).toEqual({
        ok: false,
        status: 503,
        errorCode: "tab_offline",
        reason: "invalid_probe_ack",
      });
    }
  });
});
