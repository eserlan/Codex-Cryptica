import { describe, expect, it } from "vitest";
import { TURN_REJECTED_COPY } from "#lib/stores/oracle/adventure-turn-retry.js";
import {
  buildSoloRecoveryState,
  classifySoloAdventureError,
  evaluateSoloAiEligibility,
  parseSoloSessionIdentity,
  resolveSoloAiRequestOptions,
  SoloAiEligibilityError,
} from "./solo-adventure-eligibility.js";

describe("solo-adventure-eligibility", () => {
  describe("parseSoloSessionIdentity", () => {
    it("accepts safe vault and session identifiers", () => {
      const params = new URLSearchParams("vault=vault_1&session=session-abc");
      expect(parseSoloSessionIdentity(params)).toEqual({
        vaultId: "vault_1",
        sessionId: "session-abc",
      });
    });

    it("rejects missing, empty, overlong, or unsafe identifiers", () => {
      expect(parseSoloSessionIdentity(new URLSearchParams())).toBeNull();
      expect(
        parseSoloSessionIdentity(new URLSearchParams("vault=v1")),
      ).toBeNull();
      expect(
        parseSoloSessionIdentity(
          new URLSearchParams("vault=../bad&session=s1"),
        ),
      ).toBeNull();
      expect(
        parseSoloSessionIdentity(
          new URLSearchParams(`vault=v1&session=${"a".repeat(161)}`),
        ),
      ).toBeNull();
    });
  });

  describe("evaluateSoloAiEligibility", () => {
    it("prioritizes AI disabled, then offline, then missing credentials", () => {
      expect(
        evaluateSoloAiEligibility({
          aiDisabled: true,
          online: false,
          connectionMode: "custom-key",
          effectiveApiKey: null,
        }),
      ).toBe("ai-disabled");

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          storageAiEnabled: false,
          online: true,
          connectionMode: "system-proxy",
          effectiveApiKey: null,
        }),
      ).toBe("ai-disabled");

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          online: false,
          connectionMode: "custom-key",
          effectiveApiKey: null,
        }),
      ).toBe("offline");

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          online: true,
          connectionMode: "custom-key",
          effectiveApiKey: "   ",
        }),
      ).toBe("credentials");

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          online: true,
          connectionMode: "system-proxy",
          effectiveApiKey: null,
          requireApiKey: true,
        }),
      ).toBe("credentials");

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          online: true,
          connectionMode: "system-proxy",
          effectiveApiKey: null,
        }),
      ).toBeNull();

      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          online: true,
          connectionMode: "custom-key",
          effectiveApiKey: "sk-valid",
        }),
      ).toBeNull();
    });
  });

  describe("resolveSoloAiRequestOptions", () => {
    it("omits apiKey and modelName in system-proxy mode and forwards both with a personal key", () => {
      expect(
        resolveSoloAiRequestOptions({
          effectiveApiKey: null,
          modelName: "gemini-3.5-flash-lite",
        }),
      ).toEqual({});

      expect(
        resolveSoloAiRequestOptions({
          effectiveApiKey: "  sk-test-123  ",
          modelName: "gemini-3-flash-preview",
        }),
      ).toEqual({
        apiKey: "sk-test-123",
        modelName: "gemini-3-flash-preview",
      });
    });
  });

  describe("classifySoloAdventureError", () => {
    const baseInput = {
      aiDisabled: false,
      storageAiEnabled: true,
      online: true,
      hasPersonalKey: false,
      target: "play" as const,
    };

    it("classifies all 8 recovery kinds safely without leaking raw secrets", () => {
      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new SoloAiEligibilityError("ai-disabled"),
        }),
      ).toMatchObject({
        kind: "ai-disabled",
        canEnableAi: true,
        canRetry: false,
      });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("Request failed (401 Unauthorized)"),
        }),
      ).toMatchObject({ kind: "credentials", canConfigureKey: true });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          hasPersonalKey: true,
          error: new Error("Verification failed (code: SESSION_TOKEN_MISSING)"),
        }),
      ).toMatchObject({
        kind: "credentials",
        canConfigureKey: true,
        canUseSharedAi: true,
      });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("429 Too Many Requests"),
        }),
      ).toMatchObject({ kind: "rate-limit", canRetry: true });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("RESOURCE_EXHAUSTED: quota exceeded"),
        }),
      ).toMatchObject({ kind: "quota", canRetry: true });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          online: false,
          error: new Error("fetch failed"),
        }),
      ).toMatchObject({ kind: "offline", canRetry: true });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("Blocked by safety filter"),
        }),
      ).toMatchObject({ kind: "safety", canRetry: true });

      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("revision-conflict"),
        }),
      ).toMatchObject({
        kind: "revision-conflict",
        canReload: true,
        canRetry: false,
      });

      const unknownFailure = classifySoloAdventureError({
        ...baseInput,
        error: new Error("HTTP 500: internal secret stack /srv/key.pem"),
      });
      expect(unknownFailure).toMatchObject({
        kind: "provider-failure",
        canRetry: true,
      });
      expect(unknownFailure.message).not.toContain("/srv/key.pem");
      expect(unknownFailure.message).not.toContain("500");
      expect(unknownFailure.message).toContain("draft");
    });

    it("tells a refused reply and a dropped connection apart from an AI failure", () => {
      const refused = classifySoloAdventureError({
        ...baseInput,
        error: null,
        rawMessage: TURN_REJECTED_COPY,
      });
      expect(refused).toMatchObject({ kind: "turn-rejected", canRetry: true });
      expect(refused.title).not.toContain("unavailable");
      for (const message of [
        "Failed to fetch",
        "Load failed",
        "NetworkError when attempting to fetch resource.",
        "network error",
        "interaction-stream-incomplete",
      ]) {
        expect(
          classifySoloAdventureError({
            ...baseInput,
            error: new TypeError(message),
          }),
        ).toMatchObject({ kind: "connection-lost", canRetry: true });
      }
      const unprepared = Object.assign(new Error("lookup"), {
        name: "AdventureGroundingError",
      });
      expect(
        classifySoloAdventureError({ ...baseInput, error: unprepared }),
      ).toMatchObject({ kind: "sources-unavailable", canRetry: true });
      // The service answering with an error is still an AI failure.
      expect(
        classifySoloAdventureError({
          ...baseInput,
          error: new Error("[OracleProxy] Interaction failed: Unknown error"),
        }).kind,
      ).toBe("provider-failure");
    });

    it("keeps recovery copy free of workspace or Settings navigation instructions", () => {
      const kinds = [
        "guest-mode",
        "ai-disabled",
        "settings-unavailable",
        "credentials",
        "rate-limit",
        "quota",
        "offline",
        "safety",
        "revision-conflict",
        "turn-rejected",
        "connection-lost",
        "sources-unavailable",
        "provider-failure",
      ] as const;
      for (const kind of kinds) {
        const state = buildSoloRecoveryState(kind, {
          target: "play",
          hasPersonalKey: true,
        });
        expect(state.message.toLowerCase()).not.toContain("open settings");
        expect(state.message.toLowerCase()).not.toContain("workspace");
      }
      expect(
        evaluateSoloAiEligibility({
          isGuest: true,
          aiDisabled: false,
          settingsReady: false,
          online: false,
          connectionMode: "custom-key",
          effectiveApiKey: null,
        }),
      ).toBe("guest-mode");
      expect(
        buildSoloRecoveryState("guest-mode", {
          target: "play",
          hasPersonalKey: true,
        }),
      ).toMatchObject({
        kind: "guest-mode",
        canEnableAi: false,
        canConfigureKey: false,
        canUseSharedAi: false,
        canRetry: false,
        canReload: false,
      });
      expect(
        evaluateSoloAiEligibility({
          aiDisabled: false,
          settingsReady: false,
          online: true,
          connectionMode: "system-proxy",
          effectiveApiKey: null,
        }),
      ).toBe("settings-unavailable");
      expect(
        buildSoloRecoveryState("settings-unavailable", {
          target: "play",
          hasPersonalKey: false,
        }),
      ).toMatchObject({
        kind: "settings-unavailable",
        title: "AI settings unavailable",
        canRetry: true,
      });
    });
  });
});
