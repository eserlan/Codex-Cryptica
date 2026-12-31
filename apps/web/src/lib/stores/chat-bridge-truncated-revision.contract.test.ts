import { describe, expect, it } from "vitest";
import { answerCommand } from "../../../../../packages/chat-bridge-engine/src/answer";
import {
  NoteEdits,
  revisionOf,
} from "../../../../../packages/chat-bridge-engine/src/edits";
import {
  MAX_REPLY_CHARS,
  type NoteSource,
  type ShareGrant,
  type SharedNote,
} from "../../../../../packages/chat-bridge-engine/src/types";
import {
  storeChange,
  type StoredVault,
} from "../../../../../packages/chat-bridge-engine/src/changes";

const LONG_CONTENT = `${'The river bell rings at dusk. "Watch the lantern."\n'.repeat(900)}TAIL_CONTENT_SENTINEL`;
const LONG_LORE = `${"Hidden cult ledger entry \\secret\n".repeat(1_100)}TAIL_GM_LORE_SENTINEL`;

function makeFixtureNote(): SharedNote {
  return {
    id: "the-upstream-bell",
    title: "The Upstream Bell",
    type: "note",
    content: LONG_CONTENT,
    lore: LONG_LORE,
    labels: ["one-shot", "mystery"],
    aliases: ["Upstream Bell"],
    parentId: null,
    hidden: false,
  };
}

describe("chat-bridge truncated get_entity revision contract (#6799)", () => {
  it("returns full-note revision on truncated reads, allows title rename preserving full content/lore, rejects stale revisions, and blocks body overwrites without leaking lore", async () => {
    let live = makeFixtureNote();
    const source: NoteSource = {
      activeVaultId: () => "vault-1",
      readNote: async (id) => (id === live.id ? { ...live } : null),
      findNotes: async () => [],
      connectionsOf: () => [],
    };
    const grant: ShareGrant = {
      vaultId: "vault-1",
      expiresAt: 60_000,
    };

    const readRaw = await answerCommand(
      { name: "get_entity", value: live.id },
      grant,
      source,
      () => 1_000,
      () => true,
      { includeRevision: true },
    );
    expect(readRaw).not.toBeNull();
    expect(JSON.stringify(readRaw!).length).toBeLessThanOrEqual(
      MAX_REPLY_CHARS,
    );

    const read = JSON.parse(readRaw!);
    expect(read.truncated).toBe(true);
    expect(read.revision).toBe(await revisionOf(live));

    // Stale / snippet-derived revision must be rejected with conflict
    const snippetRevision = await revisionOf({
      ...live,
      content: read.text,
      lore: read.gmOnlyLore ?? "",
    });
    const edits = new NoteEdits(async (before, edit) => {
      if (edit.field === "title") {
        live = {
          ...live,
          title: edit.body,
          content: before.content,
          lore: before.gmOnlyLore,
        };
      }
      return "saved";
    }, source);

    const staleReply = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: live.id,
          revision: snippetRevision,
          field: "title",
          body: "Should Not Save",
          requestId: "req-stale",
        }),
        () => true,
      ),
    );
    expect(staleReply).toEqual({ status: "conflict" });
    expect(live.title).toBe("The Upstream Bell");

    // Replacing a truncated content or gmOnlyLore field is refused without leaking lore
    for (const field of ["content", "gmOnlyLore"] as const) {
      const refusedRaw = await edits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          field,
          body: "partial replacement",
          requestId: `req-${field}`,
        }),
        () => true,
      );
      expect(refusedRaw).not.toContain("TAIL_GM_LORE_SENTINEL");
      expect(JSON.parse(refusedRaw)).toEqual({
        status: "invalid",
        errorCode: "field_truncated",
      });
    }
    expect(live.content).toBe(LONG_CONTENT);
    expect(live.lore).toBe(LONG_LORE);

    // Title-only rename succeeds and preserves full content + full gmOnlyLore verbatim
    const titleReply = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          field: "title",
          body: "The Upstream Bell (Act I)",
          requestId: "req-title",
        }),
        () => true,
      ),
    );
    expect(titleReply).toEqual({ status: "saved" });
    expect(live.title).toBe("The Upstream Bell (Act I)");
    expect(live.content).toBe(LONG_CONTENT);
    expect(live.lore).toBe(LONG_LORE);

    // Background queue (changes.ts) also refuses truncated content overwrite without leaking lore
    const vault: StoredVault = {
      vaultId: "vault-1",
      entries: [
        {
          id: live.id,
          title: live.title,
          type: live.type,
          labels: live.labels,
          aliases: live.aliases,
        },
      ],
      texts: new Map([[live.id, { content: live.content, lore: live.lore }]]),
    };
    const latestRev = await revisionOf(live);
    const queuedRefusal = await storeChange(
      {
        name: "update_entity",
        value: JSON.stringify({
          id: live.id,
          revision: latestRev,
          field: "content",
          body: "partial",
          requestId: "req-bg-content",
        }),
      },
      {
        open: async () => ({ ...vault, changes: [] }),
        add: async () => ({ ok: true as const, waiting: 1 }),
      },
    );
    expect(JSON.stringify(queuedRefusal)).not.toContain(
      "TAIL_GM_LORE_SENTINEL",
    );
    expect(JSON.parse(queuedRefusal!.text).status).toBe("invalid");
    expect(JSON.parse(queuedRefusal!.text).errorCode).toBe("field_truncated");
  });
});
