import {
  parseListEntityMaps,
  type Map as VaultMap,
  type MapReadErrorCode,
  type RequestEnvelope,
} from "schema";
import { makeScopedRevision } from "./scope";
import type { NoteSource } from "./types";

const MAX_LISTED_MAPS = 50;
const MAX_NAME_CHARS = 160;

/**
 * One map as the bridge may describe it: which entry it belongs to and its
 * image. Markers, tokens, fog, grid and hex notes are left out here, so no
 * reply can carry them by accident.
 */
export interface SharedMap {
  id: string;
  name: string;
  /** The image's path in the vault. It is part of the revision, never sent. */
  imageKey: string;
  /** Null until the app has opened the map once and measured its image. */
  dimensions: { width: number; height: number } | null;
  parentEntityId: string | null;
  isWorldMap: boolean;
  hiddenFromPlayers: boolean;
}

export function toSharedMap(
  map: VaultMap,
  isEntityHidden: (id: string) => boolean,
): SharedMap {
  const { width = 0, height = 0 } = map.dimensions ?? {};
  const parentEntityId = map.parentEntityId ?? null;
  return {
    id: map.id,
    name: map.name,
    imageKey: map.assetPath ?? "",
    dimensions: width > 0 && height > 0 ? { width, height } : null,
    parentEntityId,
    isWorldMap: map.isWorldMap === true,
    hiddenFromPlayers:
      map.playerVisible !== true ||
      (parentEntityId !== null && isEntityHidden(parentEntityId)),
  };
}

/**
 * Changes when the image, name, link or visibility does. Not with the size,
 * which the app records when a map is first opened.
 */
export async function mapRevision(
  map: SharedMap,
  scopedVaultId?: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      map.id,
      map.name,
      map.imageKey,
      map.parentEntityId,
      map.isWorldMap,
      map.hiddenFromPlayers,
    ]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(hash, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return scopedVaultId ? makeScopedRevision(scopedVaultId, hex) : hex;
}

export function mapErrorReply(
  errorCode: MapReadErrorCode,
  message: string,
  vaultId?: string,
): string {
  return JSON.stringify({
    status: "unavailable",
    errorCode,
    ...(vaultId ? { vaultId } : {}),
    message,
  });
}

const kindOf = (map: SharedMap): "world" | "entity" | "standalone" => {
  if (map.isWorldMap) return "world";
  return map.parentEntityId ? "entity" : "standalone";
};

async function summarize(map: SharedMap, scopedVaultId?: string) {
  return {
    mapId: map.id,
    name: map.name.slice(0, MAX_NAME_CHARS),
    kind: kindOf(map),
    background: map.imageKey ? "image" : "none",
    dimensions: map.dimensions,
    hiddenFromPlayers: map.hiddenFromPlayers,
    revision: await mapRevision(map, scopedVaultId),
  };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

interface MapReadOptions {
  source: NoteSource;
  envelope?: RequestEnvelope;
  /** Checked after each wait, before anything is put in a reply. */
  isCurrent: () => boolean;
}

/** Named in replies only when a client can reach more than one vault. */
const scopedVaultId = (envelope?: RequestEnvelope): string | undefined =>
  envelope?.contractVersion === 2 ? envelope.vaultId : undefined;

const NO_LINKED_MAP = {
  message:
    "This entry exists and has no linked map. It may still have images: see list_entity_images.",
};

async function loadMaps({
  source,
  envelope,
}: MapReadOptions): Promise<
  { ok: true; maps: SharedMap[] } | { ok: false; reply: string }
> {
  const vaultId = scopedVaultId(envelope);
  if (!source.listMaps) {
    return {
      ok: false,
      reply: JSON.stringify({
        status: "unavailable",
        errorCode: "tab_offline",
        reason: "foreground_required",
        ...(vaultId ? { vaultId } : {}),
        message:
          "Maps can only be read while Codex Cryptica is open in a browser tab with that vault. This does not mean the entry has no map. Ask the user to open it, then try again.",
      }),
    };
  }
  const maps = await source.listMaps();
  return maps
    ? { ok: true, maps }
    : {
        ok: false,
        reply: mapErrorReply(
          "maps_unavailable",
          "The maps of this vault are not loaded yet. This does not mean the entry has no map. Try again in a few seconds.",
          vaultId,
        ),
      };
}

/** Answers `list_entity_maps`: the maps linked to one entry. */
export async function listEntityMapsCommand(
  rawValue: string,
  options: MapReadOptions,
): Promise<string | null> {
  const args = parseListEntityMaps(parseJson(rawValue));
  if (!args) return null;
  const { source, envelope, isCurrent } = options;
  const loaded = await loadMaps(options);
  if (!isCurrent()) return null;
  if (!loaded.ok) return loaded.reply;
  const note = await source.readNote(args.entityId);
  if (!isCurrent() || note?.id !== args.entityId) return null;

  const vaultId = scopedVaultId(envelope);
  const linked = loaded.maps.filter(
    (map) => map.parentEntityId === args.entityId,
  );
  const maps = await Promise.all(
    linked.slice(0, MAX_LISTED_MAPS).map(async (map, index) => ({
      ...(await summarize(map, vaultId)),
      opensWithViewMap: index === 0,
    })),
  );
  return JSON.stringify({
    status: "ok",
    ...(vaultId ? { vaultId } : {}),
    entityId: args.entityId,
    total: linked.length,
    truncated: linked.length > maps.length,
    maps,
    ...(linked.length === 0 ? NO_LINKED_MAP : {}),
  });
}
