import {
  MAX_ENTITY_ALIAS_CHARS,
  normalizeEntityAlias,
  normalizeEntityAliases,
} from "./aliases";
import { parseExpectedVaultId } from "./chat-bridge-scope";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
  normalizeEntityLabels,
} from "./labels";

const types = [
  "note",
  "character",
  "creature",
  "location",
  "item",
  "event",
  "faction",
];
export const RELATIONSHIP_TYPES = [
  "neutral",
  "friendly",
  "enemy",
  "located_in",
  "related_to",
  "knows",
  "owns",
  "part_of",
  "secret_advisor",
];
const MAX_CREATION_LABELS = 64;
const MAX_CREATION_ALIASES = 16;
const key = { type: "string", minLength: 1, maxLength: 300 };
const titleRule = { ...key, maxLength: 180 };
const markdown = { ...key, maxLength: 24000 };
const labelsRule = {
  type: "array",
  maxItems: MAX_CREATION_LABELS,
  items: { type: "string", minLength: 1, maxLength: MAX_ENTITY_LABEL_CHARS },
  description:
    "Optional labels (up to 64, normalised to lowercase). Note: 'hidden' and 'revealed' labels affect player visibility unless hidden: true or draft status already hides the entry.",
};
const aliasesRule = {
  type: "array",
  maxItems: MAX_CREATION_ALIASES,
  items: { type: "string", minLength: 1, maxLength: MAX_ENTITY_ALIAS_CHARS },
  description:
    "Optional aliases (up to 16, display casing preserved, deduplicated case-insensitively).",
};
const hidden = {
  type: "boolean",
  description:
    "Optional. Entities inherit vault visibility when omitted. Links are visible by default.",
};
const common = { requestId: key, hidden };
const hints = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};
const guidance =
  " Saves immediately. Use a fresh requestId. Only saved or stored confirms success. Stored means it is safe on the device and joins the vault when the user opens Codex Cryptica, so do not send it again. On uncertainty search or read before retrying.";
export const creationTools = [
  {
    name: "create_entity",
    title: "Create entry",
    description:
      "Create a vault entity. Supply a title, optional type (default note), Markdown content, private gmOnlyLore, optional labels, optional aliases and optional existing parentId for containment. Returns the new id." +
      guidance,
    annotations: hints,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId", "title"],
      properties: {
        ...common,
        title: titleRule,
        type: { type: "string", enum: types },
        content: markdown,
        gmOnlyLore: markdown,
        parentId: key,
        labels: labelsRule,
        aliases: aliasesRule,
      },
    },
  },
  {
    name: "create_relationship",
    title: "Create relationship",
    description:
      "Add one directed connection between distinct existing IDs. Use relation related_to with a custom label such as uses. Visible on the graph by default. No family links or reparenting." +
      guidance,
    annotations: hints,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId", "sourceId", "targetId", "relation"],
      properties: {
        ...common,
        sourceId: key,
        targetId: key,
        relation: { type: "string", enum: RELATIONSHIP_TYPES },
        label: { ...key, maxLength: 120 },
      },
    },
  },
];
type Common = { requestId: string; hidden?: boolean; expectedVaultId?: string };
export type Creation = Common &
  (
    | {
        name: "create_entity";
        title: string;
        type?: string;
        content?: string;
        gmOnlyLore?: string;
        parentId?: string;
        labels?: string[];
        aliases?: string[];
      }
    | {
        name: "create_relationship";
        sourceId: string;
        targetId: string;
        relation: string;
        label?: string;
      }
  );
type Rule = {
  type: string;
  maxLength?: number;
  maxItems?: number;
  enum?: string[];
};
function acceptsLabels(value: unknown, maxItems = Infinity) {
  if (!Array.isArray(value) || value.length > maxItems) return false;
  for (let i = 0; i < value.length; i++) {
    if (normalizeEntityLabel(value[i]) === null) return false;
  }
  return true;
}
function acceptsAliases(value: unknown, maxItems = Infinity) {
  if (!Array.isArray(value) || value.length > maxItems) return false;
  for (let i = 0; i < value.length; i++) {
    if (normalizeEntityAlias(value[i]) === null) return false;
  }
  return true;
}
function accepts(rule: Rule, value: unknown, field: string) {
  if (field === "expectedVaultId") return parseExpectedVaultId(value) !== null;
  if (rule.type === "boolean") return typeof value === "boolean";
  if (rule.type === "array") {
    return field === "aliases"
      ? acceptsAliases(value, rule.maxItems)
      : acceptsLabels(value, rule.maxItems);
  }
  if (typeof value !== "string" || !value.trim()) return false;
  if (rule.enum) return rule.enum.includes(value);
  if (value.length > rule.maxLength!) return false;
  return (
    field === "content" ||
    field === "gmOnlyLore" ||
    (value.trim() === value && !/[\r\n\0]/.test(value))
  );
}
/** Whether a client may give an entry this title: one line, and not blank. */
export const isEntryTitle = (value: unknown): value is string =>
  accepts(titleRule, value, "title");
// Apply the same strict schema before forwarding and again at the vault boundary.
export function parseCreation(name: string, args: unknown): Creation | null {
  const schema = creationTools.find((tool) => tool.name === name)?.inputSchema;
  if (!schema || !args || typeof args !== "object" || Array.isArray(args))
    return null;
  if (!schema.required.every((k) => Object.hasOwn(args, k))) return null;
  const fields: Record<string, Rule> = {
    ...(schema.properties as Record<string, Rule>),
    // Added by the relay, so the tool definitions leave it out.
    expectedVaultId: { type: "string" },
  };
  for (const [k, v] of Object.entries(args)) {
    if (!Object.hasOwn(fields, k) || !accepts(fields[k], v, k)) return null;
  }
  const command = { ...args, name } as Creation;
  if (command.name === "create_entity" && command.labels !== undefined) {
    command.labels = normalizeEntityLabels(command.labels);
  }
  if (command.name === "create_entity" && command.aliases !== undefined) {
    command.aliases = normalizeEntityAliases(command.aliases);
  }
  if (
    command.name === "create_relationship" &&
    command.sourceId === command.targetId
  )
    return null;
  if (JSON.stringify(JSON.stringify(args)).length > 63000) return null;
  return command;
}
