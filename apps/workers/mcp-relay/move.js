import { parseExpectedVaultId } from "schema/src/chat-bridge-scope";
import { sanitizeId } from "schema/src/sanitize-id";

const MAX_ARGUMENT_CHARS = 300;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const identifier = {
  type: "string",
  minLength: 1,
  maxLength: MAX_ARGUMENT_CHARS,
};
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
    "Move one existing entry under another parent entry (newParentId) or to root (newParentId: null) using Codex Cryptica's native containment field. Get the full note with get_entity first, then pass its single-use revision and a unique requestId. newParentId must be null or a canonical lowercase entity ID; self-parenting, cycles, missing targets, and moving subdirectory-backed entries to root (null) are refused. Preserves the entry ID, text, gmOnlyLore, labels, artwork, visibility, descendants, and non-containment connections including located_in edges. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty re-read before doing anything else.",
  annotations: {
    readOnlyHint: false,
    // It replaces the parent.
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: identifier,
      newParentId: {
        type: ["string", "null"],
        minLength: 1,
        maxLength: MAX_ARGUMENT_CHARS,
        description:
          "Canonical lowercase target parent entity ID, or null to move a root-file entry to root.",
      },
      revision: identifier,
      requestId: identifier,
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

/** Validates and canonicalises a `move_entity` argument object, or returns null. */
export function encodeMove(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const keys = Object.keys(args);
  if (
    !REQUIRED_MOVE_KEYS.every((k) => Object.hasOwn(args, k)) ||
    !keys.every((k) => ALLOWED_MOVE_KEYS.has(k))
  ) {
    return null;
  }
  const { id, newParentId, revision, requestId } = args;
  if (!isValidKey(id) || !isValidKey(revision) || !isValidKey(requestId)) {
    return null;
  }
  const expectedVaultId = Object.hasOwn(args, "expectedVaultId")
    ? parseExpectedVaultId(args.expectedVaultId)
    : undefined;
  if (Object.hasOwn(args, "expectedVaultId") && expectedVaultId === null) {
    return null;
  }
  if (newParentId !== null) {
    if (!isValidKey(newParentId) || sanitizeId(newParentId) !== newParentId) {
      return null;
    }
    if (newParentId === sanitizeId(id)) {
      return null;
    }
  }
  return JSON.stringify({
    id,
    newParentId,
    revision,
    requestId,
    ...(typeof expectedVaultId === "string" ? { expectedVaultId } : {}),
  });
}
