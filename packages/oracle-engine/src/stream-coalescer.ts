export type FrameHandle = number | ReturnType<typeof setTimeout>;

export interface FrameScheduler {
  schedule(callback: () => void): FrameHandle;
  cancel(handle: FrameHandle): void;
}

const rafHandles = new Set<number>();

export const systemFrameScheduler: FrameScheduler = {
  schedule(callback: () => void): FrameHandle {
    if (typeof globalThis.requestAnimationFrame === "function") {
      const id = globalThis.requestAnimationFrame(() => {
        rafHandles.delete(id);
        callback();
      });
      rafHandles.add(id);
      return id;
    }
    return globalThis.setTimeout(callback, 16);
  },
  cancel(handle: FrameHandle): void {
    if (typeof handle === "number" && rafHandles.has(handle)) {
      rafHandles.delete(handle);
      globalThis.cancelAnimationFrame?.(handle);
      return;
    }
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export class StreamUpdateCoalescer<T extends object> {
  private pending = new Map<string, Partial<T>>();
  private frameHandle: FrameHandle | null = null;
  private schedulePending = false;

  constructor(
    private onFlush: (id: string, patch: Partial<T>) => void,
    private scheduler: FrameScheduler = systemFrameScheduler,
  ) {}

  enqueue(id: string, patch: Partial<T>): void {
    const existing = this.pending.get(id);
    this.pending.set(id, existing ? { ...existing, ...patch } : { ...patch });
    this.scheduleFrame();
  }

  hasPending(id?: string): boolean {
    return id !== undefined ? this.pending.has(id) : this.pending.size > 0;
  }

  flush(id?: string): void {
    if (id !== undefined) {
      const patch = this.pending.get(id);
      if (!patch) return;
      this.pending.delete(id);
      if (this.pending.size === 0) {
        this.cancelScheduledFrame();
      }
      this.onFlush(id, patch);
      return;
    }

    this.cancelScheduledFrame();
    if (this.pending.size === 0) return;

    const entries = Array.from(this.pending.entries());
    this.pending.clear();

    let firstError: unknown;
    let hasError = false;
    for (const [entryId, patch] of entries) {
      try {
        this.onFlush(entryId, patch);
      } catch (err) {
        if (!hasError) {
          firstError = err;
          hasError = true;
        }
      }
    }
    if (hasError) {
      throw firstError;
    }
  }

  cancel(id?: string): void {
    if (id !== undefined) {
      this.pending.delete(id);
      if (this.pending.size === 0) {
        this.cancelScheduledFrame();
      }
      return;
    }

    this.pending.clear();
    this.cancelScheduledFrame();
  }

  private scheduleFrame(): void {
    if (this.schedulePending) return;
    this.schedulePending = true;
    let completedSync = false;
    try {
      const handle = this.scheduler.schedule(() => {
        completedSync = true;
        this.schedulePending = false;
        this.frameHandle = null;
        this.flush();
      });
      if (!completedSync) {
        this.frameHandle = handle;
      }
    } catch (err) {
      if (!completedSync) {
        this.schedulePending = false;
        this.frameHandle = null;
      }
      throw err;
    }
  }

  private cancelScheduledFrame(): void {
    if (this.frameHandle !== null) {
      this.scheduler.cancel(this.frameHandle);
      this.frameHandle = null;
    }
    this.schedulePending = false;
  }
}
