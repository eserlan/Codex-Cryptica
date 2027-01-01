import { mutationTestContext } from "./entity-mutation-test-helpers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EntityConnectionMutations } from "./entity-connection-mutations";
import {
  MAX_VISIBILITY_JOURNAL_ENTRIES,
  recoverVisibilityJournal,
  type VisibilityJournalEntry,
} from "./connection-visibility-journal";
import { vaultEventBus } from "./events.svelte";
import { sessionModeStore } from "../ui/session-mode.svelte";

beforeEach(() => {
  vi.clearAllMocks();
  sessionModeStore.isDemoMode = false;
});
describe("EntityConnectionMutations", () => {
  it("loads the source before saving each connection change", async () => {
    const { context, loader, persistence } = mutationTestContext();
    const service = new EntityConnectionMutations(context);
    loader.isContentLoaded.mockReturnValue(false);
    expect(
      await service.addConnection("hero", "place", "knows", "Friend", 0.5),
    ).toBe(true);
    expect(loader.loadEntityContent).toHaveBeenCalledWith("hero");
    expect(persistence.scheduleSave).toHaveBeenCalledWith(
      context.entities.hero,
    );
    expect(context.entities.hero.connections).toEqual([
      expect.objectContaining({ type: "knows", strength: 0.5 }),
    ]);
    expect(
      await service.updateConnection(
        "hero",
        "place",
        "knows",
        "trusts",
        "Ally",
      ),
    ).toBe(true);
    expect(
      await service.setConnectionHidden("hero", "place", "trusts", true),
    ).toBe(true);
    expect(context.entities.hero.connections[0].hidden).toBe(true);
    expect(await service.removeConnection("hero", "place", "trusts")).toBe(
      true,
    );
    expect(context.entities.hero.connections).toEqual([]);
    expect(vaultEventBus.emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "CONNECTION_REMOVED" }),
    );
  });

  it("renames and removes one of two links of the same type, and saves the other", async () => {
    const { context, persistence } = mutationTestContext();
    const service = new EntityConnectionMutations(context);
    await service.addConnection("hero", "place", "knows", "Guards");
    await service.addConnection("hero", "place", "knows", "Owes");
    const labels = () =>
      context.entities.hero.connections.map((c: any) => c.label);

    await service.updateConnection(
      "hero",
      "place",
      "knows",
      "knows",
      "Protects",
      "Guards",
    );
    expect(labels()).toEqual(["Protects", "Owes"]);
    await service.removeConnection("hero", "place", "knows", "Protects");
    expect(labels()).toEqual(["Owes"]);
    expect(persistence.scheduleSave).toHaveBeenLastCalledWith(
      context.entities.hero,
    );

    vi.mocked(persistence.scheduleSave).mockClear();
    expect(
      await service.removeConnection("hero", "place", "knows", "Gone"),
    ).toBe(false);
    expect(persistence.scheduleSave).not.toHaveBeenCalled();
  });

  it("does not save or announce absent connections and propagates save failures", async () => {
    const { context, persistence } = mutationTestContext();
    const service = new EntityConnectionMutations(context);
    expect(await service.addConnection("missing", "place", "knows")).toBe(
      false,
    );
    expect(
      await service.updateConnection("missing", "place", "missing", "knows"),
    ).toBe(false);
    expect(
      await service.setConnectionHidden("hero", "place", "knows", true),
    ).toBe(false);
    expect(await service.removeConnection("missing", "place", "knows")).toBe(
      false,
    );
    expect(persistence.scheduleSave).not.toHaveBeenCalled();
    expect(persistence.persistImmediately).not.toHaveBeenCalled();
    persistence.scheduleSave.mockRejectedValueOnce(new Error("disk"));
    await expect(
      service.addConnection("hero", "place", "knows"),
    ).rejects.toThrow("disk");
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("rolls back persisted copies and publishes nothing when a visibility batch partially fails", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      {
        target: "place",
        type: "parent_of",
        label: "Mother",
        strength: 1,
        hidden: true,
      },
    ];
    context.entities.place.connections = [
      {
        target: "hero",
        type: "child_of",
        label: "Daughter",
        strength: 1,
        hidden: true,
      },
    ];
    const originalHero = context.entities.hero;
    const originalPlace = context.entities.place;

    persistence.persistImmediately
      .mockResolvedValueOnce([
        { id: "hero", ok: true },
        { id: "place", ok: false, error: new Error("disk full") },
      ] as never)
      .mockResolvedValueOnce([{ id: "hero", ok: true }] as never);

    const service = new EntityConnectionMutations(context);
    const ok = await service.setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: false,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: false,
      },
    ]);

    expect(ok).toBe(false);
    expect(context.entities.hero).toBe(originalHero);
    expect(context.entities.place).toBe(originalPlace);
    expect(persistence.persistImmediately).toHaveBeenCalledTimes(2);
    expect(persistence.persistImmediately).toHaveBeenLastCalledWith(
      [{ entity: originalHero }],
      { vaultId: "vault" },
    );
    expect(deps.onBatchUpdate).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("cancels visibility batch without committing when active vault changes", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "knows", strength: 1 },
    ];
    const before = context.entities;
    persistence.persistImmediately.mockImplementationOnce(async () => {
      deps.activeVaultId.mockReturnValue("other-vault");
      return [{ id: "hero", ok: true }];
    });

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      { sourceId: "hero", targetId: "place", type: "knows", hidden: true },
    ]);

    expect(ok).toBe(false);
    expect(context.entities).toBe(before);
    expect(persistence.persistImmediately).toHaveBeenCalledOnce();
    expect(deps.onBatchUpdate).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("commits transient demo visibility changes in memory without disk writes", async () => {
    const { context, deps, persistence } = mutationTestContext();
    sessionModeStore.isDemoMode = true;
    context.entities.hero.connections = [
      { target: "place", type: "knows", strength: 1 },
    ];

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      { sourceId: "hero", targetId: "place", type: "knows", hidden: true },
    ]);

    expect(ok).toBe(true);
    expect(context.entities.hero.connections[0].hidden).toBe(true);
    expect(persistence.persistImmediately).not.toHaveBeenCalled();
    expect(deps.onBatchUpdate).toHaveBeenCalledOnce();
    expect(vaultEventBus.emit).toHaveBeenCalledOnce();
  });

  it("aborts before writing any entity when the visibility journal write fails", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "parent_of", label: "Mother", strength: 1 },
    ];
    context.entities.place.connections = [
      { target: "hero", type: "child_of", label: "Daughter", strength: 1 },
    ];
    (persistence as any).visibilityJournal = {
      read: vi.fn().mockResolvedValue([]),
      write: vi.fn().mockRejectedValue(new Error("journal quota exceeded")),
    };

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: true,
      },
    ]);

    expect(ok).toBe(false);
    expect(persistence.persistImmediately).not.toHaveBeenCalled();
    expect(deps.onBatchUpdate).not.toHaveBeenCalled();
  });

  it("retains the journal and fails closed in memory when rollback fails on a hide batch", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "parent_of", label: "Mother", strength: 1 },
    ];
    context.entities.place.connections = [
      { target: "hero", type: "child_of", label: "Daughter", strength: 1 },
    ];
    let entries: any[] = [];
    (persistence as any).visibilityJournal = {
      read: vi.fn(async () => structuredClone(entries)),
      write: vi.fn(async (_v: string, next: any[]) => {
        entries = structuredClone(next);
      }),
    };

    persistence.persistImmediately
      .mockResolvedValueOnce([
        { id: "hero", ok: true },
        { id: "place", ok: false, error: new Error("disk full") },
      ] as never)
      .mockResolvedValueOnce([
        { id: "hero", ok: false, error: new Error("rollback failed") },
      ] as never);

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: true,
      },
    ]);

    expect(ok).toBe(false);
    expect(entries).toHaveLength(1);
    expect(context.entities.hero.connections[0].hidden).toBe(true);
    expect(context.entities.place.connections[0].hidden).toBe(true);
    expect(deps.onBatchUpdate).toHaveBeenCalledOnce();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("rolls back and stays hidden in memory when journal cleanup fails after revealing", async () => {
    const { context, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      {
        target: "place",
        type: "parent_of",
        label: "Mother",
        strength: 1,
        hidden: true,
      },
    ];
    context.entities.place.connections = [
      {
        target: "hero",
        type: "child_of",
        label: "Daughter",
        strength: 1,
        hidden: true,
      },
    ];
    const originalHero = context.entities.hero;
    const originalPlace = context.entities.place;
    let writeCount = 0;
    let entries: any[] = [];
    (persistence as any).visibilityJournal = {
      read: vi.fn(async () => structuredClone(entries)),
      write: vi.fn(async (_v: string, next: any[]) => {
        writeCount++;
        if (writeCount === 2) throw new Error("journal remove failed");
        entries = structuredClone(next);
      }),
    };

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: false,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: false,
      },
    ]);

    expect(ok).toBe(false);
    expect(entries).toHaveLength(1);
    expect(context.entities.hero.connections[0].hidden).toBe(true);
    expect(context.entities.place.connections[0].hidden).toBe(true);
    expect(persistence.persistImmediately).toHaveBeenCalledTimes(2);
    expect(persistence.persistImmediately).toHaveBeenLastCalledWith(
      [{ entity: originalHero }, { entity: originalPlace }],
      { vaultId: "vault" },
    );
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("does not roll back or mutate the new vault if active vault changes before journal cleanup fails", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      {
        target: "place",
        type: "parent_of",
        label: "Mother",
        strength: 1,
        hidden: true,
      },
    ];
    context.entities.place.connections = [
      {
        target: "hero",
        type: "child_of",
        label: "Daughter",
        strength: 1,
        hidden: true,
      },
    ];
    let writeCount = 0;
    let entries: any[] = [];
    (persistence as any).visibilityJournal = {
      read: vi.fn(async () => structuredClone(entries)),
      write: vi.fn(async (_v: string, next: any[]) => {
        writeCount++;
        if (writeCount === 2) {
          deps.activeVaultId.mockReturnValue("other-vault");
          throw new Error("journal remove failed");
        }
        entries = structuredClone(next);
      }),
    };

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: false,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: false,
      },
    ]);

    expect(ok).toBe(false);
    expect(persistence.persistImmediately).toHaveBeenCalledOnce();
    expect(deps.onBatchUpdate).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("aborts before persisting if active vault changes during the visibility journal write", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "parent_of", label: "Mother", strength: 1 },
    ];
    context.entities.place.connections = [
      { target: "hero", type: "child_of", label: "Daughter", strength: 1 },
    ];
    (persistence as any).visibilityJournal = {
      read: vi.fn().mockResolvedValue([]),
      write: vi.fn(async () => {
        deps.activeVaultId.mockReturnValue("vault-b");
      }),
    };

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: true,
      },
    ]);

    expect(ok).toBe(false);
    expect(persistence.persistImmediately).not.toHaveBeenCalled();
    expect(deps.onBatchUpdate).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("fails closed in memory and invalidates disk reconciliation when journal removal fails after rollback", async () => {
    const { context, deps, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "parent_of", label: "Mother", strength: 1 },
    ];
    context.entities.place.connections = [
      { target: "hero", type: "child_of", label: "Daughter", strength: 1 },
    ];
    let writeCount = 0;
    let entries: any[] = [];
    (persistence as any).visibilityJournal = {
      read: vi.fn(async () => structuredClone(entries)),
      write: vi.fn(async (_v: string, next: any[]) => {
        writeCount++;
        if (writeCount === 2) throw new Error("journal remove failed");
        entries = structuredClone(next);
      }),
    };

    persistence.persistImmediately
      .mockResolvedValueOnce([
        { id: "hero", ok: true },
        { id: "place", ok: false, error: new Error("disk full") },
      ] as never)
      .mockResolvedValueOnce([{ id: "hero", ok: true }] as never);

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: true,
      },
    ]);

    expect(ok).toBe(false);
    expect(entries).toHaveLength(1);
    expect(context.entities.hero.connections[0].hidden).toBe(true);
    expect(context.entities.place.connections[0].hidden).toBe(true);
    expect(deps.invalidateDiskReconciliation).toHaveBeenCalledWith("vault");
    expect(deps.onBatchUpdate).toHaveBeenCalledOnce();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
  });

  it("retires older pending fail-closed journal entries on a subsequent reveal so reload does not silently re-hide", async () => {
    const { context, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      {
        target: "place",
        type: "parent_of",
        label: "Mother",
        strength: 1,
        hidden: true,
      },
    ];
    context.entities.place.connections = [
      {
        target: "hero",
        type: "child_of",
        label: "Daughter",
        strength: 1,
        hidden: true,
      },
    ];

    let entries: any[] = [
      {
        id: "stale-failed-cleanup",
        failClosedTargets: [
          {
            sourceId: "hero",
            targetId: "place",
            type: "parent_of",
            label: "Mother",
            hidden: true,
          },
          {
            sourceId: "place",
            targetId: "hero",
            type: "child_of",
            label: "Daughter",
            hidden: true,
          },
        ],
      },
    ];
    const journal = {
      read: vi.fn(async () => structuredClone(entries)),
      write: vi.fn(async (_v: string, next: any[]) => {
        entries = structuredClone(next);
      }),
    };
    (persistence as any).visibilityJournal = journal;

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "parent_of",
        label: "Mother",
        hidden: false,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "child_of",
        label: "Daughter",
        hidden: false,
      },
    ]);

    expect(ok).toBe(true);
    expect(entries).toHaveLength(0);
    expect(context.entities.hero.connections[0].hidden).toBeUndefined();
    expect(context.entities.place.connections[0].hidden).toBeUndefined();

    // Simulated reload recovery must not re-hide the revealed links.
    const recovery = await recoverVisibilityJournal({
      vaultId: "vault",
      adapter: journal,
      entities: context.entities,
      persistEntity: async () => {},
    });
    expect(recovery.recoveredCount).toBe(0);
    expect(recovery.remainingCount).toBe(0);
    expect(context.entities.hero.connections[0].hidden).toBeUndefined();
    expect(context.entities.place.connections[0].hidden).toBeUndefined();
  });

  it("rejects multi-owner visibility batches without writing owners when journal capacity is exhausted", async () => {
    const { context, persistence } = mutationTestContext();
    context.entities.hero.connections = [
      { target: "place", type: "located_at", label: "", strength: 1 },
    ];
    context.entities.place.connections = [
      { target: "hero", type: "located_at", label: "", strength: 1 },
    ];

    const entries: VisibilityJournalEntry[] = Array.from(
      { length: MAX_VISIBILITY_JOURNAL_ENTRIES },
      (_, i) => ({
        id: `existing-${i}`,
        failClosedTargets: [
          {
            sourceId: `s-${i}`,
            targetId: `t-${i}`,
            type: "ally",
            hidden: true,
            label: "",
          },
        ],
      }),
    );
    const journal = {
      read: vi.fn(async () => entries.map((e) => ({ ...e }))),
      write: vi.fn(async (_vaultId: string, next: VisibilityJournalEntry[]) => {
        entries.length = 0;
        entries.push(...next);
      }),
    };
    (persistence as any).visibilityJournal = journal;

    const ok = await new EntityConnectionMutations(
      context,
    ).setConnectionsHidden([
      {
        sourceId: "hero",
        targetId: "place",
        type: "located_at",
        label: "",
        hidden: true,
      },
      {
        sourceId: "place",
        targetId: "hero",
        type: "located_at",
        label: "",
        hidden: true,
      },
    ]);

    expect(ok).toBe(false);
    expect(persistence.persistImmediately).not.toHaveBeenCalled();
    expect(journal.write).not.toHaveBeenCalled();
    expect(entries).toHaveLength(MAX_VISIBILITY_JOURNAL_ENTRIES);
  });
});
