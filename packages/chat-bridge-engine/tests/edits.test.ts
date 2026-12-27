import { expect, it, vi } from "vitest";
import { NoteEdits } from "../src/edits";
const note = {
  id: "voice",
  type: "note",
  title: "Voice",
  text: "Intro",
  gmOnlyLore: "Secret",
};
function setup() {
  const commit = vi.fn(async () => "saved" as const);
  const edits = new NoteEdits(commit);
  const { revision } = JSON.parse(edits.remember(JSON.stringify(note)));
  const request = {
    id: "voice",
    revision,
    requestId: "req-1",
    field: "gmOnlyLore",
    body: "New secret",
  };
  return { commit, edits, request };
}
it("binds a single-use revision to an exact note and deduplicates concurrent deliveries", async () => {
  const { commit, edits, request } = setup();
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
  (type) => {
    const { edits } = setup();
    const text = edits.remember(JSON.stringify({ ...note, type }));
    expect(JSON.parse(text).revision).toBeTruthy();
  },
);
it("gives no revision to an answer that is not an entry", () => {
  const { edits } = setup();
  const missing = JSON.stringify({ error: "No such entry" });
  expect(edits.remember(missing)).toBe(missing);
});
it("fails closed on revocation, extra fields, mismatched IDs and truncated reads", async () => {
  const { commit, edits, request } = setup();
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
    edits.remember(JSON.stringify({ ...note, truncated: true })),
  ).not.toContain("revision");
  expect(await edits.apply(JSON.stringify(request), () => false)).not.toContain(
    "saved",
  );
  expect(commit).not.toHaveBeenCalled();
});

it("accepts a one-line title, and refuses any other", async () => {
  const { commit, edits, request } = setup();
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
