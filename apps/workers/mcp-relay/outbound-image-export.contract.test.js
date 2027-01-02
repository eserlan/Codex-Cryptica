import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unstable_dev } from "wrangler";
import { apiHandler } from "./mcp.js";
import { Relay } from "./relay.js";
import { answerSignIn } from "./sign-in.harness.js";

const { ChatBridgeConnection } = engine;

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const app = "https://app.example.org";
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const pushKey = JSON.stringify(
  generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
    format: "jwk",
  }),
);

function makePng(width, height, extra = 64) {
  const buf = new Uint8Array(24 + extra);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  for (let i = 24; i < buf.byteLength; i++) buf[i] = (i * 13) & 0xff;
  return buf;
}

const VALID_PNG = makePng(1600, 1200, 128);
const VALID_PNG_SHA256 = createHash("sha256").update(VALID_PNG).digest("hex");
const LARGE_PNG = makePng(1600, 1200, 49 * 1024);
const SMALL_JPEG_PREVIEW = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

async function availablePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (!address || typeof address === "string") {
    throw new Error("Could not find an available loopback port");
  }
  return address.port;
}

let worker;
let base;
let client;
const sockets = [];

beforeAll(async () => {
  const workerPort = await availablePort();
  base = `http://127.0.0.1:${workerPort}`;

  worker = await unstable_dev(file("index.js"), {
    config: file("wrangler.toml"),
    env: "staging",
    ip: "127.0.0.1",
    port: workerPort,
    local: true,
    persist: false,
    logLevel: "error",
    vars: {
      ORIGIN: base,
      CALLBACK: callback,
      PILOT_SECRET: password,
      APP_ORIGIN: app,
      PUSH_KEY: pushKey,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });

  const regRes = await fetch(base + "/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Outbound Image Test",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
  client = (await regRes.json()).client_id;
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await worker?.stop();
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
const submit = (path, fields, origin = base) =>
  post(path, new URLSearchParams(fields), { origin });

async function openPair() {
  const res = await submit("/pair", { secret: password }, app);
  if (!res.ok) throw new Error(`/pair failed: ${res.status}`);
  return res.json();
}

async function signIn(code) {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: client,
    redirect_uri: callback,
    response_type: "code",
    scope: "vault:read vault:write",
    state: "s",
    resource: base + "/mcp",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const path = "/authorize?" + query;
  const { redirectTo } = await answerSignIn({ base, path, app, code });
  const tokenRes = await post(
    "/token",
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client,
      redirect_uri: callback,
      code: new URL(redirectTo).searchParams.get("code"),
      code_verifier: verifier,
      resource: base + "/mcp",
    }),
  );
  return (await tokenRes.json()).access_token;
}

class TabSocket extends WebSocket {
  constructor(path, protocols, origin = app) {
    super(base.replace("http", "ws") + path, {
      protocols,
      headers: { origin },
    });
    sockets.push(this);
  }
}

async function callMcp(bearer, method, params) {
  const res = await post(
    "/mcp",
    JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    {
      authorization: "Bearer " + bearer,
      "content-type": "application/json",
    },
  );
  return res.json();
}

function makeNoteSource(notes) {
  return {
    activeVaultId: () => "vault-1",
    findNotes: async () => Object.keys(notes),
    readNote: async (id) => notes[id] ?? null,
    connectionsOf: () => [],
  };
}

describe("Outbound image preview & ephemeral export cross-layer contract (#6626)", () => {
  it("runs Probes A, B, and C end-to-end through Wrangler Relay DO & ChatBridgeConnection with consent, foreground, and single-use guarantees", async () => {
    const paired = await openPair();
    let outboundConsented = false;
    let visible = true;
    let aiDisabled = false;
    let readCount = 0;

    const notes = {
      "secret-map": {
        id: "secret-map",
        title: "Secret Vault Map",
        type: "location",
        aliases: [],
        labels: [],
        content: "Secret room details",
        lore: "Hidden trapdoor",
        hidden: true,
      },
    };

    const mapEdits = [];
    const vaultMap = {
      id: "map-1",
      name: "Cellar",
      imageKey: "maps/cellar.webp",
      dimensions: null,
      parentEntityId: "secret-map",
      isWorldMap: false,
      hiddenFromPlayers: true,
    };
    const bridge = new ChatBridgeConnection({
      relayUrl: base,
      source: { ...makeNoteSource(notes), listMaps: async () => [vaultMap] },
      readMapForPreview: async (mapId) =>
        mapId === vaultMap.id
          ? { ok: true, asset: { map: vaultMap, bytes: VALID_PNG } }
          : {
              ok: false,
              errorCode: "map_not_found",
              message: "No map with that ID in this vault.",
            },
      commitNote: async () => "saved",
      commitEntityImage: {
        commitMapImage: async (edit, _current, isExpected) => {
          if (edit.mapId && !(await isExpected(vaultMap))) {
            return {
              ok: false,
              outcome: "conflict",
              code: "stale_revision",
              message: "Nothing was changed. The map has changed.",
            };
          }
          mapEdits.push(edit);
          vaultMap.imageKey = "maps/cellar-2.webp";
          return { ok: true, map: vaultMap, replaced: true };
        },
      },
      appOrigin: app,
      allowOutboundImageExport: () => outboundConsented && !aiDisabled,
      isForeground: () => visible,
      readEntityImageForExport: async (entityId, imageId) => {
        readCount++;
        if (entityId === "secret-map" && imageId === "img_hidden") {
          return {
            ok: true,
            asset: {
              entityId,
              imageId,
              role: "floorplan",
              bytes: VALID_PNG,
              mimeType: "image/png",
              fileName: "../../Secret Floorplan?.png",
              hiddenFromPlayers: true,
            },
          };
        }
        if (entityId === "secret-map" && imageId === "img_large") {
          return {
            ok: true,
            asset: {
              entityId,
              imageId,
              role: "handout",
              bytes: LARGE_PNG,
              mimeType: "image/png",
              fileName: "large.png",
            },
          };
        }
        if (entityId === "secret-map" && imageId === "img_svg") {
          return {
            ok: true,
            asset: {
              entityId,
              imageId,
              role: "other",
              bytes: new TextEncoder().encode(
                '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>',
              ),
              mimeType: "image/png",
            },
          };
        }
        return {
          ok: false,
          errorCode: "not_found",
          message: "Image attachment not found.",
        };
      },
      encodePreviewImage: async () => ({
        ok: true,
        preview: {
          bytes: SMALL_JPEG_PREVIEW,
          mimeType: "image/jpeg",
          width: 512,
          height: 384,
        },
      }),
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: { ...init.headers, origin: app },
        }),
      createSocket: (_url, protocols) =>
        new TabSocket("/connect", protocols, app),
    });

    bridge.resume({
      key: paired.browserKey,
      grant: { vaultId: "vault-1", expiresAt: paired.expiresAt },
      pairingCode: paired.pairingCode,
      codeExpiresAt: paired.codeExpiresAt,
    });
    await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
    const bearer = await signIn(paired.pairingCode);
    await expect.poll(() => bridge.state.status).toBe("paired");

    try {
      // 1. tools/list includes all readOnly outbound tools (25 total)
      const list = await callMcp(bearer, "tools/list", {});
      expect(list.result.tools).toHaveLength(33);
      for (const name of [
        "get_entity_image_preview",
        "export_entity_image",
        "list_entity_maps",
        "get_map_preview",
        "export_map_image",
      ]) {
        const tool = list.result.tools.find((t) => t.name === name);
        expect(tool).toBeDefined();
        expect(tool.annotations).toEqual({
          readOnlyHint: true,
          openWorldHint: false,
          destructiveHint: false,
        });
      }

      // 2. Consent OFF -> 403 consent_required with zero reads
      const deniedPreview = await callMcp(bearer, "tools/call", {
        name: "get_entity_image_preview",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      expect(deniedPreview.result.isError).toBe(true);
      expect(JSON.parse(deniedPreview.result.content[0].text).errorCode).toBe(
        "consent_required",
      );
      expect(readCount).toBe(0);

      // 3. aiDisabled -> 403 consent_required
      outboundConsented = true;
      aiDisabled = true;
      const aiOffExport = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      expect(aiOffExport.result.isError).toBe(true);
      expect(JSON.parse(aiOffExport.result.content[0].text).errorCode).toBe(
        "consent_required",
      );
      expect(readCount).toBe(0);
      aiDisabled = false;

      // 4. A live open background tab (`visible = false`, live WS) succeeds
      // without waiting to be brought to the front.
      visible = false;
      const bgPreview = await callMcp(bearer, "tools/call", {
        name: "get_entity_image_preview",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      expect(bgPreview.result.isError).toBe(false);
      expect(readCount).toBe(1);
      visible = true;

      // 5. Probe A (get_entity_image_preview) happy path + hiddenFromPlayers + zero content/base64 in text
      const preview = await callMcp(bearer, "tools/call", {
        name: "get_entity_image_preview",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      expect(preview.result.isError).toBe(false);
      expect(preview.result.content).toHaveLength(2);
      const previewMeta = JSON.parse(preview.result.content[0].text);
      expect(previewMeta).toEqual({
        entityId: "secret-map",
        imageId: "img_hidden",
        role: "floorplan",
        width: 512,
        height: 384,
        sourceWidth: 1600,
        sourceHeight: 1200,
        mimeType: "image/jpeg",
        byteLength: SMALL_JPEG_PREVIEW.byteLength,
        sourceSha256: VALID_PNG_SHA256,
        hiddenFromPlayers: true,
      });
      expect(preview.result.content[0].text).not.toMatch(
        /"content"|images\/|internalNotes/,
      );
      expect(preview.result.content[1]).toEqual({
        type: "image",
        data: Buffer.from(SMALL_JPEG_PREVIEW).toString("base64"),
        mimeType: "image/jpeg",
      });

      // 5b. The linked map: found from the entry, then seen
      const mapCall = async (name, args) => {
        const { result } = await callMcp(bearer, "tools/call", {
          name,
          arguments: args,
        });
        return { ...result, body: JSON.parse(result.content[0].text) };
      };
      const listed = await mapCall("list_entity_maps", {
        entityId: "secret-map",
      });
      expect(listed.isError).toBeFalsy();
      expect(listed.body).toMatchObject({
        total: 1,
        maps: [{ mapId: "map-1", name: "Cellar", hiddenFromPlayers: true }],
      });
      const { revision } = listed.body.maps[0];
      const picture = await mapCall("get_map_preview", {
        mapId: "map-1",
        expectedRevision: revision,
      });
      expect(picture.isError).toBe(false);
      expect(picture.body).toEqual({
        mapId: "map-1",
        name: "Cellar",
        revision,
        width: 512,
        height: 384,
        sourceWidth: 1600,
        sourceHeight: 1200,
        mimeType: "image/jpeg",
        byteLength: SMALL_JPEG_PREVIEW.byteLength,
        hiddenFromPlayers: true,
      });
      expect(picture.content[1].type).toBe("image");
      expect(listed.content[0].text + picture.content[0].text).not.toContain(
        "maps/",
      );
      for (const [args, errorCode] of [
        [{ mapId: "map-1", expectedRevision: "old" }, "stale_revision"],
        [{ mapId: "gone" }, "map_not_found"],
      ]) {
        const refused = await mapCall("get_map_preview", args);
        expect(refused.isError).toBe(true);
        expect(refused.body.errorCode).toBe(errorCode);
        const refusedExport = await mapCall("export_map_image", args);
        expect(refusedExport.isError).toBe(true);
        expect(refusedExport.body.errorCode).toBe(errorCode);
      }
      expect(
        (
          await callMcp(bearer, "tools/call", {
            name: "get_map_preview",
            arguments: { mapId: "map-1", entityId: "x" },
          })
        ).error.code,
      ).toBe(-32602);
      expect(
        (
          await callMcp(bearer, "tools/call", {
            name: "export_map_image",
            arguments: { mapId: "map-1", mode: "inline" },
          })
        ).error.code,
      ).toBe(-32602);

      // 5b-export. Full-resolution original map background export (url + resource modes, calibrated & uncalibrated coordinateSpace)
      const uncalibratedExport = await mapCall("export_map_image", {
        mapId: "map-1",
        expectedRevision: revision,
      });
      expect(uncalibratedExport.isError).toBe(false);
      expect(uncalibratedExport.content).toHaveLength(2);
      expect(uncalibratedExport.body).toMatchObject({
        mapId: "map-1",
        name: "Cellar",
        revision,
        hiddenFromPlayers: true,
        sha256: VALID_PNG_SHA256,
        mimeType: "image/png",
        width: 1600,
        height: 1200,
        byteLength: VALID_PNG.byteLength,
        coordinateSpace: {
          calibrated: false,
          physicalScaleCalibrated: false,
        },
      });
      expect(uncalibratedExport.content[0].text).not.toContain("maps/");
      expect(uncalibratedExport.content[1]).toMatchObject({
        type: "resource_link",
        uri: uncalibratedExport.body.downloadUrl,
        name: "Cellar.png",
        mimeType: "image/png",
        size: VALID_PNG.byteLength,
      });
      const mapDlFirst = await fetch(uncalibratedExport.body.downloadUrl);
      expect(mapDlFirst.status).toBe(200);
      expect(mapDlFirst.headers.get("Content-Type")).toBe("image/png");
      expect(mapDlFirst.headers.get("Cache-Control")).toBe("no-store");
      expect(new Uint8Array(await mapDlFirst.arrayBuffer())).toEqual(VALID_PNG);
      // Single-use: second GET returns 404
      expect((await fetch(uncalibratedExport.body.downloadUrl)).status).toBe(
        404,
      );

      // Once MapView records dimensions, coordinateSpace reports centered native coordinates
      vaultMap.dimensions = { width: 1600, height: 1200 };
      const calibratedResource = await mapCall("export_map_image", {
        mapId: "map-1",
        expectedRevision: revision,
        mode: "resource",
      });
      expect(calibratedResource.isError).toBe(false);
      expect(calibratedResource.body).toMatchObject({
        mapId: "map-1",
        name: "Cellar",
        revision,
        hiddenFromPlayers: true,
        mode: "resource",
        sha256: VALID_PNG_SHA256,
        width: 1600,
        height: 1200,
        byteLength: VALID_PNG.byteLength,
        coordinateSpace: {
          calibrated: true,
          origin: { x: 0, y: 0 },
          topLeft: { x: -800, y: -600 },
          bottomRight: { x: 800, y: 600 },
          extent: { width: 1600, height: 1200 },
          pixelToMapScale: { x: 1, y: 1 },
          physicalScaleCalibrated: false,
        },
      });
      expect(calibratedResource.content[1]).toEqual({
        type: "resource",
        resource: {
          uri: "codex-cryptica://map/map-1/image",
          mimeType: "image/png",
          blob: Buffer.from(VALID_PNG).toString("base64"),
        },
      });
      vaultMap.dimensions = null;

      // 5c. Its picture is replaced once, and the old revision stops working
      const replace = {
        entityId: "secret-map",
        imageId: "img_hidden",
        mapId: "map-1",
        expectedRevision: revision,
        requestId: "set-map-1",
      };
      const replaced = await mapCall("set_entity_map_image", replace);
      expect(replaced.isError).toBeFalsy();
      expect(replaced.body).toMatchObject({
        outcome: "saved",
        mapId: "map-1",
        replaced: true,
      });
      expect(replaced.body.revision).not.toBe(revision);
      expect(replaced.content[0].text).not.toContain("maps/");
      expect((await mapCall("set_entity_map_image", replace)).body).toEqual(
        replaced.body,
      );
      expect(mapEdits).toEqual([replace]);
      const stale = await mapCall("set_entity_map_image", {
        ...replace,
        requestId: "set-map-2",
      });
      expect(stale.isError).toBe(true);
      expect(stale.body).toMatchObject({
        outcome: "conflict",
        code: "stale_revision",
      });
      const { requestId: _requestId, ...noRequestId } = replace;
      const { expectedRevision: _revision, ...noRevision } = replace;
      for (const args of [noRequestId, noRevision]) {
        const { error } = await callMcp(bearer, "tools/call", {
          name: "set_entity_map_image",
          arguments: args,
        });
        expect(error.code).toBe(-32602);
      }

      // 6. SVG attachment rejected cleanly
      const svgFail = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: { entityId: "secret-map", imageId: "img_svg" },
      });
      expect(svgFail.result.isError).toBe(true);
      expect(JSON.parse(svgFail.result.content[0].text).errorCode).toBe(
        "unsupported_mime",
      );

      // 7. Probe B (mode: "resource") happy path <= 48 KiB + > 48 KiB rejection
      const resourceOk = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: {
          entityId: "secret-map",
          imageId: "img_hidden",
          mode: "resource",
        },
      });
      expect(resourceOk.result.isError).toBe(false);
      expect(resourceOk.result.content).toHaveLength(2);
      const resourceMeta = JSON.parse(resourceOk.result.content[0].text);
      expect(resourceMeta).toMatchObject({
        entityId: "secret-map",
        imageId: "img_hidden",
        sha256: VALID_PNG_SHA256,
        mimeType: "image/png",
        byteLength: VALID_PNG.byteLength,
        mode: "resource",
        hiddenFromPlayers: true,
      });
      expect(resourceOk.result.content[1]).toEqual({
        type: "resource",
        resource: {
          uri: "codex-cryptica://entity/secret-map/image/img_hidden",
          mimeType: "image/png",
          blob: Buffer.from(VALID_PNG).toString("base64"),
        },
      });

      const resourceTooLarge = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: {
          entityId: "secret-map",
          imageId: "img_large",
          mode: "resource",
        },
      });
      expect(resourceTooLarge.result.isError).toBe(true);
      expect(
        JSON.parse(resourceTooLarge.result.content[0].text).errorCode,
      ).toBe("too_large_for_resource");

      // 8. Probe C (default mode: "url") -> HEAD 405 -> wrong token 403 -> valid GET 200 -> second GET 404
      const urlOk = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      expect(urlOk.result.isError).toBe(false);
      expect(urlOk.result.content).toHaveLength(2);
      const urlMeta = JSON.parse(urlOk.result.content[0].text);
      expect(urlMeta).toMatchObject({
        exportId: expect.stringMatching(/^ex_[0-9a-f]{32}_[0-9a-f]{32}$/),
        entityId: "secret-map",
        imageId: "img_hidden",
        sha256: VALID_PNG_SHA256,
        mimeType: "image/png",
        width: 1600,
        height: 1200,
        byteLength: VALID_PNG.byteLength,
        expiresAt: expect.any(Number),
        hiddenFromPlayers: true,
      });
      expect(
        urlMeta.downloadUrl.startsWith(
          `${base}/export/${urlMeta.exportId}?token=`,
        ),
      ).toBe(true);
      expect(urlOk.result.content[1]).toMatchObject({
        type: "resource_link",
        uri: urlMeta.downloadUrl,
        mimeType: "image/png",
        size: VALID_PNG.byteLength,
      });

      // HEAD does NOT burn single-use buffer and returns 405 Allow: GET
      const headRes = await fetch(urlMeta.downloadUrl, { method: "HEAD" });
      expect(headRes.status).toBe(405);
      expect(headRes.headers.get("allow")).toBe("GET");

      // Wrong token returns 403 (first two attempts do not purge)
      const parsedDownload = new URL(urlMeta.downloadUrl);
      const badDownload = await fetch(
        `${parsedDownload.origin}${parsedDownload.pathname}?token=${"0".repeat(64)}`,
      );
      expect(badDownload.status).toBe(403);
      expect(badDownload.headers.get("cache-control")).toBe("no-store");

      // Valid GET returns exact bytes + security headers
      const goodDownload = await fetch(urlMeta.downloadUrl);
      expect(goodDownload.status).toBe(200);
      expect(goodDownload.headers.get("cache-control")).toBe("no-store");
      expect(goodDownload.headers.get("x-content-type-options")).toBe(
        "nosniff",
      );
      expect(goodDownload.headers.get("referrer-policy")).toBe("no-referrer");
      expect(goodDownload.headers.get("content-type")).toBe("image/png");
      expect(goodDownload.headers.get("content-disposition")).toMatch(
        /^attachment; filename="[A-Za-z0-9._-]+"$/,
      );
      const downloadedBytes = new Uint8Array(await goodDownload.arrayBuffer());
      expect(createHash("sha256").update(downloadedBytes).digest("hex")).toBe(
        VALID_PNG_SHA256,
      );

      // Second GET returns 404
      const replayDownload = await fetch(urlMeta.downloadUrl);
      expect(replayDownload.status).toBe(404);

      // 9. CORS preflight & auth checks on POST /outbound/:exportId
      const preflight = await fetch(`${base}/outbound/${urlMeta.exportId}`, {
        method: "OPTIONS",
        headers: { origin: app },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-methods")).toBe(
        "POST, OPTIONS",
      );
      expect(preflight.headers.get("access-control-allow-headers")).toContain(
        "X-Relay-Export-Upload-Token",
      );

      const foreignUpload = await post(
        `/outbound/${urlMeta.exportId}`,
        VALID_PNG,
        {
          origin: "https://evil.example",
          "X-Browser-Secret": paired.browserKey,
        },
      );
      expect(foreignUpload.status).toBe(403);

      // 10. Revocation immediately purges staged export before GET
      const urlForRevoke = await callMcp(bearer, "tools/call", {
        name: "export_entity_image",
        arguments: { entityId: "secret-map", imageId: "img_hidden" },
      });
      const revokeMeta = JSON.parse(urlForRevoke.result.content[0].text);
      outboundConsented = false;
      bridge.revokeOutboundImageExport();
      await expect
        .poll(async () => (await fetch(revokeMeta.downloadUrl)).status)
        .toBe(404);
    } finally {
      bridge.disconnect();
    }
  }, 30_000);

  it("enforces read-only grant access, excludes FOREGROUND_READS from /take & /answer, enforces capacity & 3-strike 403 purge, and logs zero secrets", async () => {
    const stored = new Map();
    const socketsList = [];
    const logs = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((entry) => {
      logs.push(entry);
    });

    try {
      const sessionUuid = "11111111-2222-3333-4444-555555555555";
      const relay = new Relay(
        {
          storage: {
            get: async (key) => stored.get(key),
            put: async (key, value) => void stored.set(key, value),
            deleteAll: async () => stored.clear(),
            setAlarm: vi.fn(),
            deleteAlarm: vi.fn(),
          },
          getWebSockets: () => socketsList,
          acceptWebSocket: (ws) => socketsList.push(ws),
        },
        { ORIGIN: "https://relay.example" },
      );

      await relay.open({
        browser: "b-secret",
        code: "c-secret",
        session: sessionUuid,
      });
      // Read-only grant (`canWrite: false`)
      await relay.claim({
        secret: "c-secret",
        client: { id: "client-ro", name: "ChatGPT", canWrite: false },
      });

      // Read-only tools/list includes get_entity_image_preview & export_entity_image (15 tools)
      const roListRes = await apiHandler.fetch(
        new Request("https://relay.example/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
        { SESSIONS: { get: () => relay, idFromName: () => sessionUuid } },
        {
          auth: { scope: ["vault:read"] },
          props: { session: sessionUuid, client: "client-ro", canWrite: false },
        },
      );
      const roTools = (await roListRes.json()).result.tools;
      expect(roTools).toHaveLength(16);
      expect(roTools.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          "get_entity_image_preview",
          "export_entity_image",
          "export_map_image",
        ]),
      );

      // FOREGROUND_READS never appear in /take or /answer even if /read is invoked directly
      const directPending = relay.read({
        client: "client-ro",
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-map",
            imageId: "img_1",
            mode: "url",
          }),
        },
      });
      // Force asleep so /take inspects it
      for (const item of relay.pending.values()) item.asleep = true;
      const takeRes = await relay.take({ changes: "true", asksAgain: "false" });
      const takeJson = await takeRes.json();
      expect(takeJson.reads).toEqual([]);
      expect(takeJson.changes).toEqual([]);
      expect(takeJson.writes).toBe(0);
      expect(takeJson.pictures).toBe(1);
      const [pendingId] = [...relay.pending.keys()];
      const answerRes = await relay.accept(stored.get("session"), {
        id: pendingId,
        text: "spoofed",
      });
      expect(answerRes.status).toBe(404);
      await relay.end("Revoked");
      expect((await directPending).status).toBe(410);

      // Re-open for capacity, 3-strike purge, socket drop, and alarm checks
      await relay.open({
        browser: "b-secret",
        code: "c-secret",
        session: sessionUuid,
      });
      await relay.claim({
        secret: "c-secret",
        client: { id: "client-ro", name: "ChatGPT", canWrite: false },
      });

      const tab = {
        readyState: 1,
        close: vi.fn(),
        send(raw) {
          const msg = JSON.parse(raw);
          if (msg.type === "read" && msg.name === "awake") {
            relay.webSocketMessage(
              tab,
              JSON.stringify({
                id: msg.id,
                text: JSON.stringify({
                  visible: true,
                  outboundImageConsented: true,
                }),
              }),
            );
          } else if (
            msg.type === "read" &&
            msg.name === "stage_entity_image_export"
          ) {
            const cmd = JSON.parse(msg.value);
            void (async () => {
              const upRes = await relay.fetch(
                new Request(`https://relay/outbound/${cmd.exportId}`, {
                  method: "POST",
                  headers: {
                    "X-Browser-Secret": "b-secret",
                    "X-Relay-Export-Upload-Token": cmd.uploadToken,
                    "X-Export-Sha256": VALID_PNG_SHA256,
                  },
                  body: VALID_PNG,
                }),
              );
              if (upRes.status === 204) {
                relay.webSocketMessage(
                  tab,
                  JSON.stringify({
                    id: msg.id,
                    text: JSON.stringify({
                      status: "staged",
                      exportId: cmd.exportId,
                      entityId: cmd.entityId,
                      imageId: cmd.imageId,
                      width: 1600,
                      height: 1200,
                      fileName: "secret-export-file.png",
                    }),
                  }),
                );
              }
            })();
          }
        },
      };
      socketsList.push(tab);

      const e1 = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-entity-id",
            imageId: "img_1",
            mode: "url",
          }),
        },
      });
      expect(e1.status).toBe(200);
      const e1Body = await e1.json();

      // 3 failed GET attempts purge the buffer
      for (let i = 0; i < 3; i++) {
        const bad = await relay.fetch(
          new Request(`https://relay/export/${e1Body.exportId}`, {
            method: "GET",
            headers: { "X-Relay-Export-Download-Token": "f".repeat(64) },
          }),
        );
        expect(bad.status).toBe(403);
      }
      expect(relay.stagedExports.size).toBe(0);
      expect(relay.stagedExportBytes).toBe(0);
      const afterThree = await relay.fetch(
        new Request(`https://relay/export/${e1Body.exportId}`, {
          method: "GET",
          headers: {
            "X-Relay-Export-Download-Token": new URL(
              e1Body.downloadUrl,
            ).searchParams.get("token"),
          },
        }),
      );
      expect(afterThree.status).toBe(404);

      // Fill max 2 active slots, 3rd returns 429 transfer_busy
      const s1 = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-entity-id",
            imageId: "img_1",
            mode: "url",
          }),
        },
      });
      const s2 = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-entity-id",
            imageId: "img_2",
            mode: "url",
          }),
        },
      });
      expect(s1.status).toBe(200);
      expect(s2.status).toBe(200);
      expect(relay.stagedExports.size).toBe(2);

      const busy = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-entity-id",
            imageId: "img_3",
            mode: "url",
          }),
        },
      });
      expect(busy.status).toBe(429);
      expect((await busy.json()).errorCode).toBe("transfer_busy");

      // Socket drop purges stagedExports synchronously
      relay.webSocketClose(tab);
      expect(relay.stagedExports.size).toBe(0);
      expect(relay.stagedExportBytes).toBe(0);

      // Re-attach tab, stage export, and verify alarm() purges too
      tab.readyState = 1;
      socketsList.push(tab);
      const s3 = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-entity-id",
            imageId: "img_4",
            mode: "url",
          }),
        },
      });
      expect(s3.status).toBe(200);
      expect(relay.stagedExports.size).toBe(1);
      await relay.alarm();
      expect(relay.stagedExports.size).toBe(0);
      expect(relay.stagedExportBytes).toBe(0);

      // Telemetry contains zero tokens, URLs, filenames, entity IDs, export IDs, or bytes
      const serialized = JSON.stringify(logs);
      expect(serialized).not.toMatch(
        /secret-entity-id|secret-export-file|token=|ex_[0-9a-f]{32}|b-secret|c-secret/,
      );
      expect(logs.some((entry) => entry.kind === "outbound_export")).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("preserves newer socket exports and revocationEpoch when an older replaced socket closes late", async () => {
    const stored = new Map();
    const socketsList = [];
    const logs = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((entry) => {
      logs.push(entry);
    });

    try {
      const sessionUuid = "22222222-3333-4444-5555-666666666666";
      const relay = new Relay(
        {
          storage: {
            get: async (key) => stored.get(key),
            put: async (key, value) => void stored.set(key, value),
            deleteAll: async () => stored.clear(),
            setAlarm: vi.fn(),
            deleteAlarm: vi.fn(),
          },
          getWebSockets: () => socketsList,
          acceptWebSocket: (ws) => socketsList.push(ws),
        },
        { ORIGIN: "https://relay.example" },
      );

      await relay.open({
        browser: "b-secret",
        code: "c-secret",
        session: sessionUuid,
      });
      await relay.claim({
        secret: "c-secret",
        client: { id: "client-ro", name: "ChatGPT", canWrite: false },
      });

      const liveSession = await relay.live();
      const oldWs = { readyState: 1, close: vi.fn(), send: vi.fn() };
      relay.adopt(oldWs, liveSession, {
        protocolVersion: 2,
        capabilities: ["tab_live_media"],
      });

      let newWsRef = null;
      const makeResponsiveSocket = () => {
        const ws = {
          readyState: 1,
          close: vi.fn(),
          send(raw) {
            const msg = JSON.parse(raw);
            if (msg.type !== "read") return;
            if (msg.name === "awake") {
              relay.webSocketMessage(
                ws,
                JSON.stringify({
                  id: msg.id,
                  text: JSON.stringify({
                    tabLive: true,
                    tabVisible: false,
                    outboundImageConsented: true,
                  }),
                }),
              );
              return;
            }
            if (msg.name === "stage_entity_image_export") {
              const cmd = JSON.parse(msg.value);
              void (async () => {
                // Simulate late close of replaced old socket mid-export!
                oldWs.readyState = 3;
                relay.webSocketClose(oldWs);

                const upRes = await relay.fetch(
                  new Request(`https://relay/outbound/${cmd.exportId}`, {
                    method: "POST",
                    headers: {
                      "X-Browser-Secret": "b-secret",
                      "X-Relay-Export-Upload-Token": cmd.uploadToken,
                      "X-Export-Sha256": VALID_PNG_SHA256,
                    },
                    body: VALID_PNG,
                  }),
                );
                if (upRes.status === 204) {
                  relay.webSocketMessage(
                    ws,
                    JSON.stringify({
                      id: msg.id,
                      text: JSON.stringify({
                        status: "staged",
                        exportId: cmd.exportId,
                        entityId: cmd.entityId,
                        imageId: cmd.imageId,
                        width: 1600,
                        height: 1200,
                        fileName: "reopened-export.png",
                      }),
                    }),
                  );
                }
              })();
            }
          },
        };
        return ws;
      };

      newWsRef = makeResponsiveSocket();
      relay.adopt(newWsRef, liveSession, {
        protocolVersion: 2,
        capabilities: ["tab_live_media"],
      });
      const epochBefore = relay.outbound.revocationEpoch;

      const urlExport = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-vault-entity",
            imageId: "img_reopen",
            mode: "url",
          }),
        },
      });
      expect(urlExport.status).toBe(200);
      expect(relay.outbound.revocationEpoch).toBe(epochBefore);
      const exportBody = await urlExport.json();
      expect(exportBody.downloadUrl).toContain(
        `/export/${exportBody.exportId}`,
      );

      const token = new URL(exportBody.downloadUrl).searchParams.get("token");
      const downloadRes = await relay.fetch(
        new Request(`https://relay/export/${exportBody.exportId}`, {
          method: "GET",
          headers: { "X-Relay-Export-Download-Token": token },
        }),
      );
      expect(downloadRes.status).toBe(200);
      const downloaded = new Uint8Array(await downloadRes.arrayBuffer());
      expect(createHash("sha256").update(downloaded).digest("hex")).toBe(
        VALID_PNG_SHA256,
      );
      expect(relay.stagedExports.size).toBe(0);
      expect(relay.stagedExportBytes).toBe(0);

      // Resource export also succeeds cleanly with no residual state.
      const resExport = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-vault-entity",
            imageId: "img_reopen",
            mode: "resource",
          }),
        },
      });
      expect(resExport.status).toBe(200);
      const resBody = await resExport.json();
      expect(resBody.mode).toBe("resource");
      expect(relay.stagedExports.size).toBe(0);

      // Closing the active socket now purges any staged entry and leaves zero stored bytes.
      const prePurge = await relay.outboundExport({
        client: "client-ro",
        session: sessionUuid,
        command: {
          name: "export_entity_image",
          value: JSON.stringify({
            entityId: "secret-vault-entity",
            imageId: "img_reopen",
            mode: "url",
          }),
        },
      });
      expect(prePurge.status).toBe(200);
      expect(relay.stagedExports.size).toBe(1);
      socketsList.splice(socketsList.indexOf(oldWs), 1);
      newWsRef.readyState = 3;
      relay.webSocketClose(newWsRef);
      expect(relay.stagedExports.size).toBe(0);
      expect(relay.stagedExportBytes).toBe(0);
      expect(relay.outbound.revocationEpoch).toBe(epochBefore + 1);
      expect(stored.has("exports")).toBe(false);
      expect(JSON.stringify(logs)).not.toMatch(
        /secret-vault-entity|reopened-export|b-secret|c-secret/,
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  it("cancels and wipes stale in-flight upload chunks on S1 close and keeps capacity bounded until cleanup settles", async () => {
    const stored = new Map();
    const socketsList = [];
    const sessionUuid = "33333333-4444-5555-6666-777777777777";
    const relay = new Relay(
      {
        storage: {
          get: async (key) => stored.get(key),
          put: async (key, value) => void stored.set(key, value),
          deleteAll: async () => stored.clear(),
          setAlarm: vi.fn(),
          deleteAlarm: vi.fn(),
        },
        getWebSockets: () => socketsList,
        acceptWebSocket: (ws) => socketsList.push(ws),
      },
      { ORIGIN: "https://relay.example" },
    );

    await relay.open({
      browser: "b-secret",
      code: "c-secret",
      session: sessionUuid,
    });
    await relay.claim({
      secret: "c-secret",
      client: { id: "client-ro", name: "ChatGPT", canWrite: false },
    });

    const liveSession = await relay.live();
    let s1Cmd = null;
    let s1UploadPromise = null;
    let pullCount = 0;
    let releaseCancelGate = null;
    const s1FirstChunk = VALID_PNG.slice(0, 16);
    const cancelSpy = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseCancelGate = resolve;
        }),
    );

    const s1 = {
      readyState: 1,
      close: vi.fn(),
      send(raw) {
        const msg = JSON.parse(raw);
        if (msg.type !== "read") return;
        if (msg.name === "awake") {
          relay.webSocketMessage(
            s1,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                tabLive: true,
                tabVisible: false,
                outboundImageConsented: true,
              }),
            }),
          );
        } else if (msg.name === "stage_entity_image_export") {
          s1Cmd = JSON.parse(msg.value);
          const stream = new ReadableStream({
            pull(controller) {
              pullCount++;
              if (pullCount === 1) {
                controller.enqueue(s1FirstChunk);
                return;
              }
              return new Promise(() => {});
            },
            cancel: cancelSpy,
          });
          s1UploadPromise = relay.fetch(
            new Request(`https://relay/outbound/${s1Cmd.exportId}`, {
              method: "POST",
              headers: {
                "X-Browser-Secret": "b-secret",
                "X-Relay-Export-Upload-Token": s1Cmd.uploadToken,
                "X-Export-Sha256": VALID_PNG_SHA256,
              },
              body: stream,
              duplex: "half",
            }),
          );
        }
      },
    };
    relay.adopt(s1, liveSession, {
      protocolVersion: 2,
      capabilities: ["tab_live_media"],
    });

    const s1ExportPromise = relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_stale",
          mode: "url",
        }),
      },
    });

    // Wait until collectReaderChunks has received chunk 1 and paused on chunk 2.
    await expect.poll(() => pullCount).toBe(2);
    expect(relay.outbound.inFlightUploads.size).toBe(1);
    expect(relay.outbound.pendingExportUploads.size).toBe(0);

    // Connect S2, then close S1 while S1's reader is paused mid-body.
    const s2 = {
      readyState: 1,
      close: vi.fn(),
      send(raw) {
        const msg = JSON.parse(raw);
        if (msg.type !== "read") return;
        if (msg.name === "awake") {
          relay.webSocketMessage(
            s2,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                tabLive: true,
                tabVisible: false,
                outboundImageConsented: true,
              }),
            }),
          );
        } else if (msg.name === "stage_entity_image_export") {
          const cmd = JSON.parse(msg.value);
          void (async () => {
            const upRes = await relay.fetch(
              new Request(`https://relay/outbound/${cmd.exportId}`, {
                method: "POST",
                headers: {
                  "X-Browser-Secret": "b-secret",
                  "X-Relay-Export-Upload-Token": cmd.uploadToken,
                  "X-Export-Sha256": VALID_PNG_SHA256,
                },
                body: VALID_PNG,
              }),
            );
            if (upRes.status === 204) {
              relay.webSocketMessage(
                s2,
                JSON.stringify({
                  id: msg.id,
                  text: JSON.stringify({
                    status: "staged",
                    exportId: cmd.exportId,
                    entityId: cmd.entityId,
                    imageId: cmd.imageId,
                    width: 1600,
                    height: 1200,
                    fileName: "s2-export.png",
                  }),
                }),
              );
            }
          })();
        }
      },
    };
    const epochBefore = relay.outbound.revocationEpoch;
    relay.adopt(s2, liveSession, {
      protocolVersion: 2,
      capabilities: ["tab_live_media"],
    });
    s1.readyState = 3;
    relay.webSocketClose(s1);

    // Reader cancellation and accumulated chunk zeroing happen immediately,
    // while S1 remains counted against capacity until cancellation settles.
    expect(relay.outbound.revocationEpoch).toBe(epochBefore);
    expect(cancelSpy).toHaveBeenCalledWith("owner_socket_closed");
    expect([...s1FirstChunk].every((byte) => byte === 0)).toBe(true);
    expect(relay.outbound.inFlightUploads.size).toBe(1);

    const s1ExportRes = await s1ExportPromise;
    expect(s1ExportRes.status).toBe(503);

    // While S1 cancellation has not settled yet, S2 can fill slot 2 of 2,
    // and a 3rd slot attempt is rejected with 429 transfer_busy.
    const s2FirstRes = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_a",
          mode: "url",
        }),
      },
    });
    expect(s2FirstRes.status).toBe(200);
    const s2OverCap = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_over",
          mode: "url",
        }),
      },
    });
    expect(s2OverCap.status).toBe(429);
    expect((await s2OverCap.json()).errorCode).toBe("transfer_busy");

    // Once S1's cancelled reader settles, its upload returns 503, leaves zero
    // S1 staged bytes, and frees the slot for S2's 2nd export.
    releaseCancelGate();
    const s1UploadRes = await s1UploadPromise;
    expect(s1UploadRes.status).toBe(503);
    expect(relay.stagedExports.has(s1Cmd.exportId)).toBe(false);
    expect(relay.outbound.inFlightUploads.size).toBe(0);

    const s2SecondRes = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_b",
          mode: "url",
        }),
      },
    });
    expect(s2SecondRes.status).toBe(200);
    expect(relay.stagedExports.size).toBe(2);
    expect(relay.stagedExportBytes).toBe(2 * VALID_PNG.byteLength);
  });

  it("wipes assembled upload bytes synchronously on S1 close while post-read revalidateScope is gated", async () => {
    const stored = new Map();
    const socketsList = [];
    const sessionUuid = "44444444-5555-6666-7777-888888888888";
    const expiresAt = Date.now() + 60_000;
    const relay = new Relay(
      {
        storage: {
          get: async (key) => stored.get(key),
          put: async (key, value) => void stored.set(key, value),
          deleteAll: async () => stored.clear(),
          setAlarm: vi.fn(),
          deleteAlarm: vi.fn(),
        },
        getWebSockets: () => socketsList,
        acceptWebSocket: (ws) => socketsList.push(ws),
      },
      { ORIGIN: "https://relay.example", MULTI_VAULT_ENABLED: "true" },
    );

    await relay.open({
      browser: "b-secret",
      code: "c-secret",
      session: sessionUuid,
    });
    await relay.claim({
      secret: "c-secret",
      client: { id: "client-ro", name: "ChatGPT", canWrite: false },
      initialGrant: {
        grantId: "grant-1",
        vaultId: "vault-1",
        scope: "read",
        expiresAt,
      },
    });
    const envelope = {
      contractVersion: 2,
      sessionId: sessionUuid,
      clientId: "client-ro",
      vaultId: "vault-1",
      grantId: "grant-1",
      grantVersion: 1,
      scope: "read",
      expiresAt,
    };

    const origEnsureGrantsLoaded = relay.ensureGrantsLoaded.bind(relay);
    let releaseScopeGate = null;
    const scopeGate = new Promise((resolve) => {
      releaseScopeGate = resolve;
    });
    let signalGateEntered = null;
    const gateEntered = new Promise((resolve) => {
      signalGateEntered = resolve;
    });
    let s1Cmd = null;
    let bodyFinished = false;
    let capturedBytes = null;
    let gatedOnce = false;
    vi.spyOn(relay, "ensureGrantsLoaded").mockImplementation(async () => {
      const entry = s1Cmd
        ? relay.outbound.inFlightUploads.get(s1Cmd.exportId)
        : null;
      if (!gatedOnce && bodyFinished && entry?.bytes instanceof Uint8Array) {
        gatedOnce = true;
        capturedBytes = entry.bytes;
        signalGateEntered();
        await scopeGate;
      }
      return origEnsureGrantsLoaded();
    });

    const liveSession = await relay.live();
    let s1UploadPromise = null;
    const s1 = {
      readyState: 1,
      close: vi.fn(),
      send(raw) {
        const msg = JSON.parse(raw);
        if (msg.type !== "read") return;
        if (msg.name === "awake") {
          relay.webSocketMessage(
            s1,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                tabLive: true,
                tabVisible: false,
                outboundImageConsented: true,
                vaultId: "vault-1",
              }),
            }),
          );
        } else if (msg.name === "stage_entity_image_export") {
          s1Cmd = JSON.parse(msg.value);
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(VALID_PNG.slice());
              controller.close();
              bodyFinished = true;
            },
          });
          s1UploadPromise = relay.fetch(
            new Request(`https://relay/outbound/${s1Cmd.exportId}`, {
              method: "POST",
              headers: {
                "X-Browser-Secret": "b-secret",
                "X-Relay-Export-Upload-Token": s1Cmd.uploadToken,
                "X-Export-Sha256": VALID_PNG_SHA256,
              },
              body: stream,
              duplex: "half",
            }),
          );
        }
      },
    };
    relay.adopt(s1, liveSession, {
      protocolVersion: 2,
      capabilities: ["tab_live_media"],
    });

    const s1ExportPromise = relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_gated_scope",
          mode: "url",
        }),
        envelope,
      },
    });

    // Wait until the body read & SHA-256 finished and post-read revalidateScope is gated.
    await gateEntered;
    const inFlightEntry = relay.outbound.inFlightUploads.get(s1Cmd.exportId);
    expect(bodyFinished).toBe(true);
    expect(capturedBytes).toBeInstanceOf(Uint8Array);
    expect(capturedBytes).not.toBe(VALID_PNG);
    expect(capturedBytes).toEqual(VALID_PNG);
    expect(inFlightEntry.bytes).toBe(capturedBytes);
    expect(relay.outbound.inFlightUploads.size).toBe(1);

    // Connect S2, then close S1 while post-read revalidateScope is still pending.
    const s2 = {
      readyState: 1,
      close: vi.fn(),
      send(raw) {
        const msg = JSON.parse(raw);
        if (msg.type !== "read") return;
        if (msg.name === "awake") {
          relay.webSocketMessage(
            s2,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                tabLive: true,
                tabVisible: false,
                outboundImageConsented: true,
                vaultId: "vault-1",
              }),
            }),
          );
        } else if (msg.name === "stage_entity_image_export") {
          const cmd = JSON.parse(msg.value);
          void (async () => {
            const upRes = await relay.fetch(
              new Request(`https://relay/outbound/${cmd.exportId}`, {
                method: "POST",
                headers: {
                  "X-Browser-Secret": "b-secret",
                  "X-Relay-Export-Upload-Token": cmd.uploadToken,
                  "X-Export-Sha256": VALID_PNG_SHA256,
                },
                body: VALID_PNG,
              }),
            );
            if (upRes.status === 204) {
              relay.webSocketMessage(
                s2,
                JSON.stringify({
                  id: msg.id,
                  text: JSON.stringify({
                    status: "staged",
                    exportId: cmd.exportId,
                    entityId: cmd.entityId,
                    imageId: cmd.imageId,
                    width: 1600,
                    height: 1200,
                    fileName: "s2-export.png",
                  }),
                }),
              );
            }
          })();
        }
      },
    };
    const epochBefore = relay.outbound.revocationEpoch;
    relay.adopt(s2, liveSession, {
      protocolVersion: 2,
      capabilities: ["tab_live_media"],
    });
    s1.readyState = 3;
    relay.webSocketClose(s1);

    // BEFORE releasing revalidateScope, S1's assembled bytes MUST already be zeroed,
    // while S1 continues occupying its in-flight slot until cleanup settles.
    expect(relay.outbound.revocationEpoch).toBe(epochBefore);
    expect([...capturedBytes].every((byte) => byte === 0)).toBe(true);
    expect(inFlightEntry.invalidated).toBe(true);
    expect(inFlightEntry.bytes).toBeNull();
    expect(relay.outbound.inFlightUploads.size).toBe(1);
    expect((await s1ExportPromise).status).toBe(503);

    // S2 can use slot 2 of 2 while S1 is still gated; a 3rd attempt hits transfer_busy.
    const s2FirstRes = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_a",
          mode: "url",
        }),
        envelope,
      },
    });
    expect(s2FirstRes.status).toBe(200);
    const s2OverCap = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_over",
          mode: "url",
        }),
        envelope,
      },
    });
    expect(s2OverCap.status).toBe(429);
    expect((await s2OverCap.json()).errorCode).toBe("transfer_busy");

    // Release revalidateScope: S1 upload is rejected with 503 and zero staged bytes,
    // freeing the slot for S2's 2nd export.
    releaseScopeGate();
    const s1UploadRes = await s1UploadPromise;
    expect(s1UploadRes.status).toBe(503);
    expect(relay.stagedExports.has(s1Cmd.exportId)).toBe(false);
    expect(relay.outbound.inFlightUploads.size).toBe(0);

    const s2SecondRes = await relay.outboundExport({
      client: "client-ro",
      session: sessionUuid,
      command: {
        name: "export_entity_image",
        value: JSON.stringify({
          entityId: "entity-1",
          imageId: "img_s2_b",
          mode: "url",
        }),
        envelope,
      },
    });
    expect(s2SecondRes.status).toBe(200);
    expect(relay.stagedExports.size).toBe(2);
    expect(relay.stagedExportBytes).toBe(2 * VALID_PNG.byteLength);
  });
});
