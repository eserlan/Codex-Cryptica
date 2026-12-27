import { isEntryTitle } from "schema/src/chat-bridge-creation";
const identifier = { type: "string", minLength: 1, maxLength: 300 };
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
      field: { type: "string", enum: ["content", "gmOnlyLore", "title"] },
      body: { type: "string", minLength: 1, maxLength: 32000 },
    },
    required: ["id", "revision", "requestId", "field", "body"],
    additionalProperties: false,
  },
};
export function encodeEdit(args) {
  const keys = updateTool.inputSchema.required;
  if (!args || Object.keys(args).length !== keys.length) return null;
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
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, args[k]])));
}
