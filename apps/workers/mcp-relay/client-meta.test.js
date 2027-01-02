import { describe, expect, it } from "vitest";
import {
  clientMetaFromHeaders,
  clientMetaFromSearchParams,
  clientMetaToHeaders,
  compareClientCapability,
  diagnosticHeaders,
  getSocketConnSeq,
  getSocketMeta,
  getWorkerMeta,
  hasRequiredCapability,
  isOutdatedReplyText,
  LEGACY_CLIENT_META,
  parseClientMeta,
  parseStructuredClientError,
  readDiagnosticHeaders,
  setSocketMeta,
  setWorkerMeta,
} from "./client-meta.js";

describe("client-meta", () => {
  it("degrades missing or malicious metadata to LEGACY_CLIENT_META", () => {
    expect(parseClientMeta(null)).toEqual(LEGACY_CLIENT_META);
    expect(
      parseClientMeta({
        pv: "99999",
        cv: "bad value with spaces/vault-secret",
        caps: "INVALID,../etc/passwd,ok_cap",
      }),
    ).toEqual({
      protocolVersion: 0,
      clientVersion: null,
      capabilities: ["ok_cap"],
    });
  });

  it("parses and round-trips valid metadata through search params and headers", () => {
    const params = new URLSearchParams(
      "pv=2&cv=0.40.1%2Bed362af81&caps=structured_errors,analyze_graph,audit_vault&ignored=secret",
    );
    const meta = clientMetaFromSearchParams(params);
    expect(meta).toEqual({
      protocolVersion: 2,
      clientVersion: "0.40.1+ed362af81",
      capabilities: ["structured_errors", "analyze_graph", "audit_vault"],
    });
    const headers = new Headers(clientMetaToHeaders(meta));
    expect(clientMetaFromHeaders(headers)).toEqual(meta);
  });

  it("caps capability tokens at 32 unique valid entries", () => {
    const many = Array.from({ length: 40 }, (_, i) => `cap_${i}`).join(",");
    const meta = parseClientMeta({ pv: 2, caps: `${many},cap_0` });
    expect(meta.capabilities).toHaveLength(32);
    expect(meta.capabilities[0]).toBe("cap_0");
  });

  it("checks required capabilities conservatively", () => {
    expect(hasRequiredCapability(LEGACY_CLIENT_META, "analyze_graph")).toBe(
      false,
    );
    expect(hasRequiredCapability(LEGACY_CLIENT_META, "get_entity")).toBe(true);
    expect(hasRequiredCapability(LEGACY_CLIENT_META, "outbound_image")).toBe(
      false,
    );
    expect(
      hasRequiredCapability(
        { protocolVersion: 2, capabilities: ["tab_live_media"] },
        "outbound_image",
      ),
    ).toBe(true);
    expect(
      hasRequiredCapability(
        { protocolVersion: 2, capabilities: ["tab_live_media"] },
        "export_entity_image",
      ),
    ).toBe(true);
    expect(
      hasRequiredCapability(
        { protocolVersion: 2, capabilities: ["tab_live_media"] },
        "export_map_image",
      ),
    ).toBe(true);
    expect(
      hasRequiredCapability(
        { protocolVersion: 2, capabilities: ["search_entities"] },
        "search_entities",
      ),
    ).toBe(false);
    expect(
      hasRequiredCapability(
        {
          protocolVersion: 2,
          capabilities: ["search_entities", "search_graph"],
        },
        "search_entities",
      ),
    ).toBe(true);
    expect(
      hasRequiredCapability(
        { protocolVersion: 2, capabilities: ["audit_vault"] },
        "audit_vault",
      ),
    ).toBe(true);
  });

  it("compares capabilities by protocol version then strict superset", () => {
    const legacy = LEGACY_CLIENT_META;
    const v2Base = { protocolVersion: 2, capabilities: ["audit_vault"] };
    const v2More = {
      protocolVersion: 2,
      capabilities: ["audit_vault", "analyze_graph"],
    };
    const v2Other = { protocolVersion: 2, capabilities: ["list_labels"] };

    expect(compareClientCapability(v2Base, legacy)).toBe(1);
    expect(compareClientCapability(legacy, v2Base)).toBe(-1);
    expect(compareClientCapability(v2More, v2Base)).toBe(1);
    expect(compareClientCapability(v2Base, v2More)).toBe(-1);
    expect(compareClientCapability(v2Base, v2Other)).toBe(0);
    expect(compareClientCapability(v2Base, v2Base)).toBe(0);
  });

  it("stores socket metadata and monotonic connSeq via attachment with WeakMap fallback", () => {
    let attached = null;
    const ws = {
      serializeAttachment: (v) => {
        attached = v;
      },
      deserializeAttachment: () => attached,
    };
    const meta = {
      protocolVersion: 2,
      clientVersion: "1.0.0",
      capabilities: ["audit_vault"],
    };
    setSocketMeta(ws, meta);
    expect(getSocketMeta(ws)).toEqual(meta);
    expect(attached.clientMeta).toEqual(meta);
    const firstSeq = getSocketConnSeq(ws);
    expect(firstSeq).toBeGreaterThan(0);

    const mockWs = {};
    setSocketMeta(mockWs, meta);
    expect(getSocketMeta(mockWs)).toEqual(meta);
    expect(getSocketConnSeq(mockWs)).toBeGreaterThan(firstSeq);
  });

  it("stores worker metadata per relay via WeakMap", () => {
    const relay = {};
    expect(getWorkerMeta(relay)).toEqual(LEGACY_CLIENT_META);
    setWorkerMeta(relay, {
      protocolVersion: 2,
      clientVersion: "0.40.1+abc",
      capabilities: ["analyze_graph"],
    });
    expect(getWorkerMeta(relay).clientVersion).toBe("0.40.1+abc");
  });

  it("builds and reads safe X-CC-* diagnostic headers", () => {
    const raw = diagnosticHeaders({
      responder: "foreground",
      meta: { protocolVersion: 2, clientVersion: "0.40.1+abc" },
      reason: "app_outdated",
    });
    expect(raw).toEqual({
      "X-CC-Responder": "foreground",
      "X-CC-Protocol-Version": "2",
      "X-CC-Client-Version": "0.40.1+abc",
      "X-CC-Reason": "app_outdated",
    });
    expect(readDiagnosticHeaders(new Headers(raw))).toEqual({
      responder: "foreground",
      protocolVersion: 2,
      clientVersion: "0.40.1+abc",
      reason: "app_outdated",
    });
    expect(readDiagnosticHeaders(new Headers())).toBeNull();
  });

  it("detects outdated and structured error JSON payloads safely", () => {
    expect(
      isOutdatedReplyText(JSON.stringify({ errorCode: "app_outdated" })),
    ).toBe(true);
    expect(isOutdatedReplyText(JSON.stringify({ errorCode: "other" }))).toBe(
      false,
    );
    expect(isOutdatedReplyText("plain text")).toBe(false);
    expect(
      parseStructuredClientError(
        JSON.stringify({ errorCode: "handler_error", status: "unavailable" }),
      ),
    ).toEqual({ errorCode: "handler_error", status: "unavailable" });
    expect(parseStructuredClientError("{broken")).toBeNull();
  });
});
