import {
  parseExportMapImage,
  parseGetMapPreview,
  parseListEntityMaps,
  parseSetEntityMapImage,
} from "schema/src/chat-bridge-maps";
import { EXPORT_ENTITY_IMAGE_MODES } from "schema/src/chat-bridge-outbound-images";

const READ_ONLY = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
};

const LIST_MAPS = "list_entity_maps";
export const MAP_PREVIEW = "get_map_preview";
export const MAP_EXPORT = "export_map_image";

export const mapReadTools = [
  {
    name: LIST_MAPS,
    title: "List entry maps",
    description:
      "List the maps linked to one entry, by the entry's ID. A linked map is separate from the entry's image attachments, so an entry can have a map and no images. Returns mapId, name, size, whether players can see it, a revision, and opensWithViewMap for the one the app opens. To see a small preview, call get_map_preview; to export the original full-resolution background image, call export_map_image. Needs Codex Cryptica open. An empty list means there is no linked map; an error does not. Maps marked hiddenFromPlayers are secrets the players must not learn.",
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
    title: "View map",
    description:
      "See a small picture (at most 512 px and 32 KiB) of a map's image, by its mapId from list_entity_maps. Shows the image only, without markers, tokens or fog. Requires Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab). Waits up to 25 seconds for a live tab, so on a phone ask the user to switch to it briefly if it was suspended. Maps marked hiddenFromPlayers are secrets the players must not learn.",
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
  {
    name: MAP_EXPORT,
    title: "Export map image",
    description:
      "Export the original full-resolution background image (PNG, JPEG, or WebP, up to 10 MiB) of a native map by its mapId from list_entity_maps, without downsampling or recompression, and without markers, tokens, grid, or fog flattened into it. Also returns revision, actual pixel dimensions, SHA-256, hiddenFromPlayers, and coordinateSpace mapping exported image pixels onto native map coordinates (or calibrated: false when display dimensions are not yet recorded). Requires Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab; waits up to 25 seconds). Default mode 'url' returns a single-use HTTPS downloadUrl and resource_link expiring in 120 seconds; mode 'resource' returns an embedded MCP resource blob for small images <= 48 KiB. Maps marked hiddenFromPlayers are secrets the players must not learn.",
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
        mode: {
          type: "string",
          enum: [...EXPORT_ENTITY_IMAGE_MODES],
          description:
            "Export delivery mode: 'url' (default, single-use temporary download link up to 10 MiB) or 'resource' (embedded blob up to 48 KiB).",
        },
      },
    },
  },
];

const SET_IMAGE = "set_entity_map_image";

const id = (description, maxLength = 300) => ({
  type: "string",
  minLength: 1,
  maxLength,
  description,
});

export const mapWriteTools = [
  {
    name: SET_IMAGE,
    title: "Set map image",
    description:
      "Make an image that is already attached to an entry the picture of that entry's map. Attach a new image first with request_image_transfer and add_entity_image. Call list_entity_maps first. If the entry has no map, leave out mapId and expectedRevision, and one is created. To replace the picture of a map it has, send both: only the picture changes, and pins and fog stay where they were. Use this only when the user asks for a map, not for every floor plan. The map gets its own copy, so the attachment can be removed later. Needs Codex Cryptica open; it may be behind another tab. Only outcome 'saved' means it was saved.",
    // It can replace the picture of a map.
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["entityId", "imageId", "requestId"],
      properties: {
        entityId: id("The entry's ID from search_entities or get_entity."),
        imageId: id(
          "The attached image's ID from list_entity_images, including 'legacy-primary'.",
          64,
        ),
        requestId: id(
          "A new unique ID for this change. Repeat it only to retry the same change.",
        ),
        mapId: id(
          "The map whose picture to replace, from list_entity_maps. Leave out to create the entry's first map.",
          100,
        ),
        expectedRevision: id(
          "The map's revision from list_entity_maps. Required with mapId. Refused as stale_revision if the map has changed since.",
          200,
        ),
      },
    },
  },
];

/** The arguments as the app reads them, or null when they are not valid. */
export function encodeSetMapImage(args) {
  const parsed = parseSetEntityMapImage(args);
  return parsed && JSON.stringify(parsed);
}

const PARSERS = {
  [LIST_MAPS]: parseListEntityMaps,
  [MAP_PREVIEW]: parseGetMapPreview,
  [MAP_EXPORT]: parseExportMapImage,
};

export const isMapRead = (name) => Object.hasOwn(PARSERS, name);

/** The arguments as the app reads them, or null when they are not valid. */
export function encodeMapRead(name, args) {
  const parsed = PARSERS[name](args);
  return parsed && JSON.stringify(parsed);
}
