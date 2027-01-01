import {
  MAX_ENTITY_ALIAS_CHARS,
  normalizeEntityAlias,
  normalizeEntityAliasKey,
  normalizeEntityAliases,
} from "schema/src/aliases";
import { isEntryTitle } from "schema/src/chat-bridge-creation";
import { parseExpectedVaultId } from "schema/src/chat-bridge-scope";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
  normalizeEntityLabels,
} from "schema/src/labels";
const identifier = { type: "string", minLength: 1, maxLength: 300 };
export const entryId = {
  ...identifier,
  description: "ID of the entry to change, from search_entities or get_entity.",
};
/**
 * What replacing text asks for. OpenAI's review reads these texts, so each says
 * what the value is for (#6647). Labels and moves do not ask for `revision` and
 * `requestId`: `fill-in.js` adds them.
 */
const changeInputs = {
  id: entryId,
  revision: {
    ...identifier,
    description:
      "The entry's current revision, as get_entity returned it. Only used to refuse the change if the entry was edited since, so that newer work is not overwritten. Works once.",
  },
  requestId: {
    ...identifier,
    description:
      "A new random value that you make up for this change, such as a UUID. Only used so that a repeated call does not make the change twice. Never ask the user for it, and put no personal information in it.",
  },
};
const MAX_LABEL_MUTATION_ITEMS = 64;
const MAX_ALIAS_MUTATION_ITEMS = 16;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const ALLOWED_EDIT_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "field",
  "body",
  "expectedVaultId",
  "preserveOldTitleAsAlias",
]);
const ALLOWED_LABEL_EDIT_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "expectedVaultId",
  "add",
  "remove",
]);
export const updateTool = {
  name: "update_entity",
  title: "Update entry",
  description:
    "Immediately replace ONE field of an existing note. Get the full note first. Use its revision once and a unique requestId. The content field is what get_entity returns as text. Supply complete Markdown including links. Keep GM secrets in gmOnlyLore. The title field renames the entry: body is then its new name, on one line and at most 180 characters. By default the ID, connections and aliases stay the same; set preserveOldTitleAsAlias to true (only with field: title) to atomically add the previous title as an alias within the 16-alias cap. Mentions of the old name in any text and [[Old Title]] links are not rewritten. Players see the title and aliases unless the entry is hidden, so never put a secret in a visible title, and remember a preserved old title becomes visible if a hidden entry is later revealed. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      ...changeInputs,
      field: {
        type: "string",
        enum: ["content", "gmOnlyLore", "title"],
        description: "The one field to replace.",
      },
      body: {
        type: "string",
        minLength: 1,
        maxLength: 32000,
        description: "The complete new text of that field.",
      },
      preserveOldTitleAsAlias: {
        type: "boolean",
        description:
          "Only valid when field is title. When true, atomically keeps the previous title as an alias (within the 16-alias cap). Omit or pass false to leave aliases unchanged.",
      },
    },
    required: ["id", "revision", "requestId", "field", "body"],
    additionalProperties: false,
  },
};
const MAX_PATCH_OPS = 20;
const MAX_FIND_CHARS = 8_000;
const MAX_REPLACE_CHARS = 16_000;
const ALLOWED_PATCH_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "field",
  "edits",
  "expectedVaultId",
]);
const ALLOWED_PATCH_OP_KEYS = new Set([
  "find",
  "replace",
  "replaceAll",
  "expectedMatches",
]);
export const patchFieldTool = {
  name: "patch_entity_field",
  title: "Patch entry field",
  description:
    "Apply one or more atomic exact-match text replacements to content or gmOnlyLore without replacing the entire field. Requires the entry's current revision (or a matching get_entity_field proof when the field was truncated) and a unique requestId. Rejects missing or ambiguous matches unless replaceAll is true with an explicit expectedMatches count. Untouched text, links, labels, aliases, and visibility are preserved. Returns the updated revision, editsApplied, and replacements.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      ...changeInputs,
      field: {
        type: "string",
        enum: ["content", "gmOnlyLore"],
        description: "The body field to patch.",
      },
      edits: {
        type: "array",
        minItems: 1,
        maxItems: MAX_PATCH_OPS,
        description:
          "Ordered exact-match replacements applied atomically in memory.",
        items: {
          type: "object",
          properties: {
            find: {
              type: "string",
              minLength: 1,
              maxLength: MAX_FIND_CHARS,
              description: "Exact non-empty substring to replace.",
            },
            replace: {
              type: "string",
              maxLength: MAX_REPLACE_CHARS,
              description: "Literal replacement text.",
            },
            replaceAll: {
              type: "boolean",
              description:
                "Set true to replace every occurrence (requires expectedMatches).",
            },
            expectedMatches: {
              type: "integer",
              minimum: 1,
              description:
                "Required when replaceAll is true; must equal the exact occurrence count.",
            },
          },
          required: ["find", "replace"],
          additionalProperties: false,
        },
      },
    },
    required: ["id", "revision", "requestId", "field", "edits"],
    additionalProperties: false,
  },
};
const labelListSchema = {
  type: "array",
  maxItems: MAX_LABEL_MUTATION_ITEMS,
  items: { type: "string", minLength: 1, maxLength: MAX_ENTITY_LABEL_CHARS },
};
export const updateLabelsTool = {
  name: "update_entity_labels",
  title: "Update entry labels",
  description:
    "Add and/or remove labels on an existing note without replacing unrelated labels. Supply add and/or remove arrays (up to 64 labels each, normalised to lowercase, deduplicated, and non-overlapping). Adding an already-present label or removing an absent label is idempotent. Adding or removing 'hidden' or 'revealed' labels updates labels without mutating entity visibility or status: draft status, report kind, and hidden: true or visibility: 'hidden' always keep an entry hidden from players, and the 'hidden' label overrides 'revealed'. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    // It can remove labels.
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: entryId,
      add: {
        ...labelListSchema,
        description:
          "Optional labels to add (up to 64, normalised to lowercase).",
      },
      remove: {
        ...labelListSchema,
        description:
          "Optional labels to remove (up to 64, normalised to lowercase).",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};
const aliasListSchema = {
  type: "array",
  maxItems: MAX_ALIAS_MUTATION_ITEMS,
  items: { type: "string", minLength: 1, maxLength: MAX_ENTITY_ALIAS_CHARS },
};
export const updateAliasesTool = {
  name: "update_entity_aliases",
  title: "Update entry aliases",
  description:
    "Add and/or remove aliases on an existing note without replacing unrelated aliases. Supply add and/or remove arrays (up to 16 aliases each, and at most 16 total after the change). Aliases preserve display casing and are matched case/whitespace/NFC-insensitively: adding an alias that already exists in different casing keeps the existing casing, and add/remove may not overlap on the same normalised key. Two entities may share the same alias without overwriting either entity. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: entryId,
      add: {
        ...aliasListSchema,
        description:
          "Optional aliases to add (up to 16; preserves display casing).",
      },
      remove: {
        ...aliasListSchema,
        description:
          "Optional aliases to remove (up to 16; matched case/whitespace/NFC-insensitively).",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};
function isPlainObjectWithAllowedKeys(args, allowedKeys) {
  return (
    Boolean(args) &&
    typeof args === "object" &&
    !Array.isArray(args) &&
    Object.keys(args).every((k) => allowedKeys.has(k))
  );
}

function parseOptionalExpectedVaultId(args) {
  if (!Object.hasOwn(args, "expectedVaultId")) {
    return { ok: true, value: undefined };
  }
  const value = parseExpectedVaultId(args.expectedVaultId);
  return value === null ? { ok: false, value: null } : { ok: true, value };
}

function hasValidEditFields(args, keys) {
  for (const key of keys) {
    const value = args[key];
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > (key === "body" ? 32000 : 300)
    ) {
      return false;
    }
  }
  if (!updateTool.inputSchema.properties.field.enum.includes(args.field)) {
    return false;
  }
  return args.field !== "title" || isEntryTitle(args.body);
}

export function encodeEdit(args) {
  const keys = updateTool.inputSchema.required;
  if (!isPlainObjectWithAllowedKeys(args, ALLOWED_EDIT_KEYS)) return null;
  if (!hasValidEditFields(args, keys)) return null;
  const hasPreserve = Object.hasOwn(args, "preserveOldTitleAsAlias");
  if (
    hasPreserve &&
    (typeof args.preserveOldTitleAsAlias !== "boolean" ||
      args.field !== "title")
  ) {
    return null;
  }
  const vault = parseOptionalExpectedVaultId(args);
  if (!vault.ok) return null;
  return JSON.stringify({
    ...Object.fromEntries(keys.map((k) => [k, args[k]])),
    ...(typeof vault.value === "string"
      ? { expectedVaultId: vault.value }
      : {}),
    ...(hasPreserve && args.preserveOldTitleAsAlias === true
      ? { preserveOldTitleAsAlias: true }
      : {}),
  });
}
function isValidKey(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 300 &&
    value.trim() === value &&
    !CONTROL_CHAR_RE.test(value)
  );
}
function parseLabelList(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_LABEL_MUTATION_ITEMS) return null;
  for (let i = 0; i < raw.length; i++) {
    if (normalizeEntityLabel(raw[i]) === null) return null;
  }
  return normalizeEntityLabels(raw);
}
function parseLabelMutationLists(args) {
  const add = Object.hasOwn(args, "add") ? parseLabelList(args.add) : [];
  const remove = Object.hasOwn(args, "remove")
    ? parseLabelList(args.remove)
    : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  const removeSet = new Set(remove);
  if (add.some((label) => removeSet.has(label))) return null;
  return { add, remove };
}
export function encodeLabelEdit(args) {
  if (!isPlainObjectWithAllowedKeys(args, ALLOWED_LABEL_EDIT_KEYS)) return null;
  const { id, revision, requestId } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId)) {
    return null;
  }
  const vault = parseOptionalExpectedVaultId(args);
  if (!vault.ok) return null;
  const lists = parseLabelMutationLists(args);
  if (!lists) return null;
  return JSON.stringify({
    id,
    revision,
    requestId,
    ...(typeof vault.value === "string"
      ? { expectedVaultId: vault.value }
      : {}),
    ...(lists.add.length > 0 ? { add: lists.add } : {}),
    ...(lists.remove.length > 0 ? { remove: lists.remove } : {}),
  });
}
function parseAliasList(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_ALIAS_MUTATION_ITEMS) return null;
  for (let i = 0; i < raw.length; i++) {
    if (normalizeEntityAlias(raw[i]) === null) return null;
  }
  return normalizeEntityAliases(raw);
}
function parseAliasMutationLists(args) {
  const add = Object.hasOwn(args, "add") ? parseAliasList(args.add) : [];
  const remove = Object.hasOwn(args, "remove")
    ? parseAliasList(args.remove)
    : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  const removeKeys = new Set(remove.map(normalizeEntityAliasKey));
  if (add.some((alias) => removeKeys.has(normalizeEntityAliasKey(alias)))) {
    return null;
  }
  return { add, remove };
}
export function encodeAliasEdit(args) {
  if (!isPlainObjectWithAllowedKeys(args, ALLOWED_LABEL_EDIT_KEYS)) return null;
  const { id, revision, requestId } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId)) {
    return null;
  }
  const vault = parseOptionalExpectedVaultId(args);
  if (!vault.ok) return null;
  const lists = parseAliasMutationLists(args);
  if (!lists) return null;
  return JSON.stringify({
    id,
    revision,
    requestId,
    ...(typeof vault.value === "string"
      ? { expectedVaultId: vault.value }
      : {}),
    ...(lists.add.length > 0 ? { add: lists.add } : {}),
    ...(lists.remove.length > 0 ? { remove: lists.remove } : {}),
  });
}
function isValidPatchString(value, minLen, maxLen) {
  return (
    typeof value === "string" &&
    value.length >= minLen &&
    value.length <= maxLen
  );
}
function parsePatchOp(raw) {
  if (!isPlainObjectWithAllowedKeys(raw, ALLOWED_PATCH_OP_KEYS)) return null;
  const { find, replace, replaceAll, expectedMatches } = raw;
  if (
    !isValidPatchString(find, 1, MAX_FIND_CHARS) ||
    !isValidPatchString(replace, 0, MAX_REPLACE_CHARS)
  ) {
    return null;
  }
  if (replaceAll !== undefined && typeof replaceAll !== "boolean") return null;
  if (replaceAll === true) {
    if (
      typeof expectedMatches !== "number" ||
      !Number.isInteger(expectedMatches) ||
      expectedMatches < 1
    ) {
      return null;
    }
    return { find, replace, replaceAll: true, expectedMatches };
  }
  if (expectedMatches !== undefined && expectedMatches !== 1) return null;
  return {
    find,
    replace,
    ...(replaceAll === false ? { replaceAll: false } : {}),
    ...(expectedMatches === 1 ? { expectedMatches: 1 } : {}),
  };
}
export function encodeFieldPatch(args) {
  if (!isPlainObjectWithAllowedKeys(args, ALLOWED_PATCH_KEYS)) return null;
  const { id, revision, requestId, field, edits } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId)) {
    return null;
  }
  if (field !== "content" && field !== "gmOnlyLore") return null;
  const vault = parseOptionalExpectedVaultId(args);
  if (!vault.ok) return null;
  if (
    !Array.isArray(edits) ||
    edits.length === 0 ||
    edits.length > MAX_PATCH_OPS
  ) {
    return null;
  }
  const parsedEdits = [];
  for (const item of edits) {
    const op = parsePatchOp(item);
    if (!op) return null;
    parsedEdits.push(op);
  }
  return JSON.stringify({
    id,
    revision,
    requestId,
    field,
    edits: parsedEdits,
    ...(typeof vault.value === "string"
      ? { expectedVaultId: vault.value }
      : {}),
  });
}
