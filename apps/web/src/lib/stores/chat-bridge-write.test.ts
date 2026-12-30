import { it, expect, vi } from "vitest";
import { vaultLabelWriter, vaultMover, vaultWriter } from "./chat-bridge-write";

const before = {
  id: "voice",
  content: "Intro",
  gmOnlyLore: "Secret",
  title: "Voice",
  labels: ["guide"],
  aliases: ["The Voice"],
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
    aliases: string[];
    parent?: string;
    _path?: string[];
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
    aliases: ["The Voice"],
    _path: ["voice.md"],
  };
  const updateEntity = vi.fn(async () => true);
  const loadEntityContent = vi.fn(async () => {});
  const notes = {
    entities: {
      voice: live,
      ashford: { id: "ashford", title: "Ashford", type: "location" },
      winebridge: {
        id: "winebridge",
        title: "Winebridge",
        type: "location",
        parent: "ashford",
      },
      child: {
        id: "child",
        title: "Child",
        type: "note",
        parent: "voice",
      },
    } as Record<string, any>,
    isGuest: false,
    isInitialized: true,
    loadEntityContent,
    isContentVerified: () => true,
    activeVaultId: "a" as string | null,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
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
  const move = vaultMover(
    notes as unknown as Parameters<typeof vaultMover>[0],
    editing,
  );
  return { write, writeLabels, move, live, notes, editing, updateEntity };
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

it("moves an entry cleanly, supports root moves and no-ops, and enforces guards", async () => {
  const { move, live, notes, editing, updateEntity } = setup();
  live.visibility = "hidden";
  updateEntity.mockImplementation(
    async (_id: string, patch: Record<string, unknown>) => {
      if (patch.parent === undefined) delete live.parent;
      else live.parent = patch.parent as string;
      return true;
    },
  );

  // Move from root into winebridge.
  expect(
    await move(
      before,
      {
        id: "voice",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m1",
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    oldParentId: null,
    newParentId: "winebridge",
  });
  expect(updateEntity).toHaveBeenCalledWith("voice", {
    parent: "winebridge",
    content: "Intro",
  });
  expect(live.visibility).toBe("hidden");

  // No-op move skips updateEntity.
  updateEntity.mockClear();
  expect(
    await move(
      { ...before, parentId: "winebridge" },
      {
        id: "voice",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m2",
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    oldParentId: "winebridge",
    newParentId: "winebridge",
  });
  expect(updateEntity).not.toHaveBeenCalled();

  // Root move clears parent to undefined on root-file entry.
  expect(
    await move(
      { ...before, parentId: "winebridge" },
      {
        id: "voice",
        newParentId: null,
        revision: "r",
        requestId: "m3",
      },
      () => true,
    ),
  ).toEqual({
    status: "saved",
    id: "voice",
    oldParentId: "winebridge",
    newParentId: null,
  });
  expect(updateEntity).toHaveBeenCalledWith("voice", {
    parent: undefined,
    content: "Intro",
  });
  expect(live.parent).toBeUndefined();

  // Subdirectory-backed root move is rejected.
  updateEntity.mockClear();
  live.parent = "ashford";
  live._path = ["ashford", "voice.md"];
  expect(
    await move(
      { ...before, parentId: "ashford" },
      { id: "voice", newParentId: null, revision: "r", requestId: "m4" },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "subdirectory_root" });
  live._path = ["voice.md"];

  // Self-parent, cycle, missing target, non-normalised target, missing entity.
  expect(
    await move(
      { ...before, parentId: "ashford" },
      { id: "voice", newParentId: "voice", revision: "r", requestId: "m5" },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "self_parent" });
  expect(
    await move(
      { ...before, parentId: "ashford" },
      { id: "voice", newParentId: "child", revision: "r", requestId: "m6" },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "cycle" });
  expect(
    await move(
      { ...before, parentId: "ashford" },
      { id: "voice", newParentId: "nowhere", revision: "r", requestId: "m7" },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "missing_parent" });
  expect(
    await move(
      { ...before, parentId: "ashford" },
      {
        id: "voice",
        newParentId: "Winebridge",
        revision: "r",
        requestId: "m8",
      },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "missing_parent" });
  expect(
    await move(
      { ...before, id: "ghost", parentId: null },
      {
        id: "ghost",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m9",
      },
      () => true,
    ),
  ).toEqual({ status: "invalid", reason: "missing_entity" });

  // Concurrent drift conflicts (parent, title, content, lore, labels).
  for (const patch of [
    { parent: "winebridge" },
    { title: "Changed" },
    { content: "Changed" },
    { lore: "Changed" },
    { labels: ["other"] },
  ]) {
    const saved = { ...live };
    Object.assign(live, patch);
    expect(
      await move(
        { ...before, parentId: "ashford" },
        {
          id: "voice",
          newParentId: "winebridge",
          revision: "r",
          requestId: "m10",
        },
        () => true,
      ),
    ).toEqual({ status: "conflict", reason: "stale_revision" });
    Object.assign(live, saved);
  }

  // Editing, revocation, and guest checks.
  editing.mockReturnValueOnce(true);
  expect(
    await move(
      { ...before, parentId: "ashford" },
      {
        id: "voice",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m11",
      },
      () => true,
    ),
  ).toEqual({ status: "editing" });
  expect(
    await move(
      { ...before, parentId: "ashford" },
      {
        id: "voice",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m12",
      },
      () => false,
    ),
  ).toEqual({ status: "unavailable" });
  notes.isGuest = true;
  expect(
    await move(
      { ...before, parentId: "ashford" },
      {
        id: "voice",
        newParentId: "winebridge",
        revision: "r",
        requestId: "m13",
      },
      () => true,
    ),
  ).toEqual({ status: "unavailable" });
  expect(updateEntity).not.toHaveBeenCalled();
});

it("never says saved when the disk write failed (#6746)", async () => {
  const { write, writeLabels, move, notes, updateEntity } = setup();
  notes.confirmSaved.mockResolvedValue(false);
  const { id, revision, requestId } = edit;
  const common = { id, revision, requestId };
  const yes = () => true;
  expect(await write(before, edit, yes)).toBe("unknown");
  expect(await writeLabels(before, { ...common, add: ["canon"] }, yes)).toEqual(
    { status: "unknown" },
  );
  expect(
    await move(before, { ...common, newParentId: "ashford" }, yes),
  ).toEqual({ status: "unknown" });
  expect(updateEntity).toHaveBeenCalledTimes(3);
});
it("confirms a change that is there already, as its write may have failed (#6746)", async () => {
  const { writeLabels, move, notes, updateEntity } = setup();
  const { id, revision, requestId } = edit;
  const common = { id, revision, requestId };
  const yes = () => true;
  const again = () =>
    Promise.all([
      writeLabels(before, { ...common, add: ["guide"] }, yes),
      move(before, { ...common, newParentId: null }, yes),
    ]);
  notes.confirmSaved.mockResolvedValue(false);
  expect((await again()).map(({ status }) => status)).toEqual([
    "unknown",
    "unknown",
  ]);
  notes.confirmSaved.mockResolvedValue(true);
  expect((await again()).map(({ status }) => status)).toEqual([
    "saved",
    "saved",
  ]);
  expect(updateEntity).not.toHaveBeenCalled();
});
it("confirms against the vault that was open when the write began (#6746)", async () => {
  const { write, notes, updateEntity } = setup();
  updateEntity.mockImplementationOnce(async () => {
    notes.activeVaultId = "b";
    return true;
  });
  await write(before, edit, () => true);
  expect(notes.confirmSaved).toHaveBeenCalledWith("voice", "a");
});
it("atomically preserves previous title as alias on rename and rejects cap overflow", async () => {
  const { write, live, updateEntity } = setup();
  live.aliases = ["Lady Edith"];
  const snap = { ...before, aliases: ["Lady Edith"] };
  expect(
    await write(
      snap,
      {
        id: "voice",
        revision: "r",
        requestId: "r-alias",
        field: "title",
        body: "Edith Marchbank",
        preserveOldTitleAsAlias: true,
      },
      () => true,
    ),
  ).toBe("saved");
  expect(updateEntity).toHaveBeenCalledWith("voice", {
    title: "Edith Marchbank",
    content: "Intro",
    aliases: ["Lady Edith", "Voice"],
  });

  updateEntity.mockClear();
  const fullAliases = Array.from({ length: 16 }, (_, i) => `Alias ${i + 1}`);
  live.aliases = fullAliases;
  expect(
    await write(
      { ...before, aliases: fullAliases },
      {
        id: "voice",
        revision: "r",
        requestId: "r-cap",
        field: "title",
        body: "Edith Marchbank",
        preserveOldTitleAsAlias: true,
      },
      () => true,
    ),
  ).toBe("invalid");
  expect(updateEntity).not.toHaveBeenCalled();
});
