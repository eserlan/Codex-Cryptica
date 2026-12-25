/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/env", () => ({
  browser: true,
  dev: false,
  version: "build-1",
}));

vi.mock("#lib/utils/base-path.js", () => ({
  basePath: () => "",
}));

import {
  VERSION_CHECK_COOLDOWN_MS,
  VERSION_POLL_INTERVAL_MS,
  createVersionUpdateWatcher,
  fetchVersionUpdate,
  isNewerVersionPayload,
} from "./generator-update-check";

describe("isNewerVersionPayload", () => {
  it("returns true only for a valid non-empty string version differing from currentVersion", () => {
    expect(isNewerVersionPayload({ version: "1797802865762" }, "build-1")).toBe(
      true,
    );
  });

  it("returns false when version matches currentVersion or currentVersion is empty", () => {
    expect(isNewerVersionPayload({ version: "build-1" }, "build-1")).toBe(
      false,
    );
    expect(isNewerVersionPayload({ version: "build-2" }, "")).toBe(false);
    expect(isNewerVersionPayload({ version: "build-2" }, "   ")).toBe(false);
  });

  it.each([
    null,
    undefined,
    "build-2",
    123,
    [],
    {},
    { version: "" },
    { version: "   " },
    { version: 123 },
    { version: null },
  ])("rejects malformed or empty payload %j", (payload) => {
    expect(isNewerVersionPayload(payload, "build-1")).toBe(false);
  });
});

describe("fetchVersionUpdate", () => {
  it("fetches with no-store cache mode and detects a newer version", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: "build-2" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await fetchVersionUpdate({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
    });

    expect(result).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(
      "/_app/version.json",
      expect.objectContaining({
        cache: "no-store",
        headers: { "cache-control": "no-cache" },
      }),
    );
  });

  it("returns false silently for identical version, HTTP errors, HTML SPA fallback, and network failures", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ version: "build-1" }), {
              status: 200,
            }),
          ),
        }),
      ).resolves.toBe(false);

      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi.fn().mockResolvedValue(new Response("", { status: 404 })),
        }),
      ).resolves.toBe(false);

      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi.fn().mockResolvedValue(new Response("", { status: 503 })),
        }),
      ).resolves.toBe(false);

      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi.fn().mockResolvedValue(
            new Response("<!doctype html><html></html>", {
              status: 200,
              headers: { "content-type": "text/html" },
            }),
          ),
        }),
      ).resolves.toBe(false);

      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi
            .fn()
            .mockResolvedValue(new Response("{}", { status: 200 })),
        }),
      ).resolves.toBe(false);

      await expect(
        fetchVersionUpdate({
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        }),
      ).resolves.toBe(false);

      const emptyVersionFetch = vi.fn();
      await expect(
        fetchVersionUpdate({
          currentVersion: "",
          versionUrl: "/_app/version.json",
          fetchFn: emptyVersionFetch,
        }),
      ).resolves.toBe(false);
      expect(emptyVersionFetch).not.toHaveBeenCalled();

      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});

describe("createVersionUpdateWatcher", () => {
  let visibilityState: DocumentVisibilityState;
  let nowMs: number;
  let doc: Document;
  let win: Window;

  beforeEach(() => {
    vi.useFakeTimers();
    visibilityState = "visible";
    nowMs = 1_000_000;
    doc = document;
    win = window;
    Object.defineProperty(doc, "visibilityState", {
      configurable: true,
      get: () => visibilityState,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setVisibility(next: DocumentVisibilityState) {
    visibilityState = next;
    doc.dispatchEvent(new Event("visibilitychange"));
  }

  it("emits zero requests on cold load and suppresses watcher in dev, SSR, webdriver, or empty version", async () => {
    const fetchFn = vi.fn();
    const onUpdateAvailable = vi.fn();

    for (const override of [
      { isDev: true },
      { browser: false },
      { currentVersion: "" },
      { navigator: { onLine: true, webdriver: true } },
    ]) {
      const watcher = createVersionUpdateWatcher({
        currentVersion: "build-1",
        versionUrl: "/_app/version.json",
        fetchFn,
        document: doc,
        window: win,
        navigator: { onLine: true, webdriver: false },
        isDev: false,
        browser: true,
        now: () => nowMs,
        onUpdateAvailable,
        ...override,
      });

      nowMs += VERSION_POLL_INTERVAL_MS;
      vi.advanceTimersByTime(VERSION_POLL_INTERVAL_MS);
      setVisibility("visible");
      await watcher.checkIfEligible();
      watcher.destroy();
    }

    expect(fetchFn).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it("skips checks while offline", async () => {
    const fetchFn = vi.fn();
    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: false, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable: vi.fn(),
    });

    nowMs += VERSION_CHECK_COOLDOWN_MS + 1;
    await expect(watcher.checkIfEligible()).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    watcher.destroy();
  });

  it("pauses polling when hidden and enforces cooldown on visibilitychange", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ version: "build-1" }), { status: 200 }),
      );
    const onUpdateAvailable = vi.fn();

    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: true, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable,
    });

    // Cold load: zero requests
    expect(fetchFn).not.toHaveBeenCalled();

    // Hide tab and advance past multiple poll intervals: zero requests
    setVisibility("hidden");
    nowMs += VERSION_POLL_INTERVAL_MS * 2;
    await vi.advanceTimersByTimeAsync(VERSION_POLL_INTERVAL_MS * 2);
    expect(fetchFn).not.toHaveBeenCalled();

    // Return to visible after cooldown: triggers 1 check
    setVisibility("visible");
    await vi.runAllTicks();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Immediate hide/show within cooldown: throttled
    nowMs += VERSION_CHECK_COOLDOWN_MS - 1_000;
    setVisibility("hidden");
    setVisibility("visible");
    await vi.runAllTicks();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Advancing poll interval while visible triggers another check
    nowMs += VERSION_POLL_INTERVAL_MS;
    await vi.advanceTimersByTimeAsync(VERSION_POLL_INTERVAL_MS);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(onUpdateAvailable).not.toHaveBeenCalled();

    watcher.destroy();
  });

  it("checks on bfcache pageshow (persisted: true) and ignores non-persisted pageshow", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ version: "build-1" }), { status: 200 }),
      );

    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: true, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable: vi.fn(),
    });

    nowMs += VERSION_CHECK_COOLDOWN_MS + 1;
    const nonPersisted = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(nonPersisted, "persisted", { value: false });
    win.dispatchEvent(nonPersisted);
    await vi.runAllTicks();
    expect(fetchFn).not.toHaveBeenCalled();

    const persisted = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(persisted, "persisted", { value: true });
    win.dispatchEvent(persisted);
    await vi.runAllTicks();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    watcher.destroy();
  });

  it("deduplicates concurrent in-flight checks", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: true, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable: vi.fn(),
    });

    nowMs += VERSION_CHECK_COOLDOWN_MS + 1;
    const first = watcher.checkIfEligible();
    const second = watcher.checkIfEligible();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(JSON.stringify({ version: "build-1" }), { status: 200 }),
    );
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);

    watcher.destroy();
  });

  it("aborts in-flight fetch on destroy and never fires onUpdateAvailable afterward", async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveFetch!: (res: Response) => void;
    const fetchFn = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    });
    const onUpdateAvailable = vi.fn();

    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: true, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable,
    });

    nowMs += VERSION_CHECK_COOLDOWN_MS + 1;
    const pending = watcher.checkIfEligible();
    expect(capturedSignal?.aborted).toBe(false);

    watcher.destroy();
    expect(capturedSignal?.aborted).toBe(true);

    resolveFetch(
      new Response(JSON.stringify({ version: "build-2" }), { status: 200 }),
    );
    await expect(pending).resolves.toBe(false);
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it("stops polling and removes listeners permanently once an update is detected", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ version: "build-2" }), { status: 200 }),
      );
    const onUpdateAvailable = vi.fn();

    const watcher = createVersionUpdateWatcher({
      currentVersion: "build-1",
      versionUrl: "/_app/version.json",
      fetchFn,
      document: doc,
      window: win,
      navigator: { onLine: true, webdriver: false },
      isDev: false,
      browser: true,
      now: () => nowMs,
      onUpdateAvailable,
    });

    nowMs += VERSION_POLL_INTERVAL_MS;
    await vi.advanceTimersByTimeAsync(VERSION_POLL_INTERVAL_MS);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);

    // Subsequent events, intervals, and manual checks must not fetch again
    nowMs += VERSION_POLL_INTERVAL_MS * 2;
    await vi.advanceTimersByTimeAsync(VERSION_POLL_INTERVAL_MS * 2);
    setVisibility("hidden");
    setVisibility("visible");
    await expect(watcher.checkIfEligible()).resolves.toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);

    watcher.destroy();
  });
});
