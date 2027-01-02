import { describe, expect, it } from "vitest";
import { VaultGraphAnalysisLimitError } from "schema";
import {
  buildClientConnectQuery,
  buildHandlerErrorReply,
  buildOutdatedReply,
  buildStructuredErrorReply,
  buildWorkerMetaFields,
  CHAT_BRIDGE_PROTOCOL_VERSION,
  classifySafeErrorReason,
  CLIENT_CAPABILITIES,
  makeClientDiagnostics,
  sanitizeClientVersion,
} from "../src/capabilities";

describe("capabilities & safe structured errors", () => {
  it("sanitizes valid client versions and rejects unsafe or oversized strings", () => {
    expect(sanitizeClientVersion("0.40.1+ed362af81")).toBe("0.40.1+ed362af81");
    expect(sanitizeClientVersion(" dev ")).toBe("dev");
    expect(sanitizeClientVersion("")).toBeNull();
    expect(sanitizeClientVersion("bad version with spaces")).toBeNull();
    expect(sanitizeClientVersion("a".repeat(65))).toBeNull();
    expect(sanitizeClientVersion(123)).toBeNull();
    expect(sanitizeClientVersion(undefined)).toBeNull();
  });

  it("builds safe /connect query params without leaking invalid client versions", () => {
    const query = buildClientConnectQuery("0.40.1+abc123");
    const params = new URLSearchParams(query);
    expect(params.get("pv")).toBe(String(CHAT_BRIDGE_PROTOCOL_VERSION));
    expect(params.get("cv")).toBe("0.40.1+abc123");
    expect(params.get("caps")).toBe(CLIENT_CAPABILITIES.join(","));

    const invalid = new URLSearchParams(
      buildClientConnectQuery("secret vault!"),
    );
    expect(invalid.get("pv")).toBe(String(CHAT_BRIDGE_PROTOCOL_VERSION));
    expect(invalid.has("cv")).toBe(false);
    expect(invalid.get("caps")).toBe(CLIENT_CAPABILITIES.join(","));
  });

  it("advertises tab_live_media for browser clients and excludes it from worker metadata", () => {
    expect(CLIENT_CAPABILITIES).toContain("tab_live_media");

    const workerCaps = CLIENT_CAPABILITIES.filter(
      (cap) => cap !== "patch_entity_field" && cap !== "tab_live_media",
    ).join(",");
    expect(buildWorkerMetaFields("1.2.3-rc.1")).toEqual({
      protocolVersion: String(CHAT_BRIDGE_PROTOCOL_VERSION),
      capabilities: workerCaps,
      clientVersion: "1.2.3-rc.1",
    });
    expect(buildWorkerMetaFields("invalid/version")).toEqual({
      protocolVersion: String(CHAT_BRIDGE_PROTOCOL_VERSION),
      capabilities: workerCaps,
    });
    expect(buildWorkerMetaFields().capabilities).not.toContain(
      "tab_live_media",
    );
  });

  it("maps errors strictly to allowlisted class names and never leaks messages", () => {
    const limitErr = new VaultGraphAnalysisLimitError("entities", 999, 500);
    expect(classifySafeErrorReason(limitErr)).toBe(
      "VaultGraphAnalysisLimitError",
    );
    expect(classifySafeErrorReason(new TypeError("secret title"))).toBe(
      "TypeError",
    );
    expect(classifySafeErrorReason(new RangeError("secret lore"))).toBe(
      "RangeError",
    );
    expect(classifySafeErrorReason(new SyntaxError("bad json"))).toBe(
      "SyntaxError",
    );
    expect(classifySafeErrorReason(new ReferenceError("x"))).toBe(
      "ReferenceError",
    );
    expect(classifySafeErrorReason(new Error("private vault id"))).toBe(
      "Error",
    );

    const custom = new Error("super secret entity title");
    custom.name = "VaultSecretCustomError";
    expect(classifySafeErrorReason(custom)).toBe("Error");
    expect(classifySafeErrorReason("string error with lore")).toBe(
      "unknown_error",
    );
  });

  it("builds structured error replies without leaking raw error messages or stacks", () => {
    const diagnostics = makeClientDiagnostics("foreground", "0.40.1+deadbeef");
    const err = new TypeError("PRIVATE_VAULT_NAME / SECRET_ENTITY_ID");
    const raw = buildHandlerErrorReply(err, diagnostics);
    expect(raw).not.toContain("PRIVATE_VAULT_NAME");
    expect(raw).not.toContain("SECRET_ENTITY_ID");
    expect(raw).not.toContain("at ");

    const parsed = JSON.parse(raw);
    expect(parsed.status).toBe("unavailable");
    expect(parsed.errorCode).toBe("handler_error");
    expect(parsed.diagnostics).toEqual({
      clientVersion: "0.40.1+deadbeef",
      protocolVersion: CHAT_BRIDGE_PROTOCOL_VERSION,
      responder: "foreground",
      reason: "TypeError",
      stage: "dispatch",
    });

    const invalid = JSON.parse(
      buildStructuredErrorReply("invalid_arguments", { diagnostics }),
    );
    expect(invalid.status).toBe("invalid");
    expect(invalid.errorCode).toBe("invalid_arguments");
    expect(invalid.diagnostics.reason).toBe("argument_validation_failed");

    const outdated = JSON.parse(
      buildOutdatedReply("future_unknown_tool", diagnostics)!,
    );
    expect(outdated.status).toBe("unavailable");
    expect(outdated.errorCode).toBe("app_outdated");
    expect(outdated.diagnostics.reason).toBe("unsupported_command");
    expect(buildOutdatedReply("analyze_graph", diagnostics)).toBeNull();
  });
});
