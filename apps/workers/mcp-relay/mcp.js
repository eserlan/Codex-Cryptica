import { creationTools, parseCreation } from "schema/src/chat-bridge-creation";
import {
  addImageWriteTools,
  imageManageWriteTools,
  imageTransferReadTools,
  imageTransferWriteTools,
  parseAddEntityImage,
  parseDetachEntityImage,
  parseImageTransferRequestWithFile,
  parseImageTransferStatusQuery,
  parseUpdateEntityImage,
} from "schema/src/chat-bridge-images";
import {
  MAX_IMAGE_PREVIEW_BASE64_CHARS,
  MAX_IMAGE_PREVIEW_RAW_BYTES,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  outboundImageReadTools,
  parseExportEntityImage,
  parseGetEntityImagePreview,
  PREVIEW_IMAGE_MIME_TYPES,
} from "schema/src/chat-bridge-outbound-images";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
} from "schema/src/labels";
import {
  GET_VAULT_CONTEXT_TOOL_NAME,
  getVaultContextTool,
  VAULT_CONTEXT_TOOL_NAMES,
  vaultContextTools,
} from "schema/src/chat-bridge-vaults";
import { readDiagnosticHeaders } from "./client-meta.js";
import { isMultiVaultEnabled } from "./grants.js";
import { fillIn } from "./fill-in.js";
import { overToolLimit } from "./limits.js";
import {
  takeVaultField,
  withExportVaultField,
  withVaultField,
} from "./vault-field.js";
import { PAUSED, PAUSED_MESSAGE } from "./paused.js";
import { dispatchVaultContextTool } from "./vaults.js";
import { handleGetVaultContextTool } from "./vault-context-discovery.js";
import {
  updateTool,
  encodeEdit,
  patchFieldTool,
  encodeFieldPatch,
  updateLabelsTool,
  encodeLabelEdit,
  updateAliasesTool,
  encodeAliasEdit,
} from "./update.js";
import { moveEntityTool, encodeMove } from "./move.js";
import {
  relationshipEncoders,
  relationshipReadTools,
  relationshipWriteTools,
} from "./relationship-tools.js";
import {
  encodeMapRead,
  encodeSetMapImage,
  isMapRead,
  MAP_EXPORT,
  MAP_PREVIEW,
  mapReadTools,
  mapWriteTools,
} from "./maps.js";
import { sanitiseFileName, validateFileDownloadUrl } from "./image-fetch.js";
import {
  diagnosticsReadTools,
  encodeDiagnosticArgument,
} from "./diagnostics-tools.js";
import { subgraphReadTools, encodeSubgraphArgument } from "./subgraph-tools.js";
import {
  buildPreviewUiResultFields,
  listUiResources,
  MCP_UI_EXTENSION_CAPABILITY,
  readUiResource,
  withImageViewerMeta,
} from "./image-viewer-ui.js";
import {
  directTransferThrough,
  outboundExportThrough,
  outboundPreviewThrough,
  readThrough,
  resolveScopeThrough,
} from "./relay.js";
// Entry IDs come from titles, so they can be long.
const MAX_ARGUMENT_CHARS = 300;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const MAX_CONNECTIONS_BOUND = 100_000;
const searchEntitiesTool = {
  name: "search_entities",
  title: "Search entries",
  description:
    "Search or audit the connected Codex Cryptica vault by text query, labels, entity type, graph connectivity predicates (minConnections, maxConnections, connectionTypes, connectedTo, connectionDirection, includeContainment, countMode), missing-field predicates (missingDescription, missingSummary, missingImage, missingLabels, incomplete), and draftPolicy ('exclude', 'include', 'only'). Matches canonical titles and normalised aliases (including short aliases), returning normalised aliases and optional aliasesOmitted on each item. Exact title/alias matches include matchedBy ('title' or 'alias') and matchedAlias; when multiple distinct entities match the exact query in the filtered scope, ambiguousMatch: true (and ambiguousCount on structured responses) is set without suppressing results. Supports labelMatch ('all' default, or 'any'), includeConnectionCount (attaches connectionCount: { inbound, outbound, total }), and pagination with limit and cursor. Calling with only query returns a bare array; calling with structured filters returns { results, truncated, totalMatches?, nextCursor?, ambiguousMatch?, ambiguousCount? }. gmOnlyExcerpt and entries marked hiddenFromPlayers are secrets the players must not learn.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        maxLength: MAX_ARGUMENT_CHARS,
        description:
          "Optional search text (max 300 chars). Required unless labels, type, graph predicates, missing-field predicates, or draftPolicy='only' is provided.",
      },
      labels: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "string",
          minLength: 1,
          maxLength: MAX_ENTITY_LABEL_CHARS,
        },
        description:
          "Filter to entities carrying these labels (1-20 normalised labels).",
      },
      labelMatch: {
        type: "string",
        enum: ["all", "any"],
        description:
          "How labels must match: 'all' (default) requires every label; 'any' requires at least one. Only valid when labels is provided.",
      },
      type: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Optional case-insensitive entity type filter.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description: "Maximum number of results per page (1-50, default 10).",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$",
        description:
          "Pagination cursor from a previous search_entities response.",
      },
      minConnections: {
        type: "integer",
        minimum: 0,
        maximum: MAX_CONNECTIONS_BOUND,
        description:
          "Minimum matching connection count (0-100000). Must be <= maxConnections when both are set.",
      },
      maxConnections: {
        type: "integer",
        minimum: 0,
        maximum: MAX_CONNECTIONS_BOUND,
        description:
          "Maximum matching connection count (0-100000; use 0 to find orphans). Must be >= minConnections when both are set.",
      },
      connectionTypes: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "string",
          minLength: 1,
          maxLength: 64,
        },
        description:
          "Match edges whose trimmed, lowercased type is in this list (1-20 types; containment edges have type 'parent').",
      },
      connectedTo: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description:
          "Match entities connected to this exact entity ID (trimmed).",
      },
      connectionDirection: {
        type: "string",
        enum: ["incoming", "outgoing", "both"],
        description:
          "Edge direction for graph predicates ('both' default). Requires at least one graph filter.",
      },
      includeContainment: {
        type: "boolean",
        description:
          "When true, counts entity.parent links as child -> parent containment edges (type 'parent'). Requires a graph filter, includeConnectionCount: true, or incomplete.",
      },
      includeConnectionCount: {
        type: "boolean",
        description:
          "When true, attaches connectionCount: { inbound, outbound, total } to each result.",
      },
      countMode: {
        type: "string",
        enum: ["edges", "neighbors"],
        description:
          "How connections are counted: 'edges' (default) or 'neighbors' (distinct neighbour IDs). Requires a graph filter or includeConnectionCount: true.",
      },
      missingDescription: {
        type: "boolean",
        description:
          "Filter by whether summary, contentPreview, content, and lore are all empty (matches Vault Audit).",
      },
      missingSummary: {
        type: "boolean",
        description:
          "Filter by whether summary, contentPreview, and content are all empty (excludes GM lore, matching Table summaryMode).",
      },
      missingImage: {
        type: "boolean",
        description:
          "Filter by whether the entity lacks a real image (absent, empty, silhouette, or placeholder).",
      },
      missingLabels: {
        type: "boolean",
        description:
          "Filter by whether the entity has no labels (or legacy tags).",
      },
      incomplete: {
        type: "boolean",
        description:
          "Filter by whether the entity lacks a description or has 0 connections under the active containment/count settings.",
      },
      draftPolicy: {
        type: "string",
        enum: ["exclude", "include", "only"],
        description:
          "Draft handling: defaults to 'exclude' on audit/graph queries and 'include' on metadata/text queries; 'only' isolates drafts.",
      },
    },
    additionalProperties: false,
  },
};
const getEntityTool = {
  name: "get_entity",
  title: "Get entry",
  description:
    'Read one entry of the connected Codex Cryptica vault and its connections, by its ID from search_entities or from another entry\'s connections. Returns normalised, deduplicated aliases (capped at 16, with optional aliasesOmitted). parentId is the canonical parent entity ID or null at root (separate from explicit located_in connections). Direction "to" means this entry holds the relation to the other, "from" the reverse. Each link, except for what the entry is inside or contains, has its own edgeId and revision for update_relationship and delete_relationship; when connectionsOmitted is there, list_relationships has the rest. text is the entry\'s main text, which update_entity calls the content field. hasImage, imageCount, and optional hiddenImageCount summarize attached images (call list_entity_images for attachment metadata). gmOnlyLore and anything marked hiddenFromPlayers are secrets the players must not learn',
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};
const getEntityFieldTool = {
  name: "get_entity_field",
  title: "Get entry field",
  description:
    "Read one body field (content or gmOnlyLore) of an entry in bounded, lossless pages when get_entity truncates it. Start at offset 0 and follow nextCursor until hasMore is false. When complete is true (read contiguously from offset 0), the returned revision is a full-field proof accepted by update_entity for that field. gmOnlyLore and anything marked hiddenFromPlayers are secrets the players must not learn.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description: "Entity ID from search_entities or get_entity.",
      },
      field: {
        type: "string",
        enum: ["content", "gmOnlyLore"],
        description: "Which body field to read.",
      },
      offset: {
        type: "integer",
        minimum: 0,
        description:
          "Character offset to start reading from (cannot be combined with cursor).",
      },
      cursor: {
        type: "string",
        minLength: 4,
        maxLength: 512,
        pattern: "^v2:[A-Za-z0-9_-]+$",
        description:
          "Pagination cursor from a previous get_entity_field response (cannot be combined with offset).",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 32_000,
        description:
          "Maximum characters to return in this page (1-32000, default 24000).",
      },
      expectedRevision: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description:
          "Optional revision from get_entity or a prior page to reject reads if the entry changed.",
      },
    },
    required: ["id", "field"],
    additionalProperties: false,
  },
};
const listLabelsTool = {
  name: "list_labels",
  title: "List labels",
  description:
    "List the labels used across the connected Codex Cryptica vault, ordered by frequency. Returns canonical lowercase label names, entity counts, and hiddenCount when any labelled entries are hidden from players. Supports pagination with limit and cursor.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 200,
        description: "Maximum number of labels to return (1-200, default 100).",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$",
        description: "Pagination cursor from a previous list_labels response.",
      },
    },
    additionalProperties: false,
  },
};
const listEntityImagesTool = {
  name: "list_entity_images",
  title: "List entry images",
  description:
    "List safe image attachment metadata and imageRevision for one entry in the connected Codex Cryptica vault, by its ID. Returns roles, labels, captions, alt text, dimensions, MIME types, visibility, hiddenFromPlayers, and safe provenance without image bytes, base64, raw storage paths, or internal prompt notes. Supports pagination with limit and cursor.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description: "Entity ID from search_entities or get_entity.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description:
          "Maximum number of image attachments to return per page (1-50, default 20).",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$",
        description:
          "Pagination cursor from a previous list_entity_images response.",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};
const tools = [
  searchEntitiesTool,
  getEntityTool,
  ...relationshipReadTools,
  getEntityFieldTool,
  listLabelsTool,
  listEntityImagesTool,
  ...imageTransferReadTools,
  ...outboundImageReadTools,
  ...mapReadTools,
  ...diagnosticsReadTools,
  ...subgraphReadTools,
].map(withImageViewerMeta);
const text = (value) => ({ content: [{ type: "text", text: value }] });
const NOT_ANSWERING =
  "Codex Cryptica did not answer in time. The device may only just be waking up, so try this once more. If it fails again, ask the user to keep Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab).";
const TOO_MANY =
  "Too many requests are waiting. Codex Cryptica is connected, so send this again once the others are done.";
const TOO_FAST =
  "Too many requests in a short time, so this one was not carried out. Wait a minute, then send it again.";
const NO_ENTRY = "No entry with that ID, or it could not be read.";
// These take no entry ID, so a refusal says nothing about an entry. An app from
// before the tool, or before one of its arguments, refuses it like this.
const NOT_CARRIED_OUT =
  "Codex Cryptica could not carry out this request. The copy that answered may be an older version that does not support it. Ask the user to reload every open Codex Cryptica tab, and to accept the update if one is offered. Then try again.";
const VAULT_WIDE_READS = new Set([
  searchEntitiesTool.name,
  listLabelsTool.name,
  ...diagnosticsReadTools.map((t) => t.name),
  ...subgraphReadTools.map((t) => t.name),
]);
const UNAVAILABLE_MESSAGES = {
  429: TOO_MANY,
  [PAUSED]: PAUSED_MESSAGE,
};
const UNAVAILABLE_ERROR_CODES = {
  [PAUSED]: "vault_paused",
  403: "grant_revoked",
};
const unavailablePayload = (errorCode, message, envelope, diagnostics) => ({
  isError: true,
  ...text(
    JSON.stringify({
      status: "unavailable",
      errorCode,
      ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
      message,
      ...(diagnostics ? { diagnostics } : {}),
    }),
  ),
});
const unavailable = (
  status,
  envelope = null,
  refused = NO_ENTRY,
  diagnostics = null,
) => {
  const message =
    status === 404 ? refused : (UNAVAILABLE_MESSAGES[status] ?? NOT_ANSWERING);
  if (status === 404 && diagnostics && refused === NOT_CARRIED_OUT) {
    const errorCode =
      diagnostics.reason === "app_outdated" ? "app_outdated" : "legacy_refusal";
    return unavailablePayload(errorCode, message, envelope, diagnostics);
  }
  if (envelope?.contractVersion === 2) {
    const errorCode = UNAVAILABLE_ERROR_CODES[status] ?? "vault_unavailable";
    return unavailablePayload(errorCode, message, envelope, diagnostics);
  }
  if (status === 503 && diagnostics) {
    return unavailablePayload(
      "vault_unavailable",
      message,
      envelope,
      diagnostics,
    );
  }
  return { isError: true, ...text(message) };
};

const RELAY_SERVER_VERSION = "0.1.0";

function initialize(params) {
  const supported = ["2025-03-26", "2025-06-18", "2025-11-25"];
  return {
    protocolVersion: supported.includes(params?.protocolVersion)
      ? params.protocolVersion
      : supported[0],
    capabilities: {
      tools: {},
      resources: {},
      extensions: MCP_UI_EXTENSION_CAPABILITY,
    },
    serverInfo: {
      name: "codex-cryptica-vault",
      version: RELAY_SERVER_VERSION,
    },
  };
}

const LEGACY_READ_TOOLS = new Set(["get_entity"]);
const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function matchesStringConstraints(rule, value) {
  const min = rule.minLength ?? 0;
  const max = rule.maxLength ?? Infinity;
  if (value.length < min || value.length > max) return false;
  if (rule.enum && !rule.enum.includes(value)) return false;
  return !rule.pattern || new RegExp(rule.pattern).test(value);
}

function validateStringProperty(rule, value) {
  if (typeof value !== "string") return false;
  if (!rule.allowEmpty && !value.trim()) return false;
  if (rule.noControlChars && CONTROL_CHAR_RE.test(value)) return false;
  return matchesStringConstraints(rule, value);
}

function validateIntegerProperty(rule, value) {
  if (typeof value !== "number" || !Number.isInteger(value)) return false;
  const min = rule.minimum ?? -Infinity;
  const max = rule.maximum ?? Infinity;
  return value >= min && value <= max;
}

function validateArrayProperty(rule, value) {
  if (!Array.isArray(value)) return false;
  const min = rule.minItems ?? 0;
  const max = rule.maxItems ?? Infinity;
  if (value.length < min || value.length > max) return false;
  return value.every((item) =>
    rule.itemValidator
      ? rule.itemValidator(item)
      : validateProperty(rule.items ?? {}, item),
  );
}

function validateProperty(rule, value) {
  if (rule.type === "string") return validateStringProperty(rule, value);
  if (rule.type === "integer") return validateIntegerProperty(rule, value);
  if (rule.type === "boolean") return typeof value === "boolean";
  if (rule.type === "array") return validateArrayProperty(rule, value);
  return false;
}

function legacyArgument(schema, args) {
  if (!isPlainObject(args) || Object.keys(args).length !== 1) return null;
  const value = args[schema.required[0]];
  if (typeof value !== "string" || !value.trim()) return null;
  return value.length <= MAX_ARGUMENT_CHARS ? value : null;
}

function objectArgument(schema, args) {
  const input = args === undefined ? {} : args;
  if (!isPlainObject(input)) return null;
  const required = schema.required ?? [];
  if (!required.every((key) => Object.hasOwn(input, key))) return null;
  const properties = schema.properties ?? {};
  const strict = schema.additionalProperties === false;
  const clean = {};
  for (const key of Object.keys(input)) {
    const hasProp = Object.hasOwn(properties, key);
    if (strict && !hasProp) return null;
    if (hasProp && !validateProperty(properties[key], input[key])) return null;
    clean[key] = input[key];
  }
  return JSON.stringify(clean);
}

const searchValidationSchema = {
  ...searchEntitiesTool.inputSchema,
  properties: {
    ...searchEntitiesTool.inputSchema.properties,
    query: {
      ...searchEntitiesTool.inputSchema.properties.query,
      allowEmpty: true,
    },
    labels: {
      ...searchEntitiesTool.inputSchema.properties.labels,
      itemValidator: (item) => normalizeEntityLabel(item) !== null,
    },
    type: {
      ...searchEntitiesTool.inputSchema.properties.type,
      noControlChars: true,
    },
    connectionTypes: {
      ...searchEntitiesTool.inputSchema.properties.connectionTypes,
      items: {
        ...searchEntitiesTool.inputSchema.properties.connectionTypes.items,
        noControlChars: true,
      },
    },
    connectedTo: {
      ...searchEntitiesTool.inputSchema.properties.connectedTo,
      noControlChars: true,
    },
  },
};

const isNonEmptyString = (val) =>
  typeof val === "string" && val.trim().length > 0;

function hasGraphFilter(args) {
  return (
    Object.hasOwn(args, "minConnections") ||
    Object.hasOwn(args, "maxConnections") ||
    Object.hasOwn(args, "connectionTypes") ||
    Object.hasOwn(args, "connectedTo")
  );
}

function hasMissingFieldFilter(args) {
  return (
    Object.hasOwn(args, "missingDescription") ||
    Object.hasOwn(args, "missingSummary") ||
    Object.hasOwn(args, "missingImage") ||
    Object.hasOwn(args, "missingLabels") ||
    Object.hasOwn(args, "incomplete")
  );
}

function hasSearchTarget(args) {
  return (
    isNonEmptyString(args.query) ||
    isNonEmptyString(args.type) ||
    (Array.isArray(args.labels) && args.labels.length > 0) ||
    hasGraphFilter(args) ||
    hasMissingFieldFilter(args) ||
    args.draftPolicy === "only"
  );
}

function hasValidSearchPairing(args) {
  if (Object.hasOwn(args, "labelMatch") && !Object.hasOwn(args, "labels")) {
    return false;
  }
  if (
    Object.hasOwn(args, "minConnections") &&
    Object.hasOwn(args, "maxConnections") &&
    args.minConnections > args.maxConnections
  ) {
    return false;
  }
  const hasGraph = hasGraphFilter(args);
  const hasCount = args.includeConnectionCount === true;
  if (Object.hasOwn(args, "connectionDirection") && !hasGraph) return false;
  if (Object.hasOwn(args, "countMode") && !hasGraph && !hasCount) return false;
  if (
    Object.hasOwn(args, "includeContainment") &&
    !hasGraph &&
    !hasCount &&
    !Object.hasOwn(args, "incomplete")
  ) {
    return false;
  }
  return true;
}

function searchArgument(schema, args) {
  if (!isPlainObject(args)) return null;
  if (Object.keys(args).length === 1 && Object.hasOwn(args, "query")) {
    return legacyArgument({ required: ["query"] }, args);
  }
  const targetSchema =
    schema === searchEntitiesTool.inputSchema ? searchValidationSchema : schema;
  const encoded = objectArgument(targetSchema, args);
  if (!encoded) return null;
  if (!hasSearchTarget(args) || !hasValidSearchPairing(args)) return null;
  return encoded;
}

const IMAGE_READ_PARSERS = {
  get_image_transfer_status: parseImageTransferStatusQuery,
  get_entity_image_preview: parseGetEntityImagePreview,
  export_entity_image: parseExportEntityImage,
};

// Encodes read arguments: raw string for legacy reads, JSON for object-arg reads.
function readArgument(tool, args) {
  if (tool.name === "search_entities") {
    return searchArgument(tool.inputSchema, args);
  }
  if (
    tool.name === "get_entity_field" &&
    isPlainObject(args) &&
    Object.hasOwn(args, "offset") &&
    Object.hasOwn(args, "cursor")
  ) {
    return null;
  }
  if (tool.name === "audit_vault" || tool.name === "analyze_graph") {
    return encodeDiagnosticArgument(tool.name, args, objectArgument);
  }
  if (tool.name === "get_subgraph") {
    return encodeSubgraphArgument(args, objectArgument);
  }
  if (isMapRead(tool.name)) return encodeMapRead(tool.name, args);
  if (Object.hasOwn(IMAGE_READ_PARSERS, tool.name)) {
    const parsed = IMAGE_READ_PARSERS[tool.name](args);
    return parsed ? JSON.stringify(parsed) : null;
  }
  return LEGACY_READ_TOOLS.has(tool.name)
    ? legacyArgument(tool.inputSchema, args)
    : objectArgument(tool.inputSchema, args);
}

const ended = (envelope = null) => ({
  isError: true,
  ...text(
    envelope?.contractVersion === 2
      ? JSON.stringify({
          status: "unavailable",
          errorCode: "grant_revoked",
          vaultId: envelope.vaultId,
          message: "This connection has ended. Pair again from Codex Cryptica.",
        })
      : "This connection has ended. Pair again from Codex Cryptica.",
  ),
});

const WHY = {
  403: "This connection may not make changes.",
  404: "Codex Cryptica could not make this change. Read or search again before trying once more.",
  [PAUSED]: PAUSED_MESSAGE,
  429: TOO_MANY,
};
const FOREGROUND_ONLY_WRITES = new Set([
  patchFieldTool.name,
  ...addImageWriteTools.map((t) => t.name),
  ...imageManageWriteTools.map((t) => t.name),
  ...mapWriteTools.map((t) => t.name),
]);

function foregroundUnconfirmedAnswer(status, vaultField, name) {
  if (status === 504) {
    const readBack = mapWriteTools.some((tool) => tool.name === name)
      ? "list_entity_maps"
      : "list_entity_images";
    return {
      outcome: "unknown",
      ...vaultField,
      message: `The image change may have been saved. Ask the user to open Codex Cryptica, then call ${readBack} before retrying.`,
    };
  }
  if (status === 503) {
    return {
      outcome: "unavailable",
      code: "tab_offline",
      ...vaultField,
      message:
        "Keep Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab) to finish this image change. Any staged transfer stays ready until it expires.",
    };
  }
  return {
    outcome: "unavailable",
    ...(status === 403 ? { errorCode: "grant_revoked" } : {}),
    ...(status === PAUSED ? { code: "vault_paused" } : {}),
    ...vaultField,
    message: "Nothing was changed. " + (WHY[status] ?? NOT_ANSWERING),
  };
}

function standardUnconfirmedAnswer(status, vaultField) {
  // Only 504 means the write may have run.
  if (status === 504) {
    return {
      status: "unknown",
      ...vaultField,
      message:
        "The change may have been saved. Ask the user to open the Codex Cryptica tab, then read or search again before retrying.",
    };
  }
  return {
    status: "unavailable",
    ...(status === 403 ? { errorCode: "grant_revoked" } : {}),
    ...vaultField,
    message: "Nothing was changed. " + (WHY[status] ?? NOT_ANSWERING),
  };
}

/** What to say when the tab did not report on a write. */
function unconfirmed(status, name, envelope = null) {
  if (status === 410) return ended(envelope);
  const vaultField =
    envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {};
  const answer = FOREGROUND_ONLY_WRITES.has(name)
    ? foregroundUnconfirmedAnswer(status, vaultField, name)
    : standardUnconfirmedAnswer(status, vaultField);
  return { isError: true, ...text(JSON.stringify(answer)) };
}

// An empty answer must never look like an entry without any text.
const unreadable = (envelope = null) => ({
  isError: true,
  ...text(
    envelope?.contractVersion === 2
      ? JSON.stringify({
          status: "unavailable",
          errorCode: "vault_unavailable",
          vaultId: envelope.vaultId,
          message:
            "Codex Cryptica sent an empty answer. Ask the user to reload its tab, then try again.",
        })
      : "Codex Cryptica sent an empty answer. Ask the user to reload its tab, then try again.",
  ),
});

function ensureVaultIdOnJson(rawText, envelope) {
  if (envelope?.contractVersion !== 2) return rawText;
  try {
    const parsed = JSON.parse(rawText);
    if (isPlainObject(parsed) && parsed.vaultId === undefined) {
      return JSON.stringify({ ...parsed, vaultId: envelope.vaultId });
    }
  } catch {
    // Preserve non-JSON text untouched.
  }
  return rawText;
}

function isErrorJsonPayload(rawText) {
  try {
    const parsed = JSON.parse(rawText);
    if (!isPlainObject(parsed)) return false;
    return (
      typeof parsed.errorCode === "string" ||
      parsed.status === "invalid" ||
      parsed.status === "unavailable"
    );
  } catch {
    return false;
  }
}

async function read(env, props, name, value, envelope = null) {
  const response = await readThrough(env, props, { name, value, envelope });
  if (response.status === 410) return ended(envelope);
  if (!response.ok)
    return unavailable(
      response.status,
      envelope,
      VAULT_WIDE_READS.has(name) ? NOT_CARRIED_OUT : NO_ENTRY,
      readDiagnosticHeaders(response.headers),
    );
  const answer = (await response.text()).trim();
  if (!answer || answer === "{}") return unreadable(envelope);
  const scopedAnswer = ensureVaultIdOnJson(answer, envelope);
  return {
    ...text(scopedAnswer),
    ...(isErrorJsonPayload(scopedAnswer) ? { isError: true } : {}),
  };
}

const failure = (code, message, data) => ({
  error: { code, message, ...(data ? { data } : {}) },
});

/** Saved in the vault, stored on the device, or staged ready for direct image transfer. */
function accepted(result, name) {
  try {
    const parsed = JSON.parse(result);
    if (name === "request_image_transfer" && parsed?.status === "ready")
      return true;
    return (
      ["saved", "stored"].includes(parsed?.status) ||
      ["saved", "stored", "no_change"].includes(parsed?.outcome)
    );
  } catch {
    return false;
  }
}
const WRITE_TOOLS = new Set([
  updateTool.name,
  patchFieldTool.name,
  updateLabelsTool.name,
  updateAliasesTool.name,
  moveEntityTool.name,
  ...creationTools.map((t) => t.name),
  ...relationshipWriteTools.map((t) => t.name),
  ...imageTransferWriteTools.map((t) => t.name),
  ...addImageWriteTools.map((t) => t.name),
  ...imageManageWriteTools.map((t) => t.name),
  ...mapWriteTools.map((t) => t.name),
]);
const jsonEncoder = (parse) => (args) => {
  const parsed = parse(args);
  return parsed ? JSON.stringify(parsed) : null;
};
const WRITE_ENCODERS = new Map([
  [updateTool.name, encodeEdit],
  [patchFieldTool.name, encodeFieldPatch],
  [updateLabelsTool.name, encodeLabelEdit],
  [updateAliasesTool.name, encodeAliasEdit],
  [moveEntityTool.name, encodeMove],
  ...relationshipEncoders,
  ["add_entity_image", jsonEncoder(parseAddEntityImage)],
  ["update_entity_image", jsonEncoder(parseUpdateEntityImage)],
  ["detach_entity_image", jsonEncoder(parseDetachEntityImage)],
  ...mapWriteTools.map(({ name }) => [name, encodeSetMapImage]),
]);
function encodeWrite(name, args) {
  const encode = WRITE_ENCODERS.get(name);
  if (encode) return encode(args);
  return parseCreation(name, args) && JSON.stringify(args);
}
/** Changes that are complete without the `revision` and `requestId` they use. */
const FILLED_IN = new Set([
  updateLabelsTool.name,
  updateAliasesTool.name,
  moveEntityTool.name,
]);
const NOT_CHANGEABLE = JSON.stringify({
  status: "unavailable",
  message:
    "Nothing was changed. This entry does not exist, or it is too long to change from chat.",
});
/** The change to send, or the answer to give when there is nothing to send. */
async function prepareWrite(env, props, name, args, envelope) {
  const invalid = { reply: failure(-32602, "Invalid edit") };
  if (!FILLED_IN.has(name)) {
    const value = encodeWrite(name, args);
    return value ? { value } : invalid;
  }
  // Checked with stand-ins first, so that a wrong call never reaches the app.
  const isValid =
    isPlainObject(args) &&
    encodeWrite(name, { revision: "-", requestId: "-", ...args });
  if (!isValid) return invalid;
  const filled = await fillIn(env, props, args, envelope);
  if (filled.args) return { value: encodeWrite(name, filled.args) };
  const { failed } = filled;
  if (failed === 410) return { reply: { result: ended(envelope) } };
  return {
    reply: {
      result:
        failed === "entry"
          ? {
              isError: true,
              ...text(ensureVaultIdOnJson(NOT_CHANGEABLE, envelope)),
            }
          : unavailable(failed, envelope),
    },
  };
}
function withFallbackReason(rawResult, fallbackReason) {
  if (!fallbackReason) return rawResult;
  try {
    const parsed = JSON.parse(rawResult);
    if (isPlainObject(parsed)) {
      return JSON.stringify({ ...parsed, fallbackReason });
    }
  } catch {
    // Keep original non-JSON text untouched.
  }
  return rawResult;
}
async function callDirectImageTransfer(env, props, parsed, envelope = null) {
  if (parsed.kind === "handoff") {
    const response = await readThrough(env, props, {
      name: "request_image_transfer",
      value: JSON.stringify(parsed.request),
      envelope,
    });
    if (!response.ok) {
      return {
        result: unconfirmed(
          response.status,
          "request_image_transfer",
          envelope,
        ),
      };
    }
    const result = ensureVaultIdOnJson(
      withFallbackReason(await response.text(), parsed.fallbackReason),
      envelope,
    );
    return {
      result: {
        ...text(result),
        isError: !accepted(result, "request_image_transfer"),
      },
    };
  }

  const urlCheck = validateFileDownloadUrl(parsed.file.download_url, env);
  if (!urlCheck.ok) {
    const { errorCode, reason, host, message } = urlCheck;
    // For `wrangler tail` only, which stores nothing. Never add the URL.
    console.log({ kind: "direct_image", refused: reason, host });
    return {
      result: {
        isError: true,
        ...text(
          JSON.stringify({
            status: "unavailable",
            transferState: "failed",
            errorCode,
            ...(envelope?.contractVersion === 2
              ? { vaultId: envelope.vaultId }
              : {}),
            reason,
            host,
            message,
          }),
        ),
      },
    };
  }

  const response = await directTransferThrough(env, props, {
    command: parsed.request,
    downloadUrl: urlCheck.url.href,
    fileName: sanitiseFileName(parsed.file.file_name),
    envelope,
  });
  if (response.status === 410) return { result: ended(envelope) };
  const rawBody = await response.text();
  if (!response.ok) {
    try {
      const parsedBody = JSON.parse(rawBody);
      if (isPlainObject(parsedBody) && parsedBody.status === "unavailable") {
        return {
          result: {
            isError: true,
            ...text(ensureVaultIdOnJson(rawBody, envelope)),
          },
        };
      }
    } catch {
      // Fall back to standard unconfirmed error formatting below.
    }
    return {
      result: unconfirmed(response.status, "request_image_transfer", envelope),
    };
  }
  const scopedBody = ensureVaultIdOnJson(rawBody, envelope);
  return {
    result: {
      ...text(scopedBody),
      isError: !accepted(scopedBody, "request_image_transfer"),
    },
  };
}
function parseOutboundJsonResult(response, rawBody, envelope = null) {
  if (response.status === 410) return { ok: false, result: ended(envelope) };
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      result: response.ok
        ? unreadable(envelope)
        : unavailable(response.status, envelope),
    };
  }
  if (!response.ok || !isPlainObject(payload) || payload.status !== "ok") {
    if (isPlainObject(payload) && payload.status === "unavailable") {
      return {
        ok: false,
        result: {
          isError: true,
          ...text(ensureVaultIdOnJson(rawBody, envelope)),
        },
      };
    }
    return {
      ok: false,
      result: response.ok
        ? unreadable(envelope)
        : unavailable(response.status, envelope),
    };
  }
  return { ok: true, payload };
}

const PREVIEW_FIELDS = {
  get_entity_image_preview: ["entityId", "imageId", "role", "sourceSha256"],
  [MAP_PREVIEW]: ["mapId", "name", "revision"],
};

const isUsablePreview = ({ previewBase64, mimeType, byteLength }) =>
  typeof previewBase64 === "string" &&
  previewBase64.length > 0 &&
  previewBase64.length <= MAX_IMAGE_PREVIEW_BASE64_CHARS &&
  PREVIEW_IMAGE_MIME_TYPES.includes(mimeType) &&
  typeof byteLength === "number" &&
  byteLength > 0 &&
  byteLength <= MAX_IMAGE_PREVIEW_RAW_BYTES;

async function callImagePreview(env, props, name, value, envelope = null) {
  const response = await outboundPreviewThrough(env, props, {
    name,
    value,
    envelope,
  });
  const parsed = parseOutboundJsonResult(
    response,
    await response.text(),
    envelope,
  );
  if (!parsed.ok) return { result: parsed.result };
  const { payload } = parsed;
  if (!isUsablePreview(payload)) return { result: unreadable(envelope) };
  const metadata = {
    ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
    ...Object.fromEntries(
      PREVIEW_FIELDS[name].map((field) => [field, payload[field]]),
    ),
    width: payload.width,
    height: payload.height,
    sourceWidth: payload.sourceWidth,
    sourceHeight: payload.sourceHeight,
    mimeType: payload.mimeType,
    byteLength: payload.byteLength,
    ...(payload.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
  };
  return {
    result: {
      isError: false,
      content: [
        { type: "text", text: JSON.stringify(metadata) },
        {
          type: "image",
          data: payload.previewBase64,
          mimeType: payload.mimeType,
        },
      ],
      ...buildPreviewUiResultFields(name, metadata, payload),
    },
  };
}

function buildOutboundExportMetadata(toolName, payload, envelope) {
  const vaultField =
    envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {};
  const targetFields =
    toolName === MAP_EXPORT
      ? {
          mapId: payload.mapId,
          name: payload.name,
          revision: payload.revision,
          hiddenFromPlayers: Boolean(payload.hiddenFromPlayers),
          coordinateSpace: payload.coordinateSpace,
        }
      : {
          entityId: payload.entityId,
          imageId: payload.imageId,
          ...(payload.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
        };
  return {
    ...vaultField,
    exportId: payload.exportId,
    ...targetFields,
    sha256: payload.sha256,
    mimeType: payload.mimeType,
    width: payload.width,
    height: payload.height,
    byteLength: payload.byteLength,
  };
}

function buildOutboundResourceUri(toolName, payload) {
  if (toolName === MAP_EXPORT) {
    return `codex-cryptica://map/${encodeURIComponent(payload.mapId)}/image`;
  }
  return `codex-cryptica://entity/${encodeURIComponent(payload.entityId)}/image/${encodeURIComponent(payload.imageId)}`;
}

async function callOutboundImageExport(
  env,
  props,
  toolName,
  value,
  envelope = null,
) {
  const response = await outboundExportThrough(env, props, {
    name: toolName,
    value,
    envelope,
  });
  const parsed = parseOutboundJsonResult(
    response,
    await response.text(),
    envelope,
  );
  if (!parsed.ok) return { result: parsed.result };
  const { payload } = parsed;
  const baseMetadata = buildOutboundExportMetadata(toolName, payload, envelope);
  if (payload.mode === "resource") {
    if (
      typeof payload.blob !== "string" ||
      payload.blob.length === 0 ||
      typeof payload.byteLength !== "number" ||
      payload.byteLength > MAX_RESOURCE_EXPORT_RAW_BYTES
    ) {
      return { result: unreadable(envelope) };
    }
    const metadata = { ...baseMetadata, mode: "resource" };
    return {
      result: {
        isError: false,
        content: [
          { type: "text", text: JSON.stringify(metadata) },
          {
            type: "resource",
            resource: {
              uri: buildOutboundResourceUri(toolName, payload),
              mimeType: payload.mimeType,
              blob: payload.blob,
            },
          },
        ],
      },
    };
  }

  const metadata = {
    ...baseMetadata,
    expiresAt: payload.expiresAt,
    downloadUrl: payload.downloadUrl,
  };
  const fallbackName = toolName === MAP_EXPORT ? "map-image" : "entity-image";
  return {
    result: {
      isError: false,
      content: [
        { type: "text", text: JSON.stringify(metadata) },
        {
          type: "resource_link",
          uri: payload.downloadUrl,
          name: payload.fileName || fallbackName,
          mimeType: payload.mimeType,
          size: payload.byteLength,
          description: "Single-use temporary export (expires in 120 s).",
        },
      ],
    },
  };
}

function scopeRejectionOutcome(name, resolved) {
  if (resolved.errorCode === "expected_vault_required") {
    return failure(-32602, `${resolved.errorCode}: ${resolved.message}`, {
      errorCode: resolved.errorCode,
      ...(resolved.vaultId ? { vaultId: resolved.vaultId } : {}),
    });
  }
  const statusField = FOREGROUND_ONLY_WRITES.has(name)
    ? {
        outcome:
          resolved.errorCode === "vault_mismatch" ? "invalid" : "unavailable",
      }
    : {
        status:
          resolved.errorCode === "vault_mismatch" ? "invalid" : "unavailable",
      };
  return {
    result: {
      isError: true,
      ...text(
        JSON.stringify({
          ...statusField,
          errorCode: resolved.errorCode,
          ...(resolved.vaultId ? { vaultId: resolved.vaultId } : {}),
          message: resolved.message,
        }),
      ),
    },
  };
}

async function resolveCallEnvelope(env, props, name, params, expectedVaultId) {
  if (!isMultiVaultEnabled(env)) return { ok: true, envelope: null };
  const resolved = await resolveScopeThrough(env, props, {
    toolName: name,
    expectedVaultId,
    protocolContractVersion: params?._meta?.protocolContractVersion,
  });
  if (!resolved?.ok) {
    return {
      ok: false,
      response: scopeRejectionOutcome(
        name,
        resolved ?? {
          errorCode: "grant_revoked",
          message: "Connection scope rejected.",
        },
      ),
    };
  }
  return { ok: true, envelope: resolved.envelope ?? null };
}

async function executeWriteTool(env, props, name, args, envelope) {
  if (name === "request_image_transfer") {
    const parsed = parseImageTransferRequestWithFile(args);
    if (!parsed) return failure(-32602, "Invalid edit");
    return callDirectImageTransfer(env, props, parsed, envelope);
  }
  const { value, reply } = await prepareWrite(env, props, name, args, envelope);
  if (reply) return reply;
  const response = await readThrough(env, props, { name, value, envelope });
  if (!response.ok) {
    return { result: unconfirmed(response.status, name, envelope) };
  }
  const result = ensureVaultIdOnJson(await response.text(), envelope);
  return {
    result: { ...text(result), isError: !accepted(result, name) },
  };
}

const OUTBOUND_EXPORT_TOOLS = new Set(["export_entity_image", MAP_EXPORT]);

async function executeReadTool(env, props, readTool, args, envelope) {
  const value = readArgument(readTool, args);
  if (value === null) return failure(-32602, "Invalid arguments");
  if (Object.hasOwn(PREVIEW_FIELDS, readTool.name)) {
    return callImagePreview(env, props, readTool.name, value, envelope);
  }
  if (OUTBOUND_EXPORT_TOOLS.has(readTool.name)) {
    return callOutboundImageExport(env, props, readTool.name, value, envelope);
  }
  return { result: await read(env, props, readTool.name, value, envelope) };
}

async function callVaultContextTool(env, props, name, params) {
  if (name === GET_VAULT_CONTEXT_TOOL_NAME) {
    return handleGetVaultContextTool(env, props, params?.arguments);
  }
  if (!isMultiVaultEnabled(env)) return failure(-32602, "Unknown tool");
  return dispatchVaultContextTool(env, props, name, params?.arguments);
}

async function callReadTool(env, props, readTool, params) {
  let readArgs = params?.arguments;
  let expectedVaultId;
  if (OUTBOUND_EXPORT_TOOLS.has(readTool.name)) {
    const taken = takeVaultField(readArgs, isMultiVaultEnabled(env));
    if (!taken) return failure(-32602, "Invalid arguments");
    readArgs = taken.args;
    expectedVaultId = taken.expectedVaultId;
  }
  const scoped = await resolveCallEnvelope(
    env,
    props,
    readTool.name,
    params,
    expectedVaultId,
  );
  if (!scoped.ok) return scoped.response;
  return executeReadTool(env, props, readTool, readArgs, scoped.envelope);
}

async function callWriteTool(env, props, name, params) {
  const taken = takeVaultField(params?.arguments, isMultiVaultEnabled(env));
  if (!taken) return failure(-32602, "Invalid edit");
  const scoped = await resolveCallEnvelope(
    env,
    props,
    name,
    params,
    taken.expectedVaultId,
  );
  if (!scoped.ok) return scoped.response;
  const expectedVaultId = scoped.envelope?.expectedVaultId;
  const args =
    expectedVaultId && isPlainObject(taken.args)
      ? { ...taken.args, expectedVaultId }
      : taken.args;
  return executeWriteTool(env, props, name, args, scoped.envelope);
}

async function callTool(env, props, params) {
  const name = params?.name;
  if (
    name === GET_VAULT_CONTEXT_TOOL_NAME ||
    VAULT_CONTEXT_TOOL_NAMES.has(name)
  ) {
    return callVaultContextTool(env, props, name, params);
  }
  const isWrite = WRITE_TOOLS.has(name);
  if (isWrite && !props.canWrite) {
    return failure(-32602, "Unknown tool");
  }
  if (isWrite) return callWriteTool(env, props, name, params);
  const readTool = tools.find((t) => t.name === name);
  if (!readTool) return failure(-32602, "Unknown tool");
  return callReadTool(env, props, readTool, params);
}

function listTools(env, props) {
  const isMultiVault = isMultiVaultEnabled(env);
  const readTools = isMultiVault
    ? tools.map((t) =>
        OUTBOUND_EXPORT_TOOLS.has(t.name) ? withExportVaultField(t) : t,
      )
    : tools;
  const contextTools = isMultiVault
    ? [getVaultContextTool, ...vaultContextTools]
    : [getVaultContextTool];
  const writeTools = [
    updateTool,
    patchFieldTool,
    updateLabelsTool,
    updateAliasesTool,
    moveEntityTool,
    ...creationTools,
    ...relationshipWriteTools,
    ...imageTransferWriteTools,
    ...addImageWriteTools,
    ...imageManageWriteTools,
    ...mapWriteTools,
  ];
  return {
    result: {
      tools: props.canWrite
        ? [
            ...readTools,
            ...contextTools,
            ...(isMultiVault ? writeTools.map(withVaultField) : writeTools),
          ]
        : [...readTools, ...contextTools],
    },
  };
}

function dispatch(env, props, method, params) {
  switch (method) {
    case "initialize":
      return { result: initialize(params) };
    case "ping":
      return { result: {} };
    case "tools/list":
      return listTools(env, props);
    case "tools/call":
      return callTool(env, props, params);
    case "resources/list":
      return listUiResources();
    case "resources/read":
      return readUiResource(params);
    default:
      return failure(-32601, "Unknown method");
  }
}

// The HTTP error for a request we will not read, or null when it may proceed.
function refuse(r, ctx) {
  if (!ctx.auth?.scope.includes("vault:read") || !ctx.props?.session)
    return new Response(null, { status: 403 });
  if (r.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!r.headers.get("Content-Type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  return null;
}

/** A tool's own error reaches the model, which can then explain or wait. */
const tooMany = ({ method }) =>
  method === "tools/call"
    ? { result: { ...text(TOO_FAST), isError: true } }
    : failure(-32000, TOO_FAST);

export const apiHandler = {
  async fetch(r, env, ctx) {
    const refused = refuse(r, ctx);
    if (refused) return refused;
    const msg = await r.json().catch(() => null);
    if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
      return new Response(null, { status: 400 });
    if (msg.id === undefined) return new Response(null, { status: 202 });
    if (await overToolLimit(env, ctx.props.session))
      return Response.json({ jsonrpc: "2.0", id: msg.id, ...tooMany(msg) });
    const canWrite =
      ctx.props.canWrite === true && ctx.auth.scope.includes("vault:write");
    const oauthScopes = ["vault:read", "vault:write"].filter((scope) =>
      ctx.auth.scope.includes(scope),
    );
    const outcome = await dispatch(
      env,
      { ...ctx.props, canWrite, oauthScopes },
      msg.method,
      msg.params,
    );
    return Response.json({ jsonrpc: "2.0", id: msg.id, ...outcome });
  },
};
