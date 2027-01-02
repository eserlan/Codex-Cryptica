import { createHash } from "node:crypto";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { setSocketMeta } from "./client-meta.js";
import {
  IMAGE_VIEWER_MIME_TYPE,
  IMAGE_VIEWER_RESOURCE_URI,
} from "./image-viewer-ui.js";
import { apiHandler } from "./mcp.js";
import { claimSession, openSession, revokeSession } from "./relay-client.js";
import { Relay } from "./relay.js";

const SAMPLE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02,
  0x03, 0xff, 0xd9,
]);
const SAMPLE_JPEG_BASE64 = Buffer.from(SAMPLE_JPEG_BYTES).toString("base64");
const SOURCE_SHA256 = createHash("sha256")
  .update("ashford-source-png")
  .digest("hex");

async function createPairedRelay({
  sessionUuid = "11111111-2222-4333-8444-555555555555",
  canWrite = false,
  multiVault = false,
} = {}) {
  const stored = new Map();
  const socketsList = [];
  const env = {
    ORIGIN: "https://relay.example",
    ...(multiVault ? { MULTI_VAULT_ENABLED: "true" } : {}),
    SESSIONS: {
      idFromName: (id) => id ?? sessionUuid,
      get: () => ({
        fetch: (input, init) =>
          relay.fetch(
            input instanceof Request ? input : new Request(input, init),
          ),
      }),
    },
  };
  const relay = new Relay(
    {
      storage: {
        get: async (key) => stored.get(key),
        put: async (key, value) => void stored.set(key, value),
        delete: async (key) => void stored.delete(key),
        deleteAll: async () => stored.clear(),
        setAlarm: vi.fn(),
        deleteAlarm: vi.fn(),
      },
      getWebSockets: () => socketsList,
      acceptWebSocket: (ws) => socketsList.push(ws),
    },
    env,
  );

  const opened = await openSession(env);
  await claimSession(env, opened.pairingCode, {
    id: "client-1",
    name: "ChatGPT",
    canWrite,
  });
  const sessionId = opened.browserKey.split(".")[0];

  const attachTab = (onCommand) => {
    const ws = {
      readyState: 1,
      sent: [],
      send(raw) {
        this.sent.push(raw);
        const msg = JSON.parse(raw);
        if (msg.name === "awake" && msg.value === "outbound_image") {
          void relay.webSocketMessage(
            ws,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                visible: true,
                tabLive: true,
                outboundImageConsented: true,
              }),
            }),
          );
          return;
        }
        onCommand?.(ws, msg);
      },
      close() {
        this.readyState = 3;
      },
    };
    setSocketMeta(ws, { protocolVersion: 2, capabilities: ["tab_live_media"] });
    socketsList.push(ws);
    return ws;
  };

  const rpc = async (method, params = {}, ctxOverrides = {}) => {
    const res = await apiHandler.fetch(
      new Request("https://relay.example/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
      env,
      {
        auth: {
          scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"],
        },
        props: { session: sessionId, client: "client-1", canWrite },
        ...ctxOverrides,
      },
    );
    return {
      status: res.status,
      json: res.headers.get("Content-Type")?.includes("application/json")
        ? await res.json()
        : null,
    };
  };

  return { relay, env, browserKey: opened.browserKey, attachTab, rpc };
}

function createFakeElement(id) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    hidden: false,
    disabled: false,
    textContent: "",
    alt: "",
    style: { maxWidth: "", width: "", flex: "" },
    set src(val) {
      if (val === undefined || val === null) attrs.delete("src");
      else attrs.set("src", String(val));
    },
    get src() {
      return attrs.get("src") ?? "";
    },
    set href(val) {
      if (val === undefined || val === null) attrs.delete("href");
      else attrs.set("href", String(val));
    },
    get href() {
      return attrs.get("href") ?? "";
    },
    setAttribute(name, val) {
      attrs.set(name, String(val));
      if (name === "hidden") this.hidden = true;
    },
    getAttribute(name) {
      if (name === "alt" && this.alt && !attrs.has("alt")) return this.alt;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === "hidden") this.hidden = false;
      if (name === "alt") this.alt = "";
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
    },
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: "click" });
    },
    focus() {},
  };
}

function mountViewerDom(html, { beforeParse, timeoutMs } = {}) {
  const hostMessages = [];
  const elements = new Map();
  const idRe = /\bid="([^"]+)"([^>]*)/g;
  for (const match of html.matchAll(idRe)) {
    const el = createFakeElement(match[1]);
    if (/\bhidden\b/.test(match[2])) el.hidden = true;
    const ariaPressed = /aria-pressed="([^"]+)"/.exec(match[2]);
    if (ariaPressed) el.setAttribute("aria-pressed", ariaPressed[1]);
    elements.set(match[1], el);
  }
  const documentElement = createFakeElement("html");
  documentElement.scrollHeight = 420;
  documentElement.clientWidth = 360;
  if (typeof timeoutMs === "number") {
    documentElement.setAttribute("data-bridge-timeout-ms", String(timeoutMs));
  }
  const docListeners = new Map();
  const winListeners = new Map();
  const timers = new Set();

  const document = {
    documentElement,
    getElementById: (id) => elements.get(id) ?? null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of docListeners.get(event.type) ?? []) fn(event);
    },
  };

  const windowObj = {
    document,
    parent: {
      postMessage(msg) {
        hostMessages.push(msg);
      },
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of winListeners.get(event.type) ?? []) fn(event);
    },
    KeyboardEvent: class KeyboardEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.key = init.key ?? "";
      }
    },
    close() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
  };
  beforeParse?.(windowObj);

  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!scriptMatch) throw new Error("Missing inline script in viewer HTML");
  const context = vm.createContext({
    window: windowObj,
    document,
    Promise,
    Number,
    Math,
    JSON,
    Object,
    Array,
    String,
    Boolean,
    Error,
    setTimeout: (fn, ms) => {
      const t = setTimeout(fn, ms);
      timers.add(t);
      return t;
    },
    clearTimeout: (t) => {
      timers.delete(t);
      clearTimeout(t);
    },
  });
  new vm.Script(scriptMatch[1]).runInContext(context);

  const sendFromHost = (payload) => {
    windowObj.dispatchEvent({ type: "message", data: payload });
  };

  return {
    dom: { window: windowObj },
    document,
    hostMessages,
    sendFromHost,
  };
}

describe("MCP Apps inline image & map viewer (#6794)", () => {
  it("advertises UI capabilities, enforces OAuth access checks on resources/list & resources/read, and serves vault-data-free HTML with strict CSP", async () => {
    const { rpc } = await createPairedRelay();

    // 1. Access checks: missing vault:read scope or missing session -> 403
    const noScope = await rpc(
      "resources/read",
      { uri: IMAGE_VIEWER_RESOURCE_URI },
      { auth: { scope: [] } },
    );
    expect(noScope.status).toBe(403);

    const noSession = await rpc(
      "resources/list",
      {},
      { props: { session: "", client: "client-1", canWrite: false } },
    );
    expect(noSession.status).toBe(403);

    // 2. initialize advertises tools, resources, and io.modelcontextprotocol/ui
    const init = await rpc("initialize", { protocolVersion: "2025-11-25" });
    expect(init.status).toBe(200);
    expect(init.json.result.capabilities).toEqual({
      tools: {},
      resources: {},
      extensions: {
        "io.modelcontextprotocol/ui": {
          mimeTypes: [IMAGE_VIEWER_MIME_TYPE],
        },
      },
    });

    // 3. resources/list advertises ui://codex-cryptica/image-viewer.html
    const listed = await rpc("resources/list");
    expect(listed.json.result.resources).toEqual([
      expect.objectContaining({
        uri: IMAGE_VIEWER_RESOURCE_URI,
        mimeType: IMAGE_VIEWER_MIME_TYPE,
        _meta: {
          ui: { csp: { connectDomains: [], resourceDomains: [] } },
        },
      }),
    ]);

    // 4. resources/read returns static HTML with strict CSP and rejects invalid/unknown URIs
    for (const badParams of [
      {},
      { uri: "" },
      { uri: "   " },
      { uri: "ui://codex-cryptica/other.html" },
      { uri: "file:///etc/passwd" },
    ]) {
      const bad = await rpc("resources/read", badParams);
      expect(bad.json.error.code).toBe(-32602);
    }

    const readOk = await rpc("resources/read", {
      uri: IMAGE_VIEWER_RESOURCE_URI,
    });
    expect(readOk.json.result.contents).toHaveLength(1);
    const [resource] = readOk.json.result.contents;
    expect(resource.uri).toBe(IMAGE_VIEWER_RESOURCE_URI);
    expect(resource.mimeType).toBe(IMAGE_VIEWER_MIME_TYPE);
    expect(resource._meta).toEqual({
      ui: { csp: { connectDomains: [], resourceDomains: [] } },
    });
    expect(resource.text).toContain("Content-Security-Policy");
    expect(resource.text).toContain("connect-src 'none'");
    expect(resource.text).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    expect(resource.text).not.toMatch(/https?:\/\/[a-z0-9]/i);
    expect(resource.text).toContain('.stage[data-zoomed="true"] img');
    expect(resource.text).not.toMatch(/button:disabled\s*\{[^}]*opacity:/);
    expect(resource.text).toContain("background: var(--disabled-bg)");
    expect(resource.text).toContain("border-color: var(--disabled-border)");

    // 5. Only preview tool descriptors carry _meta.ui.resourceUri and openai/outputTemplate
    const toolsList = (await rpc("tools/list")).json.result.tools;
    for (const previewToolName of [
      "get_entity_image_preview",
      "get_map_preview",
    ]) {
      const tool = toolsList.find((t) => t.name === previewToolName);
      expect(tool?._meta).toEqual({
        ui: { resourceUri: IMAGE_VIEWER_RESOURCE_URI },
        "openai/outputTemplate": IMAGE_VIEWER_RESOURCE_URI,
      });
    }
    const nonPreview = toolsList.find((t) => t.name === "search_entities");
    expect(nonPreview?._meta).toBeUndefined();
  });

  it("preserves standard MCP [text, image] blocks while adding base64-free structuredContent and bounded _meta.ui.preview, and omits preview bytes on errors", async () => {
    const { relay, env, browserKey, attachTab, rpc } =
      await createPairedRelay();
    attachTab((ws, msg) => {
      if (msg.name === "get_map_preview") {
        const args = JSON.parse(msg.value);
        if (args.expectedRevision === "stale") {
          void relay.webSocketMessage(
            ws,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                status: "unavailable",
                errorCode: "stale_revision",
                message: "This map has changed since that revision.",
              }),
            }),
          );
          return;
        }
        void relay.webSocketMessage(
          ws,
          JSON.stringify({
            id: msg.id,
            text: JSON.stringify({
              status: "ok",
              mapId: "map-ashford",
              name: "Ashford City",
              revision: "rev-ashford-1",
              hiddenFromPlayers: true,
              width: 512,
              height: 503,
              sourceWidth: 4131,
              sourceHeight: 4060,
              mimeType: "image/jpeg",
              byteLength: SAMPLE_JPEG_BYTES.byteLength,
              previewBase64: SAMPLE_JPEG_BASE64,
            }),
          }),
        );
      } else if (msg.name === "get_entity_image_preview") {
        void relay.webSocketMessage(
          ws,
          JSON.stringify({
            id: msg.id,
            text: JSON.stringify({
              status: "ok",
              entityId: "npc-mira",
              imageId: "img_portrait",
              role: "portrait",
              width: 320,
              height: 400,
              sourceWidth: 1280,
              sourceHeight: 1600,
              mimeType: "image/jpeg",
              byteLength: SAMPLE_JPEG_BYTES.byteLength,
              sourceSha256: SOURCE_SHA256,
              previewBase64: SAMPLE_JPEG_BASE64,
            }),
          }),
        );
      }
    });

    // Map preview result
    const mapRes = (
      await rpc("tools/call", {
        name: "get_map_preview",
        arguments: { mapId: "map-ashford", expectedRevision: "rev-ashford-1" },
      })
    ).json.result;
    expect(mapRes.isError).toBe(false);
    expect(mapRes.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({
          mapId: "map-ashford",
          name: "Ashford City",
          revision: "rev-ashford-1",
          width: 512,
          height: 503,
          sourceWidth: 4131,
          sourceHeight: 4060,
          mimeType: "image/jpeg",
          byteLength: SAMPLE_JPEG_BYTES.byteLength,
          hiddenFromPlayers: true,
        }),
      },
      {
        type: "image",
        data: SAMPLE_JPEG_BASE64,
        mimeType: "image/jpeg",
      },
    ]);
    // Zero base64 in model-visible text or structuredContent
    expect(mapRes.content[0].text).not.toContain(SAMPLE_JPEG_BASE64);
    expect(JSON.stringify(mapRes.structuredContent)).not.toContain(
      SAMPLE_JPEG_BASE64,
    );
    expect(mapRes.structuredContent).toMatchObject({
      kind: "map",
      isPreview: true,
      mapId: "map-ashford",
      name: "Ashford City",
      width: 512,
      height: 503,
      sourceWidth: 4131,
      sourceHeight: 4060,
      hiddenFromPlayers: true,
    });
    expect(mapRes._meta).toEqual({
      ui: {
        resourceUri: IMAGE_VIEWER_RESOURCE_URI,
        preview: {
          mimeType: "image/jpeg",
          dataBase64: SAMPLE_JPEG_BASE64,
        },
      },
    });

    // Entity image preview result
    const entityRes = (
      await rpc("tools/call", {
        name: "get_entity_image_preview",
        arguments: { entityId: "npc-mira", imageId: "img_portrait" },
      })
    ).json.result;
    expect(entityRes.isError).toBe(false);
    expect(entityRes.structuredContent).toMatchObject({
      kind: "entity_image",
      isPreview: true,
      entityId: "npc-mira",
      imageId: "img_portrait",
      role: "portrait",
    });

    // Stale revision error omits structuredContent and _meta.ui.preview
    const staleRes = (
      await rpc("tools/call", {
        name: "get_map_preview",
        arguments: { mapId: "map-ashford", expectedRevision: "stale" },
      })
    ).json.result;
    expect(staleRes.isError).toBe(true);
    expect(staleRes._meta).toBeUndefined();
    expect(staleRes.structuredContent).toBeUndefined();

    // Revoked session refuses preview with ended error and no preview bytes
    await revokeSession(env, browserKey);
    const afterRevoke = (
      await rpc("tools/call", {
        name: "get_map_preview",
        arguments: { mapId: "map-ashford" },
      })
    ).json.result;
    expect(afterRevoke.isError).toBe(true);
    expect(afterRevoke._meta).toBeUndefined();

    // Hydrate the real static HTML resource in JSDOM with both results
    const html = (
      await rpc("resources/read", { uri: IMAGE_VIEWER_RESOURCE_URI })
    ).json.result.contents[0].text;
    const { dom, document, hostMessages, sendFromHost } = mountViewerDom(html);
    try {
      // Handshake: widget sends ui/initialize, host replies, widget emits ui/notifications/initialized
      const initReq = hostMessages.find((m) => m.method === "ui/initialize");
      expect(initReq).toBeDefined();
      sendFromHost({
        jsonrpc: "2.0",
        id: initReq.id,
        result: { hostContext: { theme: "dark", displayMode: "inline" } },
      });
      await vi.waitFor(() =>
        expect(
          hostMessages.some((m) => m.method === "ui/notifications/initialized"),
        ).toBe(true),
      );
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

      // Deliver map preview via standard ui/notifications/tool-result
      sendFromHost({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: mapRes,
      });

      const img = document.getElementById("preview-img");
      expect(img.getAttribute("src")).toBe(
        `data:image/jpeg;base64,${SAMPLE_JPEG_BASE64}`,
      );
      expect(img.getAttribute("width")).toBe("512");
      expect(img.getAttribute("height")).toBe("503");
      expect(img.getAttribute("alt")).toContain("Map preview of Ashford City");
      expect(img.getAttribute("alt")).toContain("GM-only");
      expect(document.getElementById("viewer-title").textContent).toBe(
        "Ashford City",
      );
      expect(document.getElementById("viewer-dims").textContent).toBe(
        "512 × 503 px preview · Full source 4131 × 4060 px",
      );
      expect(document.getElementById("preview-badge").textContent).toBe(
        "Preview (scaled)",
      );
      expect(document.getElementById("gm-badge").hidden).toBe(false);

      // Zoom in -> 150% (disables flex-shrink via flex: none + data-zoomed="true"), Reset -> 100%
      const stage = document.getElementById("image-stage");
      const zoomInBtn = document.getElementById("zoom-in-btn");
      const zoomResetBtn = document.getElementById("zoom-reset-btn");
      zoomInBtn.click();
      expect(zoomResetBtn.textContent).toBe("150%");
      expect(stage.getAttribute("data-zoomed")).toBe("true");
      expect(img.style.flex).toBe("none");
      expect(img.style.maxWidth).toBe("none");
      expect(img.style.width).toBe("768px");
      zoomResetBtn.click();
      expect(zoomResetBtn.textContent).toBe("100%");
      expect(stage.getAttribute("data-zoomed")).toBe("false");
      expect(img.style.flex).toBe("");
      expect(img.style.maxWidth).toBe("100%");
      expect(img.style.width).toBe("");

      // Expand -> sends ui/request-display-mode fullscreen; Escape -> exits fullscreen and ignores late fullscreen reply
      const expandBtn = document.getElementById("expand-btn");
      const card = document.getElementById("viewer-card");
      expandBtn.click();
      expect(expandBtn.getAttribute("aria-pressed")).toBe("true");
      const fullscreenReq = hostMessages.find(
        (m) =>
          m.method === "ui/request-display-mode" &&
          m.params?.mode === "fullscreen",
      );
      expect(fullscreenReq).toBeDefined();
      document.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape" }),
      );
      expect(expandBtn.getAttribute("aria-pressed")).toBe("false");
      expect(card.getAttribute("data-expanded")).toBe("false");
      expect(document.documentElement.getAttribute("data-display-mode")).toBe(
        "inline",
      );
      // Late fullscreen response from the earlier Expand click must not re-expand after Escape
      sendFromHost({
        jsonrpc: "2.0",
        id: fullscreenReq.id,
        result: { mode: "fullscreen" },
      });
      await Promise.resolve();
      expect(expandBtn.getAttribute("aria-pressed")).toBe("false");
      expect(expandBtn.textContent).toBe("Expand");
      expect(card.getAttribute("data-expanded")).toBe("false");
      expect(document.documentElement.getAttribute("data-display-mode")).toBe(
        "inline",
      );

      // Export full resolution -> sends tools/call export_map_image & renders single-use HTTPS link
      const exportBtn = document.getElementById("export-btn");
      exportBtn.click();
      const exportRpc = hostMessages.find(
        (m) =>
          m.method === "tools/call" && m.params?.name === "export_map_image",
      );
      expect(exportRpc?.params?.arguments).toEqual({
        mapId: "map-ashford",
        expectedRevision: "rev-ashford-1",
        mode: "url",
      });
      sendFromHost({
        jsonrpc: "2.0",
        id: exportRpc.id,
        result: {
          isError: false,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                downloadUrl:
                  "https://relay.example/export/ex_123?token=singleuse",
              }),
            },
          ],
        },
      });
      const dl = document.getElementById("download-link");
      await vi.waitFor(() => expect(dl.hidden).toBe(false));
      expect(dl.getAttribute("href")).toBe(
        "https://relay.example/export/ex_123?token=singleuse",
      );

      // Delivering staleRes error hides the image immediately and renders role="alert"
      sendFromHost({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: staleRes,
      });
      expect(document.getElementById("image-stage").hidden).toBe(true);
      expect(img.getAttribute("src")).toBeNull();
      expect(document.getElementById("error-box").hidden).toBe(false);
      expect(document.getElementById("error-box").textContent).toContain(
        "stale_revision",
      );
    } finally {
      dom.window.close();
    }
  });

  it("hydrates when host strips content[] image blocks (via _meta.ui.preview or window.openai), rejects unsafe payloads, and handles unsupported-host fallback", async () => {
    const { rpc } = await createPairedRelay();
    const html = (
      await rpc("resources/read", { uri: IMAGE_VIEWER_RESOURCE_URI })
    ).json.result.contents[0].text;

    // 1. Host strips `content` array and only populates `window.openai.toolOutput` + `toolResponseMetadata`
    const openAiDom = mountViewerDom(html, {
      beforeParse(window) {
        window.openai = {
          theme: "light",
          toolOutput: {
            kind: "entity_image",
            isPreview: true,
            entityId: "inn-copper",
            imageId: "img_floor",
            role: "floorplan",
            width: 400,
            height: 300,
            sourceWidth: 2000,
            sourceHeight: 1500,
          },
          toolResponseMetadata: {
            ui: {
              preview: {
                mimeType: "image/webp",
                dataBase64: SAMPLE_JPEG_BASE64,
              },
            },
          },
          callTool: async () => {
            throw new Error("Widget tool calls unsupported on this client");
          },
        };
      },
    });
    try {
      const img = openAiDom.document.getElementById("preview-img");
      expect(img.getAttribute("src")).toBe(
        `data:image/webp;base64,${SAMPLE_JPEG_BASE64}`,
      );
      expect(
        openAiDom.document.getElementById("viewer-title").textContent,
      ).toBe("Floorplan — inn-copper");
      expect(openAiDom.document.getElementById("gm-badge").hidden).toBe(true);

      // Clicking Export when host declines widget tool calls shows explicit chat fallback hint
      openAiDom.document.getElementById("export-btn").click();
      const note = openAiDom.document.getElementById("export-note");
      await vi.waitFor(() =>
        expect(note.textContent).toContain("export_entity_image"),
      );
      expect(note.hidden).toBe(false);

      // Malicious base64 / unsupported MIME is rejected fail-closed
      openAiDom.sendFromHost({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: {
          structuredContent: {
            entityId: "x",
            imageId: "y",
            width: 10,
            height: 10,
          },
          content: [
            {
              type: "image",
              mimeType: "image/svg+xml",
              data: SAMPLE_JPEG_BASE64,
            },
          ],
        },
      });
      expect(openAiDom.document.getElementById("image-stage").hidden).toBe(
        true,
      );
      expect(openAiDom.document.getElementById("error-box").hidden).toBe(false);
    } finally {
      openAiDom.dom.window.close();
    }

    // 2. Unsupported host that never sends bridge data shows explicit fallback status
    const silentDom = mountViewerDom(html, { timeoutMs: 25 });
    try {
      await vi.waitFor(() =>
        expect(silentDom.document.getElementById("error-box").hidden).toBe(
          false,
        ),
      );
      expect(
        silentDom.document.getElementById("error-box").textContent,
      ).toContain("did not receive preview data");
    } finally {
      silentDom.dom.window.close();
    }
  });

  it("binds viewer full-resolution export to the previewed vaultId and rejects cross-vault exports after switch_vault", async () => {
    const { relay, browserKey, attachTab, rpc } = await createPairedRelay({
      multiVault: true,
    });
    const legacyRelay = await createPairedRelay({ multiVault: false });

    await relay.grants.sync(
      {
        version: 1,
        grants: [
          {
            grantId: "grant-a",
            vaultId: "vault-a",
            scope: "read",
            expiresAt: Date.now() + 60_000,
          },
          {
            grantId: "grant-b",
            vaultId: "vault-b",
            scope: "read",
            expiresAt: Date.now() + 60_000,
          },
        ],
      },
      await relay.live(),
    );
    const switchedA = await rpc("tools/call", {
      name: "switch_vault",
      arguments: { vaultId: "vault-a" },
    });
    expect(switchedA.json?.result?.isError).toBe(false);

    const validPng = new Uint8Array(24 + 64);
    validPng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const pngView = new DataView(validPng.buffer);
    pngView.setUint32(8, 13, false);
    validPng.set([0x49, 0x48, 0x44, 0x52], 12);
    pngView.setUint32(16, 1600, false);
    pngView.setUint32(20, 1200, false);
    const validPngSha = createHash("sha256").update(validPng).digest("hex");

    const stagedExportCalls = [];
    attachTab((ws, msg) => {
      if (msg.name === "get_entity_image_preview") {
        void relay.webSocketMessage(
          ws,
          JSON.stringify({
            id: msg.id,
            text: JSON.stringify({
              status: "ok",
              entityId: "tavern",
              imageId: "img_sign",
              role: "illustration",
              sourceSha256: validPngSha,
              width: 320,
              height: 240,
              sourceWidth: 1600,
              sourceHeight: 1200,
              mimeType: "image/jpeg",
              byteLength: SAMPLE_JPEG_BYTES.byteLength,
              previewBase64: SAMPLE_JPEG_BASE64,
            }),
          }),
        );
        return;
      }
      if (msg.name === "stage_entity_image_export") {
        const parsed = JSON.parse(msg.value);
        stagedExportCalls.push(parsed);
        void (async () => {
          const up = await relay.fetch(
            new Request(`https://relay.example/outbound/${parsed.exportId}`, {
              method: "POST",
              headers: {
                "Content-Type": "image/png",
                "X-Browser-Secret": browserKey.split(".")[1],
                "X-Relay-Export-Upload-Token": parsed.uploadToken,
                "X-Export-Sha256": validPngSha,
              },
              body: validPng,
            }),
          );
          expect(up.status).toBe(204);
          await relay.webSocketMessage(
            ws,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                status: "staged",
                exportId: parsed.exportId,
                entityId: parsed.entityId,
                imageId: parsed.imageId,
                sha256: validPngSha,
                mimeType: "image/png",
                byteLength: validPng.byteLength,
                width: 1600,
                height: 1200,
                fileName: "tavern-sign.png",
              }),
            }),
          );
        })();
      }
    });

    // 1. Multi-vault preview carries vaultId: "vault-a" in structuredContent
    const previewRes = (
      await rpc("tools/call", {
        name: "get_entity_image_preview",
        arguments: { entityId: "tavern", imageId: "img_sign" },
      })
    ).json.result;
    expect(previewRes.isError).toBe(false);
    expect(previewRes.structuredContent.vaultId).toBe("vault-a");

    // 2. Bad-input table for export vaultId assertion (internal name, malformed values, legacy mode)
    for (const badArgs of [
      {
        entityId: "tavern",
        imageId: "img_sign",
        expectedVaultId: "vault-a",
      },
      { entityId: "tavern", imageId: "img_sign", vaultId: "" },
      { entityId: "tavern", imageId: "img_sign", vaultId: null },
      { entityId: "tavern", imageId: "img_sign", vaultId: 42 },
      { entityId: "tavern", imageId: "img_sign", vaultId: "bad\nid" },
      { entityId: "tavern", imageId: "img_sign", vaultId: "v".repeat(129) },
    ]) {
      const bad = await rpc("tools/call", {
        name: "export_entity_image",
        arguments: badArgs,
      });
      expect(bad.json.error?.code).toBe(-32602);
    }
    const legacyNamed = await legacyRelay.rpc("tools/call", {
      name: "export_map_image",
      arguments: { mapId: "map-1", vaultId: "vault-a" },
    });
    expect(legacyNamed.json.error?.code).toBe(-32602);

    // 3. Mount viewer on vault-a preview and route widget tools/call through real relay
    const html = (
      await rpc("resources/read", { uri: IMAGE_VIEWER_RESOURCE_URI })
    ).json.result.contents[0].text;
    const { dom, document, hostMessages, sendFromHost } = mountViewerDom(html);
    try {
      const initReq = hostMessages.find((m) => m.method === "ui/initialize");
      sendFromHost({
        jsonrpc: "2.0",
        id: initReq.id,
        result: { protocolVersion: "2026-01-26", hostContext: {} },
      });
      sendFromHost({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: previewRes,
      });

      const exportBtn = document.getElementById("export-btn");
      const dl = document.getElementById("download-link");
      const note = document.getElementById("export-note");

      // While vault-a is still active, export includes vaultId: "vault-a" and succeeds
      exportBtn.click();
      const firstExportRpc = hostMessages.find(
        (m) =>
          m.method === "tools/call" && m.params?.name === "export_entity_image",
      );
      expect(firstExportRpc?.params?.arguments).toEqual({
        entityId: "tavern",
        imageId: "img_sign",
        mode: "url",
        vaultId: "vault-a",
      });
      const relayOk = await rpc("tools/call", firstExportRpc.params);
      expect(relayOk.json.result.isError).toBe(false);
      expect(stagedExportCalls).toHaveLength(1);
      expect(stagedExportCalls[0].vaultId).toBe("vault-a");
      sendFromHost({
        jsonrpc: "2.0",
        id: firstExportRpc.id,
        result: relayOk.json.result,
      });
      await vi.waitFor(() => expect(dl.hidden).toBe(false));

      // 4. Switch active vault to vault-b (which also has "tavern" / "img_sign");
      // clicking Export on the vault-a preview is rejected with vault_mismatch before staging
      const switchedB = await rpc("tools/call", {
        name: "switch_vault",
        arguments: { vaultId: "vault-b" },
      });
      expect(switchedB.json?.result?.isError).toBe(false);

      hostMessages.length = 0;
      exportBtn.click();
      expect(dl.hidden).toBe(true);
      expect(dl.getAttribute("href")).toBeNull();
      const secondExportRpc = hostMessages.find(
        (m) =>
          m.method === "tools/call" && m.params?.name === "export_entity_image",
      );
      expect(secondExportRpc?.params?.arguments).toEqual({
        entityId: "tavern",
        imageId: "img_sign",
        mode: "url",
        vaultId: "vault-a",
      });

      const relayMismatch = await rpc("tools/call", secondExportRpc.params);
      expect(relayMismatch.json.result.isError).toBe(true);
      expect(
        JSON.parse(relayMismatch.json.result.content[0].text),
      ).toMatchObject({
        status: "invalid",
        errorCode: "vault_mismatch",
        vaultId: "vault-b",
      });
      // Vault B's tab was never asked to stage an export
      expect(stagedExportCalls).toHaveLength(1);

      sendFromHost({
        jsonrpc: "2.0",
        id: secondExportRpc.id,
        result: relayMismatch.json.result,
      });
      await vi.waitFor(() =>
        expect(note.textContent).toContain("vault_mismatch"),
      );
      expect(dl.hidden).toBe(true);

      // 5. Defense-in-depth: even if a custom host returned a non-error payload for vault-b, viewer refuses link
      hostMessages.length = 0;
      exportBtn.click();
      const thirdExportRpc = hostMessages.find(
        (m) => m.method === "tools/call",
      );
      sendFromHost({
        jsonrpc: "2.0",
        id: thirdExportRpc.id,
        result: {
          isError: false,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                vaultId: "vault-b",
                downloadUrl: "https://relay.example/export/wrong-vault",
              }),
            },
          ],
        },
      });
      await vi.waitFor(() =>
        expect(note.textContent).toContain("Active vault changed (vault-b)"),
      );
      expect(dl.hidden).toBe(true);

      // 6. Malformed vaultId in untrusted preview metadata fails closed without issuing tools/call
      sendFromHost({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: {
          ...previewRes,
          structuredContent: {
            ...previewRes.structuredContent,
            vaultId: "   ",
          },
        },
      });
      hostMessages.length = 0;
      exportBtn.click();
      expect(hostMessages.some((m) => m.method === "tools/call")).toBe(false);
      expect(note.textContent).toContain("Preview vault scope is invalid");
    } finally {
      dom.window.close();
    }
  });
});
