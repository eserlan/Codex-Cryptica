import {
  ENTITY_IMAGE_PROVENANCE_KINDS,
  ENTITY_IMAGE_VISIBILITIES,
  type EntityImageMimeType,
  type EntityImageProvenanceKind,
  type EntityImageVisibility,
} from "./entity-image";

export const IMAGE_TRANSFER_TTL_MS = 10 * 60 * 1000;
export const MAX_IMAGE_TRANSFER_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_TRANSFER_STORED_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_TRANSFER_PIXELS = 25_000_000;
export const MAX_IMAGE_TRANSFER_EDGE_PX = 8_192;
export const MAX_CONCURRENT_IMAGE_TRANSFERS = 8;

export const ACCEPTED_IMAGE_TRANSFER_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
export type AcceptedImageTransferMimeType =
  (typeof ACCEPTED_IMAGE_TRANSFER_MIME_TYPES)[number];

export const IMAGE_TRANSFER_ROLES = [
  "portrait",
  "exterior",
  "interior",
  "floorplan",
  "handout",
  "other",
] as const;
export type ImageTransferRole = (typeof IMAGE_TRANSFER_ROLES)[number];

export const IMAGE_TRANSFER_INTENTS = ["add", "replace"] as const;
export type ImageTransferIntent = (typeof IMAGE_TRANSFER_INTENTS)[number];

export const IMAGE_TRANSFER_STATES = [
  "awaiting_upload",
  "validating",
  "ready",
  "consumed",
  "expired",
  "cancelled",
  "failed",
] as const;
export type ImageTransferState = (typeof IMAGE_TRANSFER_STATES)[number];

export const IMAGE_TRANSFER_ERROR_CODES = [
  "invalid_magic_bytes",
  "unsupported_mime",
  "too_large",
  "too_many_pixels",
  "decode_failed",
  "converted_exceeds_backup_limit",
] as const;
export type ImageTransferErrorCode =
  (typeof IMAGE_TRANSFER_ERROR_CODES)[number];

const CONTROL_CHAR_RE = /[\r\n\0]/;
const TARGET_IMAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const RELAY_TRANSFER_ID_RE = /^tr_[0-9a-f]{32}$/;
export const RELAY_TRANSFER_TOKEN_RE = /^[0-9a-f]{64}$/;

export const requestImageTransferTool = {
  name: "request_image_transfer",
  description:
    "Transfer or request a PNG, JPEG, or WebP image for an entity in Codex Cryptica without base64 in chat. When the user attached or generated an image in chat, pass it in `file` for direct transfer: this requires explicit user consent in Codex Cryptica (Settings -> AI) and the Codex Cryptica tab open in front, and temporarily fetches and holds the bytes in Codex Cryptica's Cloudflare relay memory for up to 120 seconds for a single-use pull. Otherwise omit `file` to open a 10-minute browser-local handoff session where bytes never leave the browser, and poll get_image_transfer_status.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  _meta: {
    "openai/fileParams": ["file"],
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["requestId", "entityId", "intent"],
    properties: {
      requestId: { type: "string", minLength: 1, maxLength: 300 },
      entityId: { type: "string", minLength: 1, maxLength: 300 },
      intent: { type: "string", enum: [...IMAGE_TRANSFER_INTENTS] },
      targetImageId: { type: "string", minLength: 1, maxLength: 64 },
      roleHint: { type: "string", enum: [...IMAGE_TRANSFER_ROLES] },
      labelHint: { type: "string", minLength: 1, maxLength: 120 },
      file: {
        type: "object",
        required: ["download_url", "file_id"],
        properties: {
          download_url: { type: "string" },
          file_id: { type: "string" },
          mime_type: { type: "string" },
          file_name: { type: "string" },
        },
      },
    },
  },
} as const;

export const getImageTransferStatusTool = {
  name: "get_image_transfer_status",
  description:
    "Check the status of a local image handoff session opened by request_image_transfer. Returns transferState (awaiting_upload, validating, ready, consumed, expired, cancelled, or failed) and validated asset metadata (mimeType, bytes, width, height, sourceSha256) once ready—never raw bytes or base64.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["transferId"],
    properties: {
      transferId: { type: "string", minLength: 1, maxLength: 128 },
    },
  },
} as const;

export const imageTransferReadTools = [getImageTransferStatusTool];
export const imageTransferWriteTools = [requestImageTransferTool];
export const imageTransferTools = [
  requestImageTransferTool,
  getImageTransferStatusTool,
];

export const addEntityImageTool = {
  name: "add_entity_image",
  description:
    "Attach a validated 'ready' local image transfer (intent: 'add') to an entity in the active Codex Cryptica vault. Requires expectedImageRevision from list_entity_images and a unique requestId. Defaults setAsPrimary to false (leaving existing primary image and prose intact) and visibility to the vault default (forced hidden if the parent entity is hidden from players). Never send base64, raw paths, content, internalNotes, or sourceSha256. Only outcome: 'saved' confirms persistence.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: [
      "entityId",
      "transferId",
      "expectedImageRevision",
      "requestId",
      "role",
    ],
    properties: {
      entityId: { type: "string", minLength: 1, maxLength: 300 },
      transferId: { type: "string", minLength: 1, maxLength: 128 },
      expectedImageRevision: {
        type: "string",
        pattern: "^[a-fA-F0-9]{64}$",
      },
      requestId: { type: "string", minLength: 1, maxLength: 300 },
      role: { type: "string", enum: [...IMAGE_TRANSFER_ROLES] },
      label: { type: "string", minLength: 1, maxLength: 120 },
      caption: { type: "string", maxLength: 500 },
      alt: { type: "string", maxLength: 300 },
      visibility: { type: "string", enum: [...ENTITY_IMAGE_VISIBILITIES] },
      setAsPrimary: { type: "boolean" },
      provenance: {
        type: "object",
        additionalProperties: false,
        required: ["kind"],
        properties: {
          kind: { type: "string", enum: [...ENTITY_IMAGE_PROVENANCE_KINDS] },
          sourceUrl: { type: "string", maxLength: 2048 },
          sourceLabel: { type: "string", maxLength: 200 },
          creator: { type: "string", maxLength: 200 },
          license: { type: "string", maxLength: 200 },
          attribution: { type: "string", maxLength: 500 },
          generator: { type: "string", maxLength: 120 },
          generatorVersion: { type: "string", maxLength: 64 },
          seed: { type: "string", maxLength: 128 },
          modifications: { type: "string", maxLength: 500 },
        },
      },
    },
  },
} as const;

export const addImageWriteTools = [addEntityImageTool];

export interface ImageTransferRequestInput {
  requestId: string;
  entityId: string;
  intent: ImageTransferIntent;
  targetImageId?: string;
  roleHint?: ImageTransferRole;
  labelHint?: string;
}

export interface OpenAiFileParam {
  download_url: string;
  file_id: string;
  mime_type?: string;
  file_name?: string;
}

export type ParsedImageTransferRequestWithFile =
  | {
      kind: "handoff";
      request: ImageTransferRequestInput;
      fallbackReason?: "file_param_not_hydrated";
    }
  | {
      kind: "direct_file";
      request: ImageTransferRequestInput;
      file: OpenAiFileParam;
    };

export interface RelayImageTransferPayload extends ImageTransferRequestInput {
  transferId: string;
  relayTransferToken: string;
  byteLength: number;
  mimeType: AcceptedImageTransferMimeType;
  fileName?: string;
}

export interface ImageTransferStatusQueryInput {
  transferId: string;
}

export type ImageTransferCommand =
  | ({ name: "request_image_transfer" } & ImageTransferRequestInput)
  | ({ name: "get_image_transfer_status" } & ImageTransferStatusQueryInput);

export interface AddEntityImageProvenanceInput {
  kind: EntityImageProvenanceKind;
  sourceUrl?: string;
  sourceLabel?: string;
  creator?: string;
  license?: string;
  attribution?: string;
  generator?: string;
  generatorVersion?: string;
  seed?: string;
  modifications?: string;
}

export interface AddEntityImageInput {
  entityId: string;
  transferId: string;
  expectedImageRevision: string;
  requestId: string;
  role: ImageTransferRole;
  label?: string;
  caption?: string;
  alt?: string;
  visibility?: EntityImageVisibility;
  setAsPrimary?: boolean;
  provenance?: AddEntityImageProvenanceInput;
}

export type AddEntityImageErrorCode =
  | "tab_offline"
  | "transfer_not_found"
  | "transfer_expired"
  | "transfer_not_ready"
  | "scope_mismatch"
  | "intent_mismatch"
  | "capacity_exceeded"
  | "converted_exceeds_backup_limit"
  | "persistence_failed";

export type AddEntityImageOutput =
  | {
      outcome: "saved" | "stored" | "no_change";
      entityId: string;
      imageId: string;
      imageRevision: string;
      isPrimary: boolean;
      role: ImageTransferRole;
      visibility: EntityImageVisibility;
      mimeType: EntityImageMimeType;
      width: number;
      height: number;
      sourceSha256: string;
      sha256: string;
    }
  | {
      outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown";
      code?: AddEntityImageErrorCode;
      message: string;
    };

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
    value.length >= minLength &&
    value.length <= maxLength &&
    value.trim() === value &&
    value.trim().length > 0 &&
    !CONTROL_CHAR_RE.test(value)
  );
}

const ALLOWED_REQUEST_KEYS = new Set([
  "requestId",
  "entityId",
  "intent",
  "targetImageId",
  "roleHint",
  "labelHint",
]);

function hasOnlyAllowedKeys(args: Record<string, unknown>): boolean {
  return Object.keys(args).every((key) => ALLOWED_REQUEST_KEYS.has(key));
}

function isValidTargetForIntent(
  intent: ImageTransferIntent,
  args: Record<string, unknown>,
): boolean {
  const hasTarget = Object.hasOwn(args, "targetImageId");
  if (intent === "add") return !hasTarget;
  return (
    hasTarget &&
    isCleanString(args.targetImageId, 1, 64) &&
    TARGET_IMAGE_ID_RE.test(args.targetImageId)
  );
}

function areValidHints(args: Record<string, unknown>): boolean {
  const { roleHint, labelHint } = args;
  if (
    roleHint !== undefined &&
    (typeof roleHint !== "string" ||
      !(IMAGE_TRANSFER_ROLES as readonly string[]).includes(roleHint))
  ) {
    return false;
  }
  return labelHint === undefined || isCleanString(labelHint, 1, 120);
}

/** Strictly validates arguments for `request_image_transfer`. */
export function parseImageTransferRequest(
  args: unknown,
): ImageTransferRequestInput | null {
  if (!isPlainObject(args) || !hasOnlyAllowedKeys(args)) return null;
  const { requestId, entityId, intent, targetImageId, roleHint, labelHint } =
    args;
  if (
    !isCleanString(requestId, 1, 300) ||
    !isCleanString(entityId, 1, 300) ||
    typeof intent !== "string" ||
    !(IMAGE_TRANSFER_INTENTS as readonly string[]).includes(intent)
  ) {
    return null;
  }
  const typedIntent = intent as ImageTransferIntent;
  if (!isValidTargetForIntent(typedIntent, args) || !areValidHints(args)) {
    return null;
  }
  if (JSON.stringify(JSON.stringify(args)).length > 63_000) return null;

  return {
    requestId,
    entityId,
    intent: typedIntent,
    ...(typeof targetImageId === "string" ? { targetImageId } : {}),
    ...(typeof roleHint === "string"
      ? { roleHint: roleHint as ImageTransferRole }
      : {}),
    ...(typeof labelHint === "string" ? { labelHint } : {}),
  };
}

const ALLOWED_RELAY_PAYLOAD_KEYS = new Set([
  ...ALLOWED_REQUEST_KEYS,
  "transferId",
  "relayTransferToken",
  "byteLength",
  "mimeType",
  "fileName",
]);

/**
 * Parses `request_image_transfer` arguments including optional `_meta["openai/fileParams"]`
 * `file` hydration, falling back cleanly to Path B handoff if `file` is omitted or malformed.
 */
export function parseImageTransferRequestWithFile(
  args: unknown,
): ParsedImageTransferRequestWithFile | null {
  if (!isPlainObject(args)) return null;
  const hasFile = Object.hasOwn(args, "file") && args.file !== undefined;
  const baseArgs: Record<string, unknown> = {};
  for (const key of Object.keys(args)) {
    if (key !== "file") baseArgs[key] = args[key];
  }
  const request = parseImageTransferRequest(baseArgs);
  if (!request) return null;

  if (!hasFile) {
    return { kind: "handoff", request };
  }

  const rawFile = args.file;
  if (
    !isPlainObject(rawFile) ||
    !isCleanString(rawFile.download_url, 1, 16_384) ||
    !isCleanString(rawFile.file_id, 1, 512)
  ) {
    return {
      kind: "handoff",
      request,
      fallbackReason: "file_param_not_hydrated",
    };
  }

  const file: OpenAiFileParam = {
    download_url: rawFile.download_url,
    file_id: rawFile.file_id,
    ...(isCleanString(rawFile.mime_type, 1, 128)
      ? { mime_type: rawFile.mime_type }
      : {}),
    ...(isCleanString(rawFile.file_name, 1, 256)
      ? { file_name: rawFile.file_name }
      : {}),
  };
  return { kind: "direct_file", request, file };
}

/** Strictly validates the internal relay-to-browser direct image transfer command payload. */
export function parseRelayImageTransferPayload(
  args: unknown,
): RelayImageTransferPayload | null {
  if (
    !isPlainObject(args) ||
    !Object.keys(args).every((key) => ALLOWED_RELAY_PAYLOAD_KEYS.has(key))
  ) {
    return null;
  }
  const baseArgs: Record<string, unknown> = {};
  for (const key of ALLOWED_REQUEST_KEYS) {
    if (Object.hasOwn(args, key)) baseArgs[key] = args[key];
  }
  const baseRequest = parseImageTransferRequest(baseArgs);
  if (!baseRequest) return null;

  const { transferId, relayTransferToken, byteLength, mimeType, fileName } =
    args;
  if (
    typeof transferId !== "string" ||
    !RELAY_TRANSFER_ID_RE.test(transferId) ||
    typeof relayTransferToken !== "string" ||
    !RELAY_TRANSFER_TOKEN_RE.test(relayTransferToken) ||
    typeof byteLength !== "number" ||
    !Number.isInteger(byteLength) ||
    byteLength <= 0 ||
    byteLength > MAX_IMAGE_TRANSFER_INPUT_BYTES ||
    typeof mimeType !== "string" ||
    !(ACCEPTED_IMAGE_TRANSFER_MIME_TYPES as readonly string[]).includes(
      mimeType,
    )
  ) {
    return null;
  }
  if (
    fileName !== undefined &&
    (!isCleanString(fileName, 1, 120) || /[\\/]/.test(fileName))
  ) {
    return null;
  }

  return {
    ...baseRequest,
    transferId,
    relayTransferToken,
    byteLength,
    mimeType: mimeType as AcceptedImageTransferMimeType,
    ...(typeof fileName === "string" ? { fileName } : {}),
  };
}

/** Strictly validates arguments for `get_image_transfer_status`. */
export function parseImageTransferStatusQuery(
  args: unknown,
): ImageTransferStatusQueryInput | null {
  if (!isPlainObject(args)) return null;
  const keys = Object.keys(args);
  if (keys.length !== 1 || keys[0] !== "transferId") return null;
  const { transferId } = args;
  if (!isCleanString(transferId, 1, 128)) return null;
  return { transferId };
}

/** Strictly validates any image-transfer MCP tool call by name and raw arguments. */
export function parseImageTransferCommand(
  name: string,
  args: unknown,
): ImageTransferCommand | null {
  if (name === "request_image_transfer") {
    const parsed = parseImageTransferRequest(args);
    return parsed ? { name: "request_image_transfer", ...parsed } : null;
  }
  if (name === "get_image_transfer_status") {
    const parsed = parseImageTransferStatusQuery(args);
    return parsed ? { name: "get_image_transfer_status", ...parsed } : null;
  }
  return null;
}

const IMAGE_REVISION_RE = /^[a-fA-F0-9]{64}$/;

const ALLOWED_ADD_ENTITY_IMAGE_KEYS = new Set([
  "entityId",
  "transferId",
  "expectedImageRevision",
  "requestId",
  "role",
  "label",
  "caption",
  "alt",
  "visibility",
  "setAsPrimary",
  "provenance",
]);

const ALLOWED_PROVENANCE_KEYS = new Set([
  "kind",
  "sourceUrl",
  "sourceLabel",
  "creator",
  "license",
  "attribution",
  "generator",
  "generatorVersion",
  "seed",
  "modifications",
]);

const PROVENANCE_SINGLE_LINE_LIMITS: Record<string, number> = {
  sourceLabel: 200,
  creator: 200,
  license: 200,
  generator: 120,
  generatorVersion: 64,
  seed: 128,
};

const PROVENANCE_MULTI_LINE_LIMITS: Record<string, number> = {
  attribution: 500,
  modifications: 500,
};

function isBoundedText(
  value: unknown,
  maxLength: number,
  singleLine: boolean,
): value is string {
  if (typeof value !== "string" || value.length > maxLength) return false;
  if (value.includes("\0")) return false;
  if (singleLine && CONTROL_CHAR_RE.test(value)) return false;
  return true;
}

function isSafeHttpUrl(value: unknown): value is string {
  if (!isBoundedText(value, 2048, true)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function parseProvenanceTextGroup(
  raw: Record<string, unknown>,
  limits: Record<string, number>,
  singleLine: boolean,
  target: Record<string, unknown>,
): boolean {
  for (const [key, maxLength] of Object.entries(limits)) {
    const val = raw[key];
    if (val === undefined) continue;
    if (!isBoundedText(val, maxLength, singleLine)) return false;
    target[key] = val;
  }
  return true;
}

function parseAddEntityImageProvenance(
  raw: unknown,
): AddEntityImageProvenanceInput | null {
  if (!isPlainObject(raw)) return null;
  if (Object.keys(raw).some((key) => !ALLOWED_PROVENANCE_KEYS.has(key))) {
    return null;
  }
  const { kind, sourceUrl } = raw;
  const validKind =
    typeof kind === "string" &&
    (ENTITY_IMAGE_PROVENANCE_KINDS as readonly string[]).includes(kind);
  if (!validKind || (sourceUrl !== undefined && !isSafeHttpUrl(sourceUrl))) {
    return null;
  }

  const result: AddEntityImageProvenanceInput = {
    kind: kind as EntityImageProvenanceKind,
    ...(typeof sourceUrl === "string" ? { sourceUrl } : {}),
  };

  const target = result as unknown as Record<string, unknown>;
  const okSingle = parseProvenanceTextGroup(
    raw,
    PROVENANCE_SINGLE_LINE_LIMITS,
    true,
    target,
  );
  const okMulti = parseProvenanceTextGroup(
    raw,
    PROVENANCE_MULTI_LINE_LIMITS,
    false,
    target,
  );
  return okSingle && okMulti ? result : null;
}

function parseRequiredAddImageFields(
  args: Record<string, unknown>,
): Pick<
  AddEntityImageInput,
  "entityId" | "transferId" | "expectedImageRevision" | "requestId" | "role"
> | null {
  const { entityId, transferId, expectedImageRevision, requestId, role } = args;
  if (
    !isCleanString(entityId, 1, 300) ||
    !isCleanString(transferId, 1, 128) ||
    typeof expectedImageRevision !== "string" ||
    !IMAGE_REVISION_RE.test(expectedImageRevision) ||
    !isCleanString(requestId, 1, 300) ||
    typeof role !== "string" ||
    !(IMAGE_TRANSFER_ROLES as readonly string[]).includes(role)
  ) {
    return null;
  }
  return {
    entityId,
    transferId,
    expectedImageRevision,
    requestId,
    role: role as ImageTransferRole,
  };
}

function parseOptionalDisplayFields(
  args: Record<string, unknown>,
): Pick<AddEntityImageInput, "label" | "caption" | "alt"> | null {
  const { label, caption, alt } = args;
  if (label !== undefined && !isCleanString(label, 1, 120)) return null;
  if (caption !== undefined && !isBoundedText(caption, 500, false)) return null;
  if (alt !== undefined && !isBoundedText(alt, 300, true)) return null;
  return {
    ...(typeof label === "string" ? { label } : {}),
    ...(typeof caption === "string" ? { caption } : {}),
    ...(typeof alt === "string" ? { alt } : {}),
  };
}

function parseOptionalOptionFields(
  args: Record<string, unknown>,
): Pick<
  AddEntityImageInput,
  "visibility" | "setAsPrimary" | "provenance"
> | null {
  const { visibility, setAsPrimary, provenance } = args;
  const validVis =
    visibility === undefined ||
    (typeof visibility === "string" &&
      (ENTITY_IMAGE_VISIBILITIES as readonly string[]).includes(visibility));
  if (!validVis) return null;
  if (setAsPrimary !== undefined && typeof setAsPrimary !== "boolean") {
    return null;
  }
  const parsedProvenance =
    provenance !== undefined
      ? parseAddEntityImageProvenance(provenance)
      : undefined;
  if (provenance !== undefined && !parsedProvenance) return null;

  return {
    ...(typeof visibility === "string"
      ? { visibility: visibility as EntityImageVisibility }
      : {}),
    ...(typeof setAsPrimary === "boolean" ? { setAsPrimary } : {}),
    ...(parsedProvenance ? { provenance: parsedProvenance } : {}),
  };
}

/** Strictly validates arguments for `add_entity_image` (zero `content`, `internalNotes`, or `sourceSha256`). */
export function parseAddEntityImage(args: unknown): AddEntityImageInput | null {
  if (!isPlainObject(args)) return null;
  if (
    Object.keys(args).some((key) => !ALLOWED_ADD_ENTITY_IMAGE_KEYS.has(key))
  ) {
    return null;
  }
  const required = parseRequiredAddImageFields(args);
  const display = required ? parseOptionalDisplayFields(args) : null;
  const opts = display ? parseOptionalOptionFields(args) : null;
  if (!required || !display || !opts) return null;
  if (JSON.stringify(JSON.stringify(args)).length > 63_000) return null;
  return { ...required, ...display, ...opts };
}
