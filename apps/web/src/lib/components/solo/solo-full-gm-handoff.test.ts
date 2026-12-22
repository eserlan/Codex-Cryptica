import { describe, expect, it, vi } from "vitest";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { SOLO_SAVE_INDEX_KEY } from "./solo-adventure-saves.js";
import {
  buildFullAiGmUrl,
  buildReturnToSoloUrl,
  executeReturnToSolo,
  isAdventureManagerBusy,
  isSoloSessionInLibrary,
  parseFullAiGmTarget,
} from "./solo-full-gm-handoff.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function makeFakeManager(
  overrides: Partial<AdventureManager> = {},
): AdventureManager {
  return {
    session: {
      id: "sess-42",
      vaultId: "vault-solo-42",
    } as AdventureManager["session"],
    phase: "ready",
    oocGenerating: false,
    rollMutationPending: false,
    close: vi.fn(async () => {}),
    open: vi.fn(async () => {}),
    ...overrides,
  } as unknown as AdventureManager;
}

describe("solo-full-gm-handoff", () => {
  it("builds and parses validated URLs containing only vault/session IDs", () => {
    const fullUrl = buildFullAiGmUrl("/app/", {
      vaultId: "vault-solo-1",
      sessionId: "sess-abc",
    });
    expect(fullUrl).toBe(
      "/app/adventure?vault=vault-solo-1&session=sess-abc&from=solo",
    );

    const parsed = parseFullAiGmTarget(
      new URL(fullUrl, "https://codex.local").searchParams,
    );
    expect(parsed).toEqual({
      identity: { vaultId: "vault-solo-1", sessionId: "sess-abc" },
      fromSolo: true,
      skipAutoResumeRoll: false,
    });

    const noAutoResumeUrl = buildFullAiGmUrl(
      "/app/",
      { vaultId: "vault-solo-1", sessionId: "sess-abc" },
      { skipAutoResumeRoll: true },
    );
    expect(noAutoResumeUrl).toBe(
      "/app/adventure?vault=vault-solo-1&session=sess-abc&from=solo&resumeRoll=0",
    );
    expect(
      parseFullAiGmTarget(
        new URL(noAutoResumeUrl, "https://codex.local").searchParams,
      ),
    ).toEqual({
      identity: { vaultId: "vault-solo-1", sessionId: "sess-abc" },
      fromSolo: true,
      skipAutoResumeRoll: true,
    });

    const returnUrl = buildReturnToSoloUrl("/app", {
      vaultId: "vault-solo-1",
      sessionId: "sess-abc",
    });
    expect(returnUrl).toBe(
      "/app/play/solo?vault=vault-solo-1&session=sess-abc",
    );

    const plainTarget = parseFullAiGmTarget(
      new URLSearchParams({ vault: "vault-solo-1", session: "sess-abc" }),
    );
    expect(plainTarget).toEqual({
      identity: { vaultId: "vault-solo-1", sessionId: "sess-abc" },
      fromSolo: false,
      skipAutoResumeRoll: false,
    });
  });

  it("rejects unsafe IDs without leaking payload text into URLs", () => {
    expect(() =>
      buildFullAiGmUrl("", {
        vaultId: "vault/../evil",
        sessionId: "sess-1",
      }),
    ).toThrow(/Invalid adventure identity/);
    expect(() =>
      buildReturnToSoloUrl("", {
        vaultId: "vault-1",
        sessionId: "secret phrase with spaces",
      }),
    ).toThrow(/Invalid adventure identity/);
    expect(
      parseFullAiGmTarget(
        new URLSearchParams({ vault: "bad id", session: "sess-1" }),
      ),
    ).toBeNull();
  });

  it("checks solo library membership without matching unrelated vaults", () => {
    const storage = memoryStorage({
      [SOLO_SAVE_INDEX_KEY]: JSON.stringify({
        version: 1,
        vaultIds: ["vault-solo-a"],
        lastPlayed: { vaultId: "vault-solo-b", sessionId: "sess-b" },
        pendingVault: null,
      }),
    });
    const fakeStore = {
      readIndex: () => JSON.parse(storage.getItem(SOLO_SAVE_INDEX_KEY) ?? "{}"),
    };
    expect(isSoloSessionInLibrary("vault-solo-a", fakeStore)).toBe(true);
    expect(isSoloSessionInLibrary("vault-solo-b", fakeStore)).toBe(true);
    expect(isSoloSessionInLibrary("workspace-main", fakeStore)).toBe(false);
    expect(isSoloSessionInLibrary("", fakeStore)).toBe(false);
  });

  it("detects busy states and guards executeReturnToSolo while busy or failing", async () => {
    const busy = makeFakeManager({ phase: "generating" });
    expect(isAdventureManagerBusy(busy)).toBe(true);
    const navBusy = vi.fn();
    const busyResult = await executeReturnToSolo({
      manager: busy,
      base: "",
      navigate: navBusy,
    });
    expect(busyResult.ok).toBe(false);
    expect(busy.close).not.toHaveBeenCalled();
    expect(navBusy).not.toHaveBeenCalled();

    const failing = makeFakeManager({
      draft: "Unsent action",
      oocDraft: "Unsent question",
      composerMode: "ooc",
    });
    failing.close = vi.fn(async () => {
      failing.draft = "";
      failing.oocDraft = "";
      failing.composerMode = "play";
    });
    const navFail = vi.fn(async () => {
      throw new Error("router failed");
    });
    const failedResult = await executeReturnToSolo({
      manager: failing,
      base: "",
      navigate: navFail,
    });
    expect(failedResult.ok).toBe(false);
    expect(failing.close).toHaveBeenCalledOnce();
    expect(failing.open).toHaveBeenCalledWith("vault-solo-42", "sess-42");
    expect(failing.draft).toBe("Unsent action");
    expect(failing.oocDraft).toBe("Unsent question");
    expect(failing.composerMode).toBe("ooc");

    const idle = makeFakeManager();
    const navOk = vi.fn();
    const okResult = await executeReturnToSolo({
      manager: idle,
      base: "/sub",
      navigate: navOk,
    });
    expect(okResult).toEqual({
      ok: true,
      url: "/sub/play/solo?vault=vault-solo-42&session=sess-42",
    });
    expect(idle.close).toHaveBeenCalledOnce();
    expect(navOk).toHaveBeenCalledWith(
      "/sub/play/solo?vault=vault-solo-42&session=sess-42",
    );
  });
});
