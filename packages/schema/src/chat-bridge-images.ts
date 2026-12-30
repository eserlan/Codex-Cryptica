import { parseExpectedVaultId } from "./chat-bridge-scope";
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

/** For tools that can replace or remove something, even if only sometimes. */
const CAN_OVERWRITE = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
} as const;

const EXPECTED_VAULT_ID_SCHEMA = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description: "Target vaultId assertion (required in multi-vault mode).",
} as const;

export const requestImageTransferTool = {
  name: "request_image_transfer",
  description:
    "Transfer or request a PNG, JPEG, or WebP image for an entity in Codex Cryptica without base64 in chat. When the user attached or generated an image in chat, pass it in `file` for direct transfer: this requires a connection that includes images and the Codex Cryptica tab open in front, and temporarily fetches and holds the bytes in Codex Cryptica's Cloudflare relay memory for up to 120 seconds for a single-use pull. Otherwise omit `file` to open a 10-minute browser-local handoff session where bytes never leave the browser, and poll get_image_transfer_status.",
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
      expectedVaultId: EXPECTED_VAULT_ID_SCHEMA,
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

const PROVENANCE_INPUT_PROPERTIES = {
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
} as const;

const PROVENANCE_INPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind"],
  properties: PROVENANCE_INPUT_PROPERTIES,
} as const;

export const addEntityImageTool = {
  name: "add_entity_image",
  description:
    "Attach a validated 'ready' local image transfer (intent: 'add') to an entity in the active Codex Cryptica vault. Requires expectedImageRevision from list_entity_images and a unique requestId. Defaults setAsPrimary to false (leaving existing primary image and prose intact) and visibility to the vault default (forced hidden if the parent entity is hidden from players). Never send base64, raw paths, content, internalNotes, or sourceSha256. Only outcome: 'saved' confirms persistence.",
  // With setAsPrimary it replaces the main image.
  annotations: CAN_OVERWRITE,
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
        pattern: "^(?:[a-fA-F0-9]{64}|v2:[a-fA-F0-9]{16}:[a-fA-F0-9]{64})$",
      },
      requestId: { type: "string", minLength: 1, maxLength: 300 },
      expectedVaultId: EXPECTED_VAULT_ID_SCHEMA,
      role: { type: "string", enum: [...IMAGE_TRANSFER_ROLES] },
      label: { type: "string", minLength: 1, maxLength: 120 },
      caption: { type: "string", maxLength: 500 },
      alt: { type: "string", maxLength: 300 },
      visibility: { type: "string", enum: [...ENTITY_IMAGE_VISIBILITIES] },
      setAsPrimary: { type: "boolean" },
      provenance: PROVENANCE_INPUT_SCHEMA,
    },
  },
} as const;

export const updateEntityImageTool = {
  name: "update_entity_image",
  description:
    "Update metadata on an existing entity image attachment (by stable imageId, including 'legacy-primary'), or atomically replace its bytes using a 'ready' transferId requested with intent: 'replace' and matching targetImageId. Requires expectedImageRevision from list_entity_images and a unique requestId. Pass null for label, caption, or alt to clear them. Never send base64, raw paths, content, internalNotes, or sourceSha256. On byte replacement, old provenance is never copied onto new bytes (resets to 'unknown' when provenance is omitted). To remove a cover/attachment, call detach_entity_image rather than setAsPrimary: false.",
  annotations: CAN_OVERWRITE,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["entityId", "imageId", "expectedImageRevision", "requestId"],
    properties: {
      entityId: { type: "string", minLength: 1, maxLength: 300 },
      imageId: { type: "string", minLength: 1, maxLength: 64 },
      expectedImageRevision: {
        type: "string",
        pattern: "^(?:[a-fA-F0-9]{64}|v2:[a-fA-F0-9]{16}:[a-fA-F0-9]{64})$",
      },
      requestId: { type: "string", minLength: 1, maxLength: 300 },
      expectedVaultId: EXPECTED_VAULT_ID_SCHEMA,
      transferId: { type: "string", minLength: 1, maxLength: 128 },
      role: { type: "string", enum: [...IMAGE_TRANSFER_ROLES] },
      label: { type: ["string", "null"], minLength: 1, maxLength: 120 },
      caption: { type: ["string", "null"], maxLength: 500 },
      alt: { type: ["string", "null"], maxLength: 300 },
      visibility: { type: "string", enum: [...ENTITY_IMAGE_VISIBILITIES] },
      setAsPrimary: { type: "boolean" },
      clearProvenance: { type: "boolean" },
      provenance: PROVENANCE_INPUT_SCHEMA,
    },
  },
} as const;

export const detachEntityImageTool = {
  name: "detach_entity_image",
  description:
    "Unlink an image attachment (by stable imageId, including 'legacy-primary') from an entity in the active Codex Cryptica vault. Requires expectedImageRevision from list_entity_images and a unique requestId. Retains all vault image files on disk, leaves prose and other attachments intact, and clears primary cover fields if the detached image was primary without silently promoting another attachment.",
  annotations: CAN_OVERWRITE,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["entityId", "imageId", "expectedImageRevision", "requestId"],
    properties: {
      entityId: { type: "string", minLength: 1, maxLength: 300 },
      imageId: { type: "string", minLength: 1, maxLength: 64 },
      expectedImageRevision: {
        type: "string",
        pattern: "^(?:[a-fA-F0-9]{64}|v2:[a-fA-F0-9]{16}:[a-fA-F0-9]{64})$",
      },
      requestId: { type: "string", minLength: 1, maxLength: 300 },
      expectedVaultId: EXPECTED_VAULT_ID_SCHEMA,
    },
  },
} as const;

export const addImageWriteTools = [addEntityImageTool];
export const imageManageWriteTools = [
  updateEntityImageTool,
  detachEntityImageTool,
];

export interface ImageTransferRequestInput {
  requestId: string;
  entityId: string;
  intent: ImageTransferIntent;
  targetImageId?: string;
  roleHint?: ImageTransferRole;
  labelHint?: string;
  expectedVaultId?: string;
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
  vaultId?: string;
  grantId?: string;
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
  expectedVaultId?: string;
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

export type EntityImageMutationErrorCode =
  | AddEntityImageErrorCode
  | "image_not_found";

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

export interface UpdateEntityImageInput {
  entityId: string;
  imageId: string;
  expectedImageRevision: string;
  requestId: string;
  expectedVaultId?: string;
  transferId?: string;
  role?: ImageTransferRole;
  label?: string | null;
  caption?: string | null;
  alt?: string | null;
  visibility?: EntityImageVisibility;
  setAsPrimary?: true;
  clearProvenance?: boolean;
  provenance?: AddEntityImageProvenanceInput;
}

export type UpdateEntityImageOutput =
  | {
      outcome: "saved" | "stored" | "no_change";
      entityId: string;
      imageId: string;
      imageRevision: string;
      replacedBytes: boolean;
      provenanceReset?: boolean;
      isPrimary: boolean;
      role: ImageTransferRole;
      visibility: EntityImageVisibility;
      mimeType?: EntityImageMimeType;
      width?: number;
      height?: number;
      sourceSha256?: string;
      sha256?: string;
      message?: string;
    }
  | {
      outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown";
      code?: EntityImageMutationErrorCode;
      message: string;
    };

export interface DetachEntityImageInput {
  entityId: string;
  imageId: string;
  expectedImageRevision: string;
  requestId: string;
  expectedVaultId?: string;
}

export type DetachEntityImageOutput =
  | {
      outcome: "saved" | "stored" | "no_change";
      entityId: string;
      detachedImageId: string;
      clearedPrimary: boolean;
      imageRevision: string;
      remainingCount: number;
    }
  | {
      outcome: "invalid" | "conflict" | "editing" | "unavailable" | "unknown";
      code?: EntityImageMutationErrorCode;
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
  "expectedVaultId",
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
  const expectedVaultId =
    args.expectedVaultId !== undefined
      ? parseExpectedVaultId(args.expectedVaultId)
      : undefined;
  if (args.expectedVaultId !== undefined && expectedVaultId === null) {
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
    ...(typeof expectedVaultId === "string" ? { expectedVaultId } : {}),
  };
}

const ALLOWED_RELAY_PAYLOAD_KEYS = new Set([
  ...ALLOWED_REQUEST_KEYS,
  "transferId",
  "relayTransferToken",
  "byteLength",
  "mimeType",
  "fileName",
  "vaultId",
  "grantId",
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

function isValidRelayByteLength(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_IMAGE_TRANSFER_INPUT_BYTES
  );
}

function isAcceptedImageMimeType(
  value: unknown,
): value is AcceptedImageTransferMimeType {
  return (
    typeof value === "string" &&
    (ACCEPTED_IMAGE_TRANSFER_MIME_TYPES as readonly string[]).includes(value)
  );
}

function parseRelayTransferMetadata(args: Record<string, unknown>): {
  transferId: string;
  relayTransferToken: string;
  byteLength: number;
  mimeType: AcceptedImageTransferMimeType;
} | null {
  const { transferId, relayTransferToken, byteLength, mimeType } = args;
  if (
    typeof transferId !== "string" ||
    !RELAY_TRANSFER_ID_RE.test(transferId)
  ) {
    return null;
  }
  if (
    typeof relayTransferToken !== "string" ||
    !RELAY_TRANSFER_TOKEN_RE.test(relayTransferToken)
  ) {
    return null;
  }
  if (
    !isValidRelayByteLength(byteLength) ||
    !isAcceptedImageMimeType(mimeType)
  ) {
    return null;
  }
  return { transferId, relayTransferToken, byteLength, mimeType };
}

function parseOptionalRelayVaultField(
  value: unknown,
): string | undefined | null {
  return value !== undefined ? parseExpectedVaultId(value) : undefined;
}

function parseOptionalRelayFields(args: Record<string, unknown>): {
  fileName?: string;
  vaultId?: string;
  grantId?: string;
} | null {
  const { fileName } = args;
  if (
    fileName !== undefined &&
    (!isCleanString(fileName, 1, 120) || /[\\/]/.test(fileName))
  ) {
    return null;
  }
  const vaultId = parseOptionalRelayVaultField(args.vaultId);
  if (vaultId === null) return null;
  const grantId = parseOptionalRelayVaultField(args.grantId);
  if (grantId === null) return null;
  return {
    ...(typeof fileName === "string" ? { fileName } : {}),
    ...(typeof vaultId === "string" ? { vaultId } : {}),
    ...(typeof grantId === "string" ? { grantId } : {}),
  };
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
  const meta = parseRelayTransferMetadata(args);
  if (!meta) return null;
  const optional = parseOptionalRelayFields(args);
  if (!optional) return null;

  return {
    ...baseRequest,
    ...meta,
    ...optional,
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

const IMAGE_REVISION_RE =
  /^(?:[a-fA-F0-9]{64}|v2:[a-fA-F0-9]{16}:[a-fA-F0-9]{64})$/;

const ALLOWED_ADD_ENTITY_IMAGE_KEYS = new Set([
  "entityId",
  "transferId",
  "expectedImageRevision",
  "requestId",
  "expectedVaultId",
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

/** Shared strict provenance parser used by `add_entity_image` and `update_entity_image` (forbids `internalNotes` and `sourceSha256`). */
export function parseProvenanceInput(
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
  | "entityId"
  | "transferId"
  | "expectedImageRevision"
  | "requestId"
  | "expectedVaultId"
  | "role"
> | null {
  const {
    entityId,
    transferId,
    expectedImageRevision,
    requestId,
    expectedVaultId,
    role,
  } = args;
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
  const parsedVaultId =
    expectedVaultId !== undefined
      ? parseExpectedVaultId(expectedVaultId)
      : undefined;
  if (expectedVaultId !== undefined && parsedVaultId === null) {
    return null;
  }
  return {
    entityId,
    transferId,
    expectedImageRevision,
    requestId,
    ...(typeof parsedVaultId === "string"
      ? { expectedVaultId: parsedVaultId }
      : {}),
    role: role as ImageTransferRole,
  };
}

function isValidDisplayValue(
  value: unknown,
  allowNull: boolean,
  validate: (text: string) => boolean,
): boolean {
  if (value === undefined) return true;
  if (allowNull && value === null) return true;
  return typeof value === "string" && validate(value);
}

function parseOptionalDisplayFields(
  args: Record<string, unknown>,
  allowNull: boolean,
): {
  label?: string | null;
  caption?: string | null;
  alt?: string | null;
} | null {
  const { label, caption, alt } = args;
  const valid =
    isValidDisplayValue(label, allowNull, (v) => isCleanString(v, 1, 120)) &&
    isValidDisplayValue(caption, allowNull, (v) =>
      isBoundedText(v, 500, false),
    ) &&
    isValidDisplayValue(alt, allowNull, (v) => isBoundedText(v, 300, true));
  if (!valid) return null;
  return {
    ...(label !== undefined ? { label: label as string | null } : {}),
    ...(caption !== undefined ? { caption: caption as string | null } : {}),
    ...(alt !== undefined ? { alt: alt as string | null } : {}),
  };
}

function parseOptionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
): { ok: true; value?: T } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (
    typeof value === "string" &&
    (allowed as readonly string[]).includes(value)
  ) {
    return { ok: true, value: value as T };
  }
  return { ok: false };
}

function parseOptionalOptionFields(
  args: Record<string, unknown>,
): Pick<
  AddEntityImageInput,
  "visibility" | "setAsPrimary" | "provenance"
> | null {
  const vis = parseOptionalEnum(args.visibility, ENTITY_IMAGE_VISIBILITIES);
  if (!vis.ok) return null;
  if (
    args.setAsPrimary !== undefined &&
    typeof args.setAsPrimary !== "boolean"
  ) {
    return null;
  }
  const parsedProvenance =
    args.provenance !== undefined
      ? parseProvenanceInput(args.provenance)
      : undefined;
  if (args.provenance !== undefined && !parsedProvenance) return null;

  return {
    ...(vis.value ? { visibility: vis.value } : {}),
    ...(typeof args.setAsPrimary === "boolean"
      ? { setAsPrimary: args.setAsPrimary }
      : {}),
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
  const display = required
    ? (parseOptionalDisplayFields(args, false) as Pick<
        AddEntityImageInput,
        "label" | "caption" | "alt"
      > | null)
    : null;
  const opts = display ? parseOptionalOptionFields(args) : null;
  if (!required || !display || !opts) return null;
  if (JSON.stringify(JSON.stringify(args)).length > 63_000) return null;
  return { ...required, ...display, ...opts };
}

const ALLOWED_DETACH_ENTITY_IMAGE_KEYS = new Set([
  "entityId",
  "imageId",
  "expectedImageRevision",
  "requestId",
  "expectedVaultId",
]);

const ALLOWED_UPDATE_ENTITY_IMAGE_KEYS = new Set([
  ...ALLOWED_DETACH_ENTITY_IMAGE_KEYS,
  "transferId",
  "role",
  "label",
  "caption",
  "alt",
  "visibility",
  "setAsPrimary",
  "clearProvenance",
  "provenance",
]);

function parseImageTargetFields(
  args: Record<string, unknown>,
): DetachEntityImageInput | null {
  const {
    entityId,
    imageId,
    expectedImageRevision,
    requestId,
    expectedVaultId,
  } = args;
  if (
    !isCleanString(entityId, 1, 300) ||
    !isCleanString(imageId, 1, 64) ||
    !TARGET_IMAGE_ID_RE.test(imageId) ||
    typeof expectedImageRevision !== "string" ||
    !IMAGE_REVISION_RE.test(expectedImageRevision) ||
    !isCleanString(requestId, 1, 300)
  ) {
    return null;
  }
  const parsedVaultId =
    expectedVaultId !== undefined
      ? parseExpectedVaultId(expectedVaultId)
      : undefined;
  if (expectedVaultId !== undefined && parsedVaultId === null) {
    return null;
  }
  return {
    entityId,
    imageId,
    expectedImageRevision,
    requestId,
    ...(typeof parsedVaultId === "string"
      ? { expectedVaultId: parsedVaultId }
      : {}),
  };
}

function parseUpdateProvenanceOpts(args: Record<string, unknown>):
  | {
      ok: true;
      clearProvenance?: boolean;
      provenance?: AddEntityImageProvenanceInput;
    }
  | { ok: false } {
  const { clearProvenance, provenance } = args;
  if (clearProvenance !== undefined && typeof clearProvenance !== "boolean") {
    return { ok: false };
  }
  const parsedProvenance =
    provenance !== undefined ? parseProvenanceInput(provenance) : undefined;
  if (provenance !== undefined && !parsedProvenance) return { ok: false };
  if (clearProvenance === true && parsedProvenance) return { ok: false };
  return {
    ok: true,
    ...(typeof clearProvenance === "boolean" ? { clearProvenance } : {}),
    ...(parsedProvenance ? { provenance: parsedProvenance } : {}),
  };
}

function parseUpdateOptionFields(
  args: Record<string, unknown>,
): Omit<
  UpdateEntityImageInput,
  keyof DetachEntityImageInput | "label" | "caption" | "alt"
> | null {
  const { transferId, setAsPrimary } = args;
  const role = parseOptionalEnum(args.role, IMAGE_TRANSFER_ROLES);
  const visibility = parseOptionalEnum(
    args.visibility,
    ENTITY_IMAGE_VISIBILITIES,
  );
  const prov = parseUpdateProvenanceOpts(args);
  const transferOk =
    transferId === undefined || isCleanString(transferId, 1, 128);
  const primaryOk = setAsPrimary === undefined || setAsPrimary === true;
  if (!transferOk || !primaryOk || !role.ok || !visibility.ok || !prov.ok) {
    return null;
  }

  const out: Omit<
    UpdateEntityImageInput,
    keyof DetachEntityImageInput | "label" | "caption" | "alt"
  > = {};
  if (typeof transferId === "string") out.transferId = transferId;
  if (role.value) out.role = role.value;
  if (visibility.value) out.visibility = visibility.value;
  if (setAsPrimary === true) out.setAsPrimary = true;
  if (prov.clearProvenance !== undefined) {
    out.clearProvenance = prov.clearProvenance;
  }
  if (prov.provenance) out.provenance = prov.provenance;
  return out;
}

/** Strictly validates arguments for `update_entity_image` (zero `content`, `internalNotes`, `sourceSha256`, `setAsPrimary: false`, or no-op payloads). */
export function parseUpdateEntityImage(
  args: unknown,
): UpdateEntityImageInput | null {
  if (!isPlainObject(args)) return null;
  if (
    Object.keys(args).some((key) => !ALLOWED_UPDATE_ENTITY_IMAGE_KEYS.has(key))
  ) {
    return null;
  }
  const target = parseImageTargetFields(args);
  const display = target ? parseOptionalDisplayFields(args, true) : null;
  const opts = display ? parseUpdateOptionFields(args) : null;
  if (!target || !display || !opts) return null;

  const hasMutation =
    opts.transferId !== undefined ||
    opts.role !== undefined ||
    display.label !== undefined ||
    display.caption !== undefined ||
    display.alt !== undefined ||
    opts.visibility !== undefined ||
    opts.setAsPrimary === true ||
    opts.provenance !== undefined ||
    opts.clearProvenance === true;
  if (!hasMutation) return null;
  if (JSON.stringify(JSON.stringify(args)).length > 63_000) return null;

  return { ...target, ...display, ...opts };
}

/** Strictly validates arguments for `detach_entity_image`. */
export function parseDetachEntityImage(
  args: unknown,
): DetachEntityImageInput | null {
  if (!isPlainObject(args)) return null;
  if (
    Object.keys(args).some((key) => !ALLOWED_DETACH_ENTITY_IMAGE_KEYS.has(key))
  ) {
    return null;
  }
  const target = parseImageTargetFields(args);
  if (!target) return null;
  if (JSON.stringify(JSON.stringify(args)).length > 63_000) return null;
  return target;
}
