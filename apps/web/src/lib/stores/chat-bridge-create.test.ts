import { expect, it, vi } from "vitest";
import { vaultCreator } from "./chat-bridge-create";
import { createEntity } from "./vault/entities";
const entry = {
  name: "create_entity",
  requestId: "1",
  title: "itch.io",
  content: "Sampler",
  gmOnlyLore: "Pricing",
  parentId: "publishing",
} as const;
const link = {
  name: "create_relationship",
  requestId: "2",
  sourceId: "publishing",
  targetId: "guide",
  relation: "related_to",
  label: "uses",
} as const;
function setup() {
  const entities: Record<string, ReturnType<typeof createEntity>> = {
    publishing: createEntity(
      "Publishing",
      "note",
      { content: "Keep", lore: "GM" },
      {},
    ),
    guide: createEntity("Guide", "note", {}, {}),
  };
  const notes = {
    entities,
    isInitialized: true,
    isGuest: false,
    activeVaultId: "a",
    entityStore: {
      entities,
      createEntity: vi.fn(
        async (
          type: string,
          title: string,
          data: Parameters<typeof createEntity>[2] = {},
        ) => {
          const e = createEntity(title, type, data, entities);
          entities[e.id] = e;
          return e.id;
        },
      ),
    },
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
    updateEntity: vi.fn(
      async (id: string, patch: Partial<(typeof entities)[string]>) => {
        Object.assign(entities[id], patch);
        return true;
      },
    ),
  };
  const editing = vi.fn(() => false);
  const create = vaultCreator(notes, editing);
  return { create, notes, editing };
}
const current = () => true;
it("uses vault IDs, preserves visibility defaults and keeps lore separate", async () => {
  const { create, notes } = setup();
  expect(await create(entry, current)).toEqual({
    status: "saved",
    id: "itch-io",
  });
  expect(notes.entities["itch-io"]).toMatchObject({
    parent: "publishing",
    content: "Sampler",
    lore: "Pricing",
    type: "note",
  });
  expect(notes.entities["itch-io"].visibility).toBeUndefined();
  expect((await create({ ...entry, title: "ITCH.IO" }, current)).status).toBe(
    "conflict",
  );
  expect(
    (await create({ ...entry, parentId: "missing" }, current)).status,
  ).toBe("invalid");
  expect(notes.entityStore.createEntity).toHaveBeenCalledTimes(1);
  expect(notes.entityStore.createEntity.mock.calls[0][2]).not.toHaveProperty(
    "labels",
  );
});

it("normalises initial labels when non-empty and omits them when empty", async () => {
  const { create, notes } = setup();
  expect(
    await create(
      {
        name: "create_entity",
        requestId: "lbl-1",
        title: "Salt Harbour",
        labels: ["  Publishing ", "publishing", "World-Building"],
      },
      current,
    ),
  ).toEqual({ status: "saved", id: "salt-harbour" });
  expect(notes.entities["salt-harbour"].labels).toEqual([
    "publishing",
    "world-building",
  ]);
  expect(notes.entityStore.createEntity).toHaveBeenLastCalledWith(
    "note",
    "Salt Harbour",
    expect.objectContaining({ labels: ["publishing", "world-building"] }),
  );

  expect(
    await create(
      {
        name: "create_entity",
        requestId: "lbl-2",
        title: "Empty Cove",
        labels: [],
      },
      current,
    ),
  ).toEqual({ status: "saved", id: "empty-cove" });
  expect(notes.entities["empty-cove"].labels).toEqual([]);
  expect(
    notes.entityStore.createEntity.mock.calls.at(-1)?.[2],
  ).not.toHaveProperty("labels");
});

it("normalises initial aliases when non-empty and omits them when empty", async () => {
  const { create, notes } = setup();
  expect(
    await create(
      {
        name: "create_entity",
        requestId: "als-1",
        title: "Lord Vane",
        aliases: ["  The  Regent ", "the regent", "Iron Hand"],
      },
      current,
    ),
  ).toEqual({ status: "saved", id: "lord-vane" });
  expect(notes.entities["lord-vane"].aliases).toEqual([
    "The Regent",
    "Iron Hand",
  ]);
  expect(notes.entityStore.createEntity).toHaveBeenLastCalledWith(
    "note",
    "Lord Vane",
    expect.objectContaining({ aliases: ["The Regent", "Iron Hand"] }),
  );

  expect(
    await create(
      {
        name: "create_entity",
        requestId: "als-2",
        title: "Plain Keep",
        aliases: [],
      },
      current,
    ),
  ).toEqual({ status: "saved", id: "plain-keep" });
  expect(notes.entities["plain-keep"].aliases).toBeUndefined();
  expect(
    notes.entityStore.createEntity.mock.calls.at(-1)?.[2],
  ).not.toHaveProperty("aliases");
});
it("adds a visible directed link once and preserves existing text", async () => {
  const { create, notes } = setup();
  expect((await create(link, current)).status).toBe("saved");
  expect((await create(link, current)).status).toBe("conflict");
  expect(notes.entities.publishing).toMatchObject({
    content: "Keep",
    lore: "GM",
    connections: [{ target: "guide", label: "uses", type: "related_to" }],
  });
  expect(notes.entities.publishing.connections[0].hidden).toBeFalsy();
  expect(notes.entities.guide.connections).toEqual([]);
  expect(notes.updateEntity).toHaveBeenCalledTimes(1);
});
it("refuses guest, stale, missing, editing and switched vault writes", async () => {
  const { create, notes, editing } = setup();
  expect((await create(entry, () => false)).status).toBe("unavailable");
  notes.isGuest = true;
  expect((await create(entry, current)).status).toBe("unavailable");
  notes.isGuest = false;
  expect(
    (await create({ ...link, targetId: "constructor" }, current)).status,
  ).toBe("invalid");
  editing.mockReturnValueOnce(false).mockReturnValueOnce(true);
  expect((await create(link, current)).status).toBe("editing");
  notes.loadEntityContent.mockImplementationOnce(async () => {
    notes.activeVaultId = "b";
  });
  expect((await create(link, current)).status).toBe("unavailable");
  expect(notes.updateEntity).not.toHaveBeenCalled();
  expect(notes.entityStore.createEntity).not.toHaveBeenCalled();
});

it("never says saved when a new entry or link did not reach the disk (#6746)", async () => {
  const { create, notes } = setup();
  notes.confirmSaved.mockResolvedValue(false);
  expect(await create(entry, current)).toEqual({ status: "unknown" });
  expect(await create(link, current)).toEqual({ status: "unknown" });
  expect(notes.confirmSaved.mock.calls).toEqual([
    ["itch-io", "a"],
    ["publishing", "a"],
  ]);
});
