export type RequestPhase = "loading" | "committing";

const commitTransitions = new WeakMap<() => boolean, () => boolean>();

/**
 * Transitions the request guarded by `current` into `committing` synchronously
 * before a mutating vault write begins. Returns `false` if already discarded
 * or the vault is no longer open.
 */
export function enterCommitting(current: () => boolean): boolean {
  const transition = commitTransitions.get(current);
  return transition ? transition() : current();
}

/**
 * Tracks active request phases (`loading` -> `committing` -> finished) so
 * pre-mutation `loadEntityContent` waits remain cancellable via `discard()`
 * while in-flight mutations (`updateEntity`/`createEntity`/`confirmSaved`)
 * cannot be dropped mid-write.
 */
export class RequestLifecycle {
  private runs = 0;
  private readonly phases = new Map<string, RequestPhase>();
  private readonly discarded = new Set<string>();

  async run(task: () => Promise<void>): Promise<void> {
    this.runs++;
    try {
      await task();
    } finally {
      if (--this.runs === 0 && this.phases.size === 0) {
        this.discarded.clear();
      }
    }
  }

  begin(requestId: string): void {
    this.phases.set(requestId, "loading");
  }

  finish(requestId: string): void {
    this.phases.delete(requestId);
    if (this.runs === 0 && this.phases.size === 0) {
      this.discarded.clear();
    }
  }

  phaseOf(requestId: string): RequestPhase | undefined {
    return this.phases.get(requestId);
  }

  isDiscarded(requestId: string): boolean {
    return this.discarded.has(requestId);
  }

  markDiscarded(requestId: string): boolean {
    if (this.phases.get(requestId) === "committing") return false;
    if (this.runs > 0 || this.phases.has(requestId)) {
      this.discarded.add(requestId);
    }
    return true;
  }

  createGuard(requestId: string, isVaultOpen: () => boolean): () => boolean {
    const guard = () => isVaultOpen() && !this.discarded.has(requestId);
    commitTransitions.set(guard, () => {
      if (!guard()) return false;
      this.phases.set(requestId, "committing");
      return true;
    });
    return guard;
  }
}
