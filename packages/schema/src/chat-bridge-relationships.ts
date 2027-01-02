import { RELATIONSHIP_TYPES } from "./chat-bridge-creation";
import { parseExpectedVaultId } from "./chat-bridge-scope";

const MAX_KEY_CHARS = 300;
const MAX_RELATIONSHIP_LABEL_CHARS = 120;
const EDGE_ID_RE = /^e_[0-9a-f]{16}$/;
const EDGE_REVISION_RE = /^[0-9a-f]{16}$/;

interface RelationshipTarget {
  requestId: string;
  sourceId: string;
  targetId: string;
  edgeId: string;
  revision: string;
  expectedVaultId?: string;
}

export interface UpdateRelationship extends RelationshipTarget {
  name: "update_relationship";
  relation?: string;
  /** Null clears the label. */
  label?: string | null;
  hidden?: boolean;
}

export interface DeleteRelationship extends RelationshipTarget {
  name: "delete_relationship";
}

export type RelationshipCommand = UpdateRelationship | DeleteRelationship;

const isLine = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  value.trim() === value &&
  !/[\r\n\0]/.test(value);

const isKey = (value: unknown) => isLine(value, MAX_KEY_CHARS);

const TARGET_RULES: Record<string, (value: unknown) => boolean> = {
  requestId: isKey,
  sourceId: isKey,
  targetId: isKey,
  edgeId: (value) => typeof value === "string" && EDGE_ID_RE.test(value),
  revision: (value) =>
    typeof value === "string" && EDGE_REVISION_RE.test(value),
};

const CHANGE_RULES: Record<string, (value: unknown) => boolean> = {
  relation: (value) =>
    typeof value === "string" && RELATIONSHIP_TYPES.includes(value),
  label: (value) =>
    value === null || isLine(value, MAX_RELATIONSHIP_LABEL_CHARS),
  hidden: (value) => typeof value === "boolean",
};

const REQUIRED = Object.keys(TARGET_RULES);
const CHANGES = Object.keys(CHANGE_RULES);

const COMMAND_RULES: Record<
  RelationshipCommand["name"],
  Record<string, (value: unknown) => boolean>
> = {
  update_relationship: { ...TARGET_RULES, ...CHANGE_RULES },
  delete_relationship: TARGET_RULES,
};

const isCommandName = (name: string): name is RelationshipCommand["name"] =>
  Object.hasOwn(COMMAND_RULES, name);

/** Applied before forwarding, and again at the vault boundary. */
export function parseRelationshipCommand(
  name: string,
  args: unknown,
): RelationshipCommand | null {
  if (!isCommandName(name)) return null;
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const rules = {
    ...COMMAND_RULES[name],
    // Added by the relay, so the tool definitions leave it out.
    expectedVaultId: (value: unknown) => parseExpectedVaultId(value) !== null,
  };
  const isValid = Object.entries(args).every(
    ([key, value]) =>
      Object.hasOwn(rules, key) && rules[key as keyof typeof rules](value),
  );
  if (!isValid || !REQUIRED.every((key) => Object.hasOwn(args, key)))
    return null;
  // An update that changes nothing is a mistake, not a request.
  const changes = CHANGES.some((key) => Object.hasOwn(args, key));
  if (name === "update_relationship" && !changes) return null;
  return { ...args, name } as RelationshipCommand;
}
