import { it, expect, vi } from "vitest";
import { vaultLabelWriter, vaultWriter } from "./chat-bridge-write";

const before = {
  id: "voice",
  content: "Intro",
  gmOnlyLore: "Secret",
  title: "Voice",
  labels: ["guide"],
  parentId: null as string | null,
};
const edit = {
  id: "voice",
  revision: "r",
  requestId: "1",
  field: "gmOnlyLore" as const,
  body: "Canon",
};
function setup() {
  const live: {
    id: string;
    title: string;
    type: string;
    content: string;
    lore: string;
    labels: string[];
    parent?: string;
    visibility?: string;
    end_date?: { year: number };
  } = {
    id: before.id,
    title: before.title,
    content: before.content,
    gmOnlyLore: before.gmOnlyLore,
    type: "note",
    lore: "Secret",
    labels: ["guide"],
  };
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
  const writeLabels = vaultLabelWriter(
    notes as unknown as Parameters<typeof vaultLabelWriter>[0],
    editing,
  );
  return { write, writeLabels, live, notes, editing, updateEntity };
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
it("detects parent drift as conflict and normalises mixed-case legacy parent", async () => {
  const { write, live, updateEntity } = setup();
  live.parent = "winebridge";
  expect(await write(before, edit, () => true)).toBe("conflict");
  expect(updateEntity).not.toHaveBeenCalled();

  live.parent = "Ashford";
  expect(
    await write({ ...before, parentId: "ashford" }, edit, () => true),
  ).toBe("saved");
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

it("updates labels safely, skips disk write on no-op, preserves visibility, and reads post-auto-label state", async () => {
  const { writeLabels, live, updateEntity } = setup();
  live.visibility = "visible";
  updateEntity.mockImplementation(
    async (_id: string, patch: Record<string, unknown>) => {
      Object.assign(live, patch);
      return true;
    },
  );

  // Add & remove preserving unrelated labels and saving content immediately without touching visibility.
  expect(
    await writeLabels(
      before,
      {
        id: "voice",
        revision: "r",
        requestId: "l1",
        add: ["  Publishing ", "hidden"],
        remove: ["absent"],
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    labels: ["guide", "publishing", "hidden"],
  });
  expect(updateEntity).toHaveBeenCalledWith("voice", {
    labels: ["guide", "publishing", "hidden"],
    content: "Intro",
  });
  expect(live.visibility).toBe("visible");

  // No-op (already present / absent remove) skips updateEntity.
  updateEntity.mockClear();
  expect(
    await writeLabels(
      { ...before, labels: ["guide", "publishing", "hidden"] },
      {
        id: "voice",
        revision: "r",
        requestId: "l2",
        add: ["Publishing"],
        remove: ["never-there"],
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    labels: ["guide", "publishing", "hidden"],
  });
  expect(updateEntity).not.toHaveBeenCalled();

  // Reflects native applyAutoLabels ("past") from persisted entity state.
  updateEntity.mockImplementationOnce(async (_id, patch) => {
    const next = [...(patch.labels as string[])].filter((l) => l !== "past");
    live.labels = next;
    return true;
  });
  expect(
    await writeLabels(
      { ...before, labels: ["guide", "publishing", "hidden"] },
      {
        id: "voice",
        revision: "r",
        requestId: "l3",
        add: ["past", "canon"],
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    labels: ["guide", "publishing", "hidden", "canon"],
  });
});

it("refuses label updates on conflict, active editing, or unavailable vault", async () => {
  const { writeLabels, live, notes, editing, updateEntity } = setup();
  const labelEdit = {
    id: "voice",
    revision: "r",
    requestId: "l1",
    add: ["canon"],
  };

  editing.mockReturnValueOnce(true);
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "editing",
  });

  live.title = "Changed";
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "conflict",
  });
  live.title = "Voice";

  live.content = "Changed";
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "conflict",
  });
  live.content = "Intro";

  live.lore = "Changed";
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "conflict",
  });
  live.lore = "Secret";

  live.labels = ["guide", "other"];
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "conflict",
  });
  live.labels = ["guide"];

  expect(await writeLabels(before, labelEdit, () => false)).toEqual({
    status: "unavailable",
  });
  notes.isGuest = true;
  expect(await writeLabels(before, labelEdit, () => true)).toEqual({
    status: "unavailable",
  });
  expect(updateEntity).not.toHaveBeenCalled();
});
