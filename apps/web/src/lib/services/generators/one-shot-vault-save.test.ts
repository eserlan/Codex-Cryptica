import { describe, expect, it, vi } from "vitest";
import { buildOneShotSavePlan, generateOneShotLocal } from "generator-engine";
import type { OneShotAdventure } from "generator-engine";
import { isEntityVisible, isPlayerSafeEntity, type Entity } from "schema";
import { createEntity as createVaultEntity } from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  applyOneShotChoices,
  saveOneShotToVault,
  type OneShotVaultGateway,
} from "./one-shot-vault-save";
import { reconcileOneShotChoices } from "./one-shot-save-choices";

function seeded(seed = 23): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleAdventure(): OneShotAdventure {
  const base = generateOneShotLocal(
    {
      durationHours: 3,
      genre: "Classic Fantasy",
      emphasis: "Investigation / mystery",
      premise: "A winter fog traps travellers at the relay.",
    },
    seeded(),
  ).oneShot!;
  return {
    ...base,
    title: "The Frost Relay",
    briefing: {
      ...base.briefing,
      premise: "A winter fog traps travellers at the relay.",
      secret: "GM_SECRET_TRUTH: The warden broke the beacon.",
      hook: "The bell rings for the Iron Watch.",
    },
    npcs: base.npcs.map((npc, index) =>
      index === 1
        ? {
            ...npc,
            name: "Vesper Thorne",
            backstory: "GM_SECRET_BACKSTORY",
            knows: "GM_SECRET_KNOWS",
            stopIf: "GM_SECRET_STOP_IF",
            limits: "GM_SECRET_LIMITS",
          }
        : npc,
    ),
    antagonistId: base.npcs[1]?.id,
  };
}

function createContractVault(
  initialEntities: Record<string, LocalEntity> = {},
) {
  const entities: Record<string, LocalEntity> = { ...initialEntities };
  const edges: Array<{ sourceId: string; targetId: string; type: string }> = [];
  let currentVaultId: string | null = "vault-a";

  const createEntity = vi.fn(
    async (
      type: "note" | "character" | "location",
      title: string,
      data: Parameters<OneShotVaultGateway["createEntity"]>[2],
    ) => {
      const created = createVaultEntity(title, type, data, entities);
      entities[created.id] = created;
      return created.id;
    },
  );
  const addConnection = vi.fn(
    async (sourceId: string, targetId: string, type: string) => {
      edges.push({ sourceId, targetId, type });
      const source = entities[sourceId];
      if (source) {
        source.connections = [
          ...(source.connections ?? []),
          { target: targetId, type, label: type },
        ];
      }
      return true;
    },
  );
  const bulkDelete = vi.fn(async (ids: string[]) => {
    for (const id of ids) {
      delete entities[id];
    }
    return { failedIds: [], cancelledIds: [] };
  });

  const gateway: OneShotVaultGateway = {
    get activeVaultId() {
      return currentVaultId;
    },
    createEntity,
    addConnection,
    bulkDelete,
  };

  return {
    gateway,
    entities,
    edges,
    createEntity,
    addConnection,
    bulkDelete,
    setActiveVaultId: (id: string | null) => {
      currentVaultId = id;
    },
  };
}

describe("saveOneShotToVault", () => {
  it("cross-layer contract: enforces GM-only secrecy and schema visibility while linking existing entities with zero mutation", async () => {
    const adventure = sampleAdventure();
    const patron = adventure.npcs[0]!;
    const sceneLoc0 = adventure.scenes[0]!.location;

    const existingPatron = createVaultEntity(
      patron.name,
      "character",
      {
        id: "existing-patron",
        content: "Original patron summary",
        lore: "Original patron lore",
        labels: ["npc"],
        visibility: "visible",
      },
      {},
    );
    const existingLocation = createVaultEntity(
      sceneLoc0,
      "location",
      {
        id: "existing-loc",
        content: "Original harbour description",
        labels: ["location"],
        visibility: "visible",
      },
      {},
    );
    const existingFaction = createVaultEntity(
      "Iron Watch",
      "faction",
      {
        id: "existing-faction",
        content: "Original faction notes",
        labels: ["faction"],
        visibility: "visible",
      },
      {},
    );
    const existingSource = createVaultEntity(
      "Storm Pier",
      "location",
      {
        id: "existing-source",
        content: "Source dock",
        visibility: "visible",
      },
      {},
    );

    const patronSnapshot = structuredClone(existingPatron);
    const locationSnapshot = structuredClone(existingLocation);
    const factionSnapshot = structuredClone(existingFaction);
    const sourceSnapshot = structuredClone(existingSource);

    const vault = createContractVault({
      [existingPatron.id]: existingPatron,
      [existingLocation.id]: existingLocation,
      [existingFaction.id]: existingFaction,
      [existingSource.id]: existingSource,
    });

    const plan = buildOneShotSavePlan(adventure, {
      source: { entityId: existingSource.id, entityType: "location" },
      existingEntities: [
        existingPatron,
        existingLocation,
        existingFaction,
        existingSource,
      ],
    });

    const result = await saveOneShotToVault(plan, vault.gateway, {
      requestVaultId: "vault-a",
      createTicks: {
        [adventure.antagonistId!]: true,
      },
    });

    const savedNote = vault.entities[result.noteId] as Entity;
    expect(savedNote).toBeDefined();
    expect(savedNote.kind).toBe("one-shot");
    expect(savedNote.visibility).toBe("hidden");
    expect(savedNote.labels).toContain("hidden");
    expect(savedNote.content).toBe(adventure.briefing.premise);
    expect(savedNote.content).not.toContain("GM_SECRET_TRUTH");
    expect(savedNote.content).not.toContain("GM_SECRET_BACKSTORY");
    expect(savedNote.lore).toContain("GM_SECRET_TRUTH");
    expect(savedNote.lore).toContain("GM Cheat Sheet");

    // Cross-layer contract check against schema's isEntityVisible & isPlayerSafeEntity
    expect(
      isEntityVisible(savedNote, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(false);
    expect(isPlayerSafeEntity(savedNote, "visible")).toBe(false);

    const antagonistEntityId = result.createdNpcIds[adventure.antagonistId!]!;
    const savedAntagonist = vault.entities[antagonistEntityId] as Entity;
    expect(savedAntagonist).toBeDefined();
    expect(savedAntagonist.visibility).toBe("hidden");
    expect(savedAntagonist.labels).toContain("hidden");
    expect(savedAntagonist.content).not.toContain("GM_SECRET_BACKSTORY");
    expect(savedAntagonist.content).not.toContain("GM_SECRET_KNOWS");
    expect(savedAntagonist.content).not.toContain("GM_SECRET_STOP_IF");
    expect(savedAntagonist.lore).toContain("GM_SECRET_BACKSTORY");
    expect(
      isEntityVisible(savedAntagonist, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(false);

    // Linked existing entities were never recreated or mutated
    expect(vault.entities[existingPatron.id]).toEqual(patronSnapshot);
    expect(vault.entities[existingLocation.id]).toEqual(locationSnapshot);
    expect(vault.entities[existingFaction.id]).toEqual(factionSnapshot);
    expect(vault.entities[existingSource.id]).toEqual(sourceSnapshot);
    expect(result.linkedEntityIds).toEqual(
      expect.arrayContaining([
        existingSource.id,
        existingPatron.id,
        existingLocation.id,
        existingFaction.id,
      ]),
    );
    expect(vault.createEntity).toHaveBeenCalledTimes(2);
  });

  it("allows saving with gmOnly: false so note and antagonist become player-visible", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    const result = await saveOneShotToVault(plan, vault.gateway, {
      gmOnly: false,
      createTicks: { [adventure.antagonistId!]: true },
    });

    const savedNote = vault.entities[result.noteId] as Entity;
    expect(savedNote.visibility).toBe("visible");
    expect(savedNote.labels).not.toContain("hidden");
    expect(
      isEntityVisible(savedNote, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(true);

    const antagonist = vault.entities[
      result.createdNpcIds[adventure.antagonistId!]!
    ] as Entity;
    expect(antagonist.visibility).toBe("visible");
    expect(
      isEntityVisible(antagonist, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(true);
  });

  it("refuses to write anything when active vault differs from requestVaultId", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    vault.setActiveVaultId("vault-b");
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        requestVaultId: "vault-a",
      }),
    ).rejects.toThrow(/World changed/i);

    expect(vault.createEntity).not.toHaveBeenCalled();
    expect(vault.addConnection).not.toHaveBeenCalled();
  });

  it("supports switching a matched NPC to create-new with rename and skipping mentions", async () => {
    const adventure = sampleAdventure();
    const patron = adventure.npcs[0]!;
    const existingPatron = createVaultEntity(
      patron.name,
      "character",
      { id: "existing-patron" },
      {},
    );
    const existingFaction = createVaultEntity(
      "Iron Watch",
      "faction",
      { id: "existing-faction" },
      {},
    );
    const vault = createContractVault({
      [existingPatron.id]: existingPatron,
      [existingFaction.id]: existingFaction,
    });
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [existingPatron, existingFaction],
    });

    const result = await saveOneShotToVault(plan, vault.gateway, {
      noteTitle: "The Frost Relay (Revised)",
      matchActions: {
        [patron.id]: "create",
        "mention-existing-faction": "skip",
      },
      renames: {
        [patron.id]: "Captain Elara",
      },
    });

    const createdPatronId = result.createdNpcIds[patron.id]!;
    expect(vault.entities[createdPatronId]?.title).toBe("Captain Elara");
    expect(vault.entities[result.noteId]?.title).toBe(
      "The Frost Relay (Revised)",
    );
    expect(vault.entities[result.noteId]?.lore).toContain("Captain Elara");
    expect(result.linkedEntityIds).not.toContain(existingPatron.id);
    expect(result.linkedEntityIds).not.toContain(existingFaction.id);
  });

  it("rolls back all created entities when a subsequent connection or creation fails", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    let entityCalls = 0;
    vault.createEntity.mockImplementation(async (type, title, data) => {
      entityCalls += 1;
      if (entityCalls === 2) {
        throw new Error("OPFS write failed");
      }
      const created = createVaultEntity(title, type, data, vault.entities);
      vault.entities[created.id] = created;
      return created.id;
    });

    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });
    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        createTicks: { [adventure.antagonistId!]: true },
      }),
    ).rejects.toThrow("OPFS write failed");

    expect(vault.bulkDelete).toHaveBeenCalledTimes(1);
    expect(vault.bulkDelete.mock.calls[0]![0]).toHaveLength(1);
    expect(Object.keys(vault.entities)).toHaveLength(0);
  });

  it("writes nothing when already aborted and rolls back if aborted mid-save", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    const preAborted = new AbortController();
    preAborted.abort();
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    await expect(
      saveOneShotToVault(plan, vault.gateway, { signal: preAborted.signal }),
    ).rejects.toThrow();
    expect(vault.createEntity).not.toHaveBeenCalled();

    const midController = new AbortController();
    vault.createEntity.mockImplementationOnce(async (type, title, data) => {
      const created = createVaultEntity(title, type, data, vault.entities);
      vault.entities[created.id] = created;
      midController.abort();
      return created.id;
    });

    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        signal: midController.signal,
        createTicks: { [adventure.antagonistId!]: true },
      }),
    ).rejects.toThrow();

    expect(vault.bulkDelete).toHaveBeenCalledTimes(1);
    expect(Object.keys(vault.entities)).toHaveLength(0);
  });

  it("applies note renames to content and lore consistently", () => {
    const adventure = sampleAdventure();
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });
    const updated = applyOneShotChoices(plan, {
      noteTitle: "The Lantern Relay",
    });
    expect(updated.note.title).toBe("The Lantern Relay");
    expect(updated.note.lore).toContain("# The Lantern Relay");
  });

  it("aborts mid-save if the active vault switches after creating the note and never deletes in the new vault", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    vault.createEntity.mockImplementationOnce(async (type, title, data) => {
      const created = createVaultEntity(title, type, data, vault.entities);
      vault.entities[created.id] = created;
      vault.setActiveVaultId("vault-b");
      return created.id;
    });
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        requestVaultId: "vault-a",
        createTicks: { [adventure.antagonistId!]: true },
      }),
    ).rejects.toThrow(/World changed/i);

    expect(vault.createEntity).toHaveBeenCalledTimes(1);
    expect(vault.addConnection).not.toHaveBeenCalled();
    expect(vault.bulkDelete).not.toHaveBeenCalled();
  });

  it("rolls back created entities and rejects when addConnection returns false", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    vault.addConnection.mockResolvedValueOnce(false);
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        requestVaultId: "vault-a",
        createTicks: { [adventure.antagonistId!]: true },
      }),
    ).rejects.toThrow(/Could not link/i);

    expect(vault.bulkDelete).toHaveBeenCalledTimes(1);
    expect(vault.bulkDelete.mock.calls[0]![0]).toHaveLength(2);
    expect(Object.keys(vault.entities)).toHaveLength(0);
  });

  it("rejects blank, unchanged, or alias-matching titles when switching a matched entity to create-new", async () => {
    const adventure = sampleAdventure();
    const patron = adventure.npcs[0]!;
    const existingPatron = createVaultEntity(
      patron.name,
      "character",
      { id: "existing-patron", aliases: ["Dockside Sage"] },
      {},
    );
    const vault = createContractVault({ [existingPatron.id]: existingPatron });
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [existingPatron],
    });

    for (const badRename of [
      "",
      "   ",
      patron.name,
      `  ${patron.name.toUpperCase()}  `,
      "dockside sage",
    ]) {
      expect(() =>
        applyOneShotChoices(plan, {
          matchActions: { [patron.id]: "create" },
          renames: { [patron.id]: badRename },
        }),
      ).toThrow(/new name|different from/i);

      await expect(
        saveOneShotToVault(plan, vault.gateway, {
          matchActions: { [patron.id]: "create" },
          renames: { [patron.id]: badRename },
        }),
      ).rejects.toThrow(/new name|different from/i);
    }

    expect(vault.createEntity).not.toHaveBeenCalled();
    expect(vault.addConnection).not.toHaveBeenCalled();
  });

  it("calls vault-scoped deleteInVault targeting requestVaultId on mid-save vault switch without calling bulkDelete on Vault B", async () => {
    const adventure = sampleAdventure();
    const vault = createContractVault();
    const deleteInVault = vi.fn(async () => ({
      failedIds: [],
      cancelledIds: [],
    }));
    vault.gateway.deleteInVault = deleteInVault;
    let createdNoteId = "";
    vault.createEntity.mockImplementationOnce(async (type, title, data) => {
      const created = createVaultEntity(title, type, data, vault.entities);
      vault.entities[created.id] = created;
      createdNoteId = created.id;
      vault.setActiveVaultId("vault-b");
      return created.id;
    });
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        requestVaultId: "vault-a",
      }),
    ).rejects.toThrow(/World changed/i);

    expect(deleteInVault).toHaveBeenCalledOnce();
    expect(deleteInVault).toHaveBeenCalledWith("vault-a", [createdNoteId]);
    expect(vault.bulkDelete).not.toHaveBeenCalled();

    deleteInVault.mockResolvedValueOnce({
      failedIds: [createdNoteId],
      cancelledIds: [],
    });
    vault.createEntity.mockImplementationOnce(async (type, title, data) => {
      const created = createVaultEntity(title, type, data, vault.entities);
      vault.entities[created.id] = created;
      createdNoteId = created.id;
      vault.setActiveVaultId("vault-a");
      vault.setActiveVaultId("vault-b");
      return created.id;
    });
    vault.setActiveVaultId("vault-a");
    await expect(
      saveOneShotToVault(plan, vault.gateway, {
        requestVaultId: "vault-a",
      }),
    ).rejects.toThrow(/rollback was incomplete/i);
    expect(vault.bulkDelete).not.toHaveBeenCalled();
  });
});

describe("reconcileOneShotChoices", () => {
  it("resets noteTitle when collision disappears, collision changes, or note title changes, and preserves it when identical", () => {
    const adventure = sampleAdventure();
    const prevPlan = buildOneShotSavePlan(adventure, {
      existingEntities: [
        { id: "note-existing", title: adventure.title, type: "note" },
      ],
    });

    const sameCollisionResult = reconcileOneShotChoices(
      { noteTitle: "Custom Collision Rename" },
      prevPlan,
      prevPlan,
    );
    expect(sameCollisionResult.noteTitle).toBe("Custom Collision Rename");

    const noCollisionPlan = buildOneShotSavePlan(
      { ...adventure, title: "Unique New Title" },
      { existingEntities: [] },
    );
    expect(
      reconcileOneShotChoices(
        { noteTitle: "Custom Collision Rename" },
        prevPlan,
        noCollisionPlan,
      ).noteTitle,
    ).toBe("Unique New Title");

    const differentCollisionPlan = buildOneShotSavePlan(
      { ...adventure, title: "Another Colliding Note" },
      {
        existingEntities: [
          { id: "note-other", title: "Another Colliding Note", type: "note" },
        ],
      },
    );
    expect(
      reconcileOneShotChoices(
        { noteTitle: "Custom Collision Rename" },
        prevPlan,
        differentCollisionPlan,
      ).noteTitle,
    ).toBe("Another Colliding Note");
  });

  it("keeps item overrides only when freshPlan retains the same itemId, kind, and matched entityId", () => {
    const adventure = sampleAdventure();
    const npc0 = adventure.npcs[0]!;
    const npc1 = adventure.npcs[1]!;
    const loc0 = adventure.scenes[0]!.location;

    const prevAdventure: OneShotAdventure = {
      ...adventure,
      briefing: {
        ...adventure.briefing,
        hook: `${adventure.briefing.hook} Silver Guild watches.`,
      },
    };
    const prevPlan = buildOneShotSavePlan(prevAdventure, {
      existingEntities: [
        { id: "char-0", title: npc0.name, type: "character" },
        { id: "loc-0", title: loc0, type: "location" },
        { id: "fac-silver", title: "Silver Guild", type: "faction" },
      ],
    });

    // Fresh plan: npc0 still matches char-0 (kept), npc1 is still create (kept),
    // loc0 is replaced by a different entityId ("loc-0b") via title edit, and fac-silver mention disappears.
    const freshAdventure: OneShotAdventure = {
      ...adventure,
      briefing: {
        ...adventure.briefing,
        hook: "A quiet dockside evening.",
      },
      scenes: adventure.scenes.map((scene, index) =>
        index === 0 ? { ...scene, location: "Harbour Gate" } : scene,
      ),
    };
    const freshPlan = buildOneShotSavePlan(freshAdventure, {
      existingEntities: [
        { id: "char-0", title: npc0.name, type: "character" },
        { id: "loc-0b", title: "Harbour Gate", type: "location" },
      ],
    });

    // Also test same itemId matching a different entityId (e.g. npc0 renamed to match char-other).
    const changedEntityAdventure: OneShotAdventure = {
      ...freshAdventure,
      npcs: freshAdventure.npcs.map((n, idx) =>
        idx === 0 ? { ...n, name: "Different Existing NPC" } : n,
      ),
    };
    const changedEntityPlan = buildOneShotSavePlan(changedEntityAdventure, {
      existingEntities: [
        {
          id: "char-other",
          title: "Different Existing NPC",
          type: "character",
        },
        { id: "loc-0b", title: "Harbour Gate", type: "location" },
      ],
    });

    const staleLocItemId = `loc:${loc0.toLowerCase()}`;
    const choices = {
      noteTitle: prevPlan.note.title,
      matchActions: {
        [npc0.id]: "create" as const,
        [staleLocItemId]: "skip" as const,
        "mention-fac-silver": "skip" as const,
      },
      createTicks: {
        [npc1.id]: true,
      },
      renames: {
        [npc0.id]: "NPC0 Twin",
        [staleLocItemId]: "Stale Loc Rename",
      },
    };

    const keptSameEntity = reconcileOneShotChoices(
      choices,
      prevPlan,
      freshPlan,
    );
    expect(keptSameEntity.matchActions).toEqual({ [npc0.id]: "create" });
    expect(keptSameEntity.createTicks).toEqual({ [npc1.id]: true });
    expect(keptSameEntity.renames).toEqual({ [npc0.id]: "NPC0 Twin" });

    const droppedChangedEntity = reconcileOneShotChoices(
      choices,
      prevPlan,
      changedEntityPlan,
    );
    expect(droppedChangedEntity.matchActions).toEqual({});
    expect(droppedChangedEntity.createTicks).toEqual({ [npc1.id]: true });
    expect(droppedChangedEntity.renames).toEqual({});
  });
});
