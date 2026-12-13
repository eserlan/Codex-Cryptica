import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VAULT_MIRROR_LOCK_PREFIX,
  vaultMirrorLockName,
  withVaultMirrorLock,
  type VaultLockFn,
} from "../src/index";

describe("withVaultMirrorLock", () => {
  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "navigator",
  );

  afterEach(() => {
    if (originalNavigatorDescriptor) {
      Object.defineProperty(
        globalThis,
        "navigator",
        originalNavigatorDescriptor,
      );
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }
    vi.restoreAllMocks();
  });

  it("formats lock names with VAULT_MIRROR_LOCK_PREFIX", () => {
    expect(VAULT_MIRROR_LOCK_PREFIX).toBe("codex-folder-mirror:");
    expect(vaultMirrorLockName("vault-42")).toBe(
      "codex-folder-mirror:vault-42",
    );
  });

  it("matches the VaultLockFn signature", async () => {
    const lockFn: VaultLockFn = withVaultMirrorLock;
    const result = await lockFn("vault-1", async () => "ok");
    expect(result).toBe("ok");
  });

  it("serializes concurrent operations on the same vault via fallback promise queue", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });

    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withVaultMirrorLock("vault-same", async () => {
      events.push("first:start");
      await firstGate;
      events.push("first:end");
      return 1;
    });

    const second = withVaultMirrorLock("vault-same", async () => {
      events.push("second:start");
      events.push("second:end");
      return 2;
    });

    // Give microtasks a chance to run; second must not start before first releases.
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(["first:start"]);

    releaseFirst();
    const [r1, r2] = await Promise.all([first, second]);
    expect(r1).toBe(1);
    expect(r2).toBe(2);
    expect(events).toEqual([
      "first:start",
      "first:end",
      "second:start",
      "second:end",
    ]);
  });

  it("continues queue when an earlier locked operation rejects", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });

    const failing = withVaultMirrorLock("vault-err", async () => {
      throw new Error("boom");
    });

    await expect(failing).rejects.toThrow("boom");

    const succeeding = await withVaultMirrorLock(
      "vault-err",
      async () => "recovered",
    );
    expect(succeeding).toBe("recovered");
  });

  it("runs operations on different vaults in parallel", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });

    const events: string[] = [];
    let releaseA!: () => void;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    const opA = withVaultMirrorLock("vault-a", async () => {
      events.push("a:start");
      await gateA;
      events.push("a:end");
    });

    const opB = withVaultMirrorLock("vault-b", async () => {
      events.push("b:start");
      events.push("b:end");
    });

    await opB;
    expect(events).toEqual(["a:start", "b:start", "b:end"]);

    releaseA();
    await opA;
    expect(events).toEqual(["a:start", "b:start", "b:end", "a:end"]);
  });

  it("delegates to navigator.locks.request when available", async () => {
    const requestMock = vi.fn(
      async (_name: string, callback: () => Promise<unknown>) => callback(),
    );
    Object.defineProperty(globalThis, "navigator", {
      value: {
        locks: {
          request: requestMock,
        },
      },
      configurable: true,
    });

    const result = await withVaultMirrorLock("vault-nav", async () => 99);
    expect(result).toBe(99);
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock.mock.calls[0]?.[0]).toBe(
      "codex-folder-mirror:vault-nav",
    );
  });
});
