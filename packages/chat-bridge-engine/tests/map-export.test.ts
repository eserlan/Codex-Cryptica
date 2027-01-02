import { describe, expect, it } from "bun:test";
import {
  MAX_OUTBOUND_EXPORT_RAW_BYTES,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  type Map as VaultMap,
  type RequestEnvelope,
} from "schema";
import {
  answerIfOutdated,
  buildMapCoordinateSpace,
  ChatBridgeConnection,
  handleStageMapImageExport,
  toSharedMap,
  type BridgeSocket,
  type MapPreviewReaderResult,
  type NoteSource,
  type SharedMap,
  type StageMapExportDependencies,
} from "../src/index";
import { mapRevision } from "../src/map-reads";

const EXPORT_ID = `ex_${"1".repeat(32)}_${"2".repeat(32)}`;
const UPLOAD_TOKEN = "3".repeat(64);

function makePng(
  width: number,
  height: number,
  extraPayloadBytes = 0,
): Uint8Array {
  const bytes = new Uint8Array(56 + extraPayloadBytes);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  for (let i = 56; i < bytes.byteLength; i++) {
    bytes[i] = (i * 31) & 0xff;
  }
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function makeNoteSource(activeVaultId = "vault-1"): NoteSource {
  return {
    activeVaultId: () => activeVaultId,
    findNotes: async () => [],
    readNote: async () => null,
    connectionsOf: () => [],
  };
}

function makeSharedMap(
  overrides: Partial<VaultMap> = {},
  parentHidden = false,
): SharedMap {
  const vaultMap: VaultMap = {
    id: "map-city",
    name: "Ashford City Sub-Map",
    assetPath: "maps/ashford-city.png",
    dimensions: { width: 4131, height: 4060 },
    parentEntityId: "city-ashford",
    playerVisible: true,
    pins: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        mapId: "22222222-2222-4222-8222-222222222222",
        entityId: "secret-hideout",
        coordinates: { x: 120, y: -340 },
        visuals: { icon: "skull", color: "#ff0000" },
      },
    ],
    fogOfWar: { maskPath: "maps/secret-fog.png" },
    hexCrawl: {
      enabled: true,
      hexes: { "0,0": { gmNotes: "DO_NOT_LEAK_SECRET" } },
    },
    ...overrides,
  };
  return toSharedMap(vaultMap, () => parentHidden);
}

function makeDeps(
  overrides: Partial<StageMapExportDependencies> = {},
): StageMapExportDependencies & {
  uploads: Array<{
    url: string;
    headers: Record<string, string>;
    bytes: Uint8Array;
  }>;
} {
  const uploads: Array<{
    url: string;
    headers: Record<string, string>;
    bytes: Uint8Array;
  }> = [];
  const pngBytes = makePng(4131, 4060);
  const map = makeSharedMap();

  return {
    uploads,
    source: makeNoteSource("vault-1"),
    getGrant: () => ({
      vaultId: "vault-1",
      grantId: "grant-1",
      expiresAt: 10_000,
    }),
    now: () => 1_000,
    current: () => true,
    isConsentAllowed: () => true,
    relayUrl: "https://relay.example",
    sessionKey: "browser-secret-key",
    readMapForPreview: async (): Promise<MapPreviewReaderResult> => ({
      ok: true,
      asset: { map, bytes: pngBytes },
    }),
    fetch: async (url, init) => {
      const rawBody = init.body as Uint8Array;
      // Copy immediately because handleStageMapImageExport zeroes its upload buffer in `finally`.
      const captured = new Uint8Array(rawBody.byteLength);
      captured.set(rawBody);
      uploads.push({
        url,
        headers: init.headers as Record<string, string>,
        bytes: captured,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
    ...overrides,
  };
}

describe("buildMapCoordinateSpace", () => {
  it("computes centered native coordinates for 1x and 2x display-scaled maps without inferring physical units", () => {
    const citySpace = buildMapCoordinateSpace(
      { dimensions: { width: 4131, height: 4060 } },
      { width: 4131, height: 4060 },
    );
    expect(citySpace).toEqual({
      calibrated: true,
      origin: { x: 0, y: 0 },
      topLeft: { x: -2065.5, y: -2030 },
      bottomRight: { x: 2065.5, y: 2030 },
      extent: { width: 4131, height: 4060 },
      pixelToMapScale: { x: 1, y: 1 },
      physicalScaleCalibrated: false,
    });

    // Small <1000 px tile art recorded with 2x display dimensions:
    const tileSpace = buildMapCoordinateSpace(
      { dimensions: { width: 1200, height: 800 } },
      { width: 600, height: 400 },
    );
    expect(tileSpace).toEqual({
      calibrated: true,
      origin: { x: 0, y: 0 },
      topLeft: { x: -600, y: -400 },
      bottomRight: { x: 600, y: 400 },
      extent: { width: 1200, height: 800 },
      pixelToMapScale: { x: 2, y: 2 },
      physicalScaleCalibrated: false,
    });
  });

  it("reports calibrated: false when map display dimensions have not been recorded yet", () => {
    const uncalibrated = buildMapCoordinateSpace(
      { dimensions: null },
      { width: 4131, height: 4060 },
    );
    expect(uncalibrated.calibrated).toBe(false);
    expect(uncalibrated.physicalScaleCalibrated).toBe(false);
    if (!uncalibrated.calibrated) {
      expect(uncalibrated.reason).toContain("have not been recorded yet");
    }
  });
});

describe("handleStageMapImageExport", () => {
  it("uploads byte-identical original background bytes and returns full metadata without pins, fog, or OPFS paths", async () => {
    const rawBytes = makePng(4131, 4060, 256);
    const expectedSha = await sha256Hex(rawBytes);
    const map = makeSharedMap();
    const expectedRev = await mapRevision(map);
    const deps = makeDeps({
      readMapForPreview: async () => ({
        ok: true,
        asset: { map, bytes: rawBytes },
      }),
    });

    const replyText = await handleStageMapImageExport(
      JSON.stringify({
        mapId: "map-city",
        expectedRevision: expectedRev,
        exportId: EXPORT_ID,
        uploadToken: UPLOAD_TOKEN,
        mode: "url",
      }),
      deps,
    );
    const reply = JSON.parse(replyText);

    expect(deps.uploads).toHaveLength(1);
    expect(deps.uploads[0].url).toBe(
      `https://relay.example/outbound/${EXPORT_ID}`,
    );
    expect(deps.uploads[0].headers).toMatchObject({
      "Content-Type": "application/octet-stream",
      "X-Browser-Secret": "browser-secret-key",
      "X-Relay-Export-Upload-Token": UPLOAD_TOKEN,
      "X-Export-Sha256": expectedSha,
    });
    expect(Array.from(deps.uploads[0].bytes)).toEqual(Array.from(rawBytes));

    expect(reply).toEqual({
      status: "staged",
      exportId: EXPORT_ID,
      mapId: "map-city",
      name: "Ashford City Sub-Map",
      revision: expectedRev,
      hiddenFromPlayers: false,
      mimeType: "image/png",
      width: 4131,
      height: 4060,
      byteLength: rawBytes.byteLength,
      sha256: expectedSha,
      mode: "url",
      fileName: "Ashford-City-Sub-Map.png",
      coordinateSpace: {
        calibrated: true,
        origin: { x: 0, y: 0 },
        topLeft: { x: -2065.5, y: -2030 },
        bottomRight: { x: 2065.5, y: 2030 },
        extent: { width: 4131, height: 4060 },
        pixelToMapScale: { x: 1, y: 1 },
        physicalScaleCalibrated: false,
      },
    });
    expect(replyText).not.toContain("maps/");
    expect(replyText).not.toContain("secret-hideout");
    expect(replyText).not.toContain("DO_NOT_LEAK_SECRET");
    expect(replyText).not.toContain("secret-fog");
  });

  it("marks hiddenFromPlayers true when either the map or its parent entity is hidden, and supports v2 scoped revisions", async () => {
    const hiddenByParent = makeSharedMap({ playerVisible: true }, true);
    const envelope: RequestEnvelope = {
      contractVersion: 2,
      requestId: "req-1",
      connectionId: "conn-1",
      clientId: "client-1",
      grantId: "grant-1",
      vaultId: "vault-1",
      scope: "read",
      grantVersion: 1,
      admittedAt: 500,
      expiresAt: 10_000,
    };
    const scopedRev = await mapRevision(hiddenByParent, "vault-1");
    const deps = makeDeps({
      envelope,
      readMapForPreview: async () => ({
        ok: true,
        asset: { map: hiddenByParent, bytes: makePng(320, 240) },
      }),
    });

    const reply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          expectedRevision: scopedRev,
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "resource",
          vaultId: "vault-1",
          grantId: "grant-1",
        }),
        deps,
      ),
    );
    expect(reply.status).toBe("staged");
    expect(reply.vaultId).toBe("vault-1");
    expect(reply.hiddenFromPlayers).toBe(true);
    expect(reply.revision).toBe(scopedRev);
    expect(reply.mode).toBe("resource");
  });

  it("rejects stale revisions, oversized resource/url assets, scope mismatches, missing consent, and reader failures before uploading", async () => {
    // 1. Stale revision
    const staleDeps = makeDeps();
    const staleReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          expectedRevision: "stale-rev",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
        }),
        staleDeps,
      ),
    );
    expect(staleReply).toMatchObject({
      status: "unavailable",
      errorCode: "stale_revision",
    });
    expect(staleDeps.uploads).toHaveLength(0);

    // 2. Resource mode > 48 KiB
    const bigResourceBytes = makePng(800, 600, MAX_RESOURCE_EXPORT_RAW_BYTES);
    const resourceDeps = makeDeps({
      readMapForPreview: async () => ({
        ok: true,
        asset: { map: makeSharedMap(), bytes: bigResourceBytes },
      }),
    });
    const resourceReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "resource",
        }),
        resourceDeps,
      ),
    );
    expect(resourceReply).toMatchObject({
      status: "unavailable",
      errorCode: "too_large_for_resource",
    });
    expect(resourceReply.message).toContain("export_map_image");
    expect(resourceDeps.uploads).toHaveLength(0);

    // 3. URL mode > 10 MiB
    const hugeBytes = new Uint8Array(MAX_OUTBOUND_EXPORT_RAW_BYTES + 1);
    const hugeDeps = makeDeps({
      readMapForPreview: async () => ({
        ok: true,
        asset: { map: makeSharedMap(), bytes: hugeBytes },
      }),
    });
    const hugeReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
        }),
        hugeDeps,
      ),
    );
    expect(hugeReply).toMatchObject({
      status: "unavailable",
      errorCode: "too_large",
    });
    expect(hugeDeps.uploads).toHaveLength(0);

    // 4. Scope mismatch (wrong vaultId and wrong grantId)
    for (const mismatch of [
      { vaultId: "vault-other" },
      { grantId: "grant-other" },
    ]) {
      const scopeDeps = makeDeps();
      const scopeReply = JSON.parse(
        await handleStageMapImageExport(
          JSON.stringify({
            mapId: "map-city",
            exportId: EXPORT_ID,
            uploadToken: UPLOAD_TOKEN,
            mode: "url",
            ...mismatch,
          }),
          scopeDeps,
        ),
      );
      expect(scopeReply).toMatchObject({
        status: "unavailable",
        errorCode: "scope_mismatch",
      });
      expect(scopeDeps.uploads).toHaveLength(0);
    }

    // 5. Missing outbound image consent
    const noConsentDeps = makeDeps({ isConsentAllowed: () => false });
    const noConsentReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
        }),
        noConsentDeps,
      ),
    );
    expect(noConsentReply).toMatchObject({
      status: "unavailable",
      errorCode: "consent_required",
    });
    expect(noConsentDeps.uploads).toHaveLength(0);

    // 6. Map reader errors (map_not_found, no_map_image, maps_unavailable)
    for (const code of [
      "map_not_found",
      "no_map_image",
      "maps_unavailable",
    ] as const) {
      const errDeps = makeDeps({
        readMapForPreview: async () => ({
          ok: false,
          errorCode: code,
          message: `Failed: ${code}`,
        }),
      });
      const errReply = JSON.parse(
        await handleStageMapImageExport(
          JSON.stringify({
            mapId: "map-city",
            exportId: EXPORT_ID,
            uploadToken: UPLOAD_TOKEN,
            mode: "url",
          }),
          errDeps,
        ),
      );
      expect(errReply).toMatchObject({
        status: "unavailable",
        errorCode: code,
      });
      expect(errDeps.uploads).toHaveLength(0);
    }
  });

  it("aborts cleanly if active vault changes or relay rejects the upload", async () => {
    let stillCurrent = true;
    const switchedDeps = makeDeps({
      current: () => stillCurrent,
      readMapForPreview: async () => {
        stillCurrent = false;
        return {
          ok: true,
          asset: { map: makeSharedMap(), bytes: makePng(500, 500) },
        };
      },
    });
    const switchedReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
        }),
        switchedDeps,
      ),
    );
    expect(switchedReply).toMatchObject({
      status: "unavailable",
      errorCode: "unavailable",
    });
    expect(switchedDeps.uploads).toHaveLength(0);

    const busyDeps = makeDeps({
      fetch: async () => new Response("busy", { status: 429 }),
    });
    const busyReply = JSON.parse(
      await handleStageMapImageExport(
        JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
        }),
        busyDeps,
      ),
    );
    expect(busyReply).toMatchObject({
      status: "unavailable",
      errorCode: "transfer_busy",
    });
  });

  it("registers export_map_image and stage_map_image_export as known commands and refuses inactive-vault calls with foreground_required", async () => {
    expect(answerIfOutdated("export_map_image")).toBeNull();
    expect(answerIfOutdated("stage_map_image_export")).toBeNull();

    const sent: string[] = [];
    const socket: BridgeSocket = {
      onmessage: null,
      onclose: null,
      send: (data) => sent.push(data),
      close: () => {},
    };
    const now = Date.now();
    const connection = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source: makeNoteSource("vault-active"),
      vaultAccess: {
        getAvailability: async () => "ready",
        openScopedSource: async () => null,
      },
      getAuthorisedVaultIds: () => ["vault-active", "vault-inactive"],
      createSocket: () => socket,
      fetch: async () =>
        Response.json({
          browserKey: "k",
          pairingCode: "ABCDEFGH",
          codeExpiresAt: now + 60_000,
          expiresAt: now + 600_000,
        }),
      allowOutboundImageExport: () => true,
    });
    await connection.start(async () => ({ turnstile: "t" }));
    socket.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: false,
      }),
    });
    socket.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "r-inactive",
        name: "stage_map_image_export",
        value: JSON.stringify({
          mapId: "map-city",
          exportId: EXPORT_ID,
          uploadToken: UPLOAD_TOKEN,
          mode: "url",
          vaultId: "vault-inactive",
        }),
        envelope: {
          contractVersion: 2,
          requestId: "req-inactive",
          connectionId: "conn-1",
          clientId: "client-1",
          grantId: "grant-2",
          vaultId: "vault-inactive",
          scope: "read",
          grantVersion: 1,
          admittedAt: now - 1_000,
          expiresAt: now + 60_000,
        },
      }),
    });

    const deadline = Date.now() + 1_000;
    while (
      !sent.some((raw) => JSON.parse(raw).id === "r-inactive") &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const frame = sent
      .map((raw) => JSON.parse(raw))
      .find((m) => m.id === "r-inactive");
    expect(frame).toBeDefined();
    expect(JSON.parse(frame.text)).toMatchObject({
      status: "unavailable",
      errorCode: "tab_offline",
      reason: "foreground_required",
      vaultId: "vault-inactive",
      operation: "stage_map_image_export",
    });
  });
});
