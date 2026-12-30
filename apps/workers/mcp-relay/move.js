import { parseExpectedVaultId } from "schema/src/chat-bridge-scope";
import { sanitizeId } from "schema/src/sanitize-id";
import { changeInputs } from "./update.js";

const MAX_ARGUMENT_CHARS = 300;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const ALLOWED_MOVE_KEYS = new Set([
  "id",
  "newParentId",
  "revision",
  "requestId",
  "expectedVaultId",
]);
const REQUIRED_MOVE_KEYS = ["id", "newParentId", "revision", "requestId"];

export const moveEntityTool = {
  name: "move_entity",
  description:
    "Move one existing entry under another parent entry (newParentId) or to root (newParentId: null) using Codex Cryptica's native containment field. Call get_entity first for the entry's current revision. Nothing else about the entry is needed. newParentId must be null or a canonical lowercase entity ID; self-parenting, cycles, missing targets, and moving subdirectory-backed entries to root (null) are refused. Preserves the entry ID, text, gmOnlyLore, labels, artwork, visibility, descendants, and non-containment connections including located_in edges. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    // It replaces the parent.
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: changeInputs.id,
      newParentId: {
        type: ["string", "null"],
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description:
          "Canonical lowercase target parent entity ID, or null to move a root-file entry to root.",
      },
      revision: changeInputs.revision,
      requestId: changeInputs.requestId,
      expectedVaultId: {
        type: "string",
        minLength: 1,
        maxLength: 128,
        description: "Target vaultId assertion (required in multi-vault mode).",
      },
    },
    required: ["id", "newParentId", "revision", "requestId"],
    additionalProperties: false,
  },
};

function isValidKey(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ARGUMENT_CHARS &&
    value.trim() === value &&
    !CONTROL_CHAR_RE.test(value)
  );
}

function hasValidMoveShape(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const keys = Object.keys(args);
  return (
    REQUIRED_MOVE_KEYS.every((k) => Object.hasOwn(args, k)) &&
    keys.every((k) => ALLOWED_MOVE_KEYS.has(k))
  );
}

function parseOptionalExpectedVaultId(args) {
  if (!Object.hasOwn(args, "expectedVaultId")) {
    return { ok: true, value: undefined };
  }
  const value = parseExpectedVaultId(args.expectedVaultId);
  return value === null ? { ok: false, value: null } : { ok: true, value };
}

function isValidNewParentId(newParentId, id) {
  if (newParentId === null) return true;
  if (!isValidKey(newParentId) || sanitizeId(newParentId) !== newParentId) {
    return false;
  }
  return newParentId !== sanitizeId(id);
}

/** Validates and canonicalises a `move_entity` argument object, or returns null. */
export function encodeMove(args) {
  if (!hasValidMoveShape(args)) return null;
  const { id, newParentId, revision, requestId } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId)) {
    return null;
  }
  const vault = parseOptionalExpectedVaultId(args);
  if (!vault.ok || !isValidNewParentId(newParentId, id)) return null;
  return JSON.stringify({
    id,
    newParentId,
    revision,
    requestId,
    ...(typeof vault.value === "string"
      ? { expectedVaultId: vault.value }
      : {}),
  });
}
