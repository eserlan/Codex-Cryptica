import { describe, expect, it } from "bun:test";
import {
  computeCursorFingerprint,
  computeImageRevision,
  computeScopedImageRevision,
  computeVaultTag,
  decodeScopedCursor,
  encodeScopedCursor,
  parseAddEntityImage,
  parseCreation,
  parseDetachEntityImage,
  parseExpectedVaultId,
  parseImageTransferRequest,
  parseRelayImageTransferPayload,
  parseRequestEnvelope,
  parseStageEntityImageExport,
  parseUpdateEntityImage,
  SCOPED_CURSOR_PREFIX,
  SCOPED_REVISION_PREFIX,
  type EntityImageSource,
} from "./index";

describe("chat-bridge-scope (#6701)", () => {
  it("encodes and decodes scoped cursors and rejects tampering or cross-vault reuse", async () => {
    const fp = await computeCursorFingerprint('{"q":"dragon"}');
    const cursor = encodeScopedCursor({
      v: 2,
      vaultId: "vault-a",
      tool: "search_entities",
      offset: 20,
      fp,
    });
    expect(cursor.startsWith(SCOPED_CURSOR_PREFIX)).toBe(true);
    expect(
      decodeScopedCursor(cursor, "vault-a", "search_entities", fp),
    ).toEqual({
      ok: true,
      offset: 20,
    });

    // Reject wrong vaultId
    expect(
      decodeScopedCursor(cursor, "vault-b", "search_entities", fp),
    ).toEqual({
      ok: false,
      errorCode: "invalid_cursor",
    });

    // Reject wrong tool
    expect(decodeScopedCursor(cursor, "vault-a", "list_labels", fp)).toEqual({
      ok: false,
      errorCode: "invalid_cursor",
    });

    // Reject wrong filter fingerprint
    const otherFp = await computeCursorFingerprint('{"q":"goblin"}');
    expect(
      decodeScopedCursor(cursor, "vault-a", "search_entities", otherFp),
    ).toEqual({
      ok: false,
      errorCode: "invalid_cursor",
    });

    // Reject bare numeric legacy cursors, malformed base64url, and out-of-range offsets
    for (const bad of [
      "0",
      "10",
      "",
      "v2:not-base64!",
      "v2:" + Buffer.from("{not json").toString("base64url"),
      "v2:" +
        Buffer.from(
          JSON.stringify({
            v: 2,
            vaultId: "vault-a",
            tool: "search_entities",
            offset: -1,
            fp,
          }),
        ).toString("base64url"),
      "v2:" +
        Buffer.from(
          JSON.stringify({
            v: 2,
            vaultId: "vault-a",
            tool: "search_entities",
            offset: 1_000_000,
            fp,
          }),
        ).toString("base64url"),
      "v2:" +
        Buffer.from(
          JSON.stringify({
            v: 2,
            vaultId: "vault-a",
            tool: "search_entities",
            offset: 10,
            fp,
            extra: true,
          }),
        ).toString("base64url"),
    ]) {
      expect(decodeScopedCursor(bad, "vault-a", "search_entities", fp)).toEqual(
        {
          ok: false,
          errorCode: "invalid_cursor",
        },
      );
    }
  });

  it("supports audit_vault and analyze_graph scoped cursors and rejects cross-tool reuse", async () => {
    const auditFp = await computeCursorFingerprint(
      JSON.stringify({ tool: "audit_vault", category: "zeroConnections" }),
    );
    const analyzeFp = await computeCursorFingerprint(
      JSON.stringify({ tool: "analyze_graph", section: "bridges" }),
    );

    const auditCursor = encodeScopedCursor({
      v: 2,
      vaultId: "vault-a",
      tool: "audit_vault",
      offset: 10,
      fp: auditFp,
    });
    const analyzeCursor = encodeScopedCursor({
      v: 2,
      vaultId: "vault-a",
      tool: "analyze_graph",
      offset: 20,
      fp: analyzeFp,
    });

    expect(
      decodeScopedCursor(auditCursor, "vault-a", "audit_vault", auditFp),
    ).toEqual({ ok: true, offset: 10 });
    expect(
      decodeScopedCursor(analyzeCursor, "vault-a", "analyze_graph", analyzeFp),
    ).toEqual({ ok: true, offset: 20 });

    // Cross-tool and cross-vault rejections
    expect(
      decodeScopedCursor(auditCursor, "vault-a", "analyze_graph", auditFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(analyzeCursor, "vault-a", "audit_vault", analyzeFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(
        analyzeCursor,
        "vault-a",
        "search_entities",
        analyzeFp,
      ),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(auditCursor, "vault-b", "audit_vault", auditFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
  });

  it("supports get_subgraph scoped cursors and rejects cross-tool or cross-vault reuse", async () => {
    const subgraphFp = await computeCursorFingerprint(
      JSON.stringify({ tool: "get_subgraph", roots: ["tavern"], maxDepth: 2 }),
    );
    const cursor = encodeScopedCursor({
      v: 2,
      vaultId: "vault-a",
      tool: "get_subgraph",
      offset: 25,
      fp: subgraphFp,
    });
    expect(
      decodeScopedCursor(cursor, "vault-a", "get_subgraph", subgraphFp),
    ).toEqual({ ok: true, offset: 25 });
    expect(
      decodeScopedCursor(cursor, "vault-a", "search_entities", subgraphFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(cursor, "vault-a", "audit_vault", subgraphFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(cursor, "vault-a", "analyze_graph", subgraphFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
    expect(
      decodeScopedCursor(cursor, "vault-b", "get_subgraph", subgraphFp),
    ).toEqual({ ok: false, errorCode: "invalid_cursor" });
  });

  it("validates expectedVaultId and RequestEnvelope strictly", () => {
    expect(parseExpectedVaultId("vault-a")).toBe("vault-a");
    expect(parseExpectedVaultId("")).toBeNull();
    expect(parseExpectedVaultId(" vault-a")).toBeNull();
    expect(parseExpectedVaultId("vault\na")).toBeNull();
    expect(parseExpectedVaultId("a".repeat(129))).toBeNull();
    expect(parseExpectedVaultId(123)).toBeNull();

    const validEnvelope = {
      contractVersion: 2 as const,
      requestId: "req-1",
      connectionId: "conn-1",
      clientId: "client-1",
      grantId: "grant-1",
      vaultId: "vault-a",
      scope: "read_write" as const,
      expectedVaultId: "vault-a",
      grantVersion: 1,
      admittedAt: 1000,
      expiresAt: 2000,
    };
    expect(parseRequestEnvelope(validEnvelope)).toEqual(validEnvelope);
    expect(parseRequestEnvelope({ ...validEnvelope, extra: 1 })).toBeNull();
    expect(
      parseRequestEnvelope({ ...validEnvelope, contractVersion: 3 }),
    ).toBeNull();
    expect(
      parseRequestEnvelope({ ...validEnvelope, expectedVaultId: "bad\0id" }),
    ).toBeNull();
  });

  it("computes distinct computeScopedImageRevision across two vaults for identical entities", async () => {
    const entity: EntityImageSource = {
      id: "dragon-keep",
      image: "assets/keep.webp",
      images: [
        {
          id: "img_1",
          image: "assets/keep.webp",
          role: "exterior",
          visibility: "visible",
          createdAt: 100,
          updatedAt: 100,
        },
      ],
    };
    const v1 = await computeImageRevision(entity);
    const revA = await computeScopedImageRevision("vault-a", entity);
    const revB = await computeScopedImageRevision("vault-b", entity);
    const tagA = await computeVaultTag("vault-a");
    expect(revA).toBe(`${SCOPED_REVISION_PREFIX}${tagA}:${v1}`);
    expect(revA).not.toBe(revB);
    expect(revA).not.toBe(v1);
  });

  it("accepts optional expectedVaultId and scoped v2 revisions in creation, image, and outbound schemas", () => {
    const scopedRev = `v2:${"a".repeat(16)}:${"b".repeat(64)}`;
    expect(
      parseCreation("create_entity", {
        requestId: "r1",
        title: "Keep",
        expectedVaultId: "vault-a",
      }),
    ).toMatchObject({ expectedVaultId: "vault-a" });
    expect(
      parseCreation("create_entity", {
        requestId: "r1",
        title: "Keep",
        expectedVaultId: "bad\nid",
      }),
    ).toBeNull();

    expect(
      parseImageTransferRequest({
        requestId: "r1",
        entityId: "e1",
        intent: "add",
        expectedVaultId: "vault-a",
      }),
    ).toMatchObject({ expectedVaultId: "vault-a" });

    expect(
      parseRelayImageTransferPayload({
        requestId: "r1",
        entityId: "e1",
        intent: "add",
        expectedVaultId: "vault-a",
        transferId: `tr_${"1".repeat(32)}`,
        relayTransferToken: "2".repeat(64),
        byteLength: 128,
        mimeType: "image/png",
        vaultId: "vault-a",
        grantId: "grant-a",
      }),
    ).toMatchObject({ vaultId: "vault-a", grantId: "grant-a" });

    expect(
      parseAddEntityImage({
        entityId: "e1",
        transferId: `tr_${"1".repeat(32)}`,
        expectedImageRevision: scopedRev,
        requestId: "r2",
        expectedVaultId: "vault-a",
        role: "portrait",
      }),
    ).toMatchObject({
      expectedImageRevision: scopedRev,
      expectedVaultId: "vault-a",
    });

    expect(
      parseUpdateEntityImage({
        entityId: "e1",
        imageId: "img_1",
        expectedImageRevision: scopedRev,
        requestId: "r3",
        expectedVaultId: "vault-a",
        label: "Front",
      }),
    ).toMatchObject({
      expectedImageRevision: scopedRev,
      expectedVaultId: "vault-a",
    });

    expect(
      parseDetachEntityImage({
        entityId: "e1",
        imageId: "img_1",
        expectedImageRevision: scopedRev,
        requestId: "r4",
        expectedVaultId: "vault-a",
      }),
    ).toMatchObject({
      expectedImageRevision: scopedRev,
      expectedVaultId: "vault-a",
    });

    expect(
      parseStageEntityImageExport({
        entityId: "e1",
        imageId: "img_1",
        exportId: `ex_${"1".repeat(32)}_${"2".repeat(32)}`,
        uploadToken: "a".repeat(64),
        mode: "url",
        vaultId: "vault-a",
        grantId: "grant-a",
      }),
    ).toMatchObject({ vaultId: "vault-a", grantId: "grant-a" });
  });
});
