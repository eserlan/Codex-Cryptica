import { describe, expect, it } from "vitest";
import { answerCommand } from "../../../../../packages/chat-bridge-engine/src/answer";
import {
  makeEntityRevision,
  NoteEdits,
  revisionOf,
} from "../../../../../packages/chat-bridge-engine/src/edits";
import { NoteLabelEdits } from "../../../../../packages/chat-bridge-engine/src/label-edits";
import { NoteAliasEdits } from "../../../../../packages/chat-bridge-engine/src/alias-edits";
import { NoteMoves } from "../../../../../packages/chat-bridge-engine/src/move-edits";
import {
  MAX_REPLY_CHARS,
  type NoteSource,
  type SharedConnection,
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
    expect(read.revision).toBe(await makeEntityRevision(live, undefined, "cl"));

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

  it("blocks sub-32k connection/escaping truncation in background queue and after connections are removed (#6799)", async () => {
    let live: SharedNote = {
      id: "connected-long",
      title: "Connected Long",
      type: "note",
      content: "Q".repeat(30_000),
      lore: `${"L".repeat(14_979)}GM_SECRET_UNTRUNCATED`,
      labels: ["campaign"],
      aliases: ["CL"],
      parentId: null,
      hidden: false,
    };
    let connections: SharedConnection[] = Array.from(
      { length: 120 },
      (_, i) => ({
        id: `peer-${i}`,
        title: `Peer Entity ${i} with descriptive title`,
        type: "character",
        direction: "to",
        relation: "ally_of",
        label: `edge-${i}`,
        hidden: false,
      }),
    );
    const source: NoteSource = {
      activeVaultId: () => "vault-1",
      readNote: async (id) => (id === live.id ? { ...live } : null),
      findNotes: async () => [],
      connectionsOf: () => connections,
    };
    const grant: ShareGrant = { vaultId: "vault-1", expiresAt: 60_000 };

    const readRaw = await answerCommand(
      { name: "get_entity", value: live.id },
      grant,
      source,
      () => 1_000,
      () => true,
      { includeRevision: true },
    );
    const read = JSON.parse(readRaw!);
    expect(read.truncated).toBe(true);
    expect(read.text.length).toBeLessThan(live.content.length);
    expect(read.revision).toMatch(/:t=c$/);

    // Background queue with connections present also rejects plain revisionOf(live)
    const peerEntries = connections.map((c) => ({
      id: c.id,
      title: c.title,
      type: c.type,
    }));
    const bgVaultWithConns: StoredVault = {
      entries: [
        {
          id: live.id,
          title: live.title,
          type: live.type,
          labels: live.labels,
          aliases: live.aliases,
          connections: connections.map((c) => ({
            target: c.id,
            type: c.relation,
            label: c.label,
          })),
        },
        ...peerEntries,
      ],
      texts: new Map([[live.id, { content: live.content, lore: live.lore }]]),
      changes: [],
    };
    const bgPlainRefusal = await storeChange(
      {
        name: "update_entity",
        value: JSON.stringify({
          id: live.id,
          revision: await revisionOf(live),
          field: "content",
          body: "partial",
          requestId: "req-bg-conns-plain",
        }),
      },
      {
        open: async () => bgVaultWithConns,
        add: async () => "added",
      },
    );
    expect(JSON.parse(bgPlainRefusal!.text)).toMatchObject({
      status: "invalid",
      errorCode: "field_truncated",
    });

    // Remove all connections — earlier truncated revision MUST still block content overwrite
    connections = [];
    const edits = new NoteEdits(async (before, edit) => {
      if (edit.field === "title") {
        live = {
          ...live,
          title: edit.body,
          content: before.content,
          lore: before.gmOnlyLore ?? "",
        };
      }
      return "saved";
    }, source);

    const blockedAfterRemoval = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          field: "content",
          body: read.text,
          requestId: "req-after-removal-content",
        }),
        () => true,
      ),
    );
    expect(blockedAfterRemoval).toEqual({
      status: "invalid",
      errorCode: "field_truncated",
    });

    // Label, alias, move, and title edits all succeed with that same truncated-read revision
    const labelEdits = new NoteLabelEdits(
      async () => ({ status: "saved", labels: ["campaign", "checked"] }),
      source,
    );
    const labelRes = JSON.parse(
      await labelEdits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          requestId: "req-label",
          add: ["checked"],
        }),
        () => true,
      ),
    );
    expect(labelRes).toEqual({
      status: "saved",
      labels: ["campaign", "checked"],
    });

    const aliasEdits = new NoteAliasEdits(
      async () => ({ status: "saved", aliases: ["CL", "Long Note"] }),
      source,
    );
    const aliasRes = JSON.parse(
      await aliasEdits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          requestId: "req-alias",
          add: ["Long Note"],
        }),
        () => true,
      ),
    );
    expect(aliasRes).toEqual({
      status: "saved",
      aliases: ["CL", "Long Note"],
    });

    const moves = new NoteMoves(
      async () => ({
        status: "saved",
        oldParentId: null,
        newParentId: "folder-1",
      }),
      source,
    );
    const moveRes = JSON.parse(
      await moves.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          requestId: "req-move",
          newParentId: "folder-1",
        }),
        () => true,
      ),
    );
    expect(moveRes).toEqual({
      status: "saved",
      oldParentId: null,
      newParentId: "folder-1",
    });

    const titleRes = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: live.id,
          revision: read.revision,
          field: "title",
          body: "Connected Long (Renamed)",
          requestId: "req-after-removal-title",
        }),
        () => true,
      ),
    );
    expect(titleRes).toEqual({ status: "saved" });
    expect(live.title).toBe("Connected Long (Renamed)");
    expect(live.content).toBe("Q".repeat(30_000));
    expect(live.lore).toBe(`${"L".repeat(14_979)}GM_SECRET_UNTRUNCATED`);
  });
});
