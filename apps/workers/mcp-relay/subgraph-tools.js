const CURSOR_PATTERN = "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$";
const MAX_ROOT_CHARS = 300;
const MAX_CONNECTION_TYPE_CHARS = 64;
const MAX_ROOTS = 20;
const MAX_CONNECTION_TYPES = 20;
const MAX_DEPTH = 5;
const MAX_NODES = 100;
const MAX_EDGES = 500;
const MIN_BYTES = 1024;
const MAX_BYTES = 62_000;

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const getSubgraphTool = {
  name: "get_subgraph",
  title: "Get entity subgraph",
  description:
    "Retrieve a bounded, deduplicated entity neighbourhood or containment tree in one read-only call, with typed edges (kind 'containment' or 'relationship'), connection counts, optional opt-in body text (field 'text') and authorised GM lore ('gmOnlyLore'), revisions with :t= truncation masks, boundary refs, snapshotFingerprint, and resumable nextCursor. Containment edges are oriented child -> parent (type 'parent'): use direction 'incoming' to walk descendants or 'outgoing' to walk ancestors. Example containment tree: { roots: ['tavern'], includeContainment: true, includeRelationships: false, direction: 'incoming', maxDepth: 3 }. Entries marked hiddenFromPlayers: true are GM secrets players must not learn.",
  annotations: READ_ONLY_ANNOTATIONS,
  inputSchema: {
    type: "object",
    properties: {
      roots: {
        type: "array",
        minItems: 1,
        maxItems: MAX_ROOTS,
        uniqueItems: true,
        items: {
          type: "string",
          minLength: 1,
          maxLength: MAX_ROOT_CHARS,
        },
        description:
          "Starting entity IDs for bounded BFS (1-20 unique trimmed strings, max 300 chars).",
      },
      direction: {
        type: "string",
        enum: ["outgoing", "incoming", "both"],
        description:
          "Edge direction relative to canonical sourceId -> targetId edges. For containment (child -> parent), 'incoming' walks descendants and 'outgoing' walks ancestors. Default 'both'.",
      },
      connectionTypes: {
        type: "array",
        minItems: 1,
        maxItems: MAX_CONNECTION_TYPES,
        items: {
          type: "string",
          minLength: 1,
          maxLength: MAX_CONNECTION_TYPE_CHARS,
        },
        description:
          "Optional normalised edge type filter (1-20 strings; containment edges use 'parent', untyped links use 'neutral').",
      },
      includeContainment: {
        type: "boolean",
        description:
          "Include entity.parent containment edges (kind 'containment', type 'parent'). Default true. Cannot both be false with includeRelationships.",
      },
      includeRelationships: {
        type: "boolean",
        description:
          "Include entity connection edges (kind 'relationship'). Default true. Cannot both be false with includeContainment.",
      },
      maxDepth: {
        type: "integer",
        minimum: 0,
        maximum: MAX_DEPTH,
        description:
          "Maximum hop distance from any resolved root (0-5, default 1).",
      },
      draftPolicy: {
        type: "string",
        enum: ["exclude", "include", "only"],
        description:
          "Draft handling before indexing: 'exclude' (default), 'include', or 'only'.",
      },
      maxNodes: {
        type: "integer",
        minimum: 1,
        maximum: MAX_NODES,
        description:
          "Maximum distinct nodes returned per page (1-100, default 25).",
      },
      maxEdges: {
        type: "integer",
        minimum: 0,
        maximum: MAX_EDGES,
        description:
          "Maximum distinct edges included in the subgraph (0-500, default 100).",
      },
      maxBytes: {
        type: "integer",
        minimum: MIN_BYTES,
        maximum: MAX_BYTES,
        description:
          "Soft double-JSON reply budget (1024-62000, default 32000).",
      },
      includeText: {
        type: "boolean",
        description:
          "Opt-in full Markdown body under field 'text'. Default false.",
      },
      includeLore: {
        type: "boolean",
        description:
          "Opt-in authorised GM lore under field 'gmOnlyLore'. Silently suppressed on restricted projections. Default false.",
      },
      includeRevision: {
        type: "boolean",
        description:
          "Include revision token with :t= truncation mask when text or gmOnlyLore is omitted or truncated. Default true.",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: CURSOR_PATTERN,
        description:
          "Resumable pagination cursor from a previous get_subgraph response.",
      },
    },
    required: ["roots"],
    additionalProperties: false,
  },
};

export const subgraphReadTools = [getSubgraphTool];

const subgraphValidationSchema = {
  ...getSubgraphTool.inputSchema,
  properties: {
    ...getSubgraphTool.inputSchema.properties,
    roots: {
      ...getSubgraphTool.inputSchema.properties.roots,
      items: {
        ...getSubgraphTool.inputSchema.properties.roots.items,
        noControlChars: true,
      },
    },
    connectionTypes: {
      ...getSubgraphTool.inputSchema.properties.connectionTypes,
      items: {
        ...getSubgraphTool.inputSchema.properties.connectionTypes.items,
        noControlChars: true,
      },
    },
  },
};

function hasUniqueTrimmedRoots(roots) {
  if (!Array.isArray(roots)) return false;
  const seen = new Set();
  for (const item of roots) {
    if (typeof item !== "string") return false;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
  }
  return true;
}

export function encodeSubgraphArgument(args, objectArgument) {
  const encoded = objectArgument(subgraphValidationSchema, args);
  if (encoded === null) return null;
  if (!hasUniqueTrimmedRoots(args.roots)) return null;
  if (
    args.includeContainment === false &&
    args.includeRelationships === false
  ) {
    return null;
  }
  return encoded;
}
