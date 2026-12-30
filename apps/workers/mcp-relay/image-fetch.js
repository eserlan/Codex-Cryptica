const MAX_IMAGE_TRANSFER_INPUT_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const DNS_NAME_RE = /^(?:[a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/;
const OAI_USER_CONTENT_HOST_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+oaiusercontent\.com$/;
// ChatGPT also serves files from regional Azure accounts. This only limits what
// may be configured: anyone can register an account with this prefix, so each
// one must be listed by its full name, never matched by pattern at run time.
const EXTRA_AZURE_HOST_RE =
  /^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$/;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const UNSUPPORTED_MAGIC_PREFIXES = [
  [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
  [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
  [0x42, 0x4d], // BM
  [0x49, 0x49, 0x2a, 0x00], // TIFF LE
  [0x4d, 0x4d, 0x00, 0x2a], // TIFF BE
  [0x25, 0x50, 0x44, 0x46], // %PDF
];
const UNSUPPORTED_TEXT_PREFIXES = ["<svg", "<?xml", "<!doctype", "<html"];

function isLocalHttpOrigin(origin) {
  if (typeof origin !== "string" || !origin) return false;
  try {
    const url = new URL(origin);
    return (
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      url.origin === origin
    );
  } catch {
    return false;
  }
}

function isAllowedFileHost(hostname, env) {
  return (
    (hostname.length <= 253 && OAI_USER_CONTENT_HOST_RE.test(hostname)) ||
    allowedExtraHosts(env).has(hostname)
  );
}

function allowedExtraHosts(env) {
  const hosts = new Set();
  if (typeof env?.OPENAI_EXTRA_FILE_HOSTS !== "string") return hosts;
  for (const raw of env.OPENAI_EXTRA_FILE_HOSTS.split(",")) {
    const host = raw.trim().toLowerCase();
    if (EXTRA_AZURE_HOST_RE.test(host)) hosts.add(host);
  }
  return hosts;
}

function hasAuthorityUserinfo(rawUrl, url) {
  if (url.username !== "" || url.password !== "") return true;
  const afterScheme = rawUrl.slice(`${url.protocol}//`.length);
  return afterScheme.split(/[/?#]/, 1)[0].includes("@");
}

function isIpLiteralHostname(hostname) {
  return (
    hostname.startsWith("[") ||
    hostname.includes(":") ||
    /^\d+(?:\.\d+){3}$/.test(hostname) ||
    /^\d+$/.test(hostname)
  );
}

/** The host, only when it is an ordinary DNS name: anything else could be
 * a token or path that merely parsed as a host. */
function reportableHost(url) {
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const host = url.hostname.replace(/\.$/, "");
  return host.length <= 253 &&
    DNS_NAME_RE.test(host) &&
    !isIpLiteralHostname(host)
    ? host
    : undefined;
}

/** Why the URL is refused, or null when it may be fetched. */
function urlFault(rawUrl, url, env) {
  if (url.protocol !== "https:" && url.protocol !== "http:") return "scheme";
  if (!rawUrl.toLowerCase().startsWith(`${url.protocol}//`)) return "malformed";
  if (hasAuthorityUserinfo(rawUrl, url)) return "userinfo";
  // Local loopback test override is honoured ONLY when env.ORIGIN is also local http://127.0.0.1.
  if (
    isLocalHttpOrigin(env?.ORIGIN) &&
    isLocalHttpOrigin(env?.IMAGE_FETCH_TEST_ORIGIN) &&
    url.origin === env.IMAGE_FETCH_TEST_ORIGIN
  ) {
    return null;
  }
  if (url.protocol !== "https:") return "scheme";
  if (url.port !== "") return "port";
  if (url.hostname.endsWith(".")) return "trailing_dot";
  if (isIpLiteralHostname(url.hostname)) return "ip_literal";
  return isAllowedFileHost(url.hostname, env) ? null : "unapproved_host";
}

function refusedUrl(reason, host) {
  return {
    ok: false,
    errorCode: "disallowed_host",
    reason,
    ...(host ? { host } : {}),
    message:
      "The provided file URL is not from an allowed OpenAI file host. Call request_image_transfer again without file to choose the image in Codex Cryptica instead.",
  };
}

/**
 * Strictly validates an OpenAI signed download URL against SSRF and host rules.
 * A refusal carries a fixed `reason` and at most the bare hostname, so it is
 * safe to log and return: never add the URL, its path or its query.
 */
export function validateFileDownloadUrl(rawUrl, env = {}) {
  if (typeof rawUrl !== "string" || !rawUrl.trim())
    return refusedUrl("malformed");
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return refusedUrl("malformed");
  }
  const reason = urlFault(rawUrl, url, env);
  return reason ? refusedUrl(reason, reportableHost(url)) : { ok: true, url };
}

function hasPrefix(bytes, prefix) {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function readAscii(bytes, start, length) {
  if (start + length > bytes.byteLength) return "";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

/** Sniffs PNG, JPEG, or WebP from binary magic bytes only. */
export function sniffImageMagicBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  if (hasPrefix(bytes, PNG_MAGIC)) return "image/png";
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function isKnownUnsupportedFormat(bytes) {
  if (UNSUPPORTED_MAGIC_PREFIXES.some((prefix) => hasPrefix(bytes, prefix))) {
    return true;
  }
  const textHead = readAscii(bytes, 0, Math.min(bytes.byteLength, 256))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  return UNSUPPORTED_TEXT_PREFIXES.some((prefix) =>
    textHead.startsWith(prefix),
  );
}

function createTimeoutSignal(timeoutMs, externalSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      typeof DOMException === "function"
        ? new DOMException("Timed out", "TimeoutError")
        : Object.assign(new Error("Timed out"), { name: "TimeoutError" }),
    );
  }, timeoutMs);
  const onAbort = () => controller.abort(externalSignal.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onAbort);
    },
  };
}

async function readStreamChunks(reader, signal) {
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      return mapStreamError(signal.reason);
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      await reader.cancel().catch(() => {});
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

function mapStreamError(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") {
    return {
      ok: false,
      errorCode: "fetch_timeout",
      message: "Timed out while downloading the image from ChatGPT.",
    };
  }
  return {
    ok: false,
    errorCode: "fetch_failed",
    message: "Could not download the image from ChatGPT.",
  };
}

async function readBoundedBytes(response, signal) {
  const declaredLength = response.headers.get("Content-Length");
  if (declaredLength !== null && declaredLength !== "") {
    const parsedLength = Number(declaredLength);
    if (
      Number.isFinite(parsedLength) &&
      parsedLength > MAX_IMAGE_TRANSFER_INPUT_BYTES
    ) {
      await response.body?.cancel?.().catch(() => {});
      return {
        ok: false,
        errorCode: "too_large",
        message: "Image exceeds the 10 MiB transfer limit.",
      };
    }
  }
  if (!response.body) {
    if (signal?.aborted) return mapStreamError(signal.reason);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > MAX_IMAGE_TRANSFER_INPUT_BYTES
      ? {
          ok: false,
          errorCode: "too_large",
          message: "Image exceeds the 10 MiB transfer limit.",
        }
      : { ok: true, bytes };
  }
  const reader = response.body.getReader();
  try {
    return await readStreamChunks(reader, signal);
  } catch (error) {
    await reader.cancel().catch(() => {});
    return mapStreamError(error);
  }
}

function classifyFetchedImage(bytes) {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      errorCode: "invalid_magic_bytes",
      message: "Downloaded image is empty.",
    };
  }
  const mimeType = sniffImageMagicBytes(bytes);
  if (mimeType) return { ok: true, bytes, mimeType };
  return isKnownUnsupportedFormat(bytes)
    ? {
        ok: false,
        errorCode: "unsupported_mime",
        message: "Only PNG, JPEG, and WebP images are supported.",
      }
    : {
        ok: false,
        errorCode: "invalid_magic_bytes",
        message:
          "Downloaded bytes do not match a valid PNG, JPEG, or WebP image.",
      };
}

/** Fetches a bounded PNG/JPEG/WebP image from a validated OpenAI file URL. */
export async function fetchBoundedImage(
  rawUrl,
  env = {},
  fetchImpl = fetch,
  options = {},
) {
  const validation = validateFileDownloadUrl(rawUrl, env);
  if (!validation.ok) return validation;
  if (options.signal?.aborted) {
    return {
      ok: false,
      errorCode: "fetch_failed",
      message: "Image fetch was cancelled.",
    };
  }

  const { signal, cleanup } = createTimeoutSignal(
    FETCH_TIMEOUT_MS,
    options.signal,
  );
  try {
    let response;
    try {
      response = await fetchImpl(validation.url.href, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: { Accept: "image/png,image/jpeg,image/webp" },
      });
    } catch (error) {
      if (/redirect/i.test(String(error?.message))) {
        return {
          ok: false,
          errorCode: "redirect_blocked",
          message: "Redirects are not permitted when downloading chat images.",
        };
      }
      return mapStreamError(error);
    }

    if (
      response.type === "opaqueredirect" ||
      response.redirected === true ||
      (response.status >= 300 && response.status < 400)
    ) {
      await response.body?.cancel?.().catch(() => {});
      return {
        ok: false,
        errorCode: "redirect_blocked",
        message: "Redirects are not permitted when downloading chat images.",
      };
    }

    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      return {
        ok: false,
        errorCode: "fetch_failed",
        message: "Could not download the image from ChatGPT.",
      };
    }

    const read = await readBoundedBytes(response, signal);
    return read.ok ? classifyFetchedImage(read.bytes) : read;
  } finally {
    cleanup();
  }
}

/** Display-only file name sanitizer: strips control chars, slashes, trims, clamps to 120 chars. */
export function sanitiseFileName(name) {
  if (typeof name !== "string") return undefined;
  let out = "";
  for (const ch of name) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 || ch === "/" || ch === "\\" ? " " : ch;
  }
  const cleaned = out.replace(/\s+/g, " ").trim().slice(0, 120).trim();
  return cleaned || undefined;
}
