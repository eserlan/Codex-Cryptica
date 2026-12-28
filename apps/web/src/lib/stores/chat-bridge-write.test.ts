import { it, expect, vi } from "vitest";
import { vaultWriter } from "./chat-bridge-write";

const before = {
  id: "voice",
  content: "Intro",
  gmOnlyLore: "Secret",
  title: "Voice",
  labels: ["guide"],
};
const edit = {
  id: "voice",
  revision: "r",
  requestId: "1",
  field: "gmOnlyLore" as const,
  body: "Canon",
};
function setup() {
  const live = { ...before, type: "note", lore: "Secret", labels: ["guide"] };
  const updateEntity = vi.fn(async () => true);
  const loadEntityContent = vi.fn(async () => {});
  const notes = {
    entities: { voice: live },
    isGuest: false,
    isInitialized: true,
    loadEntityContent,
    isContentVerified: () => true,
    updateEntity,
  };
  const editing = vi.fn(() => false);
  const write = vaultWriter(
    notes as unknown as Parameters<typeof vaultWriter>[0],
    editing,
  );
  return { write, live, notes, editing, updateEntity };
}
it("saves only the chosen field without a review step", async () => {
  const { write, updateEntity } = setup();
  expect(await write(before, edit, () => true)).toBe("saved");
  expect(updateEntity).toHaveBeenCalledWith("voice", { lore: "Canon" });
  expect(await write(before, { ...edit, field: "content" }, () => true)).toBe(
    "saved",
  );
  expect(updateEntity).toHaveBeenLastCalledWith("voice", { content: "Canon" });
});
it("renames an entry, and refuses a rename based on an old name", async () => {
  const { write, live, updateEntity } = setup();
  const rename = { ...edit, field: "title" as const, body: "Tone" };
  expect(await write(before, rename, () => true)).toBe("saved");
  // Nothing but the title changes. The same text makes it save at once.
  expect(updateEntity).toHaveBeenCalledWith("voice", {
    title: "Tone",
    content: "Intro",
  });
  live.title = "My own name";
  expect(await write(before, rename, () => true)).toBe("conflict");
  expect(updateEntity).toHaveBeenCalledOnce();
});
it("saves an entry that is not a note", async () => {
  const { write, live, updateEntity } = setup();
  live.type = "character";
  expect(await write(before, edit, () => true)).toBe("saved");
  expect(updateEntity).toHaveBeenCalledWith("voice", { lore: "Canon" });
});
it("detects label drift as conflict while canonicalising legacy mixed-case duplicates", async () => {
  const { write, live, updateEntity } = setup();
  live.labels = ["  Guide ", "guide"];
  expect(await write(before, edit, () => true)).toBe("saved");
  expect(updateEntity).toHaveBeenCalledTimes(1);

  live.labels = ["guide", "canon"];
  expect(await write(before, edit, () => true)).toBe("conflict");
  expect(updateEntity).toHaveBeenCalledTimes(1);
});
it("checks the live editor, vault and note again after loading", async () => {
  const { write, live, notes, editing, updateEntity } = setup();
  let active = true;
  notes.loadEntityContent.mockImplementationOnce(async () => {
    active = false;
  });
  expect(await write(before, edit, () => active)).toBe("unavailable");
  editing.mockReturnValueOnce(false).mockReturnValueOnce(true);
  expect(await write(before, edit, () => true)).toBe("editing");
  live.content = "A newer intro";
  expect(await write(before, edit, () => true)).toBe("conflict");
  notes.isGuest = true;
  expect(await write(before, edit, () => true)).toBe("unavailable");
  expect(updateEntity).not.toHaveBeenCalled();
});
