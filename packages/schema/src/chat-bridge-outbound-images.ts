import { parseExpectedVaultId } from "./chat-bridge-scope";

export const MAX_IMAGE_PREVIEW_EDGE_PX = 512;
export const MAX_IMAGE_PREVIEW_RAW_BYTES = 32 * 1024;
export const MAX_IMAGE_PREVIEW_BASE64_CHARS = 44_000;
export const MAX_RESOURCE_EXPORT_RAW_BYTES = 48 * 1024;
export const MAX_OUTBOUND_EXPORT_RAW_BYTES = 10 * 1024 * 1024;
export const RELAY_EXPORT_TTL_MS = 120_000;

export const RELAY_EXPORT_ID_RE = /^ex_[0-9a-f]{32}_[0-9a-f]{32}$/;
export const RELAY_EXPORT_TOKEN_RE = /^[0-9a-f]{64}$/;
const TARGET_IMAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const CONTROL_CHAR_RE = /[\r\n\0]/;

export const PREVIEW_IMAGE_MIME_TYPES = ["image/jpeg", "image/webp"] as const;
export type PreviewImageMimeType = (typeof PREVIEW_IMAGE_MIME_TYPES)[number];

export const EXPORT_ENTITY_IMAGE_MODES = ["url", "resource"] as const;
export type ExportEntityImageMode = (typeof EXPORT_ENTITY_IMAGE_MODES)[number];

export const OUTBOUND_IMAGE_ERROR_CODES = [
  "consent_required",
  "tab_offline",
  "invalid_image_source",
  "unsupported_mime",
  "invalid_magic_bytes",
  "too_large",
  "too_large_for_resource",
  "preview_too_large",
  "transfer_busy",
  "not_found",
  "unavailable",
] as const;
export type OutboundImageErrorCode =
  (typeof OUTBOUND_IMAGE_ERROR_CODES)[number];

export const getEntityImagePreviewTool = {
  name: "get_entity_image_preview",
  title: "View entry image",
  description:
    "Retrieve a small visual preview (<= 512 px max edge, <= 32 KiB JPEG/WebP) of an existing entity image attachment as an MCP image content block alongside safe attachment metadata. Requires Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab). Waits up to 25 seconds for a live tab, so on a phone ask the user to switch to it briefly if it was suspended. Never emits raw OPFS paths, internalNotes, or base64 in text.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["entityId", "imageId"],
    properties: {
      entityId: {
        type: "string",
        minLength: 1,
        maxLength: 300,
        description: "Entity ID from search_entities or get_entity.",
      },
      imageId: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$",
        description:
          "Stable attachment ID from list_entity_images (including 'legacy-primary').",
      },
    },
  },
} as const;

export const exportEntityImageTool = {
  name: "export_entity_image",
  title: "Export entry image",
  description:
    "Export an existing vault-local PNG, JPEG, or WebP entity image attachment. Requires Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab). Waits up to 25 seconds for a live tab, so on a phone ask the user to switch to it briefly if it was suspended. Default mode 'url' stages bytes ephemerally in Cloudflare relay memory for up to 120 seconds and returns a single-use HTTPS downloadUrl and resource_link. Mode 'resource' returns an embedded MCP resource blob for small images <= 48 KiB.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["entityId", "imageId"],
    properties: {
      entityId: {
        type: "string",
        minLength: 1,
        maxLength: 300,
        description: "Entity ID from search_entities or get_entity.",
      },
      imageId: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$",
        description:
          "Stable attachment ID from list_entity_images (including 'legacy-primary').",
      },
      mode: {
        type: "string",
        enum: [...EXPORT_ENTITY_IMAGE_MODES],
        description:
          "Export delivery mode: 'url' (default, single-use temporary download link up to 10 MiB) or 'resource' (embedded blob up to 48 KiB).",
      },
    },
  },
} as const;

export const outboundImageReadTools = [
  getEntityImagePreviewTool,
  exportEntityImageTool,
];

export interface GetEntityImagePreviewInput {
  entityId: string;
  imageId: string;
}

export interface ExportEntityImageInput {
  entityId: string;
  imageId: string;
  mode: ExportEntityImageMode;
}

export interface StageEntityImageExportInput {
  entityId: string;
  imageId: string;
  exportId: string;
  uploadToken: string;
  mode: ExportEntityImageMode;
  vaultId?: string;
  grantId?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isCleanString(
  value: unknown,
  minLength: number,
  maxLength: number,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length >= minLength &&
    value.length <= maxLength &&
    !CONTROL_CHAR_RE.test(value)
  );
}

function parseTargetIds(
  args: Record<string, unknown>,
): GetEntityImagePreviewInput | null {
  const { entityId, imageId } = args;
  if (
    !isCleanString(entityId, 1, 300) ||
    !isCleanString(imageId, 1, 64) ||
    !TARGET_IMAGE_ID_RE.test(imageId)
  ) {
    return null;
  }
  return { entityId, imageId };
}

const PREVIEW_ALLOWED_KEYS = new Set(["entityId", "imageId"]);
const EXPORT_ALLOWED_KEYS = new Set(["entityId", "imageId", "mode"]);
const STAGE_ALLOWED_KEYS = new Set([
  "entityId",
  "imageId",
  "exportId",
  "uploadToken",
  "mode",
  "vaultId",
  "grantId",
]);

/** Strictly validates arguments for `get_entity_image_preview`. */
export function parseGetEntityImagePreview(
  args: unknown,
): GetEntityImagePreviewInput | null {
  if (!isPlainObject(args)) return null;
  if (Object.keys(args).some((key) => !PREVIEW_ALLOWED_KEYS.has(key))) {
    return null;
  }
  return parseTargetIds(args);
}

/** Strictly validates arguments for `export_entity_image`, defaulting `mode` to `"url"`. */
export function parseExportEntityImage(
  args: unknown,
): ExportEntityImageInput | null {
  if (!isPlainObject(args)) return null;
  if (Object.keys(args).some((key) => !EXPORT_ALLOWED_KEYS.has(key))) {
    return null;
  }
  const target = parseTargetIds(args);
  if (!target) return null;
  if (args.mode === undefined) {
    return { ...target, mode: "url" };
  }
  if (
    typeof args.mode !== "string" ||
    !(EXPORT_ENTITY_IMAGE_MODES as readonly string[]).includes(args.mode)
  ) {
    return null;
  }
  return { ...target, mode: args.mode as ExportEntityImageMode };
}

/** Strictly validates relay-to-browser `stage_entity_image_export` payloads. */
export function parseStageEntityImageExport(
  args: unknown,
): StageEntityImageExportInput | null {
  if (!isPlainObject(args)) return null;
  if (Object.keys(args).some((key) => !STAGE_ALLOWED_KEYS.has(key))) {
    return null;
  }
  const target = parseTargetIds(args);
  if (!target) return null;
  const { exportId, uploadToken, mode } = args;
  if (
    typeof exportId !== "string" ||
    !RELAY_EXPORT_ID_RE.test(exportId) ||
    typeof uploadToken !== "string" ||
    !RELAY_EXPORT_TOKEN_RE.test(uploadToken) ||
    typeof mode !== "string" ||
    !(EXPORT_ENTITY_IMAGE_MODES as readonly string[]).includes(mode)
  ) {
    return null;
  }
  const vaultId =
    args.vaultId !== undefined ? parseExpectedVaultId(args.vaultId) : undefined;
  if (args.vaultId !== undefined && vaultId === null) return null;
  const grantId =
    args.grantId !== undefined ? parseExpectedVaultId(args.grantId) : undefined;
  if (args.grantId !== undefined && grantId === null) return null;
  return {
    ...target,
    exportId,
    uploadToken,
    mode: mode as ExportEntityImageMode,
    ...(typeof vaultId === "string" ? { vaultId } : {}),
    ...(typeof grantId === "string" ? { grantId } : {}),
  };
}
