import { describe, expect, it } from "vitest";
import { answerIfOutdated } from "../src/outdated-app";
import { connectionsOf, type VaultEntry } from "../src/entries";
import {
  describeRelationships,
  parseListRelationships,
} from "../src/relationship-list";

const entries: VaultEntry[] = [
  {
    id: "king",
    title: "King",
    type: "character",
    parent: "castle",
    connections: [
      { target: "duke", type: "enemy" },
      { target: "queen", type: "friendly" },
    ],
  },
  { id: "duke", title: "Duke", type: "character" },
  { id: "queen", title: "Queen", type: "character" },
  { id: "castle", title: "Castle", type: "location" },
];
const list = async (args: object) =>
  JSON.parse(
    await describeRelationships(
      parseListRelationships(JSON.stringify({ id: "king", ...args }))!,
      connectionsOf(
        "king",
        (id) => entries.find((entry) => entry.id === id),
        entries,
        () => false,
      ),
    ),
  );

describe("list_relationships", () => {
  it("lists the links with their tokens, and not the nesting", async () => {
    const { total, relationships, nextOffset } = await list({});
    expect(total).toBe(2);
    expect(relationships.map(({ id }: { id: string }) => id)).toEqual([
      "duke",
      "queen",
    ]);
    for (const link of relationships)
      expect(link).toMatchObject({
        edgeId: expect.stringMatching(/^e_[0-9a-f]{16}$/),
        revision: expect.stringMatching(/^[0-9a-f]{16}$/),
      });
    expect(nextOffset).toBeUndefined();
  });

  it("can list one pair, none, or what is past the end", async () => {
    expect(await list({ otherId: "queen" })).toMatchObject({ total: 1 });
    expect(await list({ otherId: "nobody" })).toEqual({
      id: "king",
      total: 0,
      relationships: [],
    });
    expect(await list({ offset: 9 })).toEqual({
      id: "king",
      total: 2,
      relationships: [],
    });
  });

  it("is a command that this version knows", () => {
    expect(answerIfOutdated("list_relationships")).toBeNull();
  });

  it("refuses arguments it does not know", () => {
    for (const args of [
      {},
      { id: " " },
      { id: "x".repeat(301) },
      { id: "king", otherId: "" },
      { id: "king", offset: 0.5 },
      { id: "king", offset: -1 },
      { id: "king", limit: 5 },
    ])
      expect(parseListRelationships(JSON.stringify(args))).toBeNull();
    expect(parseListRelationships("king")).toBeNull();
  });
});
