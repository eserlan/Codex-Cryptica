import { describe, expect, it, vi } from "vitest";
import {
  isVaultWriteLockTimeoutError,
  vaultWriteLockName,
  VaultWriteLockTimeoutError,
  withVaultWriteLock,
} from "./chat-bridge-vault-lock";

describe("withVaultWriteLock", () => {
  it("builds deterministic per-vault lock names", () => {
    expect(vaultWriteLockName("vault-a")).toBe("codex-vault-write:vault-a");
  });

  it("rejects empty vaultId", async () => {
    await expect(withVaultWriteLock("   ", async () => 1)).rejects.toThrow(
      /vaultId is required/,
    );
  });

  it("serializes concurrent operations on the same vaultId without navigator.locks", async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withVaultWriteLock(
      "vault-same",
      async () => {
        events.push("first:start");
        await firstGate;
        events.push("first:end");
        return "one";
      },
      { locks: null },
    );

    const second = withVaultWriteLock(
      "vault-same",
      async () => {
        events.push("second:start");
        events.push("second:end");
        return "two";
      },
      { locks: null },
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["first:start"]);

    releaseFirst();
    await expect(Promise.all([first, second])).resolves.toEqual(["one", "two"]);
    expect(events).toEqual([
      "first:start",
      "first:end",
      "second:start",
      "second:end",
    ]);
  });

  it("runs operations for distinct vaultIds concurrently", async () => {
    const active = new Set<string>();
    let bothConcurrent = false;
    let releaseA!: () => void;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    const opA = withVaultWriteLock(
      "vault-a",
      async () => {
        active.add("vault-a");
        await gateA;
        active.delete("vault-a");
        return "a";
      },
      { locks: null },
    );

    const opB = withVaultWriteLock(
      "vault-b",
      async () => {
        active.add("vault-b");
        bothConcurrent = active.has("vault-a") && active.has("vault-b");
        active.delete("vault-b");
        return "b";
      },
      { locks: null },
    );

    await expect(opB).resolves.toBe("b");
    expect(bothConcurrent).toBe(true);
    releaseA();
    await expect(opA).resolves.toBe("a");
  });

  it("throws VaultWriteLockTimeoutError (code: lock_timeout) and preserves queue safety when fallback lock times out", async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const events: string[] = [];

    const first = withVaultWriteLock(
      "vault-timeout",
      async () => {
        events.push("first:start");
        await gate;
        events.push("first:end");
        return "done";
      },
      { locks: null, timeoutMs: 500 },
    );

    const timedOutFn = vi.fn(async () => "never");
    const second = withVaultWriteLock("vault-timeout", timedOutFn, {
      locks: null,
      timeoutMs: 25,
    });

    const secondRejection = await second.catch((err) => err);
    expect(secondRejection).toBeInstanceOf(VaultWriteLockTimeoutError);
    expect(isVaultWriteLockTimeoutError(secondRejection)).toBe(true);
    expect((secondRejection as VaultWriteLockTimeoutError).code).toBe(
      "lock_timeout",
    );
    expect(timedOutFn).not.toHaveBeenCalled();

    // A third waiter must still wait until `first` finishes before running.
    const third = withVaultWriteLock(
      "vault-timeout",
      async () => {
        events.push("third:run");
        return "third";
      },
      { locks: null, timeoutMs: 500 },
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["first:start"]);

    releaseFirst();
    await expect(first).resolves.toBe("done");
    await expect(third).resolves.toBe("third");
    expect(events).toEqual(["first:start", "first:end", "third:run"]);
  });

  it("uses navigator.locks with codex-vault-write:<vaultId> and aborts on timeout", async () => {
    const heldByVault = new Map<string, Promise<void>>();
    const request = vi.fn(
      (
        name: string,
        options: LockOptions,
        callback: (lock: Lock | null) => Promise<unknown>,
      ) => {
        const prev = heldByVault.get(name) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((r) => {
          release = r;
        });
        heldByVault.set(name, gate);

        const signal = options.signal;
        return (async () => {
          if (signal?.aborted) {
            release();
            throw new DOMException("Aborted", "AbortError");
          }
          try {
            await new Promise<void>((resolve, reject) => {
              const onAbort = () =>
                reject(new DOMException("Aborted", "AbortError"));
              signal?.addEventListener("abort", onAbort, { once: true });
              void prev.finally(() => {
                signal?.removeEventListener("abort", onAbort);
                if (signal?.aborted) {
                  reject(new DOMException("Aborted", "AbortError"));
                } else {
                  resolve();
                }
              });
            });
            return await callback({ name, mode: "exclusive" } as Lock);
          } finally {
            release();
          }
        })();
      },
    );

    let releaseHolder!: () => void;
    const holderGate = new Promise<void>((r) => {
      releaseHolder = r;
    });
    const holder = withVaultWriteLock(
      "vault-web",
      async () => {
        await holderGate;
        return "held";
      },
      { locks: { request } as unknown as LockManager, timeoutMs: 500 },
    );

    const waiterFn = vi.fn(async () => "waited");
    const waiter = withVaultWriteLock("vault-web", waiterFn, {
      locks: { request } as unknown as LockManager,
      timeoutMs: 25,
    });

    await expect(waiter).rejects.toMatchObject({ code: "lock_timeout" });
    expect(waiterFn).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      "codex-vault-write:vault-web",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
      expect.any(Function),
    );

    releaseHolder();
    await expect(holder).resolves.toBe("held");
  });
});
