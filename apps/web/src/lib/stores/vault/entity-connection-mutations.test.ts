import { mutationTestContext } from "./entity-mutation-test-helpers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EntityConnectionMutations } from "./entity-connection-mutations";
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
    expect(persistence.persistImmediately).toHaveBeenLastCalledWith([
      { entity: originalHero },
    ]);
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
});
