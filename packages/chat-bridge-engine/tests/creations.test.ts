import { expect, it, vi } from "vitest";
import { Creations } from "../src/creations";
const entry = { requestId: "req", title: "Publishing" };
const link = {
  sourceId: "a",
  targetId: "b",
  requestId: "link",
  relation: "related_to",
};
const current = () => true;
const saved = { status: "saved", id: "publishing" } as const;
it("rejects malformed or overprivileged commands at the tab", async () => {
  const create = vi.fn(async () => saved);
  const queue = new Creations(create);
  for (const args of [
    { ...entry, id: "forced" },
    { ...entry, title: " " },
    { ...entry, type: "bogus" },
    { ...entry, content: "a".repeat(24001) },
    { ...entry, hidden: "true" },
  ])
    expect(
      await queue.apply("create_entity", JSON.stringify(args), current),
    ).toContain("invalid");
  for (const args of [
    { ...link, targetId: "a" },
    { ...link, relation: "parent_of" },
    { ...link, label: "" },
  ])
    expect(
      await queue.apply("create_relationship", JSON.stringify(args), current),
    ).toContain("invalid");
  expect(create).not.toHaveBeenCalled();
});
it("checks again after a queued operation and detects reused IDs", async () => {
  let active = true;
  const create = vi.fn(async () => {
    active = false;
    return saved;
  });
  const queue = new Creations(create);
  const call = (cmd: object) =>
    queue.apply("create_entity", JSON.stringify(cmd), () => active);
  const first = call(entry);
  const replay = call(entry);
  const conflict = call({ ...entry, title: "Changed" });
  const later = call({ ...entry, requestId: "another", title: "New" });
  expect(await first).toEqual(JSON.stringify(saved));
  expect(await replay).toEqual(await first);
  expect(await conflict).toContain("conflict");
  expect(await later).toContain("unavailable");
  expect(create).toHaveBeenCalledTimes(1);
});
it("does not retry after an uncertain save", async () => {
  const create = vi.fn(async () => {
    throw new Error("storage");
  });
  const queue = new Creations(create);
  for (let i = 0; i < 2; i++)
    expect(
      await queue.apply("create_relationship", JSON.stringify(link), current),
    ).toContain("unknown");
  expect(create).toHaveBeenCalledTimes(1);
});
