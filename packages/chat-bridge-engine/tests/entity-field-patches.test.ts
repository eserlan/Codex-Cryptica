import { describe, expect, it } from "vitest";
import {
  buildWorkerMetaFields,
  CLIENT_CAPABILITIES,
} from "../src/capabilities";
import { makeEntityRevision, Receipts, revisionOf } from "../src/edits";
import {
  applyFieldPatches,
  NoteFieldPatches,
  parsePatchEntityFieldArgs,
} from "../src/entity-field-patches";
import { answerIfOutdated } from "../src/outdated-app";
import type { SharedNote } from "../src/types";

function makeBellNote(overrides: Partial<SharedNote> = {}): SharedNote {
  const longLore = `${"## GM Cheat Sheet\nThe silver bell tolls thrice.\n".repeat(900)}## Secret Finale\nKeep this trailing GM lore intact.`;
  return {
    id: "the-upstream-bell",
    title: "The Upstream Bell",
    type: "adventure",
    content:
      "# The Upstream Bell\n\nA bronze bell hangs above [[Millbridge]].\n\n## Scene 2\nThe bell rings at dusk.",
    lore: longLore,
    labels: ["adventure", "mystery"],
    aliases: ["Upstream Bell"],
    parentId: "region-1",
    hidden: false,
    ...overrides,
  };
}

describe("patch_entity_field registration", () => {
  it("registers patch_entity_field in foreground capabilities and omits it from worker metadata", () => {
    expect(CLIENT_CAPABILITIES).toContain("patch_entity_field");
    expect(buildWorkerMetaFields().capabilities).not.toContain(
      "patch_entity_field",
    );
    expect(answerIfOutdated("patch_entity_field")).toBeNull();
  });
});

describe("parsePatchEntityFieldArgs", () => {
  it("accepts valid single and replaceAll edit payloads", () => {
    const parsed = parsePatchEntityFieldArgs(
      JSON.stringify({
        id: "the-upstream-bell",
        revision: "rev-1",
        requestId: "req-1",
        field: "gmOnlyLore",
        edits: [
          { find: "silver bell", replace: "iron lantern" },
          {
            find: "tolls",
            replace: "glows",
            replaceAll: true,
            expectedMatches: 3,
          },
        ],
      }),
    );
    expect(parsed).toEqual({
      id: "the-upstream-bell",
      revision: "rev-1",
      requestId: "req-1",
      field: "gmOnlyLore",
      edits: [
        { find: "silver bell", replace: "iron lantern" },
        {
          find: "tolls",
          replace: "glows",
          replaceAll: true,
          expectedMatches: 3,
        },
      ],
    });
  });

  it("rejects invalid payloads, unknown keys, empty edits, and unguarded replaceAll", () => {
    const base = {
      id: "the-upstream-bell",
      revision: "rev-1",
      requestId: "req-1",
      field: "content",
      edits: [{ find: "bell", replace: "lantern" }],
    };
    expect(parsePatchEntityFieldArgs("not-json")).toBeNull();
    expect(
      parsePatchEntityFieldArgs(JSON.stringify({ ...base, extra: true })),
    ).toBeNull();
    expect(
      parsePatchEntityFieldArgs(JSON.stringify({ ...base, field: "title" })),
    ).toBeNull();
    expect(
      parsePatchEntityFieldArgs(JSON.stringify({ ...base, edits: [] })),
    ).toBeNull();
    expect(
      parsePatchEntityFieldArgs(
        JSON.stringify({
          ...base,
          edits: [{ find: "", replace: "x" }],
        }),
      ),
    ).toBeNull();
    // replaceAll without expectedMatches is rejected
    expect(
      parsePatchEntityFieldArgs(
        JSON.stringify({
          ...base,
          edits: [{ find: "bell", replace: "lantern", replaceAll: true }],
        }),
      ),
    ).toBeNull();
    // expectedMatches != 1 without replaceAll is rejected
    expect(
      parsePatchEntityFieldArgs(
        JSON.stringify({
          ...base,
          edits: [{ find: "bell", replace: "lantern", expectedMatches: 2 }],
        }),
      ),
    ).toBeNull();
  });
});

describe("applyFieldPatches", () => {
  it("applies sequential exact replacements and preserves $&/$1 literals", () => {
    const res = applyFieldPatches(
      "A bronze bell hangs above [[Millbridge]]. The bell rings.",
      [
        { find: "bronze bell", replace: "iron $& lantern $1" },
        { find: "The bell rings.", replace: "The lantern glows." },
      ],
    );
    expect(res).toEqual({
      ok: true,
      text: "A iron $& lantern $1 hangs above [[Millbridge]]. The lantern glows.",
      editsApplied: 2,
      replacements: 2,
    });
  });

  it("rejects missing, ambiguous, and count-mismatched edits atomically", () => {
    const text = "bell one, bell two, bell three";
    expect(
      applyFieldPatches(text, [{ find: "missing", replace: "x" }]),
    ).toEqual({
      ok: false,
      errorCode: "patch_not_found",
      failedEditIndex: 0,
      matchCount: 0,
    });

    expect(
      applyFieldPatches(text, [{ find: "bell", replace: "horn" }]),
    ).toEqual({
      ok: false,
      errorCode: "patch_ambiguous",
      failedEditIndex: 0,
      matchCount: 3,
    });

    expect(
      applyFieldPatches(text, [
        { find: "bell", replace: "horn", replaceAll: true, expectedMatches: 2 },
      ]),
    ).toEqual({
      ok: false,
      errorCode: "patch_count_mismatch",
      failedEditIndex: 0,
      matchCount: 3,
      expectedMatches: 2,
    });

    // Atomicity: edit 0 succeeds, edit 1 fails -> overall failure at index 1
    expect(
      applyFieldPatches(text, [
        { find: "bell one", replace: "horn one" },
        { find: "nonexistent", replace: "x" },
      ]),
    ).toEqual({
      ok: false,
      errorCode: "patch_not_found",
      failedEditIndex: 1,
      matchCount: 0,
    });
  });
});

describe("NoteFieldPatches", () => {
  it("patches long gmOnlyLore without losing trailing sections, supports retries, and rejects stale revisions", async () => {
    let liveNote = makeBellNote();
    const commits: Array<{ field: string; body: string }> = [];
    const patches = new NoteFieldPatches(
      async (_before, edit) => {
        commits.push({ field: edit.field, body: edit.body });
        liveNote = {
          ...liveNote,
          content: edit.field === "content" ? edit.body : liveNote.content,
          lore: edit.field === "gmOnlyLore" ? edit.body : liveNote.lore,
        };
        return "saved";
      },
      { readNote: async (id) => (id === liveNote.id ? liveNote : null) },
    );

    const rev0 = await makeEntityRevision(liveNote);
    const payload = JSON.stringify({
      id: liveNote.id,
      revision: rev0,
      requestId: "req-bell-1",
      field: "gmOnlyLore",
      edits: [
        {
          find: "The silver bell tolls thrice.",
          replace: "The iron lantern flickers thrice.",
          replaceAll: true,
          expectedMatches: 900,
        },
      ],
    });

    const firstRes = JSON.parse(await patches.apply(payload, () => true));
    expect(firstRes.status).toBe("saved");
    expect(firstRes.editsApplied).toBe(1);
    expect(firstRes.replacements).toBe(900);
    expect(firstRes.revision).toBe(await revisionOf(liveNote));
    expect(firstRes.revision).not.toBe(rev0);
    expect(liveNote.lore).toContain(
      "## Secret Finale\nKeep this trailing GM lore intact.",
    );
    expect(liveNote.lore).not.toContain("silver bell");
    expect(liveNote.content).toContain("[[Millbridge]]");
    expect(commits).toHaveLength(1);

    // Idempotent retry with same requestId and identical payload replays cached result
    const retryRes = JSON.parse(await patches.apply(payload, () => true));
    expect(retryRes).toEqual(firstRes);
    expect(commits).toHaveLength(1);

    // Reusing requestId with different payload is rejected as conflict
    const conflictIdRes = JSON.parse(
      await patches.apply(
        JSON.stringify({
          id: liveNote.id,
          revision: firstRes.revision,
          requestId: "req-bell-1",
          field: "content",
          edits: [{ find: "bronze bell", replace: "iron lantern" }],
        }),
        () => true,
      ),
    );
    expect(conflictIdRes.status).toBe("conflict");
    expect(commits).toHaveLength(1);

    // Stale revision (rev0 after edit) is rejected as conflict with zero commits
    const staleRes = JSON.parse(
      await patches.apply(
        JSON.stringify({
          id: liveNote.id,
          revision: rev0,
          requestId: "req-bell-2",
          field: "content",
          edits: [{ find: "bronze bell", replace: "iron lantern" }],
        }),
        () => true,
      ),
    );
    expect(staleRes.status).toBe("conflict");
    expect(commits).toHaveLength(1);
  });

  it("enforces scoped v2 revision, attaches vaultId, and replays retries across scoped dispatches", async () => {
    let liveNote = makeBellNote();
    let commits = 0;
    const sharedReceipts = new Receipts();
    const makeScopedInstance = () =>
      new NoteFieldPatches(
        async (_before, edit) => {
          commits++;
          liveNote = { ...liveNote, content: edit.body };
          return "saved";
        },
        { readNote: async (id) => (id === liveNote.id ? liveNote : null) },
        sharedReceipts,
      );

    const scopedRev = await makeEntityRevision(liveNote, "vault-1");
    const payload = JSON.stringify({
      id: liveNote.id,
      revision: scopedRev,
      requestId: "req-scoped-1",
      field: "content",
      expectedVaultId: "vault-1",
      edits: [{ find: "bronze bell", replace: "iron lantern" }],
    });
    const scope = {
      scoped: true,
      vaultId: "vault-1",
      grantId: "g-1",
      envelope: {
        contractVersion: 2 as const,
        requestId: "req-scoped-1",
        connectionId: "conn-1",
        clientId: "client-1",
        grantId: "g-1",
        vaultId: "vault-1",
        scope: "read_write" as const,
        grantVersion: 1,
        admittedAt: Date.now() - 1000,
        expiresAt: Date.now() + 60_000,
      },
    };

    const firstRes = JSON.parse(
      await makeScopedInstance().apply(payload, () => true, scope),
    );
    expect(firstRes.status).toBe("saved");
    expect(firstRes.vaultId).toBe("vault-1");
    expect(firstRes.revision).toMatch(/^v2:/);
    expect(firstRes.editsApplied).toBe(1);
    expect(firstRes.replacements).toBe(1);
    expect(commits).toBe(1);

    // Retry on a fresh scoped instance sharing scopedPatchReceipts replays saved receipt
    const retryRes = JSON.parse(
      await makeScopedInstance().apply(payload, () => true, scope),
    );
    expect(retryRes).toEqual(firstRes);
    expect(commits).toBe(1);
  });
});
