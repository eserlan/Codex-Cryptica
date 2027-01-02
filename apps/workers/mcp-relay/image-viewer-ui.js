// Static MCP Apps UI resource (`io.modelcontextprotocol/ui`) for inline
// entity-image and native-map previews in ChatGPT and compatible MCP hosts.
// Contains zero vault/user data, zero external network fetches, and zero storage.

export const IMAGE_VIEWER_RESOURCE_URI =
  "ui://codex-cryptica/image-viewer.html";
export const IMAGE_VIEWER_MIME_TYPE = "text/html;profile=mcp-app";

export const MCP_UI_EXTENSION_CAPABILITY = Object.freeze({
  "io.modelcontextprotocol/ui": Object.freeze({
    mimeTypes: Object.freeze([IMAGE_VIEWER_MIME_TYPE]),
  }),
});

const IMAGE_VIEWER_TOOL_META = Object.freeze({
  ui: Object.freeze({
    resourceUri: IMAGE_VIEWER_RESOURCE_URI,
  }),
  "openai/outputTemplate": IMAGE_VIEWER_RESOURCE_URI,
});

const STRICT_UI_CSP_META = Object.freeze({
  ui: Object.freeze({
    csp: Object.freeze({
      connectDomains: Object.freeze([]),
      resourceDomains: Object.freeze([]),
    }),
  }),
});

const PREVIEW_TOOL_NAMES = new Set([
  "get_entity_image_preview",
  "get_map_preview",
]);

/** Attaches MCP Apps UI metadata to preview tool descriptors, leaving all other tools untouched. */
export function withImageViewerMeta(tool) {
  if (!tool || !PREVIEW_TOOL_NAMES.has(tool.name)) return tool;
  return {
    ...tool,
    _meta: {
      ...(tool._meta ?? {}),
      ...IMAGE_VIEWER_TOOL_META,
    },
  };
}

const IMAGE_VIEWER_RESOURCE_DESCRIPTOR = Object.freeze({
  uri: IMAGE_VIEWER_RESOURCE_URI,
  name: "Codex Cryptica Image & Map Viewer",
  title: "Inline vault image and map preview",
  description:
    "Sandboxed inline viewer for authorised Codex Cryptica entity image and native map previews.",
  mimeType: IMAGE_VIEWER_MIME_TYPE,
  _meta: STRICT_UI_CSP_META,
});

export function listUiResources() {
  return {
    result: {
      resources: [IMAGE_VIEWER_RESOURCE_DESCRIPTOR],
    },
  };
}

export function readUiResource(params) {
  const uri =
    params && typeof params === "object" && !Array.isArray(params)
      ? params.uri
      : null;
  if (typeof uri !== "string" || uri.trim().length === 0) {
    return {
      error: { code: -32602, message: "Invalid resource URI" },
    };
  }
  if (uri !== IMAGE_VIEWER_RESOURCE_URI) {
    return {
      error: { code: -32602, message: "Resource not found" },
    };
  }
  return {
    result: {
      contents: [
        {
          uri: IMAGE_VIEWER_RESOURCE_URI,
          mimeType: IMAGE_VIEWER_MIME_TYPE,
          text: IMAGE_VIEWER_HTML,
          _meta: STRICT_UI_CSP_META,
        },
      ],
    },
  };
}

/**
 * Builds base64-free `structuredContent` and bounded component-only `_meta.ui.preview`
 * alongside the standard MCP `[text, image]` content blocks so both standard MCP Apps
 * hosts and ChatGPT widget bridges (`toolOutput` / `toolResponseMetadata`) can render
 * the exact authorised preview bytes without placing base64 in model-visible text.
 */
export function buildPreviewUiResultFields(toolName, metadata, payload) {
  const kind = toolName === "get_map_preview" ? "map" : "entity_image";
  return {
    structuredContent: {
      ...metadata,
      kind,
      isPreview: true,
    },
    _meta: {
      ui: {
        resourceUri: IMAGE_VIEWER_RESOURCE_URI,
        preview: {
          mimeType: payload.mimeType,
          dataBase64: payload.previewBase64,
        },
      },
    },
  };
}

const IMAGE_VIEWER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none';" />
  <title>Codex Cryptica Preview</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f8f7f4;
      --surface: #ffffff;
      --stage: #efede8;
      --text: #1c1b18;
      --muted: #57534e;
      --border: #78716c;
      --btn-bg: #ffffff;
      --btn-hover: #eae7e1;
      --disabled-bg: #f5f5f4;
      --disabled-fg: #57534e;
      --disabled-border: #78716c;
      --accent: #7c2d12;
      --accent-hover: #9a3412;
      --accent-fg: #ffffff;
      --warn-bg: #fef3c7;
      --warn-fg: #78350f;
      --warn-border: #b45309;
      --err-bg: #fef2f2;
      --err-fg: #7f1d1d;
      --err-border: #b91c1c;
    }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #171614;
        --surface: #211f1c;
        --stage: #121110;
        --text: #f5f5f4;
        --muted: #d6d3d1;
        --border: #a8a29e;
        --btn-bg: #292524;
        --btn-hover: #3b3633;
        --disabled-bg: #1c1917;
        --disabled-fg: #a8a29e;
        --disabled-border: #8a837e;
        --accent: #fdba74;
        --accent-hover: #fed7aa;
        --accent-fg: #1c1917;
        --warn-bg: #451a03;
        --warn-fg: #fef3c7;
        --warn-border: #f59e0b;
        --err-bg: #450a0a;
        --err-fg: #fee2e2;
        --err-border: #f87171;
      }
    }
    :root[data-theme="dark"] {
      --bg: #171614;
      --surface: #211f1c;
      --stage: #121110;
      --text: #f5f5f4;
      --muted: #d6d3d1;
      --border: #a8a29e;
      --btn-bg: #292524;
      --btn-hover: #3b3633;
      --disabled-bg: #1c1917;
      --disabled-fg: #a8a29e;
      --disabled-border: #8a837e;
      --accent: #fdba74;
      --accent-hover: #fed7aa;
      --accent-fg: #1c1917;
      --warn-bg: #451a03;
      --warn-fg: #fef3c7;
      --warn-border: #f59e0b;
      --err-bg: #450a0a;
      --err-fg: #fee2e2;
      --err-border: #f87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 8px;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.4;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface);
      overflow: hidden;
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .title-group {
      min-width: 0;
      flex: 1 1 180px;
    }
    .title {
      margin: 0;
      font-size: 0.95rem;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .subtitle {
      margin: 2px 0 0;
      font-size: 0.78rem;
      color: var(--muted);
    }
    .badges {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      border: 1px solid var(--border);
      background: var(--btn-bg);
      color: var(--text);
    }
    .badge-gm {
      background: var(--warn-bg);
      color: var(--warn-fg);
      border-color: var(--warn-border);
    }
    .stage {
      position: relative;
      background: var(--stage);
      overflow: auto;
      max-height: min(68vh, 520px);
      display: flex;
      padding: 8px;
    }
    :root[data-display-mode="fullscreen"] .stage,
    .card[data-expanded="true"] .stage {
      max-height: 82vh;
      min-height: 320px;
    }
    .stage img {
      display: block;
      margin: auto;
      max-width: 100%;
      height: auto;
      object-fit: contain;
      border-radius: 4px;
      transform-origin: top left;
    }
    .stage[data-zoomed="true"] img {
      flex: none;
      max-width: none;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--border);
    }
    .btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    button, a.download-link {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--btn-bg);
      color: var(--text);
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      line-height: 1.25;
    }
    button:hover:not(:disabled) {
      background: var(--btn-hover);
    }
    button:focus-visible, a.download-link:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    button:disabled {
      background: var(--disabled-bg);
      color: var(--disabled-fg);
      border-color: var(--disabled-border);
      cursor: not-allowed;
    }
    a.download-link {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: var(--accent);
    }
    a.download-link:hover {
      background: var(--accent-hover);
      border-color: var(--accent-hover);
    }
    .status-box {
      padding: 14px 12px;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .error-box {
      margin: 10px 12px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--err-border);
      background: var(--err-bg);
      color: var(--err-fg);
      font-size: 0.83rem;
    }
    .export-note {
      padding: 0 12px 10px;
      font-size: 0.78rem;
      color: var(--muted);
    }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <main class="card" id="viewer-card" data-expanded="false">
    <header class="header" id="viewer-header" hidden>
      <div class="title-group">
        <h1 class="title" id="viewer-title">Preview</h1>
        <p class="subtitle" id="viewer-dims"></p>
      </div>
      <div class="badges">
        <span class="badge" id="preview-badge">Preview</span>
        <span class="badge badge-gm" id="gm-badge" hidden>GM-only · Hidden from players</span>
      </div>
    </header>

    <div class="status-box" id="loading-box" role="status" aria-live="polite">
      Loading authorised preview…
    </div>

    <div class="error-box" id="error-box" role="alert" hidden></div>

    <div class="stage" id="image-stage" hidden>
      <img id="preview-img" alt="" />
    </div>

    <div class="toolbar" id="viewer-toolbar" role="toolbar" aria-label="Image viewer controls" hidden>
      <div class="btn-row">
        <button type="button" id="zoom-out-btn" aria-label="Zoom out">−</button>
        <button type="button" id="zoom-reset-btn" aria-label="Reset zoom to 100%">100%</button>
        <button type="button" id="zoom-in-btn" aria-label="Zoom in">+</button>
        <button type="button" id="expand-btn" aria-pressed="false">Expand</button>
      </div>
      <div class="btn-row">
        <button type="button" id="export-btn">Export full resolution</button>
        <a class="download-link" id="download-link" target="_blank" rel="noopener noreferrer" hidden>Download original</a>
      </div>
    </div>

    <div class="export-note" id="export-note" role="status" aria-live="polite" hidden></div>
  </main>

  <script>
    (function () {
      var ALLOWED_MIMES = { "image/jpeg": true, "image/webp": true, "image/png": true };
      var BASE64_RE = /^[A-Za-z0-9+/=]+$/;
      var MAX_BASE64_CHARS = 44000;
      var ZOOM_STEPS = [1, 1.5, 2, 3, 4];

      var cardEl = document.getElementById("viewer-card");
      var headerEl = document.getElementById("viewer-header");
      var titleEl = document.getElementById("viewer-title");
      var dimsEl = document.getElementById("viewer-dims");
      var previewBadgeEl = document.getElementById("preview-badge");
      var gmBadgeEl = document.getElementById("gm-badge");
      var loadingEl = document.getElementById("loading-box");
      var errorEl = document.getElementById("error-box");
      var stageEl = document.getElementById("image-stage");
      var imgEl = document.getElementById("preview-img");
      var toolbarEl = document.getElementById("viewer-toolbar");
      var zoomOutBtn = document.getElementById("zoom-out-btn");
      var zoomResetBtn = document.getElementById("zoom-reset-btn");
      var zoomInBtn = document.getElementById("zoom-in-btn");
      var expandBtn = document.getElementById("expand-btn");
      var exportBtn = document.getElementById("export-btn");
      var downloadLink = document.getElementById("download-link");
      var exportNoteEl = document.getElementById("export-note");

      var nextRpcId = 1;
      var pendingRpc = Object.create(null);
      var currentMeta = null;
      var zoomIndex = 0;
      var expanded = false;
      var displayModeReqSeq = 0;
      var hydrated = false;

      function postToHost(msg) {
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(msg, "*");
          }
        } catch (_e) {}
      }

      function sendRpcRequest(method, params, timeoutMs) {
        return new Promise(function (resolve, reject) {
          var id = "cc-ui-" + nextRpcId++;
          var timer = setTimeout(function () {
            delete pendingRpc[id];
            reject(new Error("Host did not answer " + method));
          }, timeoutMs || 4000);
          pendingRpc[id] = { resolve: resolve, reject: reject, timer: timer };
          postToHost({ jsonrpc: "2.0", id: id, method: method, params: params || {} });
        });
      }

      function notifySize() {
        var h = document.documentElement ? document.documentElement.scrollHeight : 0;
        var w = document.documentElement ? document.documentElement.clientWidth : 0;
        if (h > 0) {
          postToHost({
            jsonrpc: "2.0",
            method: "ui/notifications/size-changed",
            params: { width: w, height: h }
          });
        }
      }

      function applyHostContext(ctx, isInitial) {
        if (!ctx || typeof ctx !== "object") return;
        if (ctx.theme === "dark" || ctx.theme === "light") {
          document.documentElement.setAttribute("data-theme", ctx.theme);
        }
        if (ctx.displayMode === "fullscreen" || ctx.displayMode === "inline") {
          if (isInitial && displayModeReqSeq > 0) return;
          if (!isInitial) displayModeReqSeq += 1;
          document.documentElement.setAttribute("data-display-mode", ctx.displayMode);
          setExpandedState(ctx.displayMode === "fullscreen");
        }
      }

      function safeJsonParse(raw) {
        if (typeof raw !== "string") return null;
        try { return JSON.parse(raw); } catch (_e) { return null; }
      }

      function showError(message) {
        hydrated = true;
        currentMeta = null;
        imgEl.removeAttribute("src");
        imgEl.alt = "";
        loadingEl.hidden = true;
        stageEl.hidden = true;
        toolbarEl.hidden = true;
        headerEl.hidden = true;
        exportNoteEl.hidden = true;
        errorEl.textContent = message || "Preview is unavailable.";
        errorEl.hidden = false;
        notifySize();
      }

      function formatRole(role) {
        if (typeof role !== "string" || !role) return "Entry image";
        return role.charAt(0).toUpperCase() + role.slice(1).replace(/_/g, " ");
      }

      function deriveDisplayInfo(meta) {
        var isMap = meta.kind === "map" || typeof meta.mapId === "string";
        var w = Number(meta.width) || 0;
        var h = Number(meta.height) || 0;
        var sw = Number(meta.sourceWidth) || w;
        var sh = Number(meta.sourceHeight) || h;
        var downscaled = sw > w || sh > h;
        var title = isMap
          ? (meta.name || meta.mapId || "Map preview")
          : (formatRole(meta.role) + (meta.entityId ? " — " + meta.entityId : ""));
        var dimsText = (w && h ? w + " × " + h + " px preview" : "Preview") +
          (downscaled && sw && sh ? " · Full source " + sw + " × " + sh + " px" : "");
        var alt = (isMap ? "Map preview of " + (meta.name || meta.mapId || "map") : formatRole(meta.role) + " preview" + (meta.entityId ? " for " + meta.entityId : "")) +
          (w && h ? " (" + w + " by " + h + " pixels)" : "") +
          (meta.hiddenFromPlayers ? ", GM-only hidden from players" : "");
        return { isMap: isMap, title: title, dimsText: dimsText, alt: alt, downscaled: downscaled, sw: sw, sh: sh, w: w, h: h };
      }

      function applyZoom() {
        var scale = ZOOM_STEPS[zoomIndex] || 1;
        zoomResetBtn.textContent = Math.round(scale * 100) + "%";
        zoomOutBtn.disabled = zoomIndex <= 0;
        zoomInBtn.disabled = zoomIndex >= ZOOM_STEPS.length - 1;
        if (!currentMeta) return;
        var baseW = Number(currentMeta.width) || Number(imgEl.naturalWidth) || 0;
        if (scale === 1 || !baseW) {
          stageEl.setAttribute("data-zoomed", "false");
          imgEl.style.flex = "";
          imgEl.style.maxWidth = "100%";
          imgEl.style.width = "";
        } else {
          stageEl.setAttribute("data-zoomed", "true");
          imgEl.style.flex = "none";
          imgEl.style.maxWidth = "none";
          imgEl.style.width = Math.round(baseW * scale) + "px";
        }
        notifySize();
      }

      function setExpandedState(next) {
        expanded = Boolean(next);
        cardEl.setAttribute("data-expanded", expanded ? "true" : "false");
        expandBtn.setAttribute("aria-pressed", expanded ? "true" : "false");
        expandBtn.textContent = expanded ? "Exit full view" : "Expand";
        notifySize();
      }

      function extractImagePayload(result, fallbackMeta) {
        if (result && Array.isArray(result.content)) {
          for (var i = 0; i < result.content.length; i++) {
            var block = result.content[i];
            if (block && block.type === "image" && typeof block.data === "string") {
              return { mimeType: block.mimeType, dataBase64: block.data };
            }
          }
        }
        var metaBag = (result && result._meta) || fallbackMeta;
        var uiPreview = metaBag && metaBag.ui && metaBag.ui.preview;
        if (uiPreview && typeof uiPreview.dataBase64 === "string") {
          return { mimeType: uiPreview.mimeType, dataBase64: uiPreview.dataBase64 };
        }
        return null;
      }

      function extractMetadata(result) {
        if (result && result.structuredContent && typeof result.structuredContent === "object") {
          return result.structuredContent;
        }
        if (result && Array.isArray(result.content)) {
          for (var i = 0; i < result.content.length; i++) {
            var block = result.content[i];
            if (block && block.type === "text" && typeof block.text === "string") {
              var parsed = safeJsonParse(block.text);
              if (parsed && typeof parsed === "object") return parsed;
            }
          }
        }
        return null;
      }

      function extractErrorMessage(result) {
        if (result && Array.isArray(result.content)) {
          for (var i = 0; i < result.content.length; i++) {
            var block = result.content[i];
            if (block && block.type === "text" && typeof block.text === "string") {
              var parsed = safeJsonParse(block.text);
              if (parsed && typeof parsed.message === "string") {
                return parsed.errorCode ? parsed.message + " (" + parsed.errorCode + ")" : parsed.message;
              }
              if (block.text.trim()) return block.text.trim();
            }
          }
        }
        return "Preview could not be loaded from Codex Cryptica.";
      }

      function hydrateFromToolResult(result, fallbackMeta) {
        if (!result || typeof result !== "object") return false;
        if (result.isError === true || result.status === "unavailable") {
          showError(extractErrorMessage(result));
          return true;
        }
        var meta = extractMetadata(result) || (result.mapId || result.entityId ? result : null);
        var img = extractImagePayload(result, fallbackMeta);
        if (!meta || !img) {
          showError("Preview data was empty or unsupported in this client.");
          return true;
        }
        var cleanBase64 = img.dataBase64.trim();
        if (
          !ALLOWED_MIMES[img.mimeType] ||
          !cleanBase64 ||
          cleanBase64.length > MAX_BASE64_CHARS ||
          !BASE64_RE.test(cleanBase64)
        ) {
          showError("Preview image format or size failed client safety validation.");
          return true;
        }

        hydrated = true;
        currentMeta = meta;
        zoomIndex = 0;
        downloadLink.hidden = true;
        downloadLink.removeAttribute("href");
        exportNoteEl.hidden = true;
        exportBtn.hidden = !(meta.mapId || (meta.entityId && meta.imageId));
        exportBtn.disabled = false;

        var info = deriveDisplayInfo(meta);
        titleEl.textContent = info.title;
        dimsEl.textContent = info.dimsText;
        previewBadgeEl.textContent = info.downscaled ? "Preview (scaled)" : "Preview";
        gmBadgeEl.hidden = meta.hiddenFromPlayers !== true;

        if (info.w > 0) imgEl.setAttribute("width", String(info.w));
        else imgEl.removeAttribute("width");
        if (info.h > 0) imgEl.setAttribute("height", String(info.h));
        else imgEl.removeAttribute("height");
        imgEl.alt = info.alt;
        imgEl.src = "data:" + img.mimeType + ";base64," + cleanBase64;

        loadingEl.hidden = true;
        errorEl.hidden = true;
        headerEl.hidden = false;
        stageEl.hidden = false;
        toolbarEl.hidden = false;
        applyZoom();
        return true;
      }

      function tryHydrateFromOpenAiGlobals() {
        var oa = window.openai;
        if (!oa || typeof oa !== "object") return false;
        if (oa.theme === "dark" || oa.theme === "light") {
          document.documentElement.setAttribute("data-theme", oa.theme);
        }
        if (!oa.toolOutput && !oa.toolResponseMetadata) return false;
        if (oa.toolResponseMetadata && (oa.toolResponseMetadata.content || oa.toolResponseMetadata.isError)) {
          return hydrateFromToolResult(oa.toolResponseMetadata, oa.toolResponseMetadata._meta || oa.toolResponseMetadata);
        }
        if (oa.toolOutput && typeof oa.toolOutput === "object") {
          return hydrateFromToolResult(
            { structuredContent: oa.toolOutput, _meta: oa.toolResponseMetadata },
            oa.toolResponseMetadata
          );
        }
        return false;
      }

      zoomOutBtn.addEventListener("click", function () {
        if (zoomIndex > 0) { zoomIndex -= 1; applyZoom(); }
      });
      zoomInBtn.addEventListener("click", function () {
        if (zoomIndex < ZOOM_STEPS.length - 1) { zoomIndex += 1; applyZoom(); }
      });
      zoomResetBtn.addEventListener("click", function () {
        zoomIndex = 0; applyZoom();
      });

      expandBtn.addEventListener("click", function () {
        var targetMode = expanded ? "inline" : "fullscreen";
        var reqToken = ++displayModeReqSeq;
        document.documentElement.setAttribute("data-display-mode", targetMode);
        setExpandedState(targetMode === "fullscreen");
        if (window.openai && typeof window.openai.requestDisplayMode === "function") {
          try { window.openai.requestDisplayMode({ mode: targetMode }); } catch (_e) {}
        }
        sendRpcRequest("ui/request-display-mode", { mode: targetMode }, 1500).then(function (res) {
          if (reqToken !== displayModeReqSeq) return;
          if (res && (res.mode === "fullscreen" || res.mode === "inline")) {
            document.documentElement.setAttribute("data-display-mode", res.mode);
            setExpandedState(res.mode === "fullscreen");
          }
        }).catch(function () {});
      });

      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && expanded) {
          var reqToken = ++displayModeReqSeq;
          document.documentElement.setAttribute("data-display-mode", "inline");
          setExpandedState(false);
          if (window.openai && typeof window.openai.requestDisplayMode === "function") {
            try { window.openai.requestDisplayMode({ mode: "inline" }); } catch (_e) {}
          }
          sendRpcRequest("ui/request-display-mode", { mode: "inline" }, 1000).then(function (res) {
            if (reqToken !== displayModeReqSeq) return;
            if (res && (res.mode === "fullscreen" || res.mode === "inline")) {
              document.documentElement.setAttribute("data-display-mode", res.mode);
              setExpandedState(res.mode === "fullscreen");
            }
          }).catch(function () {});
          expandBtn.focus();
        }
      });

      function isValidVaultId(val) {
        return typeof val === "string" && val.trim().length > 0 && val.length <= 128 && !/[\\r\\n\\0]/.test(val);
      }

      function extractExportVaultId(res) {
        if (!res || typeof res !== "object") return null;
        if (typeof res.vaultId === "string") return res.vaultId;
        if (res.structuredContent && typeof res.structuredContent.vaultId === "string") {
          return res.structuredContent.vaultId;
        }
        if (Array.isArray(res.content)) {
          for (var i = 0; i < res.content.length; i++) {
            var b = res.content[i];
            if (b && b.type === "text" && typeof b.text === "string") {
              var parsed = safeJsonParse(b.text);
              if (parsed && typeof parsed.vaultId === "string") return parsed.vaultId;
            }
          }
        }
        return null;
      }

      function extractDownloadUrl(res) {
        if (!res || typeof res !== "object" || res.isError) return null;
        if (Array.isArray(res.content)) {
          for (var i = 0; i < res.content.length; i++) {
            var b = res.content[i];
            if (b && b.type === "resource_link" && typeof b.uri === "string" && /^https:\\/\\//i.test(b.uri)) {
              return b.uri;
            }
            if (b && b.type === "text" && typeof b.text === "string") {
              var parsed = safeJsonParse(b.text);
              if (parsed && typeof parsed.downloadUrl === "string" && /^https:\\/\\//i.test(parsed.downloadUrl)) {
                return parsed.downloadUrl;
              }
            }
          }
        }
        if (typeof res.downloadUrl === "string" && /^https:\\/\\//i.test(res.downloadUrl)) {
          return res.downloadUrl;
        }
        return null;
      }

      function showExportFallbackHint() {
        if (!currentMeta) return;
        var isMap = currentMeta.kind === "map" || typeof currentMeta.mapId === "string";
        var sw = Number(currentMeta.sourceWidth) || Number(currentMeta.width) || 0;
        var sh = Number(currentMeta.sourceHeight) || Number(currentMeta.height) || 0;
        var sizeLabel = sw && sh ? " (" + sw + " × " + sh + " px)" : "";
        exportNoteEl.textContent = isMap
          ? "Ask ChatGPT in chat to export the full-resolution map background" + sizeLabel + " using export_map_image."
          : "Ask ChatGPT in chat to export the full-resolution original" + sizeLabel + " using export_entity_image.";
        exportNoteEl.hidden = false;
        notifySize();
      }

      exportBtn.addEventListener("click", function () {
        if (!currentMeta) return;
        var activeMeta = currentMeta;
        var hasVaultField =
          Object.prototype.hasOwnProperty.call(activeMeta, "vaultId") &&
          activeMeta.vaultId !== undefined &&
          activeMeta.vaultId !== null;
        if (hasVaultField && !isValidVaultId(activeMeta.vaultId)) {
          downloadLink.hidden = true;
          downloadLink.removeAttribute("href");
          exportNoteEl.textContent =
            "Preview vault scope is invalid; request a fresh preview before exporting.";
          exportNoteEl.hidden = false;
          notifySize();
          return;
        }
        var expectedVaultId = hasVaultField ? activeMeta.vaultId : null;
        var isMap = activeMeta.kind === "map" || typeof activeMeta.mapId === "string";
        var toolName = isMap ? "export_map_image" : "export_entity_image";
        var args = isMap
          ? { mapId: activeMeta.mapId, mode: "url" }
          : { entityId: activeMeta.entityId, imageId: activeMeta.imageId, mode: "url" };
        if (isMap && typeof activeMeta.revision === "string") {
          args.expectedRevision = activeMeta.revision;
        }
        if (expectedVaultId) {
          args.vaultId = expectedVaultId;
        }

        downloadLink.hidden = true;
        downloadLink.removeAttribute("href");
        exportBtn.disabled = true;
        exportNoteEl.textContent = "Requesting single-use full-resolution export…";
        exportNoteEl.hidden = false;

        var callPromise = (window.openai && typeof window.openai.callTool === "function")
          ? Promise.resolve().then(function () { return window.openai.callTool(toolName, args); })
          : sendRpcRequest("tools/call", { name: toolName, arguments: args }, 4000);

        callPromise.then(function (res) {
          if (currentMeta !== activeMeta) return;
          exportBtn.disabled = false;
          if (res && res.isError) {
            exportNoteEl.textContent = extractErrorMessage(res);
            exportNoteEl.hidden = false;
            notifySize();
            return;
          }
          var returnedVaultId = extractExportVaultId(res);
          if (expectedVaultId && returnedVaultId && returnedVaultId !== expectedVaultId) {
            exportNoteEl.textContent =
              "Active vault changed (" + returnedVaultId + "); generate a fresh preview before exporting.";
            exportNoteEl.hidden = false;
            notifySize();
            return;
          }
          var url = extractDownloadUrl(res);
          if (url) {
            downloadLink.href = url;
            downloadLink.hidden = false;
            exportNoteEl.textContent = "Single-use original ready (expires in 120 s).";
            exportNoteEl.hidden = false;
            notifySize();
            return;
          }
          showExportFallbackHint();
        }).catch(function () {
          if (currentMeta !== activeMeta) return;
          exportBtn.disabled = false;
          showExportFallbackHint();
        });
      });

      window.addEventListener("message", function (event) {
        var msg = event && event.data;
        if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return;

        if (msg.id !== undefined && pendingRpc[msg.id]) {
          var entry = pendingRpc[msg.id];
          delete pendingRpc[msg.id];
          clearTimeout(entry.timer);
          if (msg.error) entry.reject(msg.error);
          else entry.resolve(msg.result);
          return;
        }

        if (msg.method === "ui/notifications/tool-result") {
          hydrateFromToolResult(msg.params, msg.params && msg.params._meta);
        } else if (msg.method === "ui/notifications/tool-cancelled") {
          showError("Preview request was cancelled.");
        } else if (msg.method === "ui/notifications/host-context-changed") {
          applyHostContext(msg.params, false);
        }
      });

      window.addEventListener("openai:set_globals", function () {
        tryHydrateFromOpenAiGlobals();
      });

      tryHydrateFromOpenAiGlobals();

      sendRpcRequest("ui/initialize", {
        protocolVersion: "2026-01-26",
        appInfo: { name: "codex-cryptica-image-viewer", version: "1.0.0" },
        appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] }
      }, 3000).then(function (res) {
        if (res && res.hostContext) applyHostContext(res.hostContext, true);
        postToHost({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
      }).catch(function () {});

      var fallbackMs = Number(document.documentElement.getAttribute("data-bridge-timeout-ms")) || 8000;
      setTimeout(function () {
        if (!hydrated) {
          showError("Inline viewer did not receive preview data from this chat client. The standard image block remains available to the assistant, or ask ChatGPT for a download link.");
        }
      }, fallbackMs);
    })();
  </script>
</body>
</html>`;
