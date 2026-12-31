const MAX_ID_CHARS = 300;
const MAX_CURSOR_OFFSET = 999_999;
const MAX_FIELD_READ_LIMIT = 32_000;
const DEFAULT_FIELD_READ_LIMIT = 24_000;
const MAX_CURSOR_CHARS = 512;
const CURSOR_RE = /^v2:[A-Za-z0-9_-]+$/;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const ALLOWED_FIELDS = new Set(["content", "gmOnlyLore"]);
const ALLOWED_KEYS = new Set([
  "id",
  "field",
  "offset",
  "cursor",
  "limit",
  "expectedRevision",
]);

function hasControlChars(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidKey(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_CHARS &&
    value.trim().length > 0 &&
    !CONTROL_CHAR_RE.test(value) &&
    !hasControlChars(value)
  );
}

export const getEntityFieldTool = {
  name: "get_entity_field",
  title: "Read entry field page",
  description:
    "Read one long text field ('content' or 'gmOnlyLore') of an entry in bounded, Unicode-safe UTF-16 pages so truncated get_entity responses can be reconstructed losslessly. Start at offset 0 (omit cursor) and pass nextCursor unchanged on subsequent calls until hasMore is false. Do not pass offset and cursor together. When complete is true (a contiguous read from offset 0 to totalLength), revision is a full-field-read proof that unlocks update_entity for that exact field without losing trailing sections. Partial or non-final pages return a truncated-read revision that cannot unlock update_entity. gmOnlyLore and anything marked hiddenFromPlayers are secrets the players must not learn.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
    idempotentHint: true,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ID_CHARS,
        description: "Entity ID from search_entities or get_entity.",
      },
      field: {
        type: "string",
        enum: ["content", "gmOnlyLore"],
        description: "The field to read: 'content' or 'gmOnlyLore'.",
      },
      offset: {
        type: "integer",
        minimum: 0,
        maximum: MAX_CURSOR_OFFSET,
        description:
          "UTF-16 code unit offset to start reading from (0..999999). Mutually exclusive with cursor.",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: MAX_CURSOR_CHARS,
        pattern: "^v2:[A-Za-z0-9_-]+$",
        description:
          "Opaque v2 pagination cursor from a previous get_entity_field response. Mutually exclusive with offset.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: MAX_FIELD_READ_LIMIT,
        description: `Maximum UTF-16 code units per page (1-${MAX_FIELD_READ_LIMIT}, default ${DEFAULT_FIELD_READ_LIMIT}).`,
      },
      expectedRevision: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ID_CHARS,
        description:
          "Optional revision from get_entity or a previous get_entity_field page to reject concurrent edits with stale_revision.",
      },
    },
    required: ["id", "field"],
    additionalProperties: false,
  },
};

export function encodeGetEntityFieldArgs(args) {
  if (!isPlainObject(args)) return null;
  for (const key of Object.keys(args)) {
    if (!ALLOWED_KEYS.has(key)) return null;
  }

  const { id, field } = args;
  if (!isValidKey(id)) return null;
  if (typeof field !== "string" || !ALLOWED_FIELDS.has(field)) return null;

  const hasOffset = Object.hasOwn(args, "offset") && args.offset !== undefined;
  const hasCursor = Object.hasOwn(args, "cursor") && args.cursor !== undefined;
  if (hasOffset && hasCursor) return null;

  const out = { id, field };

  if (hasOffset) {
    if (
      typeof args.offset !== "number" ||
      !Number.isSafeInteger(args.offset) ||
      args.offset < 0 ||
      args.offset > MAX_CURSOR_OFFSET
    ) {
      return null;
    }
    out.offset = args.offset;
  }

  if (hasCursor) {
    if (
      typeof args.cursor !== "string" ||
      args.cursor.length === 0 ||
      args.cursor.length > MAX_CURSOR_CHARS ||
      !CURSOR_RE.test(args.cursor)
    ) {
      return null;
    }
    out.cursor = args.cursor;
  }

  if (Object.hasOwn(args, "limit") && args.limit !== undefined) {
    if (
      typeof args.limit !== "number" ||
      !Number.isSafeInteger(args.limit) ||
      args.limit < 1 ||
      args.limit > MAX_FIELD_READ_LIMIT
    ) {
      return null;
    }
    out.limit = args.limit;
  }

  if (
    Object.hasOwn(args, "expectedRevision") &&
    args.expectedRevision !== undefined
  ) {
    if (!isValidKey(args.expectedRevision)) return null;
    out.expectedRevision = args.expectedRevision;
  }

  return JSON.stringify(out);
}
