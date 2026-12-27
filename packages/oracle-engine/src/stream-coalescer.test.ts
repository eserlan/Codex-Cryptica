import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  StreamUpdateCoalescer,
  systemFrameScheduler,
  type FrameHandle,
  type FrameScheduler,
} from "./stream-coalescer";

function createManualScheduler() {
  let nextHandle = 1;
  const callbacks = new Map<FrameHandle, () => void>();

  const scheduler: FrameScheduler = {
    schedule: vi.fn((cb: () => void) => {
      const handle = nextHandle++;
      callbacks.set(handle, cb);
      return handle;
    }),
    cancel: vi.fn((handle: FrameHandle) => {
      callbacks.delete(handle);
    }),
  };

  return {
    scheduler,
    pendingHandles: () => callbacks.size,
    flushNextFrame: () => {
      const first = callbacks.entries().next();
      if (first.done) return false;
      const [handle, cb] = first.value;
      callbacks.delete(handle);
      cb();
      return true;
    },
  };
}

describe("StreamUpdateCoalescer", () => {
  it("coalesces multiple patches for the same id within one frame", () => {
    const manual = createManualScheduler();
    const flushes: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const coalescer = new StreamUpdateCoalescer<{
      content: string;
      cue?: string;
    }>((id, patch) => {
      flushes.push({ id, patch });
    }, manual.scheduler);

    coalescer.enqueue("m1", { content: "Hel", cue: "spark" });
    coalescer.enqueue("m1", { content: "Hello" });
    coalescer.enqueue("m1", { content: "Hello world" });

    expect(manual.scheduler.schedule).toHaveBeenCalledTimes(1);
    expect(flushes).toHaveLength(0);
    expect(coalescer.hasPending("m1")).toBe(true);

    manual.flushNextFrame();

    expect(flushes).toEqual([
      { id: "m1", patch: { content: "Hello world", cue: "spark" } },
    ]);
    expect(coalescer.hasPending()).toBe(false);
  });

  it("coalesces multiple distinct ids into one scheduled frame", () => {
    const manual = createManualScheduler();
    const flushes: Array<{ id: string; patch: { content?: string } }> = [];
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      (id, patch) => flushes.push({ id, patch }),
      manual.scheduler,
    );

    coalescer.enqueue("m1", { content: "a" });
    coalescer.enqueue("m2", { content: "x" });
    coalescer.enqueue("m1", { content: "ab" });

    expect(manual.scheduler.schedule).toHaveBeenCalledTimes(1);
    manual.flushNextFrame();

    expect(flushes).toEqual([
      { id: "m1", patch: { content: "ab" } },
      { id: "m2", patch: { content: "x" } },
    ]);
  });

  it("isolates enqueued patches from subsequent external mutation", () => {
    const manual = createManualScheduler();
    const flushes: Array<{ id: string; patch: { content?: string } }> = [];
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      (id, patch) => flushes.push({ id, patch }),
      manual.scheduler,
    );

    const patch = { content: "first" };
    coalescer.enqueue("m1", patch);
    patch.content = "mutated-externally";

    coalescer.flush("m1");

    expect(flushes).toEqual([{ id: "m1", patch: { content: "first" } }]);
  });

  it("flushes a specific id immediately and keeps the frame if others remain", () => {
    const manual = createManualScheduler();
    const flushes: Array<{ id: string; patch: { content?: string } }> = [];
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      (id, patch) => flushes.push({ id, patch }),
      manual.scheduler,
    );

    coalescer.enqueue("m1", { content: "one" });
    coalescer.enqueue("m2", { content: "two" });

    coalescer.flush("m1");
    expect(flushes).toEqual([{ id: "m1", patch: { content: "one" } }]);
    expect(manual.scheduler.cancel).not.toHaveBeenCalled();
    expect(coalescer.hasPending("m2")).toBe(true);

    coalescer.flush("m2");
    expect(flushes).toEqual([
      { id: "m1", patch: { content: "one" } },
      { id: "m2", patch: { content: "two" } },
    ]);
    expect(manual.scheduler.cancel).toHaveBeenCalledTimes(1);
    expect(manual.pendingHandles()).toBe(0);

    // No-op on missing id
    coalescer.flush("missing");
    expect(flushes).toHaveLength(2);
  });

  it("cancels a specific id or all pending updates and aborts scheduled frame", () => {
    const manual = createManualScheduler();
    const onFlush = vi.fn();
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      onFlush,
      manual.scheduler,
    );

    coalescer.enqueue("m1", { content: "drop" });
    coalescer.enqueue("m2", { content: "keep" });

    coalescer.cancel("m1");
    expect(coalescer.hasPending("m1")).toBe(false);
    expect(manual.scheduler.cancel).not.toHaveBeenCalled();

    manual.flushNextFrame();
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledWith("m2", { content: "keep" });

    coalescer.enqueue("m3", { content: "abort" });
    coalescer.cancel();
    expect(manual.scheduler.cancel).toHaveBeenCalledTimes(1);
    expect(coalescer.hasPending()).toBe(false);
    expect(manual.flushNextFrame()).toBe(false);
    expect(onFlush).toHaveBeenCalledTimes(1);
  });

  it("handles synchronous FrameScheduler without wedging future frames", () => {
    const flushes: string[] = [];
    const syncScheduler: FrameScheduler = {
      schedule: (cb) => {
        cb();
        return 42;
      },
      cancel: vi.fn(),
    };
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      (_id, patch) => {
        if (patch.content) flushes.push(patch.content);
      },
      syncScheduler,
    );

    coalescer.enqueue("m1", { content: "chunk-1" });
    coalescer.enqueue("m1", { content: "chunk-2" });

    expect(flushes).toEqual(["chunk-1", "chunk-2"]);
    expect(coalescer.hasPending()).toBe(false);
  });

  it("remains resilient when onFlush or scheduler.schedule throws", () => {
    const manual = createManualScheduler();
    let shouldThrow = true;
    const delivered: string[] = [];
    const coalescer = new StreamUpdateCoalescer<{ content: string }>(
      (id, patch) => {
        if (shouldThrow && id === "m1") {
          throw new Error("flush failure");
        }
        delivered.push(`${id}:${patch.content}`);
      },
      manual.scheduler,
    );

    coalescer.enqueue("m1", { content: "bad" });
    coalescer.enqueue("m2", { content: "good" });

    expect(() => coalescer.flush()).toThrow("flush failure");
    // Remaining entries still flushed and queue is clean
    expect(delivered).toEqual(["m2:good"]);
    expect(coalescer.hasPending()).toBe(false);

    // Subsequent updates recover cleanly
    shouldThrow = false;
    coalescer.enqueue("m1", { content: "recovered" });
    manual.flushNextFrame();
    expect(delivered).toEqual(["m2:good", "m1:recovered"]);

    // Throwing scheduler resets schedulePending cleanly
    const flakyScheduler: FrameScheduler = {
      schedule: vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error("rAF unavailable");
        })
        .mockImplementation((cb) => {
          cb();
          return 1;
        }),
      cancel: vi.fn(),
    };
    const flakyCoalescer = new StreamUpdateCoalescer<{ content: string }>(
      (id, patch) => delivered.push(`${id}:${patch.content}`),
      flakyScheduler,
    );

    expect(() => flakyCoalescer.enqueue("m3", { content: "first" })).toThrow(
      "rAF unavailable",
    );
    flakyCoalescer.enqueue("m3", { content: "second" });
    expect(delivered).toContain("m3:second");
  });
});

describe("systemFrameScheduler", () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it("falls back to 16ms setTimeout / clearTimeout when requestAnimationFrame is undefined", () => {
    (globalThis as any).requestAnimationFrame = undefined;
    (globalThis as any).cancelAnimationFrame = undefined;

    const cb = vi.fn();
    const handle = systemFrameScheduler.schedule(cb);
    vi.advanceTimersByTime(15);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);

    const cb2 = vi.fn();
    const handle2 = systemFrameScheduler.schedule(cb2);
    systemFrameScheduler.cancel(handle2);
    vi.advanceTimersByTime(20);
    expect(cb2).not.toHaveBeenCalled();
    expect(handle).toBeDefined();
  });

  it("uses requestAnimationFrame and cancelAnimationFrame when defined", () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let seq = 100;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = ++seq;
      rafCallbacks.set(id, cb);
      return id;
    });
    globalThis.cancelAnimationFrame = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    const cb = vi.fn();
    const handle = systemFrameScheduler.schedule(cb);
    expect(globalThis.requestAnimationFrame).toHaveBeenCalledTimes(1);
    const rafCb = rafCallbacks.get(handle as number);
    rafCallbacks.delete(handle as number);
    rafCb?.(16);
    expect(cb).toHaveBeenCalledTimes(1);

    const cb2 = vi.fn();
    const handle2 = systemFrameScheduler.schedule(cb2);
    systemFrameScheduler.cancel(handle2);
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(handle2);
    expect(rafCallbacks.size).toBe(0);
  });
});
