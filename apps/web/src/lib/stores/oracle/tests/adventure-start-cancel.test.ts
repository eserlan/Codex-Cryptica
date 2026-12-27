import { describe, expect, it, vi } from "vitest";
import { AdventureManager } from "../adventure-manager.svelte";
import {
  completeProposal,
  dependencies,
  startInput,
} from "./adventure-fixtures";

function setup(
  generate: (request: { signal: AbortSignal }) => Promise<unknown>,
) {
  const base = dependencies() as any;
  const archive = vi.fn(base.repository.archive);
  const deleteArchived = vi.fn(async () => ({ ok: true }));
  const release = vi.fn(async () => {});
  const manager = new AdventureManager({
    ...base,
    repository: { ...base.repository, archive, deleteArchived },
    authority: { ...base.authority, release },
    generation: { generate },
  } as any);
  return { manager, archive, deleteArchived, release };
}

const untilAborted = (started: () => void) =>
  vi.fn(
    ({ signal }: { signal: AbortSignal }) =>
      new Promise<unknown>((_resolve, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("Cancelled", "AbortError")),
        );
        started();
      }),
  );

describe("cancelling an adventure start", () => {
  it("removes the unfinished adventure and returns to the setup", async () => {
    let started!: () => void;
    const generating = new Promise<void>((resolve) => (started = resolve));
    const { manager, archive, deleteArchived, release } = setup(
      untilAborted(() => started()),
    );

    const start = manager.start(startInput);
    const outcome = expect(start).rejects.toMatchObject({ name: "AbortError" });
    await generating;
    expect(manager.session).not.toBeNull();
    manager.cancelStart();
    await outcome;

    expect(manager.session).toBeNull();
    expect(manager.phase).toBe("idle");
    expect(manager.starting).toBe(false);
    expect(manager.errorCause).toBe("cancelled");
    expect(archive).toHaveBeenCalledOnce();
    expect(deleteArchived).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it("starts cleanly after a cancelled start", async () => {
    let started!: () => void;
    const generating = new Promise<void>((resolve) => (started = resolve));
    const generate = untilAborted(() => started());
    const { manager } = setup(generate as any);
    const cancelled = manager.start(startInput).catch(() => null);
    await generating;
    manager.cancelStart();
    await cancelled;

    generate.mockImplementation(async () => completeProposal);
    await manager.start(startInput);
    expect(manager.errorCause).toBeNull();
    expect(manager.session?.turns).toHaveLength(1);
  });

  it("keeps an adventure whose opening was already saved", async () => {
    const { manager, archive } = setup(async () => completeProposal);
    const repository = (manager as any).runtime.deps.repository;
    const saveSession = repository.save.bind(repository);
    repository.save = async (revision: number | null, session: any) => {
      const result = await saveSession(revision, session);
      // The player cancels just as the finished opening reaches storage.
      if (session.turns.length) manager.cancelStart();
      return result;
    };

    await manager.start(startInput);
    expect(manager.session?.turns).toHaveLength(1);
    expect(manager.errorCause).toBeNull();
    expect(archive).not.toHaveBeenCalled();
  });

  it("does nothing when no start is in flight", async () => {
    const { manager, archive } = setup(async () => completeProposal);
    await manager.start(startInput);
    manager.cancelStart();
    expect(manager.session?.turns).toHaveLength(1);
    expect(archive).not.toHaveBeenCalled();
  });
});
