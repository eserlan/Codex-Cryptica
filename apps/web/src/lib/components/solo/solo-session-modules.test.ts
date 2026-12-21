import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type { AdventureSession } from "@codex/adventure-engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SoloAdventureSessionController as PublicController,
  buildSoloRecoveryHandlers,
} from "./solo-adventure-session.svelte.js";
import { buildSoloSurpriseSeed } from "./solo-adventure-start.js";
import {
  createSoloVaultHandleSource,
  resolveLaunchDeps,
  wrapRepositoryForWriteErrors,
} from "./solo-session-adapters.js";
import {
  isMissingSessionError,
  recoverablePhaseFor,
  sessionKey,
} from "./solo-session-helpers.js";
import { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";
import type { SoloAdventureSessionControllerDeps } from "./solo-session-types.js";

function controller(deps: SoloAdventureSessionControllerDeps = {}) {
  return new SoloAdventureSessionController({
    policy: { aiDisabled: false, toggleAiDisabled: vi.fn() },
    settings: {
      apiKey: null,
      effectiveApiKey: null,
      connectionMode: "system-proxy",
      modelName: "test",
      setKey: vi.fn(),
      clearKey: vi.fn(),
    },
    isGuest: () => false,
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    bootstrapStorage: vi.fn(async () => {}),
    ...deps,
  });
}
function session(): AdventureSession {
  return initialSession({
    vaultId: "vault",
    title: "Test",
    premise: "Explore",
    now: "2026-12-21T00:00:00.000Z",
    idGenerator: () => "session",
    playerCharacter: {
      kind: "provisional",
      name: "Ada",
      description: "Scout",
    },
  });
}
afterEach(() => vi.restoreAllMocks());

describe("session composition and adapters", () => {
  it("preserves constructor identity and prototype methods at the original import", () => {
    const c = controller();
    expect(c).toBeInstanceOf(PublicController);
    expect(Object.hasOwn(c, "boot")).toBe(false);
    expect(typeof PublicController.prototype.boot).toBe("function");
    expect(
      Object.getOwnPropertyDescriptor(PublicController.prototype, "boot")
        ?.enumerable,
    ).toBe(false);
    expect(c.session).toBeNull();
  });
  it("keeps injected launch dependencies and supplies defaults", () => {
    const fetchPublished = vi.fn();
    expect(resolveLaunchDeps({ fetchPublished }).fetchPublished).toBe(
      fetchPublished,
    );
    expect(resolveLaunchDeps({}).packageRepository).toBeDefined();
  });
  it("resolves missing roots without creating storage and propagates other failures", async () => {
    expect(
      await createSoloVaultHandleSource(() => undefined).getSpecificVaultHandle(
        "v",
      ),
    ).toBeUndefined();
    const error = new Error("denied");
    const getDirectoryHandle = vi.fn().mockRejectedValue(error);
    const root = { getDirectoryHandle } as unknown as FileSystemDirectoryHandle;
    await expect(
      createSoloVaultHandleSource(() => root).getSpecificVaultHandle("v"),
    ).rejects.toBe(error);
    expect(getDirectoryHandle).toHaveBeenCalledWith("vaults", {
      create: false,
    });
  });
  it("tracks successful writes, rejected writes and result-based write errors", async () => {
    const c = controller();
    const save = vi.spyOn(c.repository, "save");
    const start = vi.fn(),
      failed = vi.fn();
    const wrapped = wrapRepositoryForWriteErrors(c.repository, start, failed);
    const value = session();
    save.mockResolvedValueOnce({ ok: true, session: value });
    await wrapped.save(0, value);
    expect(start).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    const error = new Error("write failed");
    save.mockRejectedValueOnce(error);
    await expect(wrapped.save(0, value)).rejects.toBe(error);
    expect(failed).toHaveBeenCalledWith(error);
    save.mockResolvedValueOnce({
      ok: false,
      error: new Error("revision-conflict"),
    });
    await wrapped.save(0, value);
    expect(failed).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "revision-conflict" }),
    );
  });
  it("classifies missing sessions without classifying unrelated failures", () => {
    expect(
      isMissingSessionError(new DOMException("missing", "NotFoundError")),
    ).toBe(true);
    expect(isMissingSessionError(new Error("denied"))).toBe(false);
    expect(isMissingSessionError(null)).toBe(false);
    expect(sessionKey("v", "s")).toBe("v:s");
    expect(recoverablePhaseFor(null)).toBe("idle");
    expect(recoverablePhaseFor(session())).toBe("ready");
  });
});

describe("AI guards, selectors and recovery", () => {
  it("invokes eligible providers and blocks them after AI is disabled", async () => {
    const c = controller(),
      invoke = vi.fn(async () => "reply");
    expect(await c.runGuarded(undefined, {}, invoke)).toBe("reply");
    c.policy.aiDisabled = true;
    await expect(c.runGuarded(undefined, {}, invoke)).rejects.toThrow();
    expect(invoke).toHaveBeenCalledOnce();
  });
  it("derives blocking recovery only for editable sessions", () => {
    const c = controller();
    c.manager.session = session();
    c.policy.aiDisabled = true;
    expect(c.effectiveRecovery?.kind).toBe("ai-disabled");
    c.manager.readOnly = true;
    expect(c.effectiveRecovery).toBeNull();
  });
  it("offers capabilities for local users and none for guests", () => {
    const c = controller();
    expect(c.capabilities.startNew?.available).toBe(true);
    c.guestBlocked = true;
    expect(c.capabilities).toEqual({});
  });
  it("retries the appropriate opening seed without retrying empty play drafts", async () => {
    const c = controller(),
      seed = buildSoloSurpriseSeed();
    const start = vi.spyOn(c, "runStartFlow").mockResolvedValue(true);
    c.startViewOpen = true;
    c.lastStartSeed = seed;
    await c.retryRecoveryTarget("opening");
    expect(start).toHaveBeenCalledWith(seed);
    const submit = vi.spyOn(c, "submitPlayAction");
    await c.retryRecoveryTarget("play");
    expect(submit).not.toHaveBeenCalled();
  });
  it("binds recovery handlers to their controller and awaits reload failure", async () => {
    const c = controller(),
      enable = vi.spyOn(c, "enableAi");
    const handlers = buildSoloRecoveryHandlers(c);
    handlers.onEnableAi();
    expect(enable).toHaveBeenCalledOnce();
    vi.spyOn(c, "reloadPreservingDraft").mockRejectedValue(new Error("reload"));
    await expect(handlers.onReload()).rejects.toThrow("reload");
  });
});

describe("library, lifecycle and opening", () => {
  it("loads a page and retains it if a later refresh fails", async () => {
    const c = controller();
    const list = vi
      .spyOn(c.saveStore, "listSavedAdventures")
      .mockResolvedValue({
        items: [],
        hasMore: false,
        nextCursor: null,
        continueItem: null,
        missingLastPlayed: null,
      });
    await c.refreshLibrary();
    expect(c.status).toBe("ready");
    list.mockRejectedValue(new Error("read"));
    await c.refreshLibrary();
    expect(c.status).toBe("error");
    expect(c.loadError).toContain("Unable to read");
  });
  it("boots the library after storage succeeds, and stops on storage failure", async () => {
    const c = controller(),
      refresh = vi.spyOn(c, "refreshLibrary").mockResolvedValue();
    await c.boot();
    expect(refresh).toHaveBeenCalledOnce();
    const bad = controller({
      bootstrapStorage: vi.fn().mockRejectedValue(new Error("storage")),
    });
    const blocked = vi.spyOn(bad, "refreshLibrary");
    await bad.boot();
    expect(bad.status).toBe("error");
    expect(blocked).not.toHaveBeenCalled();
  });
  it("restores drafts after taking control, but leaves drafts alone when control fails", async () => {
    const c = controller();
    c.manager.draft = "Keep this";
    vi.spyOn(c.manager, "tryTakeControl").mockImplementation(async () => {
      c.manager.draft = "";
      return true;
    });
    expect(await c.tryTakeControl()).toBe(true);
    expect(c.manager.draft).toBe("Keep this");
    vi.spyOn(c.manager, "tryTakeControl").mockResolvedValue(false);
    const restore = vi.spyOn(c, "restoreDraftSnapshot");
    expect(await c.tryTakeControl()).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });
});

describe("turns and full GM handoff", () => {
  it("submits a nonempty action and rejects an empty action", async () => {
    const c = controller();
    c.manager.session = session();
    c.manager.phase = "ready";
    const submit = vi.spyOn(c.manager, "submitAction").mockResolvedValue();
    await c.submitPlayAction("Explore");
    expect(submit).toHaveBeenCalledWith("Explore", true);
    await c.submitPlayAction(" ");
    expect(submit).toHaveBeenCalledOnce();
  });
  it("navigates with an active saved session and refuses a missing session", async () => {
    const c = controller(),
      navigate = vi.fn();
    expect((await c.switchToFullAiGm(navigate)).ok).toBe(false);
    c.manager.session = session();
    c.manager.phase = "ready";
    vi.spyOn(c.saveStore, "recordSessionOpened").mockImplementation(() => {});
    vi.spyOn(c.manager, "close").mockResolvedValue();
    expect((await c.switchToFullAiGm(navigate)).ok).toBe(true);
    expect(navigate).toHaveBeenCalledOnce();
  });
});

describe("package intake and opening", () => {
  it("updates a retried package only while its original session is current", async () => {
    const c = controller();
    c.activeSessionKey = "v:s";
    vi.spyOn(c.manager, "retryPackageCheck").mockResolvedValue(true);
    const load = vi
      .spyOn(c.manager, "loadSourcePackage")
      .mockResolvedValue(null);
    expect(await c.retryPackageCheck()).toBe(true);
    expect(load).toHaveBeenCalledOnce();
    vi.spyOn(c.manager, "retryPackageCheck").mockImplementation(async () => {
      c.activeSessionKey = "new";
      return true;
    });
    await c.retryPackageCheck();
    expect(load).toHaveBeenCalledOnce();
  });
  it("closes aborted package openings and deletes only uncommitted sessions", async () => {
    const c = controller();
    c.manager.session = session();
    const close = vi.spyOn(c.manager, "close").mockResolvedValue();
    const remove = vi.spyOn(c, "deleteUncommittedSession").mockResolvedValue();
    await c.cleanupAbortedPackageStart("vault");
    expect(close).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith("vault", "session");
    await c.cleanupAbortedPackageStart("other");
    expect(remove).toHaveBeenCalledOnce();
  });
});

describe("start forms, pending sessions, cancellation and flow", () => {
  it("reuses a surprise seed and rejects incomplete custom starts", async () => {
    const c = controller(),
      seed = buildSoloSurpriseSeed();
    c.lastStartSeed = seed;
    expect(c.resolveSurpriseSeed()).toBe(seed);
    expect(await c.startCustomAdventure()).toBe(false);
    expect(c.startError).toBeTruthy();
  });
  it("reuses a pending opening but stops if the start was cancelled", async () => {
    const c = controller(),
      seed = buildSoloSurpriseSeed(),
      identity = { vaultId: "v", sessionId: "s" };
    vi.spyOn(c, "tryReusePendingOpening").mockResolvedValue(identity);
    expect(
      await c.ensurePendingSession(seed, 0, new AbortController().signal),
    ).toEqual(identity);
    c.startToken = 1;
    expect(
      await c.ensurePendingSession(seed, 0, new AbortController().signal),
    ).toBeNull();
  });
  it("discards uncommitted cancelled starts, but preserves committed ones", async () => {
    const c = controller(),
      seed = buildSoloSurpriseSeed(),
      identity = { vaultId: "vault", sessionId: "session" };
    const value = session();
    vi.spyOn(c.repository, "load").mockResolvedValue({
      condition: "normal",
      session: value,
    });
    const discard = vi.spyOn(c, "deleteUncommittedSession").mockResolvedValue();
    await c.reconcileCancelledStart(seed, identity, "user");
    expect(discard).toHaveBeenCalledOnce();
    vi.spyOn(c, "hasCommittedOpening").mockReturnValue(true);
    const finalize = vi
      .spyOn(c, "finalizeCommittedOnCancel")
      .mockResolvedValue();
    await c.reconcileCancelledStart(seed, identity, "user");
    expect(finalize).toHaveBeenCalledOnce();
    expect(discard).toHaveBeenCalledOnce();
  });
  it("finalizes a committed opening and reconciles cancellation after settings initialization", async () => {
    const c = controller(),
      seed = buildSoloSurpriseSeed();
    vi.spyOn(c, "ensurePendingSession").mockResolvedValue({
      vaultId: "vault",
      sessionId: "session",
    });
    vi.spyOn(c, "hasCommittedOpening").mockReturnValue(true);
    const finalize = vi
      .spyOn(c, "finalizeCommittedOpening")
      .mockResolvedValue(true);
    expect(
      await c.executeStartFlow(seed, 0, new AbortController().signal),
    ).toBe(true);
    expect(finalize).toHaveBeenCalledOnce();
    c.settingsInitSucceeded = false;
    vi.spyOn(c, "ensureSettingsBeforeAction").mockImplementation(async () => {
      c.startToken++;
    });
    const reconcile = vi
      .spyOn(c, "reconcileCancelledStart")
      .mockResolvedValue();
    expect(
      await c.executeStartFlow(seed, 0, new AbortController().signal),
    ).toBe(false);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledOnce();
  });
});
