import { describe, expect, it, mock } from "bun:test";
import {
  applyAliasMutation,
  canonicalAliasEditPayload,
  hasAliasBoundOverflow,
  NoteAliasEdits,
  parseAliasEdit,
  type AliasEdit,
  type CommitAliases,
} from "../src/alias-edits";
import { revisionOf } from "../src/edits";
import type { SharedNote } from "../src/types";

const baseNote = (overrides: Partial<SharedNote> = {}): SharedNote => ({
  id: "hero",
  title: "Lord Vane",
  type: "person",
  aliases: ["The Regent", "Old Name"],
  labels: ["noble"],
  parentId: null,
  content: "A stern ruler.",
  lore: "Secretly a ghost.",
  hidden: false,
  ...overrides,
});

describe("parseAliasEdit", () => {
  it("accepts add-only, remove-only, and combined mutations", () => {
    const addOnly = parseAliasEdit(
      JSON.stringify({
        id: "hero",
        revision: "rev-1",
        requestId: "req-1",
        add: ["  Lord  Vane  ", "lord vane"],
      }),
    );
    expect(addOnly).toEqual({
      id: "hero",
      revision: "rev-1",
      requestId: "req-1",
      add: ["Lord Vane"],
    });

    const removeOnly = parseAliasEdit(
      JSON.stringify({
        id: "hero",
        revision: "rev-1",
        requestId: "req-2",
        remove: ["Old Name"],
      }),
    );
    expect(removeOnly).toEqual({
      id: "hero",
      revision: "rev-1",
      requestId: "req-2",
      remove: ["Old Name"],
    });

    const both = parseAliasEdit(
      JSON.stringify({
        id: "hero",
        revision: "rev-1",
        requestId: "req-3",
        expectedVaultId: "vault-1",
        add: ["The Shadow"],
        remove: ["Old Name"],
      }),
    );
    expect(both).toEqual({
      id: "hero",
      revision: "rev-1",
      requestId: "req-3",
      expectedVaultId: "vault-1",
      add: ["The Shadow"],
      remove: ["Old Name"],
    });
  });

  it("rejects empty mutations, key-insensitive overlap, extra keys, and invalid entries", () => {
    const base = { id: "hero", revision: "rev-1", requestId: "req-1" };
    // Neither add nor remove, or both empty
    expect(parseAliasEdit(JSON.stringify(base))).toBeNull();
    expect(
      parseAliasEdit(JSON.stringify({ ...base, add: [], remove: [] })),
    ).toBeNull();
    // Overlap by key (case/whitespace insensitive)
    expect(
      parseAliasEdit(
        JSON.stringify({
          ...base,
          add: ["The Shadow"],
          remove: ["  the  shadow "],
        }),
      ),
    ).toBeNull();
    // Extra property
    expect(
      parseAliasEdit(JSON.stringify({ ...base, add: ["A"], extra: true })),
    ).toBeNull();
    // Invalid alias entries: blank, non-string, control char, > 240 chars, > 16 items
    expect(
      parseAliasEdit(JSON.stringify({ ...base, add: ["   "] })),
    ).toBeNull();
    expect(parseAliasEdit(JSON.stringify({ ...base, add: [42] }))).toBeNull();
    expect(
      parseAliasEdit(JSON.stringify({ ...base, add: ["bad\nalias"] })),
    ).toBeNull();
    expect(
      parseAliasEdit(JSON.stringify({ ...base, add: ["x".repeat(241)] })),
    ).toBeNull();
    expect(
      parseAliasEdit(
        JSON.stringify({
          ...base,
          add: Array.from({ length: 17 }, (_, i) => `a-${i}`),
        }),
      ),
    ).toBeNull();
    // Invalid JSON / invalid bridge keys
    expect(parseAliasEdit("not-json")).toBeNull();
    expect(
      parseAliasEdit(JSON.stringify({ ...base, id: "", add: ["A"] })),
    ).toBeNull();
  });
});

describe("applyAliasMutation & bounds", () => {
  it("preserves unrelated aliases and existing display casing on key match", () => {
    const next = applyAliasMutation(["The Regent", "Old Name"], {
      add: ["the regent", "High Lord"],
      remove: ["  old  name "],
    });
    expect(next).toEqual(["The Regent", "High Lord"]);
  });

  it("detects post-mutation overflow past 16 aliases", () => {
    const existing = Array.from({ length: 15 }, (_, i) => `Alias ${i}`);
    expect(hasAliasBoundOverflow(existing, { add: ["Alias 15"] })).toBe(false);
    expect(
      hasAliasBoundOverflow(existing, { add: ["Alias 15", "Alias 16"] }),
    ).toBe(true);
    expect(
      hasAliasBoundOverflow(existing, {
        add: ["Alias 15", "Alias 16"],
        remove: ["Alias 0"],
      }),
    ).toBe(false);
  });
});

describe("canonicalAliasEditPayload", () => {
  it("matches reordered/whitespace variants but differs on display casing", () => {
    const a: AliasEdit = {
      id: "hero",
      revision: "r1",
      requestId: "q1",
      add: ["Beta", "Alpha"],
    };
    const b: AliasEdit = {
      id: "hero",
      revision: "r1",
      requestId: "q1",
      add: ["  Alpha ", "Beta"],
    };
    const c: AliasEdit = {
      id: "hero",
      revision: "r1",
      requestId: "q1",
      add: ["ALPHA", "Beta"],
    };
    expect(canonicalAliasEditPayload(a)).toBe(canonicalAliasEditPayload(b));
    expect(canonicalAliasEditPayload(a)).not.toBe(canonicalAliasEditPayload(c));
  });
});

describe("NoteAliasEdits", () => {
  it("commits valid edits, replays same requestId, and rejects casing mismatch", async () => {
    const note = baseNote();
    const rev = await revisionOf(note);
    const commit = mock<CommitAliases>(async (_before, _edit, _current) => ({
      status: "saved",
      id: "hero",
      aliases: ["The Regent", "High Lord"],
    }));
    const edits = new NoteAliasEdits(commit, { readNote: async () => note });
    const payload = JSON.stringify({
      id: "hero",
      revision: rev,
      requestId: "req-1",
      add: ["High Lord"],
      remove: ["Old Name"],
    });

    const first = JSON.parse(await edits.apply(payload, () => true));
    expect(first).toEqual({
      status: "saved",
      id: "hero",
      aliases: ["The Regent", "High Lord"],
    });
    expect(commit).toHaveBeenCalledTimes(1);

    // Replay returns cached result without calling commit again
    const replay = JSON.parse(await edits.apply(payload, () => true));
    expect(replay).toEqual(first);
    expect(commit).toHaveBeenCalledTimes(1);

    // Same requestId with different display casing returns conflict
    const mismatch = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "hero",
          revision: rev,
          requestId: "req-1",
          add: ["high lord"],
          remove: ["Old Name"],
        }),
        () => true,
      ),
    );
    expect(mismatch).toEqual({ status: "conflict" });
  });

  it("evicts editing from receipts so caller can retry, and maps thrown error to unknown", async () => {
    const note = baseNote();
    const rev = await revisionOf(note);
    let mode: "editing" | "throw" = "editing";
    const commit = mock<CommitAliases>(async () => {
      if (mode === "editing") return { status: "editing" };
      throw new Error("disk failure");
    });
    const edits = new NoteAliasEdits(commit, { readNote: async () => note });
    const payload = JSON.stringify({
      id: "hero",
      revision: rev,
      requestId: "req-retry",
      add: ["New Alias"],
    });

    expect(JSON.parse(await edits.apply(payload, () => true))).toEqual({
      status: "editing",
    });
    mode = "throw";
    expect(JSON.parse(await edits.apply(payload, () => true))).toEqual({
      status: "unknown",
    });
    expect(commit).toHaveBeenCalledTimes(2);
  });
});
