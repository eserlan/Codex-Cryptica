import { vi } from "vitest";

export interface FakeWebLocksHandle {
  held: Set<string>;
  requestedNames: string[];
  request: ReturnType<typeof vi.fn>;
  restore: () => void;
}

/**
 * Installs an in-memory per-name exclusive `navigator.locks` shim for tests
 * that exercise cross-context Web Lock coordination in Node/jsdom.
 */
export function installFakeWebLocks(opts?: {
  onRequest?: (name: string, options?: LockOptions) => void;
  abortOnRequest?: boolean;
}): FakeWebLocksHandle {
  const queues = new Map<string, Promise<void>>();
  const held = new Set<string>();
  const requestedNames: string[] = [];
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    globalThis.navigator,
    "locks",
  );

  const request = vi.fn(
    async <T>(
      name: string,
      optionsOrCallback: LockOptions | ((lock: Lock | null) => Promise<T>),
      maybeCallback?: (lock: Lock | null) => Promise<T>,
    ): Promise<T> => {
      const lockOptions =
        typeof optionsOrCallback === "function" ? undefined : optionsOrCallback;
      const callback =
        typeof optionsOrCallback === "function"
          ? optionsOrCallback
          : maybeCallback!;
      requestedNames.push(name);
      opts?.onRequest?.(name, lockOptions);
      if (opts?.abortOnRequest) {
        throw new DOMException("Lock request aborted", "AbortError");
      }
      if (lockOptions?.ifAvailable && held.has(name)) {
        return callback(null);
      }
      const prev = queues.get(name) ?? Promise.resolve();
      let release!: () => void;
      const current = new Promise<void>((resolve) => {
        release = resolve;
      });
      queues.set(name, current);
      await prev;
      held.add(name);
      try {
        return await callback({ name, mode: "exclusive" } as Lock);
      } finally {
        held.delete(name);
        if (queues.get(name) === current) queues.delete(name);
        release();
      }
    },
  );

  Object.defineProperty(globalThis.navigator, "locks", {
    configurable: true,
    value: { request },
  });

  const restore = () => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis.navigator, "locks", originalDescriptor);
    } else {
      delete (globalThis.navigator as { locks?: unknown }).locks;
    }
  };

  return { held, requestedNames, request, restore };
}
