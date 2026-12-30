import { describe, expect, it } from "bun:test";
import {
  canonicalEditPayload,
  planTitleRenameAliases,
  revisionOf,
  toSharedNote,
  type StoredVault,
  type VaultEntry,
} from "../src";
import { storeChange, withChanges } from "../src/changes";
import { NoteEdits, parseEdit } from "../src/edits";
import type { SharedNote } from "../src/types";

const baseNote: SharedNote = {
  id: "edith",
  title: "Edith Fellward",
  content: "A scholar of Ash.",
  lore: "Secret lineage.",
  labels: ["npc"],
  aliases: ["Lady Edith"],
  parentId: null,
  type: "person",
};

describe("planTitleRenameAliases", () => {
  it("leaves aliases unchanged when preserveOldTitleAsAlias is omitted or false", () => {
    expect(
      planTitleRenameAliases(
        { title: "Edith Fellward", aliases: ["Lady Edith"] },
        "Edith Marchbank",
      ),
    ).toEqual({ ok: true, aliases: ["Lady Edith"], changed: false });
    expect(
      planTitleRenameAliases(
        { title: "Edith Fellward", aliases: ["Lady Edith"] },
        "Edith Marchbank",
        false,
      ),
    ).toEqual({ ok: true, aliases: ["Lady Edith"], changed: false });
  });

  it("appends the previous title and preserves existing display casing", () => {
    expect(
      planTitleRenameAliases(
        { title: "Edith Fellward", aliases: ["Lady Edith"] },
        "Edith Marchbank",
        true,
      ),
    ).toEqual({
      ok: true,
      aliases: ["Lady Edith", "Edith Fellward"],
      changed: true,
    });
  });

  it("skips adding a redundant self-alias on case/whitespace/NFC-equivalent renames", () => {
    expect(
      planTitleRenameAliases(
        { title: "Café", aliases: ["Old"] },
        "  cafe\u0301  ",
        true,
      ),
    ).toEqual({ ok: true, aliases: ["Old"], changed: false });
  });

  it("preserves existing alias display casing when old title is already aliased", () => {
    expect(
      planTitleRenameAliases(
        { title: "edith fellward", aliases: ["Edith Fellward"] },
        "Edith Marchbank",
        true,
      ),
    ).toEqual({ ok: true, aliases: ["Edith Fellward"], changed: false });
  });

  it("fails closed with alias_limit_exceeded when adding the old title exceeds 16 aliases", () => {
    const aliases = Array.from({ length: 16 }, (_, i) => `Alias ${i + 1}`);
    const result = planTitleRenameAliases(
      { title: "Edith Fellward", aliases },
      "Edith Marchbank",
      true,
    );
    expect(result).toEqual({
      ok: false,
      errorCode: "alias_limit_exceeded",
      message: expect.stringContaining("16-alias"),
    });
  });

  it("fails closed with invalid_old_title for unnormalisable legacy titles", () => {
    expect(
      planTitleRenameAliases(
        { title: "bad\ntitle", aliases: [] },
        "Edith Marchbank",
        true,
      ).ok,
    ).toBe(false);
    expect(
      planTitleRenameAliases(
        { title: "x".repeat(241), aliases: [] },
        "Edith Marchbank",
        true,
      ).ok,
    ).toBe(false);
  });
});

describe("parseEdit & canonicalEditPayload for preserveOldTitleAsAlias", () => {
  it("accepts boolean preserveOldTitleAsAlias only on field: title", () => {
    expect(
      parseEdit(
        JSON.stringify({
          id: "edith",
          revision: "r1",
          requestId: "req-1",
          field: "title",
          body: "Edith Marchbank",
          preserveOldTitleAsAlias: true,
        }),
      ),
    ).toMatchObject({ preserveOldTitleAsAlias: true });

    expect(
      parseEdit(
        JSON.stringify({
          id: "edith",
          revision: "r1",
          requestId: "req-2",
          field: "content",
          body: "New body",
          preserveOldTitleAsAlias: true,
        }),
      ),
    ).toBeNull();

    expect(
      parseEdit(
        JSON.stringify({
          id: "edith",
          revision: "r1",
          requestId: "req-3",
          field: "title",
          body: "Edith Marchbank",
          preserveOldTitleAsAlias: "true",
        }),
      ),
    ).toBeNull();
  });

  it("canonicalises omitted and false identically while distinguishing true", () => {
    const omitted = parseEdit(
      JSON.stringify({
        id: "edith",
        revision: "r1",
        requestId: "req-1",
        field: "title",
        body: "Edith Marchbank",
      }),
    )!;
    const explicitFalse = parseEdit(
      JSON.stringify({
        id: "edith",
        revision: "r1",
        requestId: "req-1",
        field: "title",
        body: "Edith Marchbank",
        preserveOldTitleAsAlias: false,
      }),
    )!;
    const explicitTrue = parseEdit(
      JSON.stringify({
        id: "edith",
        revision: "r1",
        requestId: "req-1",
        field: "title",
        body: "Edith Marchbank",
        preserveOldTitleAsAlias: true,
      }),
    )!;

    expect(canonicalEditPayload(omitted)).toBe(
      canonicalEditPayload(explicitFalse),
    );
    expect(canonicalEditPayload(explicitTrue)).not.toBe(
      canonicalEditPayload(explicitFalse),
    );
  });
});

describe("NoteEdits & background answerInBackground", () => {
  it("rejects alias_limit_exceeded atomically in NoteEdits without calling commit", async () => {
    const fullNote: SharedNote = {
      ...baseNote,
      aliases: Array.from({ length: 16 }, (_, i) => `Alias ${i + 1}`),
    };
    const revision = await revisionOf(fullNote);
    let committed = false;
    const edits = new NoteEdits(
      async () => {
        committed = true;
        return "saved";
      },
      { readNote: async () => fullNote },
    );
    const raw = await edits.apply(
      JSON.stringify({
        id: fullNote.id,
        revision,
        requestId: "req-cap",
        field: "title",
        body: "New Name",
        preserveOldTitleAsAlias: true,
      }),
      () => true,
    );
    expect(JSON.parse(raw)).toEqual({
      status: "invalid",
      errorCode: "alias_limit_exceeded",
    });
    expect(committed).toBe(false);
  });

  it("projects both title and preserved alias in background SW mode and keeps hidden entries private", async () => {
    const entry: VaultEntry = {
      id: "secret-npc",
      title: "Shadow",
      type: "person",
      aliases: ["The Whisper"],
      visibility: "hidden",
    };
    const vault: StoredVault = {
      entries: [entry],
      texts: new Map([["secret-npc", { content: "In the dark.", lore: "GM" }]]),
      changes: [],
    };
    const initialRev = await revisionOf({
      id: "secret-npc",
      title: "Shadow",
      content: "In the dark.",
      lore: "GM",
      labels: [],
      aliases: ["The Whisper"],
      parentId: null,
    });

    const editOutcome = await storeChange(
      {
        name: "update_entity",
        value: JSON.stringify({
          id: "secret-npc",
          revision: initialRev,
          requestId: "bg-1",
          field: "title",
          body: "Nightveil",
          preserveOldTitleAsAlias: true,
        }),
      },
      {
        open: async () => vault,
        add: async (change) => {
          vault.changes = [...vault.changes, change];
          return "added";
        },
      },
    );
    expect(editOutcome).toBeDefined();
    expect(JSON.parse(editOutcome!.text)).toMatchObject({ status: "stored" });

    const view = withChanges(vault);
    const updatedEntry = view.byId.get("secret-npc")!;
    const updatedText = view.texts.get("secret-npc")!;
    expect(updatedEntry.title).toBe("Nightveil");
    expect(updatedEntry.aliases).toEqual(["The Whisper", "Shadow"]);
    expect(updatedEntry.visibility).toBe("hidden");

    const note = toSharedNote(updatedEntry, updatedText, false);
    expect(await revisionOf(note)).not.toBe(initialRev);
  });
});
