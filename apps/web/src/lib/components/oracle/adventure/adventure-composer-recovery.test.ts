/** @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import { TURN_REJECTED_COPY } from "#lib/stores/oracle/adventure-turn-retry.js";
import {
  buildAdventureRecoveryHandlers,
  defaultAdventureRecoveryPorts,
  deriveAdventureRecovery,
  reloadAdventurePreservingDraft,
  type AdventureRecoveryManager,
  type AdventureRecoveryPorts,
} from "./adventure-composer-recovery.js";

function makePorts(
  overrides: {
    aiDisabled?: boolean;
    apiKey?: string | null;
    effectiveApiKey?: string | null;
    connectionMode?: "system-proxy" | "custom-key";
    online?: boolean;
  } = {},
): AdventureRecoveryPorts {
  const policy = {
    aiDisabled: overrides.aiDisabled ?? false,
    toggleAiDisabled: vi.fn((enabled: boolean) => {
      policy.aiDisabled = enabled;
    }),
  };
  let apiKey = overrides.apiKey ?? null;
  let effectiveApiKey = overrides.effectiveApiKey ?? apiKey;
  let connectionMode = overrides.connectionMode ?? "system-proxy";
  const settings = {
    get apiKey() {
      return apiKey;
    },
    get effectiveApiKey() {
      return effectiveApiKey;
    },
    get connectionMode() {
      return connectionMode;
    },
    setKey: vi.fn(async (key: string) => {
      apiKey = key;
      effectiveApiKey = key;
      connectionMode = "custom-key";
    }),
    clearKey: vi.fn(async () => {
      apiKey = null;
      effectiveApiKey = null;
      connectionMode = "system-proxy";
    }),
  };
  return {
    policy,
    settings,
    isOnline: () => overrides.online ?? true,
  };
}

function makeManager(
  overrides: Partial<AdventureRecoveryManager> = {},
): AdventureRecoveryManager {
  return {
    session: {
      vaultId: "vault-1",
      id: "session-1",
      turns: [{ sequence: 1 }],
      pendingRoll: null,
      oocExchanges: [],
    },
    phase: "error",
    draft: "Approach the lantern",
    oocDraft: "Who holds the key?",
    composerMode: "play",
    readOnly: false,
    errorMessage: "503 service unavailable",
    oocErrorMessage: null,
    oocExchanges: [],
    setComposerMode: vi.fn(),
    close: vi.fn(async () => {}),
    open: vi.fn(async () => {}),
    retryOpening: vi.fn(async () => {}),
    resolveRoll: vi.fn(async () => {}),
    submitAction: vi.fn(async () => {}),
    submitOocQuestion: vi.fn(async () => {}),
    retryOocQuestion: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("adventure-composer-recovery", () => {
  it("returns null when package-unavailable or when no recovery trigger exists", () => {
    const ports = makePorts();
    expect(
      deriveAdventureRecovery(
        makeManager({
          phase: "package-unavailable",
          errorMessage: "401 unauthorized",
          oocErrorMessage: "429 rate limit",
        }),
        "play",
        ports,
      ),
    ).toBeNull();
    expect(
      deriveAdventureRecovery(
        makeManager({
          phase: "package-unavailable",
          oocErrorMessage: "429 rate limit",
        }),
        "ooc",
        ports,
      ),
    ).toBeNull();
    expect(
      deriveAdventureRecovery(
        makeManager({ phase: "ready", errorMessage: null }),
        "play",
        ports,
      ),
    ).toBeNull();
    expect(
      deriveAdventureRecovery(
        makeManager({ phase: "ready", oocErrorMessage: null }),
        "ooc",
        ports,
      ),
    ).toBeNull();
  });

  it.each([
    {
      label: "ai-disabled",
      manager: {},
      ports: { aiDisabled: true },
      expectedKind: "ai-disabled",
    },
    {
      label: "credentials",
      manager: { errorMessage: "401 invalid api key" },
      ports: {},
      expectedKind: "credentials",
      expectFlag: "canConfigureKey" as const,
    },
    {
      label: "rate-limit with personal key",
      manager: { errorMessage: "429 rate limit" },
      ports: { apiKey: "sk-personal", connectionMode: "custom-key" as const },
      expectedKind: "rate-limit",
      expectFlag: "canUseSharedAi" as const,
    },
    {
      label: "quota",
      manager: { errorMessage: "quota exceeded" },
      ports: {},
      expectedKind: "quota",
      expectFlag: "canConfigureKey" as const,
    },
    {
      label: "offline",
      manager: { phase: "offline" as const, errorMessage: null },
      ports: { online: true },
      expectedKind: "offline",
    },
    {
      label: "safety",
      manager: { errorMessage: "blocked by safety filter" },
      ports: {},
      expectedKind: "safety",
    },
    {
      label: "revision-conflict",
      manager: { errorMessage: "revision-conflict" },
      ports: {},
      expectedKind: "revision-conflict",
      expectFlag: "canReload" as const,
    },
    {
      label: "storage-write-failed",
      manager: { errorMessage: "QuotaExceededError" },
      ports: {},
      expectedKind: "storage-write-failed",
    },
    {
      label: "turn-rejected",
      manager: { errorMessage: TURN_REJECTED_COPY },
      ports: {},
      expectedKind: "turn-rejected",
    },
    {
      label: "connection-lost",
      manager: { errorMessage: "Failed to fetch" },
      ports: {},
      expectedKind: "connection-lost",
    },
    {
      label: "provider-failure",
      manager: { errorMessage: "500 internal server error" },
      ports: {},
      expectedKind: "provider-failure",
    },
  ])(
    "classifies $label errors accurately",
    ({ manager, ports, expectedKind, expectFlag }) => {
      const result = deriveAdventureRecovery(
        makeManager(manager),
        "play",
        makePorts(ports),
      );
      expect(result?.kind).toBe(expectedKind);
      if (expectFlag) {
        expect(result?.[expectFlag]).toBe(true);
      }
    },
  );

  it("targets opening, roll, and ooc scopes accurately", () => {
    const ports = makePorts();
    const opening = deriveAdventureRecovery(
      makeManager({
        session: { vaultId: "v", id: "s", turns: [], pendingRoll: null },
        errorMessage: "500 failed",
      }),
      "play",
      ports,
    );
    expect(opening?.target).toBe("opening");
    expect(opening?.canRetry).toBe(false);

    const roll = deriveAdventureRecovery(
      makeManager({ phase: "ready-to-resolve" }),
      "play",
      ports,
    );
    expect(roll?.target).toBe("roll");
    expect(roll?.canRetry).toBe(true);

    const ooc = deriveAdventureRecovery(
      makeManager({ errorMessage: null, oocErrorMessage: "429 rate limit" }),
      "ooc",
      ports,
    );
    expect(ooc?.target).toBe("ooc");
  });

  it("strips mutating actions when readOnly", () => {
    const readOnly = deriveAdventureRecovery(
      makeManager({
        readOnly: true,
        errorMessage: "401 unauthorized",
      }),
      "play",
      makePorts(),
    );
    expect(readOnly?.canEnableAi).toBe(false);
    expect(readOnly?.canConfigureKey).toBe(false);
    expect(readOnly?.canUseSharedAi).toBe(false);
    expect(readOnly?.canRetry).toBe(false);
    expect(readOnly?.canReload).toBe(false);
  });

  it("reloads the session preserving draft, oocDraft, and composerMode even if close rejects", async () => {
    const m = makeManager({
      draft: "Unsent play draft",
      oocDraft: "Unsent OOC draft",
      composerMode: "ooc",
      errorMessage: "revision-conflict",
      oocErrorMessage: "stale",
      close: vi.fn(async () => {
        m.draft = "";
        m.oocDraft = "";
        m.composerMode = "play";
        throw new Error("close failed");
      }),
      open: vi.fn(async () => {
        m.session = { vaultId: "vault-1", id: "session-1", turns: [{}] };
      }),
    });

    const ok = await reloadAdventurePreservingDraft(m);
    expect(ok).toBe(true);
    expect(m.open).toHaveBeenCalledWith("vault-1", "session-1");
    expect(m.draft).toBe("Unsent play draft");
    expect(m.oocDraft).toBe("Unsent OOC draft");
    expect(m.setComposerMode).toHaveBeenCalledWith("ooc");
    expect(m.errorMessage).toBeNull();
    expect(m.oocErrorMessage).toBeNull();

    const missing = makeManager({ session: null });
    expect(await reloadAdventurePreservingDraft(missing)).toBe(false);
  });

  it("executes recovery handlers for AI enable, key save/clear, play/opening/roll/ooc retry, and dismiss", async () => {
    const ports = makePorts({ aiDisabled: true });
    const m = makeManager({
      phase: "offline",
      session: {
        vaultId: "vault-1",
        id: "session-1",
        turns: [{}],
        pendingRoll: { suppliedOutcome: { kind: "numeric", value: 12 } },
      },
    });
    const handlers = buildAdventureRecoveryHandlers(m, ports, "play");

    handlers.onEnableAi();
    expect(ports.policy.toggleAiDisabled).toHaveBeenCalledWith(false);
    expect(m.errorMessage).toBeNull();
    expect(m.phase).toBe("ready-to-resolve");

    expect(await handlers.onSaveApiKey("   ")).toBe(false);
    expect(ports.settings.setKey).not.toHaveBeenCalled();

    m.errorMessage = "401 unauthorized";
    m.phase = "error";
    expect(
      await buildAdventureRecoveryHandlers(
        m,
        ports,
        "play",
        "credentials",
      ).onSaveApiKey(" sk-test "),
    ).toBe(true);
    expect(ports.settings.setKey).toHaveBeenCalledWith("sk-test");
    expect(m.errorMessage).toBeNull();
    expect(m.phase).toBe("ready-to-resolve");

    m.errorMessage = "429 rate limit";
    m.phase = "error";
    await buildAdventureRecoveryHandlers(
      m,
      ports,
      "play",
      "rate-limit",
    ).onUseSharedAi();
    expect(ports.settings.clearKey).toHaveBeenCalledOnce();
    expect(m.errorMessage).toBeNull();

    await buildAdventureRecoveryHandlers(m, ports, "opening").onRetry();
    expect(m.retryOpening).toHaveBeenCalledOnce();

    await buildAdventureRecoveryHandlers(m, ports, "roll").onRetry();
    expect(m.resolveRoll).toHaveBeenCalledOnce();

    await buildAdventureRecoveryHandlers(m, ports, "play").onRetry();
    expect(m.submitAction).toHaveBeenCalledWith("Approach the lantern");

    const oocManager = makeManager({
      oocDraft: "  ",
      oocErrorMessage: "connection lost",
      oocExchanges: [
        {
          id: "ooc-1",
          kind: "ooc",
          question: "Old",
          status: "failed",
          afterTurnCount: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "ooc-2",
          kind: "ooc",
          question: "Latest",
          status: "failed",
          afterTurnCount: 1,
          createdAt: "2026-01-01T00:01:00.000Z",
          updatedAt: "2026-01-01T00:01:00.000Z",
        },
      ],
    });
    const oocHandlers = buildAdventureRecoveryHandlers(
      oocManager,
      ports,
      "ooc",
    );
    await oocHandlers.onRetry();
    expect(oocManager.retryOocQuestion).toHaveBeenCalledWith("ooc-2");

    oocManager.oocDraft = "What happened here?";
    await oocHandlers.onRetry();
    expect(oocManager.submitOocQuestion).toHaveBeenCalledWith(
      "What happened here?",
    );

    oocHandlers.onDismiss();
    expect(oocManager.oocErrorMessage).toBeNull();
  });

  it("provides lazy default ports bound to policy and oracle settings", () => {
    const ports = defaultAdventureRecoveryPorts();
    expect(typeof ports.policy.toggleAiDisabled).toBe("function");
    expect(typeof ports.settings.setKey).toBe("function");
    expect(typeof ports.settings.clearKey).toBe("function");
    expect(typeof ports.isOnline?.()).toBe("boolean");
  });
});
