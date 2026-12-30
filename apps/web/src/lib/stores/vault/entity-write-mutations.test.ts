import { mutationTestContext } from "./entity-mutation-test-helpers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EntityWriteMutations } from "./entity-write-mutations";
import { EntityPersistenceService } from "./entity-persistence";
import { vaultEventBus } from "./events.svelte";
import { debugStore } from "../debug.svelte";
import { cacheService } from "../../services/cache.svelte";
import type { IVaultServices } from "./service-registry";

beforeEach(() => {
  vi.clearAllMocks();
  (debugStore as unknown as Record<string, unknown>).error ??= vi.fn();
  (debugStore as unknown as Record<string, unknown>).log ??= vi.fn();
  (cacheService as unknown as Record<string, unknown>).set ??= vi
    .fn()
    .mockResolvedValue(true);
  (cacheService as unknown as Record<string, unknown>).invalidatePreload ??=
    vi.fn();
});
describe("EntityWriteMutations", () => {
  it("creates and batches entities, marks content loaded and updates counts after saving", async () => {
    const { context, recorder, loader, persistence, deps, span } =
      mutationTestContext();
    const writes = new EntityWriteMutations(context, recorder);
    const id = await writes.createEntity("note", "New Note");
    expect(context.entities[id].title).toBe("New Note");
    expect(loader.markContentLoaded).toHaveBeenCalledWith(id);
    expect(persistence.persistImmediately).toHaveBeenCalledWith([
      {
        entity: context.entities[id],
        options: { immediate: true },
        notifyOnUpdate: true,
      },
    ]);
    expect(deps.updateEntityCount).toHaveBeenCalledWith("vault", 3);
    await writes.batchCreateEntities([
      { type: "note", title: "Another", initialData: {} },
    ]);
    expect(deps.updateEntityCount).toHaveBeenLastCalledWith("vault", 4);
    expect(vaultEventBus.emit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "BATCH_CREATED",
        entities: [expect.objectContaining({ title: "Another" })],
      }),
    );
    expect(span.complete).toHaveBeenCalled();
  });

  it("preserves long form text for metadata edits and invalidates image and style caches", async () => {
    const { context, recorder, persistence, loader, deps } =
      mutationTestContext();
    const clearStyleCache = vi.fn();
    context.deps.getServices = () =>
      ({ ai: { clearStyleCache } }) as unknown as IVaultServices;
    const writes = new EntityWriteMutations(context, recorder);
    expect(
      await writes.updateEntity("hero", {
        title: "Art Style",
        image: "new.webp",
      }),
    ).toBe(true);
    expect(context.entities.hero.content).toBe("Content");
    expect(context.entities.hero.lore).toBe("Lore");
    expect(persistence.scheduleSave).toHaveBeenLastCalledWith(
      context.entities.hero,
      { immediate: false },
    );
    expect(deps.invalidateUrlCache).toHaveBeenCalledWith("new.webp");
    expect(clearStyleCache).toHaveBeenCalledOnce();
    expect(loader.markContentLoaded).not.toHaveBeenCalled();
    await writes.updateEntity("hero", { content: "", lore: "Changed" });
    expect(context.entities.hero.content).toBe("");
    expect(context.entities.hero.contentLoaded).toBe(true);
    expect(loader.markContentLoaded).toHaveBeenCalledWith("hero");
    expect(persistence.scheduleSave).toHaveBeenLastCalledWith(
      context.entities.hero,
      { immediate: true },
    );
  });

  it("skips absent updates and reports save failure without announcing success", async () => {
    const { context, recorder, persistence, span } = mutationTestContext();
    const writes = new EntityWriteMutations(context, recorder);
    expect(await writes.updateEntity("missing", {})).toBe(false);
    expect(recorder.start).not.toHaveBeenCalled();
    persistence.scheduleSave.mockRejectedValueOnce(new Error("disk"));
    await expect(
      writes.updateEntity("hero", { lore: "Changed" }),
    ).rejects.toThrow("disk");
    expect(context.entities.hero.lore).toBe("Changed");
    expect(span.fail).toHaveBeenCalledWith("unexpected", expect.any(Function));
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
    expect(span.complete).not.toHaveBeenCalled();
  });

  it("rolls back created entity when real persistence returns ok: false on disk write failure", async () => {
    const { context, recorder, repository, deps, span } = mutationTestContext();
    const saveToDisk = vi.fn().mockRejectedValue(new Error("disk full"));
    const onEntityUpdate = vi.fn();
    const realPersistence = new EntityPersistenceService({
      repository: {
        enqueueSave: repository.enqueueSave,
        get entities() {
          return repository.entities;
        },
        saveToDisk,
      } as any,
      activeVaultId: () => "vault",
      isGuest: () => false,
      getSpecificVaultHandle: vi.fn().mockResolvedValue({ name: "vault" }),
      setStatus: vi.fn(),
      status: vi.fn().mockReturnValue("idle" as const),
      setErrorMessage: vi.fn(),
      onEntityUpdate,
      isContentLoaded: () => true,
      loadContent: vi.fn(),
      markContentLoaded: vi.fn(),
    });
    context.deps.persistence = realPersistence;

    const writes = new EntityWriteMutations(context, recorder);

    await expect(writes.createEntity("character", "Lyra")).rejects.toThrow(
      "Failed to save entity to storage.",
    );

    expect(context.entities.lyra).toBeUndefined();
    expect(onEntityUpdate).not.toHaveBeenCalled();
    expect(deps.updateEntityCount).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
    expect(span.fail).toHaveBeenCalledWith("unexpected", expect.any(Function));
    expect(span.complete).not.toHaveBeenCalled();

    expect(saveToDisk).toHaveBeenCalled();
    saveToDisk.mockResolvedValue(undefined);
    const retryId = await writes.createEntity("character", "Lyra");
    expect(retryId).toBe("lyra");
    expect(context.entities.lyra?.title).toBe("Lyra");
    expect(onEntityUpdate).toHaveBeenCalledWith(context.entities.lyra);
  });

  it("rolls back created entity when persistImmediately rejects", async () => {
    const { context, recorder, persistence, deps, span } =
      mutationTestContext();
    const writes = new EntityWriteMutations(context, recorder);
    persistence.persistImmediately.mockRejectedValueOnce(
      new Error("disk full"),
    );

    await expect(writes.createEntity("character", "Lyra")).rejects.toThrow(
      "disk full",
    );

    expect(context.entities.lyra).toBeUndefined();
    expect(deps.updateEntityCount).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
    expect(span.fail).toHaveBeenCalledWith("unexpected", expect.any(Function));
    expect(span.complete).not.toHaveBeenCalled();
  });

  it("still resolves created entity id if post-save updateEntityCount rejects", async () => {
    const { context, recorder, deps, span } = mutationTestContext();
    const writes = new EntityWriteMutations(context, recorder);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    deps.updateEntityCount.mockRejectedValueOnce(new Error("idb unavailable"));

    const id = await writes.createEntity("location", "Oakhaven");

    expect(id).toBe("oakhaven");
    expect(context.entities.oakhaven?.title).toBe("Oakhaven");
    expect(vaultEventBus.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "BATCH_CREATED",
        entities: [expect.objectContaining({ id: "oakhaven" })],
      }),
    );
    expect(span.complete).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("does not roll back a colliding entity in a newly switched vault when save fails", async () => {
    const { context, recorder, persistence, deps, span } =
      mutationTestContext();
    let activeVaultId = "vault-1";
    deps.activeVaultId.mockImplementation(() => activeVaultId);
    persistence.persistImmediately.mockImplementationOnce(async () => {
      activeVaultId = "vault-2";
      context.entities = {
        lyra: { id: "lyra", title: "Vault 2 Lyra" } as any,
      };
      return [{ id: "lyra", ok: false }];
    });

    const writes = new EntityWriteMutations(context, recorder);
    await expect(writes.createEntity("character", "Lyra")).rejects.toThrow(
      "Failed to save entity to storage.",
    );

    expect(context.entities.lyra?.title).toBe("Vault 2 Lyra");
    expect(deps.updateEntityCount).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
    expect(span.fail).toHaveBeenCalledWith("unexpected", expect.any(Function));
  });

  it("skips old-vault count sync and batch event when vault switches after save", async () => {
    const { context, recorder, persistence, deps, span } =
      mutationTestContext();
    let activeVaultId = "vault-1";
    deps.activeVaultId.mockImplementation(() => activeVaultId);
    persistence.persistImmediately.mockImplementationOnce(async () => {
      activeVaultId = "vault-2";
      context.entities = {
        other: { id: "other", title: "Other" } as any,
      };
      return [{ id: "lyra", ok: true }];
    });

    const writes = new EntityWriteMutations(context, recorder);
    const id = await writes.createEntity("character", "Lyra");

    expect(id).toBe("lyra");
    expect(deps.updateEntityCount).not.toHaveBeenCalled();
    expect(vaultEventBus.emit).not.toHaveBeenCalled();
    expect(span.cancel).toHaveBeenCalled();
    expect(span.complete).not.toHaveBeenCalled();
  });
});
