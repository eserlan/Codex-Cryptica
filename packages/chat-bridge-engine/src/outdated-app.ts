/**
 * The relay is deployed separately, so it can offer a tool that this copy of
 * the app is too old to know. Says so, instead of blaming the request.
 */
const APP_OUTDATED = {
  status: "unavailable",
  errorCode: "app_outdated",
  message:
    "Nothing was changed. The Codex Cryptica that answered is an older version without this tool. Ask the user to reload every open Codex Cryptica tab, and to accept the update if one is offered. Then try again.",
} as const;

export type AppOutdated = typeof APP_OUTDATED;

/**
 * Commands that can be refused although this version knows them, because the
 * connection is read-only or no tab is in front. `awake` is a probe, and the
 * relay expects a refusal from it.
 */
const KNOWN_COMMANDS: ReadonlySet<string> = new Set([
  "awake",
  "vault_availability",
  "search_entities",
  "get_entity",
  "list_relationships",
  "get_entity_field",
  "list_labels",
  "list_entity_images",
  "list_entity_maps",
  "get_map_preview",
  "export_map_image",
  "stage_map_image_export",
  "audit_vault",
  "analyze_graph",
  "get_subgraph",
  "get_image_transfer_status",
  "get_entity_image_preview",
  "export_entity_image",
  "stage_entity_image_export",
  "create_entity",
  "create_relationship",
  "update_relationship",
  "delete_relationship",
  "update_entity",
  "patch_entity_field",
  "update_entity_labels",
  "update_entity_aliases",
  "move_entity",
  "request_image_transfer",
  "ingest_image_transfer",
  "add_entity_image",
  "update_entity_image",
  "detach_entity_image",
  "set_entity_map_image",
]);

/** The answer to a command that this version does not know, or null. */
export const answerIfOutdated = (name: string): AppOutdated | null =>
  name && !KNOWN_COMMANDS.has(name) ? APP_OUTDATED : null;
