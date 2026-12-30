import { expect, it, vi } from "vitest";
import {
  addRevision,
  normalizeParentId,
  NoteEdits,
  Receipts,
  revisionOf,
  type CommitNote,
} from "../src/edits";
const note = {
  id: "voice",
  type: "note",
  title: "Voice",
  text: "Intro",
  gmOnlyLore: "Secret",
};
async function setup() {
  const live = {
    id: "voice",
    type: "note",
    title: "Voice",
    aliases: [],
    labels: [] as string[],
    parentId: null as string | null,
    content: "Intro",
    lore: "Secret",
    hidden: false,
  };
  const commit = vi.fn<CommitNote>(async (before, { body }) => {
    if (live.lore !== before.gmOnlyLore) return "conflict";
    live.lore = body;
    return "saved";
  });
  const edits = new NoteEdits(commit, {
    readNote: async (id) => (id === live.id ? { ...live } : null),
  });
  const { revision } = JSON.parse(await addRevision(JSON.stringify(note)));
  const request = {
    id: "voice",
    revision,
    requestId: "req-1",
    field: "gmOnlyLore",
    body: "New secret",
  };
  return { commit, edits, request, live };
}
it("binds a single-use revision to an exact note and deduplicates concurrent deliveries", async () => {
  const { commit, edits, request } = await setup();
  const send = () => edits.apply(JSON.stringify(request), () => true);
  expect(await Promise.all([send(), send()])).toEqual([
    '{"status":"saved"}',
    '{"status":"saved"}',
  ]);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(
    await edits.apply(
      JSON.stringify({ ...request, body: "different" }),
      () => true,
    ),
  ).toContain("conflict");
  expect(
    await edits.apply(
      JSON.stringify({ ...request, requestId: "other" }),
      () => true,
    ),
  ).toContain("conflict");
});
it.each(["character", "location", "faction", "a-custom-type"])(
  "gives a %s a revision, like a note",
  async (type) => {
    const text = await addRevision(JSON.stringify({ ...note, type }));
    expect(JSON.parse(text).revision).toBeTruthy();
  },
);
it("gives no revision to an answer that is not an entry", async () => {
  const missing = JSON.stringify({ error: "No such entry" });
  expect(await addRevision(missing)).toBe(missing);
});
it("fails closed on revocation, extra fields, mismatched IDs, truncated reads, and omitted labels", async () => {
  const { commit, edits, request } = await setup();
  for (const patch of [
    { id: "other" },
    { field: "labels" },
    { vault: "other" },
    { body: "" },
  ]) {
    expect(
      await edits.apply(JSON.stringify({ ...request, ...patch }), () => true),
    ).not.toContain("saved");
  }
  expect(
    await addRevision(JSON.stringify({ ...note, truncated: true })),
  ).not.toContain("revision");
  expect(
    await addRevision(JSON.stringify({ ...note, labelsOmitted: 1 })),
  ).not.toContain("revision");
  expect(await edits.apply(JSON.stringify(request), () => false)).not.toContain(
    "saved",
  );
  expect(commit).not.toHaveBeenCalled();
});

it("accepts a one-line title, and refuses any other", async () => {
  const { commit, edits, request } = await setup();
  const send = (body: string) =>
    edits.apply(
      JSON.stringify({ ...request, field: "title", body }),
      () => true,
    );
  for (const body of ["", "  ", "Two\nlines", " Padded", "x".repeat(181)])
    expect(await send(body)).toContain("invalid");
  expect(commit).not.toHaveBeenCalled();
  expect(await send("New voice")).toContain("saved");
  expect(await send("New voice")).toContain("saved");
  expect(commit).toHaveBeenCalledOnce();
});

it("refuses a revision once the entry or its labels have changed, while canonicalising legacy duplicates", async () => {
  const { commit, edits, request, live } = await setup();
  live.content = "The user's own words";
  const send = () => edits.apply(JSON.stringify(request), () => true);
  expect(await send()).toContain("conflict");
  expect(commit).not.toHaveBeenCalled();

  const tagged = await setup();
  tagged.live.labels = ["Publishing", "publishing"];
  const { revision: taggedRevision } = JSON.parse(
    await addRevision(JSON.stringify({ ...note, labels: ["publishing"] })),
  );
  expect(
    await tagged.edits.apply(
      JSON.stringify({ ...tagged.request, revision: taggedRevision }),
      () => true,
    ),
  ).toBe('{"status":"saved"}');
  expect(tagged.commit).toHaveBeenCalledWith(
    expect.objectContaining({ labels: ["publishing"], parentId: null }),
    expect.objectContaining({ id: "voice" }),
    expect.any(Function),
  );

  tagged.live.labels = ["publishing", "canon"];
  expect(
    await tagged.edits.apply(
      JSON.stringify({
        ...tagged.request,
        requestId: "req-2",
        revision: taggedRevision,
      }),
      () => true,
    ),
  ).toContain("conflict");
});

it("includes normalised parentId in Snapshot and invalidates revision when parent changes", async () => {
  expect(normalizeParentId(undefined)).toBeNull();
  expect(normalizeParentId(null)).toBeNull();
  expect(normalizeParentId("")).toBeNull();
  expect(normalizeParentId("  Ashford ")).toBe("ashford");

  const base = {
    id: "voice",
    title: "Voice",
    content: "Intro",
    lore: "Secret",
    labels: [],
  };
  expect(await revisionOf({ ...base, parentId: undefined })).toBe(
    await revisionOf({ ...base, parentId: null }),
  );
  expect(await revisionOf({ ...base, parentId: "" })).toBe(
    await revisionOf({ ...base, parentId: null }),
  );
  expect(await revisionOf({ ...base, parentId: "Ashford" })).toBe(
    await revisionOf({ ...base, parentId: "ashford" }),
  );
  expect(await revisionOf({ ...base, parentId: "ashford" })).not.toBe(
    await revisionOf({ ...base, parentId: "winebridge" }),
  );

  const { commit, edits, request, live } = await setup();
  live.parentId = "winebridge";
  expect(await edits.apply(JSON.stringify(request), () => true)).toContain(
    "conflict",
  );
  expect(commit).not.toHaveBeenCalled();

  const childSetup = await setup();
  childSetup.live.parentId = "Ashford";
  const { revision: childRev } = JSON.parse(
    await addRevision(JSON.stringify({ ...note, parentId: "ashford" })),
  );
  expect(
    await childSetup.edits.apply(
      JSON.stringify({
        ...childSetup.request,
        requestId: "req-child",
        revision: childRev,
      }),
      () => true,
    ),
  ).toBe('{"status":"saved"}');
  expect(childSetup.commit).toHaveBeenCalledWith(
    expect.objectContaining({ parentId: "ashford" }),
    expect.objectContaining({ id: "voice" }),
    expect.any(Function),
  );
});

it("lets the same request be tried again only when it changed nothing", async () => {
  const { commit, edits, request } = await setup();
  const send = () => edits.apply(JSON.stringify(request), () => true);
  commit.mockResolvedValueOnce("editing");
  expect(await send()).toContain("editing");
  expect(await send()).toContain("saved");
  expect(await send()).toContain("saved");
  expect(commit).toHaveBeenCalledTimes(2);

  const lost = await setup();
  lost.commit.mockRejectedValueOnce(new Error("disk"));
  const resend = () =>
    lost.edits.apply(JSON.stringify(lost.request), () => true);
  expect(await resend()).toContain("unknown");
  expect(await resend()).toContain("unknown");
  expect(lost.commit).toHaveBeenCalledOnce();
});

it("forgets only its own outcome, not a newer one with the same ID", async () => {
  const receipts = new Receipts();
  let refuse = (_answer: string) => {};
  const slow = new Promise<string>((resolve) => (refuse = resolve));
  void receipts.add("a", "x", slow);
  const saved = Promise.resolve('{"status":"saved"}');
  // Enough others to push the first one out while it is still running.
  for (let i = 0; i < 32; i++) void receipts.add("other" + i, "x", saved);
  expect(receipts.find("a", "x")).toBeNull();
  void receipts.add("a", "x", saved);
  refuse('{"status":"unavailable"}');
  await slow;
  await Promise.resolve();
  expect(receipts.find("a", "x")).toBe(saved);
});
