import {
  parseRelationshipCommand,
  relationshipTools,
} from "schema/src/chat-bridge-relationships";

export const relationshipWriteTools = relationshipTools;

const key = { type: "string", minLength: 1, maxLength: 300 };

const listRelationshipsTool = {
  name: "list_relationships",
  title: "List relationships",
  description:
    'List the links of one entry, each with the edgeId and revision that update_relationship and delete_relationship need. Use it when get_entity reports connectionsOmitted, or with otherId for only the links between two entries. Direction "to" means this entry holds the link, "from" the reverse. Follow nextOffset until it is missing, and read every page before you change a link. After a change, start again without offset. What an entry is inside is not listed, as move_entity changes that. Anything marked hiddenFromPlayers is a secret the players must not learn.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      id: { ...key, description: "The entry whose links to list." },
      otherId: {
        ...key,
        description: "Optional. Only the links to or from this entry.",
      },
      offset: {
        type: "integer",
        minimum: 0,
        maximum: 999_999,
        description: "Optional. nextOffset from the previous page.",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};

export const relationshipReadTools = [listRelationshipsTool];

/** [tool name, encoder] for each tool that changes a link. */
export const relationshipEncoders = relationshipTools.map(({ name }) => [
  name,
  (args) => parseRelationshipCommand(name, args) && JSON.stringify(args),
]);
