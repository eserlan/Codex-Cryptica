import { expect, it, vi } from "vitest";
import { NoteEdits } from "../src/edits";
const note = {
  id: "voice",
  type: "note",
  title: "Voice",
  content: "Intro",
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
