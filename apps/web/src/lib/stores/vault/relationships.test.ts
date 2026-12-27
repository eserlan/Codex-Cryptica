import { describe, it, expect } from "vitest";
import { rebuildInboundMap, syncInboundMap } from "./relationships";
import type { LocalEntity } from "./types";

describe("relationships", () => {
  describe("rebuildInboundMap", () => {
    it("should build an inbound map from entities", () => {
      const entities: Record<string, LocalEntity> = {
        "node-1": {
          id: "node-1",
          title: "Node 1",
          content: "",
          lore: "",
          type: "npc",
          connections: [
            { target: "node-2", label: "knows" },
            { target: "node-3", label: "hates" },
          ],
          labels: [],
        } as any,
        "node-2": {
          id: "node-2",
          title: "Node 2",
          content: "",
          lore: "",
          type: "location",
          connections: [{ target: "node-1", label: "is-in" }],
          labels: [],
        } as any,
      };

      const inboundMap = rebuildInboundMap(entities);

      expect(inboundMap["node-2"]).toHaveLength(1);
      expect(inboundMap["node-2"][0].sourceId).toBe("node-1");
      expect(inboundMap["node-2"][0].connection.label).toBe("knows");

      expect(inboundMap["node-3"]).toHaveLength(1);
      expect(inboundMap["node-3"][0].sourceId).toBe("node-1");
      expect(inboundMap["node-3"][0].connection.label).toBe("hates");

      expect(inboundMap["node-1"]).toHaveLength(1);
      expect(inboundMap["node-1"][0].sourceId).toBe("node-2");
      expect(inboundMap["node-1"][0].connection.label).toBe("is-in");
    });

    it("should handle multiple inbound connections to the same target", () => {
      const entities: Record<string, LocalEntity> = {
        "node-1": {
          id: "node-1",
          connections: [{ target: "target" }],
        } as any,
        "node-2": {
          id: "node-2",
          connections: [{ target: "target" }],
        } as any,
      };

      const inboundMap = rebuildInboundMap(entities);

      expect(inboundMap["target"]).toHaveLength(2);
      expect(inboundMap["target"][0].sourceId).toBe("node-1");
      expect(inboundMap["target"][1].sourceId).toBe("node-2");
    });

    it("should handle empty entities", () => {
      const inboundMap = rebuildInboundMap({});
      expect(inboundMap).toEqual({});
    });

    it("should handle entities with no connections", () => {
      const entities: Record<string, LocalEntity> = {
        "node-1": {
          id: "node-1",
          connections: [],
        } as any,
      };
      const inboundMap = rebuildInboundMap(entities);
      expect(inboundMap).toEqual({});
    });

    it("should skip connections without target", () => {
      const entities: Record<string, LocalEntity> = {
        "node-1": {
          id: "node-1",
          connections: [
            { target: "", label: "invalid" },
            { target: undefined, label: "invalid" },
          ],
        } as any,
      };
      const inboundMap = rebuildInboundMap(entities);
      expect(inboundMap).toEqual({});
    });
  });

  describe("syncInboundMap", () => {
    const entity = (id: string, ...connections: object[]) =>
      ({ id, title: id, type: "npc", connections }) as unknown as LocalEntity;
    const link = (target: string, type = "knows", extra = {}) => ({
      target,
      type,
      strength: 1,
      ...extra,
    });
    const mapOf = (...list: LocalEntity[]) =>
      Object.fromEntries(list.map((item) => [item.id, item]));

    /** Applies the change, and checks it against a rebuild from scratch. */
    function change(
      before: Record<string, LocalEntity>,
      after: Record<string, LocalEntity>,
    ) {
      const inbound = rebuildInboundMap(before);
      const lists = { ...inbound };
      syncInboundMap(inbound, before, after);
      const filled = Object.fromEntries(
        Object.entries(inbound).filter(([, list]) => list.length > 0),
      );
      expect(filled).toEqual(rebuildInboundMap(after));
      return { inbound, lists };
    }

    it("adds links saved together with a new entry", () => {
      const before = mapOf(entity("a"), entity("b"));
      const { inbound } = change(before, {
        ...before,
        c: entity("c", link("a"), link("a", "hates"), link("b")),
      });
      expect(inbound.a).toHaveLength(2);
      expect(inbound.b[0].sourceId).toBe("c");
    });

    it("follows edited, hidden, retargeted and removed links", () => {
      change(
        mapOf(entity("a", link("b"), link("c"), link("d")), entity("x")),
        mapOf(
          entity("a", link("b", "hates"), link("c", "knows", { hidden: true })),
          entity("x", link("d")),
        ),
      );
    });

    it("drops the links of a deleted entry", () => {
      change(mapOf(entity("a", link("b")), entity("b")), mapOf(entity("b")));
    });

    it("leaves lists alone when their links did not change", () => {
      const before = mapOf(entity("a", link("b"), link("c")), entity("b"));
      const { inbound, lists } = change(before, {
        ...before,
        a: entity("a", link("c", "hates"), link("b")),
      });
      expect(inbound.b).toBe(lists.b);
      expect(inbound.c).not.toBe(lists.c);
    });
  });
});
