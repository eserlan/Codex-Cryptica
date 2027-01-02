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

const key = { type: "string", minLength: 1, maxLength: MAX_KEY_CHARS };
const hints = {
  readOnlyHint: false,
  // They replace or remove what was there.
  destructiveHint: true,
  openWorldHint: false,
};
const target = {
  requestId: {
    ...key,
    description: "A fresh ID for this change. Use it again only to repeat it.",
  },
  sourceId: {
    ...key,
    description:
      'The entry that holds the link. With direction "to" that is the entry you read, with "from" the other one.',
  },
  targetId: { ...key, description: "The entry at the other end of the link." },
  edgeId: {
    type: "string",
    pattern: EDGE_ID_RE.source,
    description: "The link's edgeId from get_entity or list_relationships.",
  },
  revision: {
    type: "string",
    pattern: EDGE_REVISION_RE.source,
    description:
      "The link's own revision, next to its edgeId. Not the entry's revision.",
  },
};
const guidance =
  " Every other link stays as it is, also between the same entries. Saves immediately. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On conflict or uncertainty, read the links again before trying once more.";

export const relationshipTools = [
  {
    name: "update_relationship",
    title: "Change relationship",
    description:
      "Change the relation, label or visibility of one existing link, named by its edgeId and revision. Send only what changes. Returns the link's new edgeId and revision for a later change. It cannot reverse a link, change what an entry is inside (use move_entity) or show a GM-only link to players." +
      guidance,
    annotations: hints,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: REQUIRED,
      properties: {
        ...target,
        relation: { type: "string", enum: RELATIONSHIP_TYPES },
        label: {
          type: ["string", "null"],
          minLength: 1,
          maxLength: MAX_RELATIONSHIP_LABEL_CHARS,
          description: "The new label, or null to remove it.",
        },
        hidden: {
          type: "boolean",
          description:
            "True hides the link from players and also takes it off the user's own graph, so tell them. False shows it to both, so use it only when the user asks.",
        },
      },
    },
  },
  {
    name: "delete_relationship",
    title: "Remove relationship",
    description:
      "Remove one existing link, named by its edgeId and revision. Both entries stay. It cannot take an entry out of the one it is inside (use move_entity)." +
      guidance,
    annotations: hints,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: REQUIRED,
      properties: target,
    },
  },
];
