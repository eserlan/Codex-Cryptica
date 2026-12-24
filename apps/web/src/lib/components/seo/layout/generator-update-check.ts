import {
  browser as appBrowser,
  dev as appDev,
  version as appVersion,
} from "$app/env";
import { basePath } from "#lib/utils/base-path.js";

export const VERSION_POLL_INTERVAL_MS = 5 * 60 * 1000;
export const VERSION_CHECK_COOLDOWN_MS = 60 * 1000;

function getVersionEndpoint(): string {
  return `${basePath()}/_app/version.json`;
}

export interface FetchVersionUpdateOptions {
  currentVersion: string;
  versionUrl?: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

export interface VersionUpdateWatcherOptions {
  currentVersion?: string;
  versionUrl?: string;
  fetchFn?: typeof fetch;
  browser?: boolean;
  document?: Document | null;
  window?: Window | null;
  navigator?: Pick<Navigator, "onLine" | "webdriver"> | null;
  now?: () => number;
  isDev?: boolean;
  pollIntervalMs?: number;
  cooldownMs?: number;
  setIntervalFn?: (
    fn: () => void,
    ms: number,
  ) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
  onUpdateAvailable: () => void;
}

export interface VersionUpdateWatcher {
  checkIfEligible: () => Promise<boolean>;
  destroy: () => void;
}

/** Validates that a remote `/_app/version.json` payload carries a different non-empty version string. */
export function isNewerVersionPayload(
  payload: unknown,
  currentVersion: string,
): boolean {
  if (
    typeof currentVersion !== "string" ||
    currentVersion.trim().length === 0
  ) {
    return false;
  }
  if (payload === null || typeof payload !== "object") {
    return false;
  }
  const remoteVersion = (payload as { version?: unknown }).version;
  return (
    typeof remoteVersion === "string" &&
    remoteVersion.trim().length > 0 &&
    remoteVersion !== currentVersion
  );
}

/** Fetches `/_app/version.json` without caching and returns true only when a newer version is confirmed. */
export async function fetchVersionUpdate(
  options: FetchVersionUpdateOptions,
): Promise<boolean> {
  if (options.currentVersion.trim().length === 0) {
    return false;
  }
  const fetchImpl = options.fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return false;
  }

  const versionUrl = options.versionUrl ?? getVersionEndpoint();
  try {
    const response = await fetchImpl(versionUrl, {
      cache: "no-store",
      headers: { "cache-control": "no-cache" },
      signal: options.signal,
    });
    if (!response.ok) {
      return false;
    }
    const payload: unknown = await response.json();
    return isNewerVersionPayload(payload, options.currentVersion);
  } catch {
    return false;
  }
}

const NOOP_WATCHER: VersionUpdateWatcher = {
  checkIfEligible: async () => false,
  destroy: () => {},
};

interface WatcherEnv {
  currentVersion: string;
  doc: Document;
  win: Window;
  nav: Pick<Navigator, "onLine" | "webdriver"> | null;
}

function resolveOptional<T>(value: T | undefined, fallback: () => T): T {
  return value !== undefined ? value : fallback();
}

function getDefaultNavigator(): Pick<Navigator, "onLine" | "webdriver"> | null {
  return typeof globalThis.navigator !== "undefined"
    ? globalThis.navigator
    : null;
}

function getDefaultDocument(): Document | null {
  return typeof globalThis.document !== "undefined"
    ? globalThis.document
    : null;
}

function getDefaultWindow(): Window | null {
  return typeof globalThis.window !== "undefined" ? globalThis.window : null;
}

function resolveWatcherEnv(
  options: VersionUpdateWatcherOptions,
): WatcherEnv | null {
  const isBrowser = options.browser ?? Boolean(appBrowser);
  const isDev = options.isDev ?? Boolean(appDev);
  const currentVersion =
    options.currentVersion ??
    (typeof appVersion === "string" ? appVersion : "");
  if (!isBrowser || isDev || currentVersion.trim().length === 0) {
    return null;
  }

  const nav = resolveOptional(options.navigator, getDefaultNavigator);
  const doc = resolveOptional(options.document, getDefaultDocument);
  const win = resolveOptional(options.window, getDefaultWindow);
  if (nav?.webdriver === true || !doc || !win) {
    return null;
  }

  return { currentVersion, doc, win, nav };
}

interface WatcherState {
  destroyed: boolean;
  detected: boolean;
  lastCheckedAt: number;
  intervalId: ReturnType<typeof setInterval> | null;
  inFlight: Promise<boolean> | null;
  activeController: AbortController | null;
}

function canExecuteCheck(
  state: WatcherState,
  env: WatcherEnv,
  enforceCooldown: boolean,
  cooldownMs: number,
  nowMs: number,
): boolean {
  if (state.destroyed || state.detected) return false;
  if (env.doc.visibilityState === "hidden") return false;
  if (env.nav?.onLine === false) return false;
  if (enforceCooldown && nowMs - state.lastCheckedAt < cooldownMs) return false;
  return true;
}

function createAbortController(): AbortController | null {
  return typeof AbortController !== "undefined" ? new AbortController() : null;
}

function resolveVersionUrl(versionUrl?: string): string {
  return versionUrl ?? getVersionEndpoint();
}

function defaultSetInterval(
  fn: () => void,
  ms: number,
): ReturnType<typeof setInterval> {
  return globalThis.setInterval(fn, ms);
}

function defaultClearInterval(id: ReturnType<typeof setInterval>): void {
  globalThis.clearInterval(id);
}

/**
 * Watches for newer deployed client versions on visible, online public generator tabs
 * and stops permanently once an update is detected or destroyed.
 */
export function createVersionUpdateWatcher(
  options: VersionUpdateWatcherOptions,
): VersionUpdateWatcher {
  const env = resolveWatcherEnv(options);
  if (!env) {
    return NOOP_WATCHER;
  }

  const versionUrl = resolveVersionUrl(options.versionUrl);
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const pollIntervalMs = options.pollIntervalMs ?? VERSION_POLL_INTERVAL_MS;
  const cooldownMs = options.cooldownMs ?? VERSION_CHECK_COOLDOWN_MS;
  const setIntervalFn = options.setIntervalFn ?? defaultSetInterval;
  const clearIntervalFn = options.clearIntervalFn ?? defaultClearInterval;

  const state: WatcherState = {
    destroyed: false,
    detected: false,
    lastCheckedAt: now(),
    intervalId: null,
    inFlight: null,
    activeController: null,
  };

  const stopTimer = () => {
    if (state.intervalId !== null) {
      clearIntervalFn(state.intervalId);
      state.intervalId = null;
    }
  };

  const startTimer = () => {
    if (state.destroyed || state.detected || state.intervalId !== null) return;
    if (env.doc.visibilityState === "hidden") return;
    state.intervalId = setIntervalFn(() => {
      void runCheck(false);
    }, pollIntervalMs);
  };

  const cleanup = () => {
    stopTimer();
    env.doc.removeEventListener("visibilitychange", handleVisibilityChange);
    env.win.removeEventListener("pageshow", handlePageShow);
  };

  const runCheck = (enforceCooldown: boolean): Promise<boolean> => {
    if (state.inFlight && !state.destroyed && !state.detected) {
      return state.inFlight;
    }
    if (!canExecuteCheck(state, env, enforceCooldown, cooldownMs, now())) {
      return Promise.resolve(false);
    }

    const controller = createAbortController();
    state.activeController = controller;
    state.lastCheckedAt = now();

    const pending = fetchVersionUpdate({
      currentVersion: env.currentVersion,
      versionUrl,
      fetchFn,
      signal: controller?.signal,
    })
      .then((isNewer) => {
        if (state.destroyed || state.detected || controller?.signal.aborted) {
          return false;
        }
        if (isNewer) {
          state.detected = true;
          cleanup();
          options.onUpdateAvailable();
        }
        return isNewer;
      })
      .finally(() => {
        if (state.activeController === controller)
          state.activeController = null;
        if (state.inFlight === pending) state.inFlight = null;
      });

    state.inFlight = pending;
    return pending;
  };

  function handleVisibilityChange() {
    if (env!.doc.visibilityState === "hidden") {
      stopTimer();
      return;
    }
    startTimer();
    void runCheck(true);
  }

  function handlePageShow(event: Event) {
    if (!(event as PageTransitionEvent).persisted) return;
    startTimer();
    void runCheck(true);
  }

  env.doc.addEventListener("visibilitychange", handleVisibilityChange);
  env.win.addEventListener("pageshow", handlePageShow);
  startTimer();

  return {
    checkIfEligible: () => runCheck(true),
    destroy: () => {
      if (state.destroyed) return;
      state.destroyed = true;
      state.activeController?.abort();
      state.activeController = null;
      cleanup();
    },
  };
}
