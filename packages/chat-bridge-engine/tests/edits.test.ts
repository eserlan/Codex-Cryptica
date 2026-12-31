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

it("attaches full-note revision when fullNote is passed to addRevision, and fails closed without it (#6799)", async () => {
  const longNote = {
    id: "the-upstream-bell",
    title: "The Upstream Bell",
    type: "note",
    content: "A".repeat(45_000),
    lore: "SECRET".repeat(2_000),
    labels: ["one-shot"],
    aliases: ["Bell"],
    parentId: null,
    hidden: false,
  };
  const truncatedReply = JSON.stringify({
    id: longNote.id,
    title: longNote.title,
    type: longNote.type,
    text: longNote.content.slice(0, 1000),
    gmOnlyLore: longNote.lore.slice(0, 1000),
    truncated: true,
    labels: longNote.labels,
    aliases: longNote.aliases,
    parentId: null,
  });
  const withoutFull = JSON.parse(await addRevision(truncatedReply));
  expect(withoutFull.revision).toBeUndefined();

  const withFull = JSON.parse(
    await addRevision(truncatedReply, undefined, longNote),
  );
  expect(withFull.revision).toBe(await revisionOf(longNote));
});

it("allows title rename on truncated notes and rejects body overwrites with field_truncated (#6799)", async () => {
  const longNote = {
    id: "the-upstream-bell",
    title: "The Upstream Bell",
    type: "note",
    content: "B".repeat(42_000),
    lore: "GM_SECRET_TAIL".repeat(2_500),
    labels: ["one-shot"],
    aliases: [],
    parentId: null,
    hidden: false,
  };
  const revision = await revisionOf(longNote);
  const commit = vi.fn(async () => "saved" as const);
  const edits = new NoteEdits(commit, {
    readNote: async () => longNote,
  });

  const bodyRes = JSON.parse(
    await edits.apply(
      JSON.stringify({
        id: longNote.id,
        revision,
        field: "content",
        body: "truncated snippet",
        requestId: "r-content",
      }),
      () => true,
    ),
  );
  expect(bodyRes).toEqual({ status: "invalid", errorCode: "field_truncated" });
  expect(commit).not.toHaveBeenCalled();

  const loreRes = JSON.parse(
    await edits.apply(
      JSON.stringify({
        id: longNote.id,
        revision,
        field: "gmOnlyLore",
        body: "partial lore",
        requestId: "r-lore",
      }),
      () => true,
    ),
  );
  expect(loreRes).toEqual({ status: "invalid", errorCode: "field_truncated" });
  expect(commit).not.toHaveBeenCalled();

  const titleRes = JSON.parse(
    await edits.apply(
      JSON.stringify({
        id: longNote.id,
        revision,
        field: "title",
        body: "The Upstream Bell (Revised)",
        requestId: "r-title",
      }),
      () => true,
    ),
  );
  expect(titleRes).toEqual({ status: "saved" });
  expect(commit).toHaveBeenCalledOnce();
});
