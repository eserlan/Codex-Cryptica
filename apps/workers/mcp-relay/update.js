import { isEntryTitle } from "schema/src/chat-bridge-creation";
import { parseExpectedVaultId } from "schema/src/chat-bridge-scope";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
  normalizeEntityLabels,
} from "schema/src/labels";
const identifier = { type: "string", minLength: 1, maxLength: 300 };
const expectedVaultIdSchema = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description: "Target vaultId assertion (required in multi-vault mode).",
};
const MAX_LABEL_MUTATION_ITEMS = 64;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const ALLOWED_EDIT_KEYS = new Set([
  "id",
  "revision",
  "requestId",
  "field",
  "body",
  "expectedVaultId",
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
  description:
    "Immediately replace ONE field of an existing note. Get the full note first. Use its revision once and a unique requestId. The content field is what get_entity returns as text. Supply complete Markdown including links. Keep GM secrets in gmOnlyLore. The title field renames the entry: body is then its new name, on one line and at most 180 characters. The ID, connections and aliases stay the same, and mentions of the old name in any text are not rewritten. Players see the title unless the entry is hidden, so never put a secret in it. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: identifier,
      revision: identifier,
      requestId: identifier,
      expectedVaultId: expectedVaultIdSchema,
      field: { type: "string", enum: ["content", "gmOnlyLore", "title"] },
      body: { type: "string", minLength: 1, maxLength: 32000 },
    },
    required: ["id", "revision", "requestId", "field", "body"],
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
  description:
    "Add and/or remove labels on an existing note without replacing unrelated labels. Get the full note with get_entity first, then pass its single-use revision and a unique requestId. Supply add and/or remove arrays (up to 64 labels each, normalised to lowercase, deduplicated, and non-overlapping). Adding an already-present label or removing an absent label is idempotent. Adding or removing 'hidden' or 'revealed' labels updates labels without mutating entity visibility or status: draft status, report kind, and hidden: true or visibility: 'hidden' always keep an entry hidden from players, and the 'hidden' label overrides 'revealed'. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    // It can remove labels.
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: identifier,
      revision: identifier,
      requestId: identifier,
      expectedVaultId: expectedVaultIdSchema,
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
    required: ["id", "revision", "requestId"],
    additionalProperties: false,
  },
};
export function encodeEdit(args) {
  const keys = updateTool.inputSchema.required;
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  if (!Object.keys(args).every((k) => ALLOWED_EDIT_KEYS.has(k))) return null;
  for (const key of keys) {
    const value = args[key];
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > (key === "body" ? 32000 : 300)
    )
      return null;
  }
  if (!updateTool.inputSchema.properties.field.enum.includes(args.field))
    return null;
  if (args.field === "title" && !isEntryTitle(args.body)) return null;
  const expectedVaultId = Object.hasOwn(args, "expectedVaultId")
    ? parseExpectedVaultId(args.expectedVaultId)
    : undefined;
  if (Object.hasOwn(args, "expectedVaultId") && expectedVaultId === null) {
    return null;
  }
  return JSON.stringify({
    ...Object.fromEntries(keys.map((k) => [k, args[k]])),
    ...(typeof expectedVaultId === "string" ? { expectedVaultId } : {}),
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
export function encodeLabelEdit(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  if (!Object.keys(args).every((k) => ALLOWED_LABEL_EDIT_KEYS.has(k)))
    return null;
  const { id, revision, requestId } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId))
    return null;
  const expectedVaultId = Object.hasOwn(args, "expectedVaultId")
    ? parseExpectedVaultId(args.expectedVaultId)
    : undefined;
  if (Object.hasOwn(args, "expectedVaultId") && expectedVaultId === null) {
    return null;
  }
  const add = Object.hasOwn(args, "add") ? parseLabelList(args.add) : [];
  const remove = Object.hasOwn(args, "remove")
    ? parseLabelList(args.remove)
    : [];
  if (add === null || remove === null) return null;
  if (add.length === 0 && remove.length === 0) return null;
  const removeSet = new Set(remove);
  if (add.some((label) => removeSet.has(label))) return null;
  return JSON.stringify({
    id,
    revision,
    requestId,
    ...(typeof expectedVaultId === "string" ? { expectedVaultId } : {}),
    ...(add.length > 0 ? { add } : {}),
    ...(remove.length > 0 ? { remove } : {}),
  });
}
