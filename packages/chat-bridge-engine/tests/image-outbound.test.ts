import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "bun:test";
import {
  ChatBridgeConnection,
  handleGetEntityImagePreview,
  handleStageEntityImageExport,
  type BridgeSocket,
  type NoteSource,
  type OutboundImageReader,
  type PreviewImageEncoder,
} from "../src/index";

function makePng(width: number, height: number, extra = 32): Uint8Array {
  const buf = new Uint8Array(24 + extra);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

const VALID_PNG = makePng(1200, 800, 64);
const VALID_PNG_SHA256 = createHash("sha256").update(VALID_PNG).digest("hex");
const SMALL_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function makeSource(vaultId = "vault-a"): NoteSource {
  return {
    activeVaultId: () => vaultId,
    findNotes: async () => ["tavern"],
    readNote: async (id) =>
      id === "tavern"
        ? {
            id: "tavern",
            title: "Tavern",
            type: "location",
            aliases: [],
            labels: [],
            content: "Cozy",
            lore: "",
            hidden: false,
          }
        : null,
    connectionsOf: () => [],
  };
}

class FakeSocket implements BridgeSocket {
  sent: string[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
}

const prove = async () => ({ turnstile: "token" });

describe("image-outbound orchestrator & connection wiring", () => {
  const validExportId = `ex_${"1".repeat(32)}_${"2".repeat(32)}`;
  const validUploadToken = "a".repeat(64);

  it("Probe A: returns <= 512 px / <= 32 KiB previewBase64 with hiddenFromPlayers", async () => {
    const reader: OutboundImageReader = async () => ({
      ok: true,
      asset: {
        entityId: "tavern",
        imageId: "img_1",
        role: "exterior",
        bytes: VALID_PNG,
        mimeType: "image/png",
        hiddenFromPlayers: true,
      },
    });
    const encoder: PreviewImageEncoder = async () => ({
      ok: true,
      preview: {
        bytes: SMALL_JPEG,
        mimeType: "image/jpeg",
        width: 512,
        height: 341,
      },
    });

    const raw = await handleGetEntityImagePreview(
      JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
      {
        source: makeSource(),
        getGrant: () => ({ vaultId: "vault-a", expiresAt: 10_000 }),
        now: () => 1_000,
        current: () => true,
        isConsentAllowed: () => true,
        isForeground: () => true,
        readEntityImageForExport: reader,
        encodePreviewImage: encoder,
      },
    );

    const parsed = JSON.parse(raw);
    expect(parsed).toEqual({
      status: "ok",
      entityId: "tavern",
      imageId: "img_1",
      role: "exterior",
      width: 512,
      height: 341,
      sourceWidth: 1200,
      sourceHeight: 800,
      mimeType: "image/jpeg",
      byteLength: SMALL_JPEG.byteLength,
      sourceSha256: VALID_PNG_SHA256,
      hiddenFromPlayers: true,
      previewBase64: Buffer.from(SMALL_JPEG).toString("base64"),
    });
    expect(parsed).not.toHaveProperty("content");
  });

  it("Probe A: enforces consent, foreground visibility, unsupported MIME/SVG, and preview 32 KiB cap", async () => {
    const baseDeps = {
      source: makeSource(),
      getGrant: () => ({ vaultId: "vault-a", expiresAt: 10_000 }),
      now: () => 1_000,
      current: () => true,
      isConsentAllowed: () => true,
      isForeground: () => true,
      readEntityImageForExport: async () => ({
        ok: true as const,
        asset: {
          entityId: "tavern",
          imageId: "img_1",
          role: "exterior" as const,
          bytes: VALID_PNG,
          mimeType: "image/png" as const,
        },
      }),
      encodePreviewImage: async () => ({
        ok: true as const,
        preview: {
          bytes: SMALL_JPEG,
          mimeType: "image/webp" as const,
          width: 256,
          height: 256,
        },
      }),
    };

    const unconsented = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        { ...baseDeps, isConsentAllowed: () => false },
      ),
    );
    expect(unconsented.errorCode).toBe("consent_required");

    const background = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        { ...baseDeps, isForeground: () => false },
      ),
    );
    expect(background.status).toBe("ok");

    const notCurrent = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        { ...baseDeps, current: () => false },
      ),
    );
    expect(notCurrent.errorCode).toBe("unavailable");

    const expired = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        { ...baseDeps, now: () => 10_000 },
      ),
    );
    expect(expired.errorCode).toBe("unavailable");

    const offlineAbort = new AbortController();
    offlineAbort.abort("tab_offline");
    const abortedOffline = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        { ...baseDeps, signal: offlineAbort.signal },
      ),
    );
    expect(abortedOffline.errorCode).toBe("tab_offline");
    expect(abortedOffline.message).toContain(
      "browser tab with the paired vault",
    );
    expect(abortedOffline.message).toContain("behind another tab");
    expect(abortedOffline.message).not.toMatch(
      /in the foreground|open in front/i,
    );

    const svgRes = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        {
          ...baseDeps,
          readEntityImageForExport: async () => ({
            ok: true as const,
            asset: {
              entityId: "tavern",
              imageId: "img_1",
              role: "handout" as const,
              bytes: new TextEncoder().encode(
                '<svg xmlns="http://www.w3.org/2000/svg"/>',
              ),
              mimeType: "image/png" as const,
            },
          }),
        },
      ),
    );
    expect(svgRes.errorCode).toBe("unsupported_mime");

    const tooLargePreview = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        {
          ...baseDeps,
          encodePreviewImage: async () => ({
            ok: true as const,
            preview: {
              bytes: new Uint8Array(32 * 1024 + 1),
              mimeType: "image/jpeg" as const,
              width: 512,
              height: 512,
            },
          }),
        },
      ),
    );
    expect(tooLargePreview.errorCode).toBe("preview_too_large");
  });

  it("Probe B & C: uploads raw bytes via POST /outbound/:exportId, enforces 48 KiB resource cap and 10 MiB export cap", async () => {
    const fetchCalls: Array<{
      url: string;
      headers: Record<string, string>;
      bytes: Uint8Array;
    }> = [];
    const fetchMock = async (url: string, init: RequestInit) => {
      fetchCalls.push({
        url,
        headers: init.headers as Record<string, string>,
        bytes: new Uint8Array(init.body as Uint8Array),
      });
      return new Response(null, { status: 204 });
    };

    const stageUrl = await handleStageEntityImageExport(
      JSON.stringify({
        entityId: "tavern",
        imageId: "legacy-primary",
        exportId: validExportId,
        uploadToken: validUploadToken,
        mode: "url",
      }),
      {
        source: makeSource(),
        getGrant: () => ({ vaultId: "vault-a", expiresAt: 10_000 }),
        now: () => 1_000,
        current: () => true,
        isConsentAllowed: () => true,
        isForeground: () => true,
        relayUrl: "https://relay.example",
        sessionKey: "session.secret",
        fetch: fetchMock,
        readEntityImageForExport: async () => ({
          ok: true,
          asset: {
            entityId: "tavern",
            imageId: "legacy-primary",
            role: "exterior",
            bytes: VALID_PNG,
            mimeType: "image/png",
            fileName: "tavern.png",
            hiddenFromPlayers: true,
          },
        }),
      },
    );

    expect(JSON.parse(stageUrl)).toEqual({
      status: "staged",
      exportId: validExportId,
      entityId: "tavern",
      imageId: "legacy-primary",
      role: "exterior",
      mimeType: "image/png",
      width: 1200,
      height: 800,
      byteLength: VALID_PNG.byteLength,
      sha256: VALID_PNG_SHA256,
      mode: "url",
      fileName: "tavern.png",
      hiddenFromPlayers: true,
    });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe(
      `https://relay.example/outbound/${validExportId}`,
    );
    expect(fetchCalls[0].headers["X-Browser-Secret"]).toBe("session.secret");
    expect(fetchCalls[0].headers["X-Relay-Export-Upload-Token"]).toBe(
      validUploadToken,
    );
    expect(fetchCalls[0].headers["X-Export-Sha256"]).toBe(VALID_PNG_SHA256);
    expect(Buffer.from(fetchCalls[0].bytes)).toEqual(Buffer.from(VALID_PNG));

    // > 48 KiB fails in mode: "resource" without calling fetch
    const over48kPng = makePng(100, 100, 48 * 1024);
    const fetchSpy = vi.fn();
    const overResource = JSON.parse(
      await handleStageEntityImageExport(
        JSON.stringify({
          entityId: "tavern",
          imageId: "img_1",
          exportId: validExportId,
          uploadToken: validUploadToken,
          mode: "resource",
        }),
        {
          source: makeSource(),
          getGrant: () => ({ vaultId: "vault-a", expiresAt: 10_000 }),
          now: () => 1_000,
          current: () => true,
          isConsentAllowed: () => true,
          isForeground: () => true,
          relayUrl: "https://relay.example",
          sessionKey: "session.secret",
          fetch: fetchSpy,
          readEntityImageForExport: async () => ({
            ok: true,
            asset: {
              entityId: "tavern",
              imageId: "img_1",
              role: "exterior",
              bytes: over48kPng,
              mimeType: "image/png",
            },
          }),
        },
      ),
    );
    expect(overResource.errorCode).toBe("too_large_for_resource");
    expect(fetchSpy).not.toHaveBeenCalled();

    // > 10 MiB fails with too_large without calling fetch
    const over10m = new Uint8Array(10 * 1024 * 1024 + 1);
    const overMax = JSON.parse(
      await handleStageEntityImageExport(
        JSON.stringify({
          entityId: "tavern",
          imageId: "img_1",
          exportId: validExportId,
          uploadToken: validUploadToken,
          mode: "url",
        }),
        {
          source: makeSource(),
          getGrant: () => ({ vaultId: "vault-a", expiresAt: 10_000 }),
          now: () => 1_000,
          current: () => true,
          isConsentAllowed: () => true,
          isForeground: () => true,
          relayUrl: "https://relay.example",
          sessionKey: "session.secret",
          fetch: fetchSpy,
          readEntityImageForExport: async () => ({
            ok: true,
            asset: {
              entityId: "tavern",
              imageId: "img_1",
              role: "exterior",
              bytes: over10m,
              mimeType: "image/png",
            },
          }),
        },
      ),
    );
    expect(overMax.errorCode).toBe("too_large");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("aborts mid-read on vault switch and aborts mid-upload on revokeOutboundImageExport", async () => {
    let activeVault = "vault-a";
    let consented = true;
    const sockets: FakeSocket[] = [];
    let uploadStarted = () => {};
    const uploadInFlight = new Promise<void>((resolve) => {
      uploadStarted = resolve;
    });
    let abortedUploads = 0;

    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source: {
        activeVaultId: () => activeVault,
        findNotes: async () => [],
        readNote: async () => null,
        connectionsOf: () => [],
      },
      allowOutboundImageExport: () => consented,
      isForeground: () => true,
      readEntityImageForExport: async () => ({
        ok: true,
        asset: {
          entityId: "tavern",
          imageId: "img_1",
          role: "exterior",
          bytes: VALID_PNG,
          mimeType: "image/png",
        },
      }),
      fetch: async (url, init) => {
        if (String(url).endsWith("/pair")) {
          return new Response(
            JSON.stringify({
              browserKey: "session.secret",
              pairingCode: "session.code",
              codeExpiresAt: Date.now() + 60_000,
              expiresAt: Date.now() + 3600_000,
            }),
            { status: 200 },
          );
        }
        if (String(url).endsWith("/revoke")) {
          return new Response(null, { status: 204 });
        }
        uploadStarted();
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => {
              abortedUploads++;
              reject(
                Object.assign(new Error("aborted"), { name: "AbortError" }),
              );
            },
            { once: true },
          );
        });
      },
      createSocket: () => {
        const ws = new FakeSocket();
        sockets.push(ws);
        return ws;
      },
    });

    await bridge.start(prove);
    const ws = sockets[0];
    // Read-only grant (`canWrite: false`) must still answer outbound_image probes & exports
    ws.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: false,
      }),
    });
    ws.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "probe-ro",
        name: "awake",
        value: "outbound_image",
      }),
    });
    expect(JSON.parse(ws.sent[0])).toEqual({
      id: "probe-ro",
      text: JSON.stringify({
        visible: true,
        tabLive: true,
        tabVisible: true,
        outboundImageConsented: true,
      }),
    });

    // Start upload, then revoke consent mid-upload
    ws.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "stage-1",
        name: "stage_entity_image_export",
        value: JSON.stringify({
          entityId: "tavern",
          imageId: "img_1",
          exportId: validExportId,
          uploadToken: validUploadToken,
          mode: "url",
        }),
      }),
    });

    await uploadInFlight;
    consented = false;
    bridge.revokeOutboundImageExport();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(abortedUploads).toBe(1);
    expect(ws.sent.map((m) => JSON.parse(m))).toContainEqual({
      type: "revoke_outbound_image_export",
    });
    const stageReply = ws.sent
      .map((m) => JSON.parse(m))
      .find((m) => m.id === "stage-1");
    expect(stageReply?.text).toContain('"consent_required"');

    // Vault switch mid-read aborts cleanly and sends no preview bytes
    consented = true;
    const midReadRes = handleGetEntityImagePreview(
      JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
      {
        source: {
          activeVaultId: () => activeVault,
          findNotes: async () => [],
          readNote: async () => null,
          connectionsOf: () => [],
        },
        getGrant: () => ({
          vaultId: "vault-a",
          expiresAt: Date.now() + 60_000,
        }),
        now: () => Date.now(),
        current: () => true,
        isConsentAllowed: () => true,
        isForeground: () => true,
        readEntityImageForExport: async () => {
          activeVault = "vault-b";
          return {
            ok: true,
            asset: {
              entityId: "tavern",
              imageId: "img_1",
              role: "exterior",
              bytes: VALID_PNG,
              mimeType: "image/png",
            },
          };
        },
        encodePreviewImage: async () => {
          throw new Error("should not encode after vault switch");
        },
      },
    );
    expect(JSON.parse(await midReadRes).errorCode).toBe("unavailable");
  });

  it("rejects vaultId mismatch before upload and carries originating vaultId in v2 mode (#6701)", async () => {
    const readSpy = vi.fn(async () => ({
      ok: true as const,
      asset: {
        entityId: "tavern",
        imageId: "img_1",
        role: "exterior" as const,
        bytes: VALID_PNG,
        mimeType: "image/png" as const,
      },
    }));
    const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }));
    const encoder: PreviewImageEncoder = async () => ({
      ok: true,
      preview: {
        bytes: SMALL_JPEG,
        mimeType: "image/jpeg",
        width: 256,
        height: 170,
      },
    });
    const envelope = {
      contractVersion: 2 as const,
      requestId: "req-out-1",
      connectionId: "conn-1",
      clientId: "client-1",
      grantId: "grant-a",
      vaultId: "vault-a",
      scope: "read" as const,
      grantVersion: 1,
      admittedAt: 1000,
      expiresAt: 60_000,
    };

    const mismatchReply = JSON.parse(
      await handleStageEntityImageExport(
        JSON.stringify({
          entityId: "tavern",
          imageId: "img_1",
          exportId: validExportId,
          uploadToken: validUploadToken,
          mode: "url",
          vaultId: "vault-b",
        }),
        {
          source: makeSource("vault-a"),
          getGrant: () => ({
            vaultId: "vault-a",
            grantId: "grant-a",
            expiresAt: 60_000,
          }),
          now: () => 2000,
          current: () => true,
          isConsentAllowed: () => true,
          isForeground: () => true,
          readEntityImageForExport: readSpy,
          relayUrl: "https://relay.example",
          sessionKey: "conn-1.secret",
          fetch: fetchSpy,
          envelope,
        },
      ),
    );
    expect(mismatchReply).toMatchObject({
      status: "unavailable",
      errorCode: "scope_mismatch",
      vaultId: "vault-a",
    });
    expect(readSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const previewReply = JSON.parse(
      await handleGetEntityImagePreview(
        JSON.stringify({ entityId: "tavern", imageId: "img_1" }),
        {
          source: makeSource("vault-a"),
          getGrant: () => ({
            vaultId: "vault-a",
            grantId: "grant-a",
            expiresAt: 60_000,
          }),
          now: () => 2000,
          current: () => true,
          isConsentAllowed: () => true,
          isForeground: () => true,
          readEntityImageForExport: readSpy,
          encodePreviewImage: encoder,
          envelope,
        },
      ),
    );
    expect(previewReply).toMatchObject({
      status: "ok",
      vaultId: "vault-a",
      entityId: "tavern",
      imageId: "img_1",
    });
  });
});
