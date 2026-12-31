import {
  parseGetMapPreview,
  parseListEntityMaps,
} from "schema/src/chat-bridge-maps";

const READ_ONLY = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
};

const LIST_MAPS = "list_entity_maps";
export const MAP_PREVIEW = "get_map_preview";

export const mapReadTools = [
  {
    name: LIST_MAPS,
    description:
      "List the maps linked to one entry, by the entry's ID. A linked map is separate from the entry's image attachments, so an entry can have a map and no images. Returns mapId, name, size, whether players can see it, a revision, and opensWithViewMap for the one the app opens. To see a map, call get_map_preview. Needs Codex Cryptica open. An empty list means there is no linked map; an error does not. Maps marked hiddenFromPlayers are secrets the players must not learn.",
    annotations: READ_ONLY,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["entityId"],
      properties: {
        entityId: {
          type: "string",
          minLength: 1,
          maxLength: 300,
          description: "Entity ID from search_entities or get_entity.",
        },
      },
    },
  },
  {
    name: MAP_PREVIEW,
    description:
      "See a small picture (at most 512 px and 32 KiB) of a map's image, by its mapId from list_entity_maps. Shows the image only, without markers, tokens or fog. Requires the Codex Cryptica tab open in front. Waits up to 25 seconds for Codex Cryptica to come to the front, so tell a user on a phone to switch to it now and stay there for a few seconds. Maps marked hiddenFromPlayers are secrets the players must not learn.",
    annotations: READ_ONLY,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mapId"],
      properties: {
        mapId: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Map ID from list_entity_maps.",
        },
        expectedRevision: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description:
            "Optional revision from list_entity_maps. Refused as stale_revision if the map has changed since.",
        },
      },
    },
  },
];

const PARSERS = {
  [LIST_MAPS]: parseListEntityMaps,
  [MAP_PREVIEW]: parseGetMapPreview,
};

export const isMapRead = (name) => Object.hasOwn(PARSERS, name);

/** The arguments as the app reads them, or null when they are not valid. */
export function encodeMapRead(name, args) {
  const parsed = PARSERS[name](args);
  return parsed && JSON.stringify(parsed);
}
