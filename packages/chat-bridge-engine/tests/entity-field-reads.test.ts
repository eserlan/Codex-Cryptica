import { describe, expect, it } from "vitest";
import {
  computeCursorFingerprint,
  decodeScopedCursor,
  encodeScopedCursor,
} from "schema";
import { answerCommand } from "../src/answer";
import { CLIENT_CAPABILITIES } from "../src/capabilities";
import {
  NoteEdits,
  makeEntityFieldReadRevision,
  makeEntityRevision,
  revisionOf,
} from "../src/edits";
import {
  adjustEndForSurrogatePair,
  decodeEntityFieldCursor,
  ENTITY_FIELD_REPLY_BUDGET_CHARS,
  executeGetEntityField,
  isInsideSurrogatePair,
  parseGetEntityFieldArgs,
} from "../src/entity-field-reads";
import {
  isFieldProofAuthorizedFor,
  splitRevisionProofSuffix,
} from "../src/entity-revision";
import { answerIfOutdated } from "../src/outdated-app";
import { verifyScopedRevision } from "../src/scope";
import type { NoteSource, ShareGrant, SharedNote } from "../src/types";

const NOW = 1_700_000_000_000;

function makeGrant(overrides: Partial<ShareGrant> = {}): ShareGrant {
  return {
    vaultId: "vault-upstream",
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: "grant-1",
    scope: "read_write",
    expiresAt: NOW + 60_000,
    ...overrides,
  };
}

function makeUpstreamBellNote(overrides: Partial<SharedNote> = {}): SharedNote {
  const repeated = (label: string, count: number) =>
    Array.from(
      { length: count },
      (_, i) =>
        `## ${label} ${i}\nLine with "quotes" \\ backslash \n\t and emoji 🔔🏮 plus CJK 鐘楼.\n`,
    ).join("");
  return {
    id: "the-upstream-bell",
    title: "The Upstream Bell",
    type: "Adventure",
    content: `${repeated("Scene", 160)}\n<!-- TRAILING-CONTENT-SENTINEL -->`,
    lore: `${repeated("GM Secret", 140)}\n<!-- TRAILING-LORE-SENTINEL -->`,
    labels: ["adventure", "imported"],
    aliases: ["Upstream Bell"],
    parentId: null,
    hidden: true,
    ...overrides,
  };
}

function makeSource(
  note: SharedNote,
  connections: ReturnType<NoteSource["connectionsOf"]> = [],
): NoteSource {
  return {
    activeVaultId: () => "vault-upstream",
    async readNote(id) {
      return id === note.id ? note : null;
    },
    listNotes() {
      return [];
    },
    connectionsOf(id) {
      return id === note.id ? connections : [];
    },
  };
}

async function readAllPages(
  note: SharedNote,
  field: "content" | "gmOnlyLore",
  options?: { limit?: number; vaultId?: string; responseVaultId?: string },
) {
  const pages: Array<{
    chunk: string;
    offset: number;
    nextOffset: number;
    totalLength: number;
    hasMore: boolean;
    complete: boolean;
    nextCursor?: string;
    revision: string;
    hiddenFromPlayers?: true;
    vaultId?: string;
  }> = [];
  let cursor: string | undefined;
  let guard = 0;
  for (;;) {
    guard++;
    if (guard > 200) throw new Error("Too many pagination pages");
    const args = cursor
      ? {
          id: note.id,
          field,
          cursor,
          ...(options?.limit ? { limit: options.limit } : {}),
        }
      : {
          id: note.id,
          field,
          offset: 0,
          ...(options?.limit ? { limit: options.limit } : {}),
        };
    const raw = await executeGetEntityField(JSON.stringify(args), {
      readNote: async (id) => (id === note.id ? note : null),
      isCurrent: () => true,
      cursorVaultId: options?.vaultId ?? "vault-upstream",
      responseVaultId: options?.responseVaultId,
    });
    expect(raw).not.toBeNull();
    const page = JSON.parse(raw!);
    expect(JSON.stringify(raw).length).toBeLessThanOrEqual(
      ENTITY_FIELD_REPLY_BUDGET_CHARS,
    );
    pages.push(page);
    if (!page.hasMore) break;
    expect(typeof page.nextCursor).toBe("string");
    cursor = page.nextCursor;
  }
  return pages;
}

describe("get_entity_field schema & engine registration", () => {
  it("registers get_entity_field in capabilities and outdated-app guard", () => {
    expect(CLIENT_CAPABILITIES).toContain("get_entity_field");
    expect(answerIfOutdated("get_entity_field")).toBeNull();
  });

  it("supports get_entity_field in ScopedCursorTool and rejects cross-tool reuse", async () => {
    const fp = await computeCursorFingerprint("get_entity_field:test");
    const encoded = encodeScopedCursor({
      v: 2,
      vaultId: "vault-upstream",
      tool: "get_entity_field",
      offset: 10,
      fp,
    });
    expect(
      decodeScopedCursor(encoded, "vault-upstream", "get_entity_field", fp),
    ).toEqual({ ok: true, offset: 10 });
    expect(
      decodeScopedCursor(encoded, "vault-upstream", "search_entities", fp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
  });
});

describe("revision proofs (entity-revision + scope)", () => {
  it("verifies v1 cc-field: and v2 :f= proofs and rejects combos and legacy downgrade", async () => {
    const note = makeUpstreamBellNote();
    const baseSha = await revisionOf(note);
    const v1Proof = await makeEntityFieldReadRevision(
      note,
      undefined,
      "content",
    );
    const v2Proof = await makeEntityFieldReadRevision(
      note,
      "vault-upstream",
      "gmOnlyLore",
    );

    expect(v1Proof).toMatch(/^cc-field:c:[a-f0-9]{64}$/);
    expect(v2Proof).toMatch(/^v2:[a-f0-9]{16}:[a-f0-9]{64}:f=l$/);

    expect(
      await verifyScopedRevision({
        presented: v1Proof,
        vaultId: "vault-upstream",
        expectedContentSha256: baseSha,
        allowLegacyV1: true,
      }),
    ).toBe(true);
    expect(
      await verifyScopedRevision({
        presented: v1Proof,
        vaultId: "vault-upstream",
        expectedContentSha256: baseSha,
        allowLegacyV1: false,
      }),
    ).toBe(false);

    expect(
      await verifyScopedRevision({
        presented: v2Proof,
        vaultId: "vault-upstream",
        expectedContentSha256: baseSha,
        allowLegacyV1: false,
      }),
    ).toBe(true);
    expect(
      await verifyScopedRevision({
        presented: v2Proof,
        vaultId: "vault-other",
        expectedContentSha256: baseSha,
        allowLegacyV1: false,
      }),
    ).toBe(false);

    // Reject combining :t= with :f= or malformed cc-field:
    expect(splitRevisionProofSuffix(`${v2Proof}:t=c`).invalidCombination).toBe(
      true,
    );
    expect(
      splitRevisionProofSuffix(`v2:${"a".repeat(16)}:${baseSha}:t=c:f=c`)
        .invalidCombination,
    ).toBe(true);
    expect(
      await verifyScopedRevision({
        presented: `${v2Proof}:t=c`,
        vaultId: "vault-upstream",
        expectedContentSha256: baseSha,
        allowLegacyV1: false,
      }),
    ).toBe(false);

    // Field authorization check
    const splitC = splitRevisionProofSuffix(v1Proof);
    expect(isFieldProofAuthorizedFor(splitC.fieldRead, "content")).toBe(true);
    expect(isFieldProofAuthorizedFor(splitC.fieldRead, "gmOnlyLore")).toBe(
      false,
    );
  });
});

describe("parseGetEntityFieldArgs", () => {
  it("rejects offset+cursor together, unknown keys, and out-of-range values", () => {
    expect(
      parseGetEntityFieldArgs(
        JSON.stringify({
          id: "a",
          field: "content",
          offset: 0,
          cursor: "v2:abc",
        }),
      ),
    ).toBeNull();
    expect(
      parseGetEntityFieldArgs(
        JSON.stringify({ id: "a", field: "content", extra: true }),
      ),
    ).toBeNull();
    expect(
      parseGetEntityFieldArgs(
        JSON.stringify({ id: "a", field: "title", offset: 0 }),
      ),
    ).toBeNull();
    expect(
      parseGetEntityFieldArgs(
        JSON.stringify({
          id: "a",
          field: "content",
          offset: Number.MAX_SAFE_INTEGER + 1,
        }),
      ),
    ).toBeNull();
    expect(
      parseGetEntityFieldArgs(
        JSON.stringify({ id: "a", field: "content", limit: 32_001 }),
      ),
    ).toBeNull();
  });
});

describe("executeGetEntityField", () => {
  it("reconstructs long imported adventure content and gmOnlyLore losslessly", async () => {
    const note = makeUpstreamBellNote();
    const contentPages = await readAllPages(note, "content", {
      limit: 4_000,
      responseVaultId: "vault-upstream",
    });
    expect(contentPages.length).toBeGreaterThan(2);
    expect(
      contentPages.slice(0, -1).every((p) => !p.complete && p.hasMore),
    ).toBe(true);
    expect(
      contentPages.slice(0, -1).every((p) => p.revision.endsWith(":t=c")),
    ).toBe(true);
    const lastContent = contentPages[contentPages.length - 1];
    expect(lastContent.complete).toBe(true);
    expect(lastContent.hasMore).toBe(false);
    expect(lastContent.hiddenFromPlayers).toBe(true);
    expect(lastContent.vaultId).toBe("vault-upstream");
    expect(lastContent.revision).toMatch(/:f=c$/);
    expect(contentPages.map((p) => p.chunk).join("")).toBe(note.content);
    expect(lastContent.chunk).toContain("TRAILING-CONTENT-SENTINEL");

    const lorePages = await readAllPages(note, "gmOnlyLore", { limit: 4_000 });
    expect(lorePages.map((p) => p.chunk).join("")).toBe(note.lore);
    expect(lorePages[lorePages.length - 1].complete).toBe(true);
    expect(lorePages[lorePages.length - 1].revision).toMatch(/^cc-field:l:/);
  });

  it("never splits UTF-16 surrogate pairs and rejects mid-surrogate offsets", async () => {
    const note = makeUpstreamBellNote({ content: "A🔔B🏮C", lore: "" });
    expect(isInsideSurrogatePair(note.content, 2)).toBe(true);
    expect(adjustEndForSurrogatePair(note.content, 1, 2)).toBe(3);

    const pages = await readAllPages(note, "content", { limit: 1 });
    expect(pages.map((p) => p.chunk)).toEqual(["A", "🔔", "B", "🏮", "C"]);
    expect(pages.map((p) => p.chunk).join("")).toBe(note.content);

    const badOffsetRaw = await executeGetEntityField(
      JSON.stringify({ id: note.id, field: "content", offset: 2 }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
      },
    );
    const badOffset = JSON.parse(badOffsetRaw!);
    expect(badOffset.errorCode).toBe("invalid_arguments");
    expect(badOffsetRaw).not.toContain("🔔");
  });

  it("handles empty fields and prevents skip-to-end from spoofing complete: true", async () => {
    const emptyNote = makeUpstreamBellNote({ content: "", lore: "non-empty" });
    const emptyRaw = await executeGetEntityField(
      JSON.stringify({ id: emptyNote.id, field: "content", offset: 0 }),
      {
        readNote: async () => emptyNote,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
      },
    );
    const emptyPage = JSON.parse(emptyRaw!);
    expect(emptyPage.complete).toBe(true);
    expect(emptyPage.hasMore).toBe(false);
    expect(emptyPage.revision).toMatch(/^cc-field:c:/);

    const skipRaw = await executeGetEntityField(
      JSON.stringify({
        id: emptyNote.id,
        field: "gmOnlyLore",
        offset: emptyNote.lore.length,
      }),
      {
        readNote: async () => emptyNote,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
      },
    );
    const skipPage = JSON.parse(skipRaw!);
    expect(skipPage.complete).toBe(false);
    expect(skipPage.hasMore).toBe(false);
    expect(skipPage.revision).toMatch(/:t=l$/);
    expect(skipRaw).not.toContain("non-empty");
  });

  it("returns stale_revision on concurrent edit and invalid_cursor on wrong vault/entity/field", async () => {
    const note = makeUpstreamBellNote({ content: "0123456789".repeat(50) });
    const firstRaw = await executeGetEntityField(
      JSON.stringify({ id: note.id, field: "content", offset: 0, limit: 100 }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const first = JSON.parse(firstRaw!);
    expect(first.hasMore).toBe(true);

    // Concurrent edit invalidates cursor with stale_revision
    const edited = { ...note, content: note.content + " EDITED" };
    const staleRaw = await executeGetEntityField(
      JSON.stringify({
        id: note.id,
        field: "content",
        cursor: first.nextCursor,
      }),
      {
        readNote: async () => edited,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const stale = JSON.parse(staleRaw!);
    expect(stale.status).toBe("conflict");
    expect(stale.errorCode).toBe("stale_revision");
    expect(stale.vaultId).toBe("vault-upstream");
    expect(staleRaw).not.toContain("TRAILING-LORE-SENTINEL");

    // Wrong field cursor returns invalid_cursor
    const crossFieldRaw = await executeGetEntityField(
      JSON.stringify({
        id: note.id,
        field: "gmOnlyLore",
        cursor: first.nextCursor,
      }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    expect(JSON.parse(crossFieldRaw!).errorCode).toBe("invalid_cursor");

    // Wrong vault cursor returns invalid_cursor
    const decoded = await decodeEntityFieldCursor({
      raw: first.nextCursor,
      vaultId: "vault-other",
      id: note.id,
      field: "content",
      liveSha256: await revisionOf(note),
    });
    expect(decoded).toEqual({ ok: false, errorCode: "invalid_cursor" });
  });

  it("refuses reply if isCurrent flips false mid-read", async () => {
    const note = makeUpstreamBellNote();
    let calls = 0;
    const raw = await executeGetEntityField(
      JSON.stringify({
        id: note.id,
        field: "gmOnlyLore",
        offset: 0,
        limit: 100,
      }),
      {
        readNote: async () => note,
        isCurrent: () => {
          calls++;
          return calls < 2;
        },
        cursorVaultId: "vault-upstream",
      },
    );
    expect(raw).toBeNull();
  });

  it("rejects a tampered cursor offset so clients cannot skip to a full-field proof", async () => {
    const note = makeUpstreamBellNote();
    const firstRaw = await executeGetEntityField(
      JSON.stringify({ id: note.id, field: "content", offset: 0, limit: 10 }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const first = JSON.parse(firstRaw!);
    expect(first.hasMore).toBe(true);

    // Decode the emitted cursor, tamper with its offset to jump to totalLength,
    // and re-encode it.
    const encoded = (first.nextCursor as string).slice("v2:".length);
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const payload = JSON.parse(atob(padded + "=".repeat(padLen)));
    payload.offset = note.content.length;
    const forged =
      "v2:" +
      btoa(JSON.stringify(payload))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

    const forgedRaw = await executeGetEntityField(
      JSON.stringify({ id: note.id, field: "content", cursor: forged }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const forgedRes = JSON.parse(forgedRaw!);
    expect(forgedRes.status).toBe("invalid");
    expect(forgedRes.errorCode).toBe("invalid_cursor");
    expect(forgedRes.complete).toBeUndefined();
  });

  it("paginates cleanly across offsets above 999_999", async () => {
    const largeContent = `${"a".repeat(1_000_020)}END-MARKER`;
    const note = makeUpstreamBellNote({ content: largeContent });

    const page1Raw = await executeGetEntityField(
      JSON.stringify({
        id: note.id,
        field: "content",
        offset: 999_990,
        limit: 20,
      }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const page1 = JSON.parse(page1Raw!);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(1_000_010);
    expect(page1.nextCursor).toBeDefined();

    const page2Raw = await executeGetEntityField(
      JSON.stringify({
        id: note.id,
        field: "content",
        cursor: page1.nextCursor,
        limit: 100,
      }),
      {
        readNote: async () => note,
        isCurrent: () => true,
        cursorVaultId: "vault-upstream",
        responseVaultId: "vault-upstream",
      },
    );
    const page2 = JSON.parse(page2Raw!);
    expect(page2.hasMore).toBe(false);
    expect(page2.offset).toBe(1_000_010);
    expect(page2.chunk).toBe(`${"a".repeat(10)}END-MARKER`);
  });
});

describe("NoteEdits proof unlock on truncated fields", () => {
  it("unlocks update_entity only for the exact proven field and keeps others fail-closed", async () => {
    // Build a note where content exceeds 32,000? Keep body <= 32,000 but force
    // get_entity truncation via heavy JSON escaping (quotes/newlines).
    const heavy = '{"x":"\\\\"}\n'.repeat(2500); // ~27,500 chars, well over 64k double-JSON
    const note = makeUpstreamBellNote({
      content: `${heavy}TAIL-C`,
      lore: `${heavy}TAIL-L`,
    });
    const source = makeSource(note);
    const commits: Array<{ field: string; body: string }> = [];
    const edits = new NoteEdits(async (_before, edit) => {
      commits.push({ field: edit.field, body: edit.body });
      return "saved";
    }, source);

    const contentProof = await makeEntityFieldReadRevision(
      note,
      undefined,
      "content",
    );
    const truncatedRev = await makeEntityRevision(note, undefined, "cl");

    // Truncated get_entity revision still fails closed
    const truncRes = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: note.id,
          field: "content",
          body: "updated content",
          revision: truncatedRev,
          requestId: "req-trunc",
        }),
        () => true,
      ),
    );
    expect(truncRes.errorCode).toBe("field_truncated");

    // Cross-field proof fails closed
    const crossRes = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: note.id,
          field: "gmOnlyLore",
          body: "updated lore",
          revision: contentProof,
          requestId: "req-cross",
        }),
        () => true,
      ),
    );
    expect(crossRes.errorCode).toBe("field_truncated");

    // Matching full-field-read proof succeeds
    const okRes = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: note.id,
          field: "content",
          body: "updated content preserving trailing sections",
          revision: contentProof,
          requestId: "req-ok",
        }),
        () => true,
      ),
    );
    expect(okRes.status).toBe("saved");
    expect(commits).toHaveLength(1);
    expect(commits[0].field).toBe("content");
  });
});

describe("answerCommand routing", () => {
  it("routes get_entity_field in v2 mode and attaches vaultId", async () => {
    const note = makeUpstreamBellNote({ content: "Hello 🔔 World" });
    const source = makeSource(note);
    const grant = makeGrant();
    const raw = await answerCommand(
      {
        name: "get_entity_field",
        value: JSON.stringify({ id: note.id, field: "content", offset: 0 }),
        envelope: {
          contractVersion: 2,
          requestId: "r-1",
          connectionId: "conn-1",
          clientId: "client-1",
          grantId: "grant-1",
          vaultId: "vault-upstream",
          scope: "read",
          grantVersion: 1,
          admittedAt: NOW,
          expiresAt: NOW + 60_000,
        },
      },
      grant,
      source,
      () => NOW,
    );
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.chunk).toBe("Hello 🔔 World");
    expect(parsed.complete).toBe(true);
    expect(parsed.vaultId).toBe("vault-upstream");
    expect(parsed.revision).toMatch(/:f=c$/);
  });
});
