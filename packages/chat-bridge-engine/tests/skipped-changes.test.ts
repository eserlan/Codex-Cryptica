import { describe, expect, it } from "vitest";
import type { StoredChange } from "../src/changes";
import { SkippedChanges, touchedKeys } from "../src/skipped-changes";

const before = (id: string, title = id) => ({
  id,
  title,
  content: "",
  labels: [],
  aliases: [],
  parentId: null,
});
const base = { payload: "", title: "" };
const edit = (id: string, field: "content" | "title" = "content", body = "") =>
  ({
    ...base,
    kind: "edit",
    requestId: `edit-${id}`,
    before: before(id),
    edit: { id, field, body, revision: "r", requestId: `edit-${id}` },
  }) as StoredChange;
const move = (id: string, from: string | null, to: string | null) =>
  ({
    ...base,
    kind: "move",
    requestId: `move-${id}`,
    before: before(id),
    edit: { id, newParentId: to, revision: "r", requestId: `move-${id}` },
    oldParentId: from,
    newParentId: to,
  }) as StoredChange;
const aliases = (id: string) =>
  ({
    ...base,
    kind: "aliases",
    requestId: `aliases-${id}`,
    before: before(id),
    afterAliases: ["Monarch"],
    edit: { id, add: ["Monarch"], revision: "r", requestId: `aliases-${id}` },
  }) as StoredChange;
const entry = (id: string, title: string, parentId?: string) =>
  ({
    ...base,
    kind: "entry",
    requestId: `entry-${id}`,
    id,
    command: { name: "create_entity", requestId: "", title, parentId },
  }) as StoredChange;
const link = (sourceId: string, targetId: string) =>
  ({
    ...base,
    kind: "link",
    requestId: `link-${sourceId}`,
    command: { name: "create_relationship", sourceId, targetId },
  }) as StoredChange;

const blocks = (first: StoredChange, second: StoredChange) => {
  const skipped = new SkippedChanges();
  skipped.add(first);
  return skipped.blocks(second);
};

describe("SkippedChanges", () => {
  it.each<[string, StoredChange, StoredChange]>([
    ["the same entry", edit("king"), edit("king")],
    ["an alias change to the same entry", aliases("king"), edit("king")],
    ["a link to a new entry", entry("queen", "Queen"), link("king", "queen")],
    ["an entry inside a new one", entry("a", "A"), entry("b", "B", "a")],
    ["a move into a new entry", entry("a", "A"), move("king", null, "a")],
    // The first move can be what makes the second one free of loops.
    ["any other move", move("a", "b", null), move("c", null, "d")],
    [
      "an entry that takes a freed name",
      edit("king", "title", "Old king"),
      entry("king-2", " KING "),
    ],
  ])("makes %s wait", (_, first, second) => {
    expect(blocks(first, second)).toBe(true);
  });

  it("lets unrelated changes pass", () => {
    expect(blocks(edit("king"), edit("queen"))).toBe(false);
    expect(blocks(edit("king"), entry("queen", "Queen"))).toBe(false);
    expect(blocks(move("a", null, "b"), edit("c"))).toBe(false);
  });

  it("passes the wait on to what builds on a dependent change", () => {
    const skipped = new SkippedChanges();
    skipped.add(edit("king"));
    const second = link("king", "queen");
    expect(skipped.blocks(second)).toBe(true);
    skipped.add(second);
    expect(skipped.blocks(edit("queen"))).toBe(true);
    expect([skipped.size, skipped.has(second)]).toEqual([2, true]);
    expect(skipped.has(edit("queen"))).toBe(false);
  });

  it("knows no key for the vault root", () => {
    expect(touchedKeys(move("king", null, null))).toEqual(["id:king", "moves"]);
  });

  it("tracks identical requestIds independently across grants and legacy undefined", () => {
    const skipped = new SkippedChanges();
    const changeA: StoredChange = { ...edit("king"), grantId: "g-a" };
    const changeB: StoredChange = { ...edit("king"), grantId: "g-b" };
    const changeLegacy: StoredChange = edit("king");

    skipped.add(changeA);
    expect(skipped.has(changeA)).toBe(true);
    expect(skipped.has(changeB)).toBe(false);
    expect(skipped.has(changeLegacy)).toBe(false);

    skipped.add(changeLegacy);
    expect(skipped.size).toBe(2);
    expect(skipped.has(changeLegacy)).toBe(true);
    expect(skipped.has(changeB)).toBe(false);
  });
});
