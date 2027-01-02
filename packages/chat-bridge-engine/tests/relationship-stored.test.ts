import { beforeEach, describe, expect, it } from "vitest";
import {
  storeChange,
  withChanges,
  type StoredChange,
  type StoredVault,
} from "../src/changes";
import { edgeRefsOf, edgeTokensOf, type EdgeLink } from "../src/edges";
import { connectionsOf } from "../src/entries";
import { touchedKeys } from "../src/skipped-changes";

const links: EdgeLink[] = [
  { target: "queen", type: "friendly" },
  { target: "duke", type: "enemy", label: "Rival" },
  { target: "duke", type: "enemy", label: "Cousin" },
];

let vault: StoredVault;
beforeEach(() => {
  vault = {
    entries: [
      { id: "king", title: "King", type: "character", connections: links },
      { id: "duke", title: "Duke", type: "character" },
      { id: "queen", title: "Queen", type: "character" },
    ],
    texts: new Map(),
    changes: [],
  };
});

const send = async (name: string, args: object) => {
  const answer = await storeChange(
    { name, value: JSON.stringify(args) },
    {
      open: async () => vault,
      add: async (change) => {
        vault.changes = [...vault.changes, change];
        return "added";
      },
    },
  );
  return JSON.parse(answer!.text);
};
const read = (id: string) => {
  const { byId } = withChanges(vault);
  return connectionsOf(
    id,
    (other) => byId.get(other),
    byId.values(),
    () => false,
  );
};
/** What a client sees of each link that the king holds. */
const tokensOf = async (label: string) => {
  const held = withChanges(vault).byId.get("king")!.connections!;
  const ref = edgeRefsOf("king", held).find(({ link }) => link.label === label);
  return edgeTokensOf(ref!.edge);
};
const target = { sourceId: "king", targetId: "duke" };

describe("a relationship change stored while the page is away", () => {
  it("shows at once, and leaves every other link alone", async () => {
    const args = {
      requestId: "r1",
      ...target,
      ...(await tokensOf("Rival")),
      relation: "friendly",
      label: null,
      hidden: true,
    };
    const answer = await send("update_relationship", args);
    expect(answer).toMatchObject({
      status: "stored",
      id: "king",
      targetId: "duke",
      relation: "friendly",
      hidden: true,
    });
    expect(answer.edgeId).not.toBe(args.edgeId);
    expect(withChanges(vault).byId.get("king")!.connections).toEqual([
      links[0],
      { target: "duke", type: "friendly", hidden: true },
      links[2],
    ]);
    expect(read("duke")).toHaveLength(2);

    // The answer names the link for the next change.
    const next = await send("delete_relationship", {
      requestId: "r2",
      ...target,
      edgeId: answer.edgeId,
      revision: answer.revision,
    });
    expect(next).toMatchObject({ status: "stored", deleted: true });
    expect(withChanges(vault).byId.get("king")!.connections).toEqual([
      links[0],
      links[2],
    ]);
  });

  it("answers a repeat without storing it again, and refuses a reused ID", async () => {
    const args = {
      requestId: "r1",
      ...target,
      ...(await tokensOf("Rival")),
    };
    const first = await send("delete_relationship", args);
    expect(await send("delete_relationship", args)).toEqual(first);
    expect(vault.changes).toHaveLength(1);
    const reused = await send("delete_relationship", {
      ...args,
      targetId: "queen",
    });
    expect(reused.status).not.toBe("stored");
    expect(vault.changes).toHaveLength(1);
  });

  it("says why it cannot be stored", async () => {
    const rival = await tokensOf("Rival");
    const stale = { ...rival, revision: "0".repeat(16) };
    const gone = { ...rival, edgeId: "e_" + "0".repeat(16) };
    const update = (fields: object) =>
      send("update_relationship", { requestId: "r", ...target, ...fields });
    expect(await update({ ...stale, label: "x" })).toMatchObject({
      status: "conflict",
      reason: "stale_revision",
    });
    expect(await update({ ...gone, label: "x" })).toMatchObject({
      status: "conflict",
      reason: "missing_relationship",
    });
    expect(await update({ ...rival, label: "Cousin" })).toMatchObject({
      status: "conflict",
      reason: "duplicate_relationship",
    });
    expect(
      await update({ ...rival, sourceId: "nobody", label: "x" }),
    ).toMatchObject({ status: "invalid", reason: "missing_entity" });
    expect(await update(rival)).toMatchObject({ status: "invalid" });
    expect(vault.changes).toEqual([]);
  });

  it("keeps the user's links when they changed them meanwhile", async () => {
    await send("delete_relationship", {
      requestId: "r1",
      ...target,
      ...(await tokensOf("Rival")),
    });
    const mine = [{ target: "duke", type: "knows" }];
    vault.entries[0] = { ...vault.entries[0], connections: mine };
    expect(withChanges(vault).byId.get("king")!.connections).toEqual(mine);
  });

  it("waits for earlier changes to either entry", async () => {
    await send("delete_relationship", {
      requestId: "r1",
      ...target,
      ...(await tokensOf("Rival")),
    });
    expect(touchedKeys(vault.changes[0] as StoredChange)).toEqual([
      "id:king",
      "id:duke",
    ]);
  });
});
