import { describe, expect, it } from "vitest";
import { EntitySchema, type Entity } from "schema";
import { getGraphConnections } from "./graph-connections";

describe("graph connections", () => {
  const entity = (id: string, connections: unknown[] = []) =>
    EntitySchema.parse({ id, title: id, type: "npc", connections });

  it("counts exactly the rendered inbound and outbound degree under a shared budget", () => {
    const entities = [
      entity("a", [
        { target: "b", type: "hidden", hidden: true },
        { target: "missing", type: "missing" },
        { target: "b", type: "knows", label: "Friend", strength: 0.5 },
        { target: "a", type: "self" },
      ]),
      entity("b", [{ target: "a", type: "late" }]),
    ];
    const { weights, edgesByEntity } = getGraphConnections(
      entities,
      new Set(["a", "b"]),
      undefined,
      2,
    );
    expect(weights).toEqual(
      new Map([
        ["a", 3],
        ["b", 1],
      ]),
    );
    expect(edgesByEntity[0].map(({ data }) => data.id)).toEqual([
      "a-b-knows",
      "a-a-self",
    ]);
    expect(edgesByEntity[1]).toEqual([]);
    expect(edgesByEntity[0][0].data).toMatchObject({
      label: "Friend",
      strength: 0.5,
      connectionType: "knows",
    });
    expect(edgesByEntity[0][0].classes).toBeUndefined();
  });

  it("accepts external target ids and hides edges with unplaced endpoints", () => {
    const source = entity("a", [{ target: "external", type: "knows" }]);
    const { edgesByEntity, weights } = getGraphConnections(
      [source],
      new Set(["a"]),
      new Set(["external"]),
    );
    expect(edgesByEntity[0][0].classes).toBe("pending-layout");
    expect(edgesByEntity[0][0].data).toHaveProperty("isPendingLayout", true);
    expect(weights.get("external")).toBe(1);
    expect(edgesByEntity[0][0].data.label).toBe("knows");
    expect(getGraphConnections([source], new Set()).edgesByEntity[0]).toEqual(
      [],
    );
  });

  it("carries the remaining edge budget across source batches", () => {
    const entities = [
      entity("a", [{ target: "b", type: "knows" }]),
      entity("b", [
        { target: "a", type: "hidden", hidden: true },
        { target: "missing", type: "invalid" },
        { target: "c", type: "knows" },
        { target: "a", type: "later" },
      ]),
      entity("c", [{ target: "a", type: "overflow" }]),
    ];
    const { weights, edgesByEntity } = getGraphConnections(
      entities,
      new Set(["a", "b", "c"]),
      undefined,
      2,
    );

    expect(
      edgesByEntity.map((edges) => edges.map(({ data }) => data.id)),
    ).toEqual([["a-b-knows"], ["b-c-knows"], []]);
    expect(weights).toEqual(
      new Map([
        ["a", 1],
        ["b", 2],
        ["c", 1],
      ]),
    );
  });

  it("draws GM-only links for the GM and leaves them out of the player view", () => {
    const entities = [
      entity("a", [{ target: "b", type: "knows", gmOnly: true }]),
      entity("b", []),
    ];
    const drawn = (forPlayers: boolean) =>
      getGraphConnections(
        entities,
        new Set(),
        undefined,
        undefined,
        forPlayers,
      ).edgesByEntity.flat().length;
    expect([drawn(false), drawn(true)]).toEqual([1, 0]);
  });

  it.each([0, -1])("retains no edges or degree with budget %s", (budget) => {
    const { edgesByEntity, weights } = getGraphConnections(
      [entity("a", [{ target: "a", type: "knows" }])],
      new Set(),
      undefined,
      budget,
    );
    expect(edgesByEntity).toEqual([[]]);
    expect(weights.size).toBe(0);
  });

  it("retains separate batches for repeated source objects", () => {
    const source = entity("a", [{ target: "a", type: "knows" }]);
    const { edgesByEntity, weights } = getGraphConnections(
      [source, source],
      new Set(["a"]),
      undefined,
      1,
    );
    expect(edgesByEntity.map((edges) => edges.length)).toEqual([1, 0]);
    expect(weights.get("a")).toBe(2);
  });

  it("skips missing source ids and tolerates absent connections", () => {
    const incomplete = [
      { connections: [{ target: "a", type: "knows" }] },
      { id: "a" },
    ] as unknown as Entity[];
    const result = getGraphConnections(incomplete, new Set());
    expect(result.edgesByEntity).toEqual([[], []]);
    expect(result.weights.size).toBe(0);
  });
});
