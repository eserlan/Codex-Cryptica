import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createEntity,
  updateEntity,
  deleteEntity,
  deleteEntityFiles,
  deleteUnreferencedEntityMedia,
  collectSurvivingMediaPaths,
  addLabel,
  removeLabel,
  addConnection,
  updateConnection,
  removeConnection,
  setConnectionHidden,
  setConnectionsHidden,
  bulkAddLabel,
  bulkRemoveLabel,
  renameLabel,
  batchCreateEntities,
  applyBatchDelete,
  detectCycle,
} from "./entities";
import type { LocalEntity, BatchCreateInput } from "./types";

vi.mock("../../utils/opfs", () => ({
  deleteOpfsEntry: vi.fn().mockResolvedValue(undefined),
}));

import { deleteOpfsEntry } from "../../utils/opfs";

describe("Vault Entities Operations", () => {
  let mockVaultDir: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockVaultDir = {
      name: "test-vault",
    };
  });

  describe("createEntity", () => {
    it("should create a basic entity", () => {
      const entities = {};
      const entity = createEntity("My NPC", "npc", {}, entities);
      expect(entity.title).toBe("My NPC");
      expect(entity.type).toBe("npc");
      expect(entity.id).toBeDefined();
    });

    it("should handle duplicate IDs by appending a counter", () => {
      const entities = { "my-npc": { id: "my-npc" } } as any;
      const entity = createEntity("My NPC", "npc", {}, entities);
      expect(entity.id).toBe("my-npc-1");

      entities["my-npc-1"] = entity;
      const entity2 = createEntity("My NPC", "npc", {}, entities);
      expect(entity2.id).toBe("my-npc-2");
    });

    it("should automatically add 'past' label when end_date has a valid year", () => {
      const entity = createEntity(
        "Historical Event",
        "event",
        {
          labels: [],
          end_date: { year: 2026, month: 5, day: 23 } as any,
        },
        {},
      );
      expect(entity.labels).toContain("past");
    });

    it("should not add 'past' label when end_date is missing or invalid", () => {
      const entity1 = createEntity("Active Event", "event", { labels: [] }, {});
      expect(entity1.labels).not.toContain("past");

      const entity2 = createEntity(
        "Invalid Event",
        "event",
        {
          labels: [],
          end_date: { year: undefined } as any,
        },
        {},
      );
      expect(entity2.labels).not.toContain("past");
    });

    it("should not duplicate 'past' label if already present", () => {
      const entity = createEntity(
        "Old Event",
        "event",
        {
          labels: ["past"],
          end_date: { year: 2000 } as any,
        },
        {},
      );
      expect(entity.labels).toEqual(["past"]);
    });

    it("should preserve parent field if present", () => {
      const entities = {};
      const entity = createEntity(
        "Child",
        "npc",
        { parent: "parent-id" },
        entities,
      );
      expect(entity.parent).toBe("parent-id");
    });

    it("keeps the explicit type when initialData carries an unrelated `kind` sub-classification (e.g. SEO language drafts)", () => {
      const entity = createEntity(
        "Elvish Glossary",
        "note",
        { kind: "language" } as any,
        {},
      );
      expect(entity.type).toBe("note");
    });
  });

  describe("updateEntity", () => {
    it("should update an existing entity", () => {
      const e1 = {
        id: "e1",
        title: "Old",
        status: "active",
        connections: [],
      } as any;
      const entities = { e1 };
      const { updated } = updateEntity(entities, "e1", { title: "New" });
      expect(updated!.title).toBe("New");
      expect(updated!.updatedAt).toBeDefined();
    });

    it("should return null if entity not found", () => {
      const { updated } = updateEntity({}, "missing", { title: "X" });
      expect(updated).toBeNull();
    });

    it("should remove properties set to undefined", () => {
      const e1 = {
        id: "e1",
        title: "E1",
        image: "https://example.com/dead.png",
        thumbnail: "https://example.com/dead_thumb.png",
      } as any;
      const entities = { e1 };
      const { updated } = updateEntity(entities, "e1", {
        image: undefined,
        thumbnail: undefined,
      });
      expect(updated).toBeDefined();
      expect("image" in updated!).toBe(false);
      expect("thumbnail" in updated!).toBe(false);
      expect(updated!.image).toBeUndefined();
    });

    it("should add 'past' label when updating to add a valid end_date", () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        labels: [],
        connections: [],
      } as any;
      const entities = { e1 };
      const { updated } = updateEntity(entities, "e1", {
        end_date: { year: 1999 } as any,
      });
      expect(updated!.labels).toContain("past");
    });

    it("should remove 'past' label when updating to remove end_date", () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        labels: ["past"],
        end_date: { year: 1999 } as any,
        connections: [],
      } as any;
      const entities = { e1 };
      const { updated } = updateEntity(entities, "e1", {
        end_date: undefined,
      });
      expect(updated!.labels).not.toContain("past");
    });

    it("should not duplicate 'past' label when updating end_date details if already present", () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        labels: ["past"],
        end_date: { year: 1999 } as any,
        connections: [],
      } as any;
      const entities = { e1 };
      const { updated } = updateEntity(entities, "e1", {
        end_date: { year: 2000 } as any,
      });
      expect(updated!.labels).toEqual(["past"]);
    });
  });

  describe("deleteEntity", () => {
    it("should delete entity and cleanup its files", async () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        connections: [],
        image: "img.png",
      } as any;
      const entities = { e1 };

      const { deletedEntity } = await deleteEntity(
        mockVaultDir,
        entities,
        "e1",
      );

      expect(deletedEntity).toBe(e1);
      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["img.png"],
        "test-vault",
      );
    });

    it("should cleanup connections from other nodes", async () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        connections: [],
      } as any;
      const e2 = {
        id: "e2",
        title: "E2",
        status: "active",
        connections: [{ target: "e1", type: "enemy" }],
      } as any;
      const entities = { e1, e2 };

      const { entities: newEntities, modifiedIds } = await deleteEntity(
        mockVaultDir,
        entities,
        "e1",
      );

      expect(newEntities["e2"].connections).toHaveLength(0);
      expect(modifiedIds).toContain("e2");
    });

    it("should promote child entities to root level when parent is deleted", async () => {
      const parent = {
        id: "p1",
        title: "Parent",
        status: "active",
        connections: [],
      } as any;
      const child = {
        id: "c1",
        title: "Child",
        status: "active",
        parent: "p1",
        connections: [],
      } as any;
      const entities = { p1: parent, c1: child };

      const { entities: newEntities, modifiedIds } = await deleteEntity(
        mockVaultDir,
        entities,
        "p1",
      );

      expect(newEntities["c1"].parent).toBeUndefined();
      expect(modifiedIds).toContain("c1");
    });

    it("should surgically cleanup connections and parents when inboundConnections and childrenIds are provided", async () => {
      const e1 = {
        id: "e1",
        title: "E1",
        status: "active",
        connections: [],
      } as any;
      const e2 = {
        id: "e2",
        title: "E2",
        status: "active",
        connections: [{ target: "e1", type: "enemy" }],
      } as any;
      const child = {
        id: "c1",
        title: "Child",
        status: "active",
        parent: "e1",
        connections: [],
      } as any;
      const unrelated = {
        id: "unrelated",
        title: "Unrelated",
        status: "active",
        connections: [{ target: "other", type: "friend" }],
      } as any;
      const entities = { e1, e2, c1: child, unrelated };

      const mockInbound = {
        e1: [
          {
            sourceId: "e2",
            connection: { target: "e1", type: "enemy" } as any,
          },
        ],
      };
      const mockChildren = ["c1"];

      const { entities: newEntities, modifiedIds } = await deleteEntity(
        mockVaultDir,
        entities,
        "e1",
        mockInbound,
        mockChildren,
      );

      expect(newEntities["e2"].connections).toHaveLength(0);
      expect(newEntities["c1"].parent).toBeUndefined();
      expect(newEntities["unrelated"].connections).toHaveLength(1); // untouched
      expect(modifiedIds).toContain("e2");
      expect(modifiedIds).toContain("c1");
      expect(modifiedIds).not.toContain("unrelated");
    });

    it("should handle asset deletion errors and missing handles", async () => {
      const e1 = {
        id: "e1",
        status: "active",
        image: "images/img.png",
        thumbnail: "thumbs/thumb.png",
        _path: ["notes", "e1.md"],
      } as any;

      // Mock second call (image) failing
      vi.mocked(deleteOpfsEntry)
        .mockResolvedValueOnce(undefined) // main file
        .mockRejectedValueOnce(new Error("Fail")) // image
        .mockResolvedValueOnce(undefined); // thumbnail

      const { deletedEntity } = await deleteEntity(mockVaultDir, { e1 }, "e1");
      expect(deletedEntity).toBe(e1);
      expect(deleteOpfsEntry).toHaveBeenCalledTimes(3);
    });

    it("should handle thumbnail deletion failure", async () => {
      const e1 = {
        id: "e1",
        status: "active",
        thumbnail: "thumbs/thumb.png",
      } as any;

      vi.mocked(deleteOpfsEntry)
        .mockResolvedValueOnce(undefined) // main file
        .mockRejectedValueOnce(new Error("Fail")); // thumbnail

      const { deletedEntity } = await deleteEntity(mockVaultDir, { e1 }, "e1");
      expect(deletedEntity).toBe(e1);
      expect(deleteOpfsEntry).toHaveBeenCalledTimes(2);
    });

    it("deletes unique entity.images files and preserves media shared with other entities (#6598)", async () => {
      const e1 = {
        id: "e1",
        status: "active",
        connections: [],
        image: "images/unique_cover.webp",
        images: [
          {
            id: "img_1",
            image: "images/unique_cover.webp",
            thumbnail: "images/unique_cover_thumb.webp",
          },
          {
            id: "img_2",
            image: "images/shared_map.webp",
          },
        ],
      } as any;
      const e2 = {
        id: "e2",
        status: "active",
        connections: [],
        images: [{ id: "img_other", image: "images/shared_map.webp" }],
      } as any;

      await deleteEntity(mockVaultDir, { e1, e2 }, "e1");

      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["e1.md"],
        "test-vault",
      );
      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "unique_cover.webp"],
        "test-vault",
      );
      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "unique_cover_thumb.webp"],
        "test-vault",
      );
      expect(deleteOpfsEntry).not.toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "shared_map.webp"],
        "test-vault",
      );
    });

    it("supports precomputed surviving media sets for bulk deletions without orphan leaks", async () => {
      const e1 = {
        id: "e1",
        status: "active",
        connections: [],
        images: [
          { id: "img_ab", image: "images/shared_deleted_pair.webp" },
          { id: "img_keep", image: "images/shared_with_survivor.webp" },
        ],
      } as any;
      const e2 = {
        id: "e2",
        status: "active",
        connections: [],
        images: [{ id: "img_ab", image: "images/shared_deleted_pair.webp" }],
      } as any;
      const survivor = {
        id: "survivor",
        status: "active",
        connections: [],
        images: [{ id: "img_keep", image: "images/shared_with_survivor.webp" }],
      } as any;

      const survivingPaths = collectSurvivingMediaPaths(
        { e1, e2, survivor },
        new Set(["e1", "e2"]),
      );
      expect(survivingPaths.has("images/shared_with_survivor.webp")).toBe(true);
      expect(survivingPaths.has("images/shared_deleted_pair.webp")).toBe(false);

      await deleteEntityFiles(mockVaultDir, e1, survivingPaths);
      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "shared_deleted_pair.webp"],
        "test-vault",
      );
      expect(deleteOpfsEntry).not.toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "shared_with_survivor.webp"],
        "test-vault",
      );
    });

    it("deduplicates media deletions and preserves normalized leading-slash shared aliases", async () => {
      const a = {
        id: "a",
        status: "active",
        connections: [],
        images: [
          { id: "i1", image: "/images/shared_pair.webp" },
          { id: "i2", image: "/images/shared_survivor.webp" },
        ],
      } as any;
      const b = {
        id: "b",
        status: "active",
        connections: [],
        images: [{ id: "i1", image: "images/shared_pair.webp" }],
      } as any;
      const survivor = {
        id: "survivor",
        status: "active",
        connections: [],
        image: "images/shared_survivor.webp",
      } as any;

      const surviving = collectSurvivingMediaPaths(
        { a, b, survivor },
        new Set(["a", "b"]),
      );
      expect(surviving.has("images/shared_survivor.webp")).toBe(true);

      await deleteUnreferencedEntityMedia(mockVaultDir, [a, b], surviving);
      expect(deleteOpfsEntry).toHaveBeenCalledTimes(1);
      expect(deleteOpfsEntry).toHaveBeenCalledWith(
        mockVaultDir,
        ["images", "shared_pair.webp"],
        "test-vault",
      );
    });
  });

  describe("applyBatchDelete", () => {
    it("removes a batch and cleans inbound connections and parents once", () => {
      const entities = {
        parent: {
          id: "parent",
          title: "Parent",
          connections: [],
        },
        child: {
          id: "child",
          title: "Child",
          parent: "parent",
          connections: [{ target: "removed", type: "knows" }],
        },
        source: {
          id: "source",
          title: "Source",
          connections: [{ target: "removed", type: "knows" }],
        },
        removed: {
          id: "removed",
          title: "Removed",
          connections: [],
        },
      } as any;

      const result = applyBatchDelete(
        entities,
        ["parent", "removed"],
        {
          removed: [{ sourceId: "source", connection: { type: "knows" } }],
        },
        { parent: ["child"] },
      );

      expect(result.deletedIds).toEqual(["parent", "removed"]);
      expect(result.entities.parent).toBeUndefined();
      expect(result.entities.removed).toBeUndefined();
      expect(result.modified.child.parent).toBeUndefined();
      expect(result.modified.child.connections).toEqual([]);
      expect(result.modified.source.connections).toEqual([]);
    });

    it("does not mutate the input map or include unknown IDs", () => {
      const entity = { id: "known", title: "Known", connections: [] } as any;
      const entities = { known: entity };
      const result = applyBatchDelete(entities, ["missing"]);

      expect(result.deletedIds).toEqual([]);
      expect(result.entities).toBe(entities);
      expect(entities.known).toBe(entity);
    });
  });

  describe("label operations", () => {
    it("should add and normalized labels", () => {
      const e1 = { id: "e1", status: "active", labels: [] } as any;
      const { updated } = addLabel({ e1 }, "e1", "  NPC  ");
      expect(updated!.labels).toContain("npc");
    });

    it("should prevent duplicate labels", () => {
      const e1 = { id: "e1", status: "active", labels: ["npc"] } as any;
      const { updated } = addLabel({ e1 }, "e1", "NPC");
      expect(updated).toBeNull();
    });

    it("should remove labels", () => {
      const e1 = { id: "e1", status: "active", labels: ["npc", "hero"] } as any;
      const { updated } = removeLabel({ e1 }, "e1", "NPC");
      expect(updated!.labels).toEqual(["hero"]);
    });

    it("should return null if entity or label not found in removeLabel", () => {
      expect(removeLabel({}, "missing", "label").updated).toBeNull();
      const e1 = { id: "e1", status: "active", labels: ["other"] } as any;
      expect(removeLabel({ e1 }, "e1", "missing").updated).toBeNull();
    });
  });

  describe("connection operations", () => {
    it("creates a hidden connection hidden in one step, and visible ones without the flag", () => {
      const source = { id: "s", connections: [] } as unknown as LocalEntity;
      const hidden = addConnection({ s: source }, "s", "t", "owns", "clue", 1, {
        hidden: true,
      });
      expect(hidden.updatedSource?.connections[0].hidden).toBe(true);
      const visible = addConnection({ s: source }, "s", "t", "related_to");
      expect(visible.updatedSource?.connections[0]).not.toHaveProperty(
        "hidden",
      );
    });

    it("should return null if source not found in addConnection", () => {
      const { updatedSource } = addConnection({}, "s", "t", "type");
      expect(updatedSource).toBeNull();
    });

    it("should return null if source not found in updateConnection", () => {
      const { updatedSource } = updateConnection({}, "s", "t", "old", "new");
      expect(updatedSource).toBeNull();
    });

    it("should return null if source not found in removeConnection", () => {
      const { updatedSource } = removeConnection({}, "s", "t", "type");
      expect(updatedSource).toBeNull();
    });

    describe("setConnectionHidden", () => {
      const source = () =>
        ({
          id: "e1",
          status: "active",
          connections: [
            { target: "e2", type: "friend", strength: 1 },
            { target: "e2", type: "rival", strength: 1 },
          ],
        }) as any;

      it("hides only the matching relation and keeps the rest", () => {
        const { updatedSource, updatedConnection } = setConnectionHidden(
          { e1: source() },
          "e1",
          "e2",
          "friend",
          true,
        );
        expect(updatedConnection?.hidden).toBe(true);
        expect(updatedSource?.connections).toHaveLength(2);
        expect(updatedSource?.connections[0].hidden).toBe(true);
        expect(updatedSource?.connections[1]).not.toHaveProperty("hidden");
      });

      it("with a label, hides only that link and leaves a same-type visible link alone", () => {
        const src = {
          id: "e1",
          status: "active",
          connections: [
            {
              target: "e2",
              type: "related_to",
              label: "leads to",
              strength: 1,
            },
            {
              target: "e2",
              type: "related_to",
              label: "Secret Clue",
              strength: 1,
            },
          ],
        } as any;
        const { updatedSource } = setConnectionHidden(
          { e1: src },
          "e1",
          "e2",
          "related_to",
          true,
          " secret clue ",
        );
        expect(updatedSource?.connections[0]).not.toHaveProperty("hidden");
        expect(updatedSource?.connections[1].hidden).toBe(true);
        const none = setConnectionHidden(
          { e1: src },
          "e1",
          "e2",
          "related_to",
          true,
          "no such label",
        );
        expect(none.updatedSource).toBeNull();
      });

      it("drops the flag when showing again, rather than storing false", () => {
        const hidden = setConnectionHidden(
          { e1: source() },
          "e1",
          "e2",
          "friend",
          true,
        );
        const shown = setConnectionHidden(
          hidden.entities,
          "e1",
          "e2",
          "friend",
          false,
        );
        expect(shown.updatedSource?.connections[0]).not.toHaveProperty(
          "hidden",
        );
      });

      it("returns null when the source or the connection is missing", () => {
        expect(
          setConnectionHidden({}, "e1", "e2", "friend", true).updatedSource,
        ).toBeNull();
        expect(
          setConnectionHidden({ e1: source() }, "e1", "e2", "nope", true)
            .updatedSource,
        ).toBeNull();
      });
    });

    describe("setConnectionsHidden", () => {
      it("updates multiple owners atomically and rolls back all on any missing link", () => {
        const entities = {
          e1: {
            id: "e1",
            status: "active",
            connections: [
              { target: "e2", type: "parent_of", label: "Mother", strength: 1 },
            ],
          },
          e2: {
            id: "e2",
            status: "active",
            connections: [
              {
                target: "e1",
                type: "child_of",
                label: "Daughter",
                strength: 1,
              },
            ],
          },
        } as any;

        const applied = setConnectionsHidden(entities, [
          {
            sourceId: "e1",
            targetId: "e2",
            type: "parent_of",
            label: "mother",
            hidden: true,
          },
          {
            sourceId: "e2",
            targetId: "e1",
            type: "child_of",
            label: "Daughter",
            hidden: true,
          },
        ]);
        expect(applied.ok).toBe(true);
        expect(applied.updatedSources).toHaveLength(2);
        expect(applied.entities.e1.connections[0].hidden).toBe(true);
        expect(applied.entities.e2.connections[0].hidden).toBe(true);

        const missing = setConnectionsHidden(entities, [
          {
            sourceId: "e1",
            targetId: "e2",
            type: "parent_of",
            label: "Mother",
            hidden: true,
          },
          {
            sourceId: "e2",
            targetId: "e1",
            type: "child_of",
            label: "Missing",
            hidden: true,
          },
        ]);
        expect(missing.ok).toBe(false);
        expect(missing.updatedSources).toEqual([]);
        expect(missing.entities).toBe(entities);
      });

      it("scans duplicate-heavy connections in a single pass", () => {
        const total = 1000;
        let reads = 0;
        const connections = Array.from({ length: total }, () => ({
          get target() {
            reads++;
            return "e2";
          },
          type: "parent_of",
          label: "Mother",
          strength: 1,
        }));
        const targets = Array.from({ length: total }, () => ({
          sourceId: "e1",
          targetId: "e2",
          type: "parent_of",
          label: "Mother",
          hidden: true,
        }));
        const result = setConnectionsHidden(
          { e1: { id: "e1", status: "active", connections } as any },
          targets,
        );
        expect(result.ok).toBe(true);
        expect(result.changes).toHaveLength(1);
        expect(reads).toBeLessThan(total * 3);
      });
    });

    it("should add a connection", () => {
      const e1 = { id: "e1", status: "active", connections: [] } as any;
      const { updatedSource } = addConnection(
        { e1 },
        "e1",
        "e2",
        "friend",
        "Bestie",
      );
      expect(updatedSource!.connections[0].target).toBe("e2");
      expect(updatedSource!.connections[0].label).toBe("Bestie");
    });

    it("should update a connection", () => {
      const e1 = {
        id: "e1",
        status: "active",
        connections: [
          { target: "e2", type: "enemy" },
          { target: "e3", type: "friend" },
        ],
      } as any;
      const { updatedSource } = updateConnection(
        { e1 },
        "e1",
        "e2",
        "enemy",
        "friend",
        "Ally",
      );
      expect(updatedSource!.connections[0].type).toBe("friend");
      expect(updatedSource!.connections[1].target).toBe("e3");
    });

    it("should remove a connection", () => {
      const e1 = {
        id: "e1",
        status: "active",
        connections: [{ target: "e2", type: "enemy" }],
      } as any;
      const { updatedSource } = removeConnection({ e1 }, "e1", "e2", "enemy");
      expect(updatedSource!.connections).toHaveLength(0);
    });

    describe("with several links of one type to the same entry", () => {
      const e1 = {
        id: "e1",
        status: "active",
        connections: [
          { target: "e2", type: "related_to", label: "Guards" },
          { target: "e2", type: "related_to", label: "Owes money to" },
          { target: "e2", type: "related_to" },
        ],
      } as any;
      const labels = (e: any) => e.connections.map((c: any) => c.label);
      const rename = (old?: string) =>
        updateConnection(
          { e1 },
          "e1",
          "e2",
          "related_to",
          "related_to",
          "New",
          old,
        ).updatedSource;
      const remove = (old?: string) =>
        removeConnection({ e1 }, "e1", "e2", "related_to", old).updatedSource;

      it("changes only the link with the given label", () => {
        expect(labels(rename("Guards"))).toEqual([
          "New",
          "Owes money to",
          undefined,
        ]);
        expect(labels(remove("Guards"))).toEqual(["Owes money to", undefined]);
      });

      // Lists pass the missing label; the graph shows the type in its place.
      it.each(["", "related_to"])("finds the unlabelled link by %j", (old) => {
        expect(labels(rename(old))).toEqual(["Guards", "Owes money to", "New"]);
        expect(labels(remove(old))).toEqual(["Guards", "Owes money to"]);
      });

      it("keeps labels apart that differ only in capitals", () => {
        const connections = ["Guards", "guards"].map((label) => ({
          target: "e2",
          type: "related_to",
          label,
        }));
        const pair = { e1: { ...e1, connections } };
        const link = ["e1", "e2", "related_to"] as const;
        expect(
          labels(
            updateConnection(pair, ...link, "related_to", "New", "guards")
              .updatedSource,
          ),
        ).toEqual(["Guards", "New"]);
        expect(
          labels(removeConnection(pair, ...link, "guards").updatedSource),
        ).toEqual(["Guards"]);
      });

      it("changes nothing when no link has the label", () => {
        expect(rename("Gone")).toBeNull();
        expect(remove("Gone")).toBeNull();
      });

      it("still changes every link of the type without a label", () => {
        expect(labels(rename())).toEqual(["New", "New", "New"]);
        expect(labels(remove())).toEqual([]);
      });
    });
  });

  describe("bulk operations", () => {
    it("should bulk add labels", () => {
      const e1 = { id: "e1", status: "active", labels: [] } as any;
      const e2 = { id: "e2", status: "active", labels: ["story"] } as any;
      const { entities, modifiedIds } = bulkAddLabel(
        { e1, e2 },
        ["e1", "e2", "missing"],
        "story",
      );
      expect(modifiedIds).toHaveLength(1);
      expect(modifiedIds).toContain("e1");
      expect(entities["e1"].labels).toContain("story");
    });

    it("should bulk remove labels", () => {
      const e1 = { id: "e1", status: "active", labels: ["story"] } as any;
      const e2 = { id: "e2", status: "active", labels: ["other"] } as any;
      const { entities, modifiedIds } = bulkRemoveLabel(
        { e1, e2 },
        ["e1", "e2"],
        "story",
      );
      expect(modifiedIds).toHaveLength(1);
      expect(entities["e1"].labels).not.toContain("story");
      expect(entities["e2"].labels).toContain("other");
    });
  });

  describe("renameLabel", () => {
    const make = (id: string, labels: string[]) =>
      ({ id, status: "active", labels, updatedAt: 1, modifiedAt: 1 }) as any;

    it("renames the label on every entity that has it and leaves the rest alone", () => {
      const e1 = make("e1", ["npc", "quest"]);
      const e2 = make("e2", ["npc"]);
      const e3 = make("e3", ["place"]);
      const { entities, modifiedIds } = renameLabel(
        { e1, e2, e3 },
        "npc",
        "character",
      );

      expect(modifiedIds.sort()).toEqual(["e1", "e2"]);
      expect(entities.e1.labels).toEqual(["character", "quest"]);
      expect(entities.e2.labels).toEqual(["character"]);
      // Untouched entities are the very same objects, not copies.
      expect(entities.e3).toBe(e3);
    });

    it("keeps the position of the label it replaces", () => {
      const e1 = make("e1", ["a", "npc", "z"]);
      const { entities } = renameLabel({ e1 }, "npc", "character");

      expect(entities.e1.labels).toEqual(["a", "character", "z"]);
    });

    it("ignores case and whitespace, and stores the new name trimmed and lower-case", () => {
      const e1 = make("e1", ["NPC"]);
      const { entities, modifiedIds } = renameLabel(
        { e1 },
        "  npc ",
        "  Character  ",
      );

      expect(modifiedIds).toEqual(["e1"]);
      expect(entities.e1.labels).toEqual(["character"]);
    });

    it("merges into an existing label without leaving a duplicate", () => {
      const both = make("both", ["npc", "character", "quest"]);
      const onlyOld = make("onlyOld", ["npc"]);
      const { entities, modifiedIds } = renameLabel(
        { both, onlyOld },
        "npc",
        "character",
      );

      expect(modifiedIds.sort()).toEqual(["both", "onlyOld"]);
      expect(entities.both.labels).toEqual(["character", "quest"]);
      expect(entities.onlyOld.labels).toEqual(["character"]);
    });

    it("updates the modified time only on entities that changed", () => {
      const changed = make("changed", ["npc"]);
      const same = make("same", ["place"]);
      const { entities } = renameLabel({ changed, same }, "npc", "character");

      expect(entities.changed.modifiedAt).toBeGreaterThan(1);
      expect(entities.changed.updatedAt).toBeGreaterThan(1);
      expect(entities.same.modifiedAt).toBe(1);
    });

    it("does nothing when no entity has the label", () => {
      const e1 = make("e1", ["place"]);
      const input = { e1 };
      const { entities, modifiedIds } = renameLabel(input, "npc", "character");

      expect(modifiedIds).toEqual([]);
      expect(entities).toBe(input);
    });

    it("does nothing for an empty new name, an empty old name, or the same name", () => {
      const input = { e1: make("e1", ["npc"]) };

      for (const [from, to] of [
        ["npc", ""],
        ["npc", "   "],
        ["", "character"],
        ["npc", "NPC"],
        ["npc", " npc "],
      ]) {
        const { entities, modifiedIds } = renameLabel(input, from, to);
        expect(modifiedIds, `${from} -> ${to}`).toEqual([]);
        expect(entities, `${from} -> ${to}`).toBe(input);
      }
    });

    it("copes with entities that have no labels", () => {
      const bare = { id: "bare", status: "active" } as any;
      const { modifiedIds } = renameLabel({ bare }, "npc", "character");

      expect(modifiedIds).toEqual([]);
    });
  });

  describe("batchCreateEntities", () => {
    it("should handle full LocalEntity objects", () => {
      const existingEntities: Record<string, LocalEntity> = {};
      const newEntities: LocalEntity[] = [
        {
          id: "hero-1",
          title: "Hero 1",
          type: "character",
          status: "active",
          labels: [],
          aliases: [],
          connections: [],
          content: "Content 1",
          updatedAt: 100,
        } as unknown as LocalEntity,
      ];

      const { entities, created } = batchCreateEntities(
        existingEntities,
        newEntities,
      );

      expect(entities["hero-1"]).toBeDefined();
      expect(entities["hero-1"].title).toBe("Hero 1");
      expect(entities["hero-1"].updatedAt).toBeGreaterThan(100); // Should be refreshed
      expect(created).toHaveLength(1);
      expect(created[0].id).toBe("hero-1");
    });

    it("should handle creation requests without IDs", () => {
      const existingEntities: Record<string, LocalEntity> = {};
      const requests: BatchCreateInput[] = [
        {
          type: "location",
          title: "The Misty Mountains",
          initialData: {
            content: "Very cold.",
          },
        },
      ];

      const { entities, created } = batchCreateEntities(
        existingEntities,
        requests,
      );

      const createdEntity = created[0];
      expect(createdEntity.id).toBe("the-misty-mountains");
      expect(createdEntity.title).toBe("The Misty Mountains");
      expect(entities[createdEntity.id]).toBeDefined();
      expect(entities[createdEntity.id].content).toBe("Very cold.");
    });
  });

  describe("detectCycle", () => {
    it("should return true if parent is the same as the entity itself", () => {
      const entities = {};
      expect(detectCycle("A", "A", entities)).toBe(true);
    });

    it("should return true if the potential parent is already a descendant of the entity", () => {
      // A -> B. Making B the parent of A creates a cycle: B -> A -> B
      const B = { id: "B", parent: "A" } as any;
      const entities = { B };
      expect(detectCycle("A", "B", entities)).toBe(true);
    });

    it("should return true for deeper cycles", () => {
      // A -> C -> B. Making B the parent of A creates a cycle: B -> A -> C -> B
      const C = { id: "C", parent: "A" } as any;
      const B = { id: "B", parent: "C" } as any;
      const entities = { B, C };
      expect(detectCycle("A", "B", entities)).toBe(true);
    });

    it("should return false for valid parent chains", () => {
      // A -> B -> C (valid)
      const C = { id: "C" } as any;
      const B = { id: "B", parent: "C" } as any;
      const entities = { B, C };
      expect(detectCycle("A", "B", entities)).toBe(false);
    });

    it("should return false if potential parent is undefined", () => {
      expect(detectCycle("A", undefined, {})).toBe(false);
    });
  });
});
