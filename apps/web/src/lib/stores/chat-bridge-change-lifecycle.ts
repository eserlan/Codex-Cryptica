import { changeIdentityKey } from "chat-bridge-engine";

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

  begin(requestId: string, grantId?: string): void {
    this.phases.set(changeIdentityKey(requestId, grantId), "loading");
  }

  finish(requestId: string, grantId?: string): void {
    this.phases.delete(changeIdentityKey(requestId, grantId));
    if (this.runs === 0 && this.phases.size === 0) {
      this.discarded.clear();
    }
  }

  phaseOf(requestId: string, grantId?: string): RequestPhase | undefined {
    return this.phases.get(changeIdentityKey(requestId, grantId));
  }

  isDiscarded(requestId: string, grantId?: string): boolean {
    return this.discarded.has(changeIdentityKey(requestId, grantId));
  }

  markDiscarded(requestId: string, grantId?: string): boolean {
    const key = changeIdentityKey(requestId, grantId);
    if (this.phases.get(key) === "committing") return false;
    if (this.runs > 0 || this.phases.has(key)) {
      this.discarded.add(key);
    }
    return true;
  }

  createGuard(
    requestId: string,
    isVaultOpen: () => boolean,
    grantId?: string,
  ): () => boolean {
    const key = changeIdentityKey(requestId, grantId);
    const guard = () => isVaultOpen() && !this.discarded.has(key);
    commitTransitions.set(guard, () => {
      if (!guard()) return false;
      this.phases.set(key, "committing");
      return true;
    });
    return guard;
  }
}
