import { describe, expect, it, vi } from "bun:test";
import {
  computeScopedImageRevision,
  type GrantRegistryState,
  type RequestEnvelope,
} from "schema";
import { answerCommand } from "../src/answer";
import { storeChange, type StoredChange } from "../src/changes";
import { ChatBridgeConnection } from "../src/connection";
import { Creations } from "../src/creations";
import {
  NoteEdits,
  Receipts,
  revisionOf,
  revisionOfScoped,
} from "../src/edits";
import { ImageMutations } from "../src/image-mutations";
import { InMemoryTransferSessionStore } from "../src/image-transfers";
import { NoteLabelEdits } from "../src/label-edits";
import { NoteMoves } from "../src/move-edits";
import {
  assertExpectedVaultId,
  makeScopedReceiptKey,
  resolveRequestScope,
  verifyScopedRevision,
  verifyStoredChangeGrant,
} from "../src/scope";
import type { BridgeSocket, NoteSource, SharedNote } from "../src/types";

function makeEnvelope(
  overrides: Partial<RequestEnvelope> = {},
): RequestEnvelope {
  return {
    contractVersion: 2,
    requestId: "relay-req-1",
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: "grant-a",
    vaultId: "vault-a",
    scope: "read_write",
    grantVersion: 1,
    admittedAt: 1000,
    expiresAt: 100_000,
    ...overrides,
  };
}

function makeNote(id = "tavern"): SharedNote {
  return {
    id,
    title: "The Rusty Anchor",
    type: "location",
    aliases: [],
    labels: ["port"],
    parentId: null,
    content: "Identical prose across vaults.",
    lore: "Identical secret.",
    hidden: false,
  };
}

function makeSource(vaultId: string, notes: SharedNote[]): NoteSource {
  const byId = new Map(notes.map((n) => [n.id, n]));
  return {
    activeVaultId: () => vaultId,
    findNotes: async () => notes.map((n) => n.id),
    readNote: async (id) => byId.get(id) ?? null,
    connectionsOf: () => [],
    listLabels: async () => [
      { label: "port", count: notes.length, hiddenCount: 0 },
      { label: "harbor", count: notes.length, hiddenCount: 0 },
    ],
    listNotes: async () =>
      notes.map((n) => ({
        id: n.id,
        title: n.title,
        type: n.type,
        labels: n.labels,
        aliases: n.aliases,
        hidden: n.hidden,
      })),
    readEntityImages: async (id) => {
      const note = byId.get(id);
      if (!note) return null;
      return {
        id: note.id,
        hidden: note.hidden,
        image: "assets/tavern.webp",
      };
    },
  };
}

describe("chat-bridge-engine immutable vault scope (#6701)", () => {
  it("produces distinct scoped revisions, cursors, and isolated receipts for two vaults with identical entity IDs", async () => {
    const note = makeNote("tavern");
    const revV1 = await revisionOf(note);
    const revA = await revisionOfScoped("vault-a", note);
    const revB = await revisionOfScoped("vault-b", note);
    expect(revA).not.toBe(revB);
    expect(revA).not.toBe(revV1);

    expect(
      await verifyScopedRevision({
        presented: revA,
        vaultId: "vault-a",
        expectedContentSha256: revV1,
        allowLegacyV1: false,
      }),
    ).toBe(true);
    // Reject cross-vault v2 revision and reject unscoped v1 revision in multi-vault mode
    expect(
      await verifyScopedRevision({
        presented: revB,
        vaultId: "vault-a",
        expectedContentSha256: revV1,
        allowLegacyV1: false,
      }),
    ).toBe(false);
    expect(
      await verifyScopedRevision({
        presented: revV1,
        vaultId: "vault-a",
        expectedContentSha256: revV1,
        allowLegacyV1: false,
      }),
    ).toBe(false);

    // Receipts isolated across vaults even with identical requestId
    const receipts = new Receipts();
    const keyA = makeScopedReceiptKey("req-1", {
      vaultId: "vault-a",
      grantId: "g-a",
      scoped: true,
    });
    const keyB = makeScopedReceiptKey("req-1", {
      vaultId: "vault-b",
      grantId: "g-b",
      scoped: true,
    });
    expect(keyA).not.toBe(keyB);
    receipts.add(
      "req-1",
      "payload-a",
      Promise.resolve(JSON.stringify({ status: "saved", vaultId: "vault-a" })),
      { vaultId: "vault-a", grantId: "g-a", scoped: true },
    );
    expect(
      receipts.find("req-1", "payload-b", {
        vaultId: "vault-b",
        grantId: "g-b",
        scoped: true,
      }),
    ).toBeNull();

    // Scoped cursors rejected across vaults and v1 cursors rejected in v2
    const twoNotes = [makeNote("t1"), makeNote("t2")];
    const sourceA = makeSource("vault-a", twoNotes);
    const sourceB = makeSource("vault-b", twoNotes);
    const envA = makeEnvelope({ vaultId: "vault-a", grantId: "g-a" });
    const envB = makeEnvelope({ vaultId: "vault-b", grantId: "g-b" });

    const pageA = JSON.parse(
      (await answerCommand(
        {
          name: "search_entities",
          value: JSON.stringify({ query: "Rusty", limit: 1 }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000 },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(pageA.vaultId).toBe("vault-a");
    expect(pageA.nextCursor).toMatch(/^v2:/);

    // Using vault-a cursor on vault-b fails closed with invalid_cursor
    const crossCursor = JSON.parse(
      (await answerCommand(
        {
          name: "search_entities",
          value: JSON.stringify({
            query: "Rusty",
            limit: 1,
            cursor: pageA.nextCursor,
          }),
          envelope: envB,
        },
        { vaultId: "vault-b", expiresAt: 100_000 },
        sourceB,
        () => 2000,
      ))!,
    );
    expect(crossCursor).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-b",
    });

    // Using bare numeric cursor in v2 fails closed
    const bareCursor = JSON.parse(
      (await answerCommand(
        {
          name: "list_labels",
          value: JSON.stringify({ limit: 1, cursor: "1" }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000 },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(bareCursor).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-a",
    });
  });

  it("enforces expectedVaultId requirement/mismatch and read-only scope across all mutation handlers", async () => {
    const note = makeNote("tavern");
    const sourceA = makeSource("vault-a", [note]);
    const revA = await revisionOfScoped("vault-a", note);
    const revV1 = await revisionOf(note);
    const envA = makeEnvelope({ vaultId: "vault-a", grantId: "grant-a" });
    const readOnlyEnv = makeEnvelope({
      vaultId: "vault-a",
      grantId: "grant-a",
      scope: "read",
    });

    const commitSpy = vi.fn(async () => "saved" as const);
    const edits = new NoteEdits(commitSpy, sourceA);

    // Omitting expectedVaultId in v2 fails before commit
    const missing = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "tavern",
          revision: revA,
          requestId: "r-missing",
          field: "content",
          body: "New",
        }),
        () => true,
        { envelope: envA, now: () => 2000 },
      ),
    );
    expect(missing).toMatchObject({
      status: "invalid",
      errorCode: "expected_vault_required",
      vaultId: "vault-a",
    });
    expect(commitSpy).not.toHaveBeenCalled();

    // Mismatched expectedVaultId fails before commit
    const mismatch = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "tavern",
          revision: revA,
          requestId: "r-mismatch",
          expectedVaultId: "vault-b",
          field: "content",
          body: "New",
        }),
        () => true,
        { envelope: envA, now: () => 2000 },
      ),
    );
    expect(mismatch).toMatchObject({
      status: "invalid",
      errorCode: "vault_mismatch",
      vaultId: "vault-a",
    });
    expect(commitSpy).not.toHaveBeenCalled();

    // Read-only grant cannot mutate
    const readOnly = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "tavern",
          revision: revA,
          requestId: "r-ro",
          expectedVaultId: "vault-a",
          field: "content",
          body: "New",
        }),
        () => true,
        { envelope: readOnlyEnv, now: () => 2000 },
      ),
    );
    expect(readOnly).toMatchObject({
      status: "unavailable",
      errorCode: "insufficient_scope",
      vaultId: "vault-a",
    });
    expect(commitSpy).not.toHaveBeenCalled();

    // Unscoped v1 revision is rejected in v2 mode
    const staleV1 = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "tavern",
          revision: revV1,
          requestId: "r-v1",
          expectedVaultId: "vault-a",
          field: "content",
          body: "New",
        }),
        () => true,
        { envelope: envA, now: () => 2000 },
      ),
    );
    expect(staleV1).toMatchObject({ status: "conflict", vaultId: "vault-a" });
    expect(commitSpy).not.toHaveBeenCalled();

    // Valid scoped mutation succeeds with vaultId
    const okEdit = JSON.parse(
      await edits.apply(
        JSON.stringify({
          id: "tavern",
          revision: revA,
          requestId: "r-ok",
          expectedVaultId: "vault-a",
          field: "content",
          body: "Updated",
        }),
        () => true,
        { envelope: envA, now: () => 2000 },
      ),
    );
    expect(okEdit).toEqual({ status: "saved", vaultId: "vault-a" });
    expect(commitSpy).toHaveBeenCalledTimes(1);

    // Same invariant for NoteLabelEdits, NoteMoves, Creations, and ImageMutations
    const labelSpy = vi.fn(async () => ({
      status: "saved" as const,
      id: "tavern",
      labels: ["port", "dock"],
    }));
    const labelEdits = new NoteLabelEdits(labelSpy, sourceA);
    expect(
      JSON.parse(
        await labelEdits.apply(
          JSON.stringify({
            id: "tavern",
            revision: revA,
            requestId: "lbl-ro",
            expectedVaultId: "vault-a",
            add: ["dock"],
          }),
          () => true,
          { envelope: readOnlyEnv, now: () => 2000 },
        ),
      ),
    ).toMatchObject({ errorCode: "insufficient_scope", vaultId: "vault-a" });
    expect(labelSpy).not.toHaveBeenCalled();

    const moveSpy = vi.fn(async () => ({
      status: "saved" as const,
      id: "tavern",
      oldParentId: null,
      newParentId: null,
    }));
    const moves = new NoteMoves(moveSpy, sourceA);
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({
            id: "tavern",
            newParentId: null,
            revision: revA,
            requestId: "mv-mismatch",
            expectedVaultId: "vault-b",
          }),
          () => true,
          { envelope: envA, now: () => 2000 },
        ),
      ),
    ).toMatchObject({ errorCode: "vault_mismatch", vaultId: "vault-a" });
    expect(moveSpy).not.toHaveBeenCalled();

    const createSpy = vi.fn(async () => ({
      status: "saved" as const,
      id: "new-one",
    }));
    const creations = new Creations(createSpy);
    expect(
      JSON.parse(
        await creations.apply(
          "create_entity",
          JSON.stringify({ requestId: "c1", title: "Harbor" }),
          () => true,
          { envelope: envA, now: () => 2000 },
        ),
      ),
    ).toMatchObject({
      errorCode: "expected_vault_required",
      vaultId: "vault-a",
    });
    expect(createSpy).not.toHaveBeenCalled();

    // ImageMutations rejects unscoped v1 imageRevision in multi-vault mode
    const store = new InMemoryTransferSessionStore();
    const imgMut = new ImageMutations({
      store,
      source: sourceA,
      grant: { vaultId: "vault-a", grantId: "grant-a", expiresAt: 100_000 },
      sessionKey: "s1",
      isMultiVault: true,
      now: () => 2000,
      commitEntityImage: {
        prepareEntity: vi.fn(async () => ({
          ok: true as const,
          snapshot: {
            id: "tavern",
            title: "Tavern",
            hidden: false,
            image: "assets/tavern.webp",
          },
        })),
        commitAdd: vi.fn(),
        commitDetach: vi.fn(async () => ({
          outcome: "saved" as const,
          entityId: "tavern",
          detachedImageId: "legacy-primary",
          clearedPrimary: true,
          imageRevision: await computeScopedImageRevision("vault-a", {
            id: "tavern",
          }),
          remainingCount: 0,
        })),
      },
    });
    const wrongVaultDetach = JSON.parse(
      await imgMut.detach(
        JSON.stringify({
          entityId: "tavern",
          imageId: "legacy-primary",
          expectedImageRevision: await computeScopedImageRevision("vault-b", {
            id: "tavern",
            image: "assets/tavern.webp",
          }),
          requestId: "img-1",
          expectedVaultId: "vault-a",
        }),
        () => true,
        envA,
      ),
    );
    expect(wrongVaultDetach).toMatchObject({
      outcome: "conflict",
      vaultId: "vault-a",
    });
  });

  it("blocks queued StoredChange when grant is revoked, expired, or downgraded without affecting sibling vault grants", () => {
    const now = 5000;
    const baseRegistry: GrantRegistryState = {
      schemaVersion: 1,
      migratedFromLegacy: false,
      syncVersion: 1,
      connections: {
        c1: {
          connectionId: "c1",
          sessionKey: "c1.secret",
          clientId: "client-1",
          clientName: "ChatGPT",
          oauthScopeCeiling: "read_write",
          createdAt: 1000,
          expiresAt: 100_000,
          version: 1,
        },
      },
      grants: {
        "g-a": {
          grantId: "g-a",
          connectionId: "c1",
          vaultId: "vault-a",
          scope: "read_write",
          createdAt: 1000,
          updatedAt: 1000,
          expiresAt: 100_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
        "g-b": {
          grantId: "g-b",
          connectionId: "c1",
          vaultId: "vault-b",
          scope: "read_write",
          createdAt: 1000,
          updatedAt: 1000,
          expiresAt: 100_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
      },
    };

    expect(
      verifyStoredChangeGrant({
        registry: baseRegistry,
        sessionKey: "c1.secret",
        vaultId: "vault-a",
        grantId: "g-a",
        now,
        requireWrite: true,
      }),
    ).toEqual({ ok: true });

    // Revoke g-a only -> g-a blocked, g-b still valid
    const revokedA: GrantRegistryState = {
      ...baseRegistry,
      grants: {
        ...baseRegistry.grants,
        "g-a": {
          ...baseRegistry.grants["g-a"],
          revokedAt: 4000,
          revokedReason: "user_revoked",
        },
      },
    };
    expect(
      verifyStoredChangeGrant({
        registry: revokedA,
        sessionKey: "c1.secret",
        vaultId: "vault-a",
        grantId: "g-a",
        now,
        requireWrite: true,
      }),
    ).toMatchObject({ ok: false, errorCode: "grant_revoked" });
    expect(
      verifyStoredChangeGrant({
        registry: revokedA,
        sessionKey: "c1.secret",
        vaultId: "vault-b",
        grantId: "g-b",
        now,
        requireWrite: true,
      }),
    ).toEqual({ ok: true });

    // Downgraded to read -> write blocked
    const downgradedA: GrantRegistryState = {
      ...baseRegistry,
      grants: {
        ...baseRegistry.grants,
        "g-a": { ...baseRegistry.grants["g-a"], scope: "read" },
      },
    };
    expect(
      verifyStoredChangeGrant({
        registry: downgradedA,
        sessionKey: "c1.secret",
        vaultId: "vault-a",
        grantId: "g-a",
        now,
        requireWrite: true,
      }),
    ).toMatchObject({ ok: false, errorCode: "insufficient_scope" });

    // Expired grant -> blocked
    const expiredA: GrantRegistryState = {
      ...baseRegistry,
      grants: {
        ...baseRegistry.grants,
        "g-a": { ...baseRegistry.grants["g-a"], expiresAt: 4000 },
      },
    };
    expect(
      verifyStoredChangeGrant({
        registry: expiredA,
        sessionKey: "c1.secret",
        vaultId: "vault-a",
        grantId: "g-a",
        now,
        requireWrite: true,
      }),
    ).toMatchObject({ ok: false, errorCode: "grant_expired" });

    expect(
      assertExpectedVaultId({
        actualVaultId: "vault-a",
        expectedVaultId: "vault-b",
      }),
    ).toMatchObject({ ok: false, errorCode: "vault_mismatch" });
    expect(
      resolveRequestScope({
        grant: { vaultId: "vault-a", expiresAt: 100_000, scope: "read" },
        expectedVaultId: "vault-a",
        requireWrite: true,
        now,
      }),
    ).toMatchObject({ ok: false, errorCode: "insufficient_scope" });
  });

  it("attaches provenance to StoredChange and isolates queued requestIds across vaults", async () => {
    const queue: StoredChange[] = [];
    const note = makeNote("tavern");
    const envA = makeEnvelope({ vaultId: "vault-a", grantId: "g-a" });
    const envB = makeEnvelope({ vaultId: "vault-b", grantId: "g-b" });

    const store = {
      open: async () => ({
        entries: [
          {
            id: note.id,
            title: note.title,
            type: note.type,
            labels: note.labels,
          },
        ],
        texts: new Map([[note.id, { content: note.content, lore: note.lore }]]),
        changes: [...queue],
      }),
      add: async (change: StoredChange) => {
        queue.push(change);
        return "added" as const;
      },
    };

    const resA = await storeChange(
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "shared-req-id",
          title: "Dock",
          expectedVaultId: "vault-a",
        }),
        envelope: envA,
      },
      store,
      { now: () => 2000 },
    );
    expect(JSON.parse(resA!.text)).toMatchObject({
      status: "stored",
      vaultId: "vault-a",
    });
    expect(resA!.added?.change).toMatchObject({
      vaultId: "vault-a",
      grantId: "g-a",
      connectionId: "conn-1",
      clientId: "client-1",
      scope: "read_write",
    });

    // Same requestId on vault-b is NOT treated as a duplicate of vault-a's queued change
    const resB = await storeChange(
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "shared-req-id",
          title: "Harbor",
          expectedVaultId: "vault-b",
        }),
        envelope: envB,
      },
      store,
      { now: () => 2001 },
    );
    expect(JSON.parse(resB!.text)).toMatchObject({
      status: "stored",
      vaultId: "vault-b",
    });
    expect(queue).toHaveLength(2);
  });

  it("aborts in-flight ChatBridgeConnection request cleanly when vault switches mid-flight without retargeting", async () => {
    let activeVault = "vault-a";
    let releaseRead = () => {};
    const readPaused = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const source: NoteSource = {
      activeVaultId: () => activeVault,
      findNotes: async () => [],
      readNote: async (id) => {
        await readPaused;
        return makeNote(id);
      },
      connectionsOf: () => [],
    };
    const commitNote = vi.fn(async () => "saved" as const);
    let socket!: BridgeSocket;
    const sent: string[] = [];
    const conn = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source,
      commitNote,
      fetch: async () => new Response(null, { status: 204 }),
      createSocket: () => {
        socket = {
          onmessage: null,
          onclose: null,
          send: (data) => sent.push(data),
          close: () => {},
        };
        return socket;
      },
    });
    conn.resume({
      key: "conn-1.secret",
      grant: {
        vaultId: "vault-a",
        grantId: "g-a",
        expiresAt: Date.now() + 60_000,
      },
      pairingCode: "code",
      codeExpiresAt: Date.now() + 60_000,
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: true,
        expiresAt: Date.now() + 60_000,
      }),
    });

    const envA = makeEnvelope({
      vaultId: "vault-a",
      grantId: "g-a",
      expiresAt: Date.now() + 60_000,
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "msg-1",
        name: "get_entity",
        value: "tavern",
        envelope: envA,
      }),
    });
    await new Promise((r) => setTimeout(r, 0));
    // Switch vault while read is pending
    activeVault = "vault-b";
    conn.checkVault("vault-b");
    releaseRead();
    await new Promise((r) => setTimeout(r, 10));

    const reply = sent
      .map((raw) => JSON.parse(raw))
      .find((m) => m.id === "msg-1");
    expect(reply).toEqual({ id: "msg-1", refused: true, paused: true });
    expect(commitNote).not.toHaveBeenCalled();
  });

  it("isolates v2 cursors across vaults/tools and treats audit_vault & analyze_graph as READS in ChatBridgeConnection", async () => {
    const notes = [makeNote("t1"), makeNote("t2"), makeNote("t3")];
    const sourceA = makeSource("vault-a", notes);
    const sourceB = makeSource("vault-b", notes);
    const envA = makeEnvelope({
      vaultId: "vault-a",
      grantId: "g-a",
      scope: "read",
    });
    const envB = makeEnvelope({
      vaultId: "vault-b",
      grantId: "g-b",
      scope: "read",
    });

    const auditPage1 = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({ categories: ["missingImages"], limit: 1 }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000, scope: "read" },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(auditPage1.vaultId).toBe("vault-a");
    expect(auditPage1.findings.missingImages.nextCursor).toMatch(/^v2:/);

    const graphPage1 = JSON.parse(
      (await answerCommand(
        {
          name: "analyze_graph",
          value: JSON.stringify({ sections: ["orphans"], limit: 1 }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000, scope: "read" },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(graphPage1.vaultId).toBe("vault-a");
    expect(graphPage1.orphans.nextCursor).toMatch(/^v2:/);

    // Cross-vault and cross-tool cursor reuse fail closed
    const crossVaultAudit = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingImages"],
            limit: 1,
            cursor: auditPage1.findings.missingImages.nextCursor,
          }),
          envelope: envB,
        },
        { vaultId: "vault-b", expiresAt: 100_000, scope: "read" },
        sourceB,
        () => 2000,
      ))!,
    );
    expect(crossVaultAudit).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-b",
    });

    const crossToolGraph = JSON.parse(
      (await answerCommand(
        {
          name: "analyze_graph",
          value: JSON.stringify({
            sections: ["orphans"],
            limit: 1,
            cursor: auditPage1.findings.missingImages.nextCursor,
          }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000, scope: "read" },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(crossToolGraph).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-a",
    });

    const crossToolAudit = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingImages"],
            limit: 1,
            cursor: graphPage1.orphans.nextCursor,
          }),
          envelope: envA,
        },
        { vaultId: "vault-a", expiresAt: 100_000, scope: "read" },
        sourceA,
        () => 2000,
      ))!,
    );
    expect(crossToolAudit).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-a",
    });

    // ChatBridgeConnection permits read-only grant for audit_vault & analyze_graph (isGrantAllowed write=false)
    const writeChecks: boolean[] = [];
    let socket!: BridgeSocket;
    const sent: string[] = [];
    const conn = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source: sourceA,
      isGrantAllowed: (_share, write) => {
        writeChecks.push(write);
        return !write;
      },
      fetch: async () => new Response(null, { status: 204 }),
      createSocket: () => {
        socket = {
          onmessage: null,
          onclose: null,
          send: (data) => sent.push(data),
          close: () => {},
        };
        return socket;
      },
    });
    conn.resume({
      key: "conn-1.secret",
      grant: {
        vaultId: "vault-a",
        grantId: "g-a",
        scope: "read",
        expiresAt: Date.now() + 60_000,
      },
      pairingCode: "code",
      codeExpiresAt: Date.now() + 60_000,
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: false,
        expiresAt: Date.now() + 60_000,
      }),
    });
    const liveEnvA = makeEnvelope({
      vaultId: "vault-a",
      grantId: "g-a",
      scope: "read",
      expiresAt: Date.now() + 60_000,
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "diag-1",
        name: "audit_vault",
        value: "{}",
        envelope: liveEnvA,
      }),
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "diag-2",
        name: "analyze_graph",
        value: "{}",
        envelope: liveEnvA,
      }),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(writeChecks.length).toBeGreaterThanOrEqual(2);
    expect(writeChecks.every((write) => write === false)).toBe(true);
    const msg1 = sent.map((r) => JSON.parse(r)).find((m) => m.id === "diag-1");
    const msg2 = sent.map((r) => JSON.parse(r)).find((m) => m.id === "diag-2");
    expect(JSON.parse(msg1.text).counts.totalEntities).toBe(3);
    expect(JSON.parse(msg2.text).snapshotEntityCount).toBe(3);
  });

  it("stops scheduling remaining audit_vault hydration batches when ChatBridgeConnection disconnects mid-flight", async () => {
    const warmNotes = Array.from({ length: 20 }, (_, i) =>
      makeNote(`w-${String(i).padStart(2, "0")}`),
    );
    const byId = new Map(warmNotes.map((n) => [n.id, n]));
    const readIds: string[] = [];
    let socket!: BridgeSocket;
    const sent: string[] = [];
    let releaseFirstBatch!: () => void;
    const firstBatchGate = new Promise<void>((resolve) => {
      releaseFirstBatch = resolve;
    });

    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      connectionsOf: () => [],
      listNotes: async () =>
        warmNotes.map((n) => ({
          id: n.id,
          title: n.title,
          type: n.type,
          labels: n.labels,
          aliases: n.aliases,
          hidden: n.hidden,
          textLoaded: false,
        })),
      readNote: async (id) => {
        readIds.push(id);
        await firstBatchGate;
        return byId.get(id) ?? null;
      },
    };

    const conn = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source,
      fetch: async () => new Response(null, { status: 204 }),
      createSocket: () => {
        socket = {
          onmessage: null,
          onclose: null,
          send: (data) => sent.push(data),
          close: () => {},
        };
        return socket;
      },
    });
    conn.resume({
      key: "conn-1.secret",
      grant: { vaultId: "vault-a", expiresAt: Date.now() + 60_000 },
      pairingCode: "code",
      codeExpiresAt: Date.now() + 60_000,
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: false,
        expiresAt: Date.now() + 60_000,
      }),
    });

    socket.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "audit-disconnect",
        name: "audit_vault",
        value: "{}",
      }),
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(readIds).toHaveLength(8);

    conn.disconnect();
    releaseFirstBatch();
    await new Promise((r) => setTimeout(r, 20));

    expect(readIds).toHaveLength(8);
    expect(sent.map((r) => JSON.parse(r)).filter((m) => m.id)).toEqual([]);
  });
});
