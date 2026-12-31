import type { Map as VaultMap, SetMapImageErrorCode } from "schema";
import type {
  CommitMapImage,
  CommitMapImageResult,
  OutboundImageReader,
} from "chat-bridge-engine";
import { convertToWebP } from "#lib/utils/image-processing.js";
import { deleteOpfsEntry, writeOpfsFile } from "#lib/utils/opfs.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";
import { toVaultSharedMap } from "./chat-bridge-maps";
import type { VaultStore } from "./vault.svelte";

type MapWriteVault = Pick<
  VaultStore,
  | "activeVaultId"
  | "areMapsLoaded"
  | "defaultVisibility"
  | "entities"
  | "getActiveVaultHandle"
  | "isGuest"
  | "maps"
  | "readFullEntity"
  | "saveMapsWithResult"
>;

export interface MapImageUndoInfo {
  vaultId: string;
  mapId: string;
  entityTitle: string;
  writtenPath: string;
  /** What the map showed before. Null when the map is new. */
  previous: Pick<VaultMap, "assetPath" | "dimensions"> | null;
  /** The map as it was written, to see whether the user has worked on it. */
  written: string;
}

export interface VaultMapImageWriterDeps {
  vault: MapWriteVault;
  readImage: OutboundImageReader;
  onSaved?: (undo: MapImageUndoInfo) => void;
  uuid?: () => string;
  convert?: (blob: Blob, quality?: number) => Promise<Blob>;
  writeFile?: typeof writeOpfsFile;
  deleteFile?: typeof deleteOpfsEntry;
}

const newId = () => systemIdGenerator.uuid();

type Refusal = Extract<CommitMapImageResult, { ok: false }>;

const refuse = (
  outcome: Refusal["outcome"],
  code: SetMapImageErrorCode | undefined,
  message: string,
): Refusal => ({
  ok: false,
  outcome,
  ...(code ? { code } : {}),
  message: `Nothing was changed. ${message}`,
});

const linkedMapOf = (vault: MapWriteVault, entityId: string) =>
  Object.values(vault.maps).find((map) => map.parentEntityId === entityId);

const staleMap = () =>
  refuse(
    "conflict",
    "stale_revision",
    "The map has changed. Call list_entity_maps again and use the new revision.",
  );

/** Whether a record still says what its checked revision was made from. */
const isSame = (vault: MapWriteVault, before: VaultMap, seen: string) =>
  vault.maps[before.id] !== undefined &&
  describe(vault, vault.maps[before.id]) === seen;

const describe = (vault: MapWriteVault, map: VaultMap) =>
  JSON.stringify(toVaultSharedMap(vault, map));

/** The map to change, or null for a new one, or why neither is possible. */
async function findTarget(
  vault: MapWriteVault,
  { entityId, mapId }: Parameters<CommitMapImage>[0],
  isExpected: Parameters<CommitMapImage>[2],
): Promise<{ ok: true; map: VaultMap | null } | Refusal> {
  const linked = linkedMapOf(vault, entityId);
  if (mapId === undefined) {
    return linked
      ? refuse(
          "conflict",
          "map_exists",
          `This entry already has a map (mapId ${linked.id}). To replace its picture, send that mapId and its revision from list_entity_maps.`,
        )
      : { ok: true, map: null };
  }
  const map = Object.hasOwn(vault.maps, mapId) ? vault.maps[mapId] : null;
  if (!map || map.parentEntityId !== entityId) {
    return refuse(
      "invalid",
      "map_not_found",
      "This entry has no map with that ID. Use list_entity_maps.",
    );
  }
  const seen = describe(vault, map);
  const isCurrent = await isExpected(toVaultSharedMap(vault, map));
  // The check takes a moment, in which the user may have changed the map.
  return isCurrent && isSame(vault, map, seen)
    ? { ok: true, map: vault.maps[mapId] }
    : staleMap();
}

async function readAttachedImage(
  { vault, readImage }: VaultMapImageWriterDeps,
  { entityId, imageId }: Parameters<CommitMapImage>[0],
  target: VaultMap | null,
): Promise<{ ok: true; blob: Blob } | Refusal> {
  const read = await readImage(
    entityId,
    imageId,
    undefined,
    vault.activeVaultId ?? undefined,
  );
  if (!read.ok) {
    if (read.errorCode === "unavailable") {
      return refuse("unavailable", undefined, read.message);
    }
    return refuse(
      "invalid",
      read.errorCode === "not_found" ? "image_not_found" : "image_unusable",
      read.message,
    );
  }
  const { bytes, mimeType, hiddenFromPlayers } = read.asset;
  if (target?.playerVisible && hiddenFromPlayers) {
    return refuse(
      "invalid",
      "image_hidden",
      "Players can see this map, and this image is hidden from them. Ask the user to change one of the two in Codex Cryptica first.",
    );
  }
  return {
    ok: true,
    blob: new Blob([new Uint8Array(bytes)], { type: mimeType }),
  };
}

const newMap = (
  id: string,
  name: string,
  entityId: string,
  assetPath: string,
): VaultMap => ({
  id,
  name,
  assetPath,
  // Measured by the app when the map is first opened.
  dimensions: { width: 0, height: 0 },
  parentEntityId: entityId,
  pins: [],
  fogOfWar: { maskPath: `maps/${id}_mask.png` },
});

/** Everything on a map but its size, which the app measures by itself. */
const contentsOf = ({ dimensions: _measured, ...rest }: VaultMap) =>
  JSON.stringify(rest);

/**
 * Puts a map record back, unless its picture has changed since. A new map is
 * removed only while it is untouched, so that no work on it is lost.
 */
function restore(
  vault: MapWriteVault,
  { mapId, writtenPath, previous, written }: MapImageUndoInfo,
): boolean {
  const live = vault.maps[mapId];
  if (live?.assetPath !== writtenPath) return false;
  if (previous) vault.maps[mapId] = { ...live, ...previous };
  else if (contentsOf(live) === written) delete vault.maps[mapId];
  else return false;
  return true;
}

type Edit = Parameters<CommitMapImage>[0];
type IsExpected = Parameters<CommitMapImage>[2];

/** Why the vault cannot be written to now, or null. */
function blockerOf(
  vault: MapWriteVault,
  vaultId: string | null,
  current: () => boolean,
): Refusal | null {
  if (
    !current() ||
    vault.isGuest ||
    !vaultId ||
    vault.activeVaultId !== vaultId
  )
    return refuse(
      "unavailable",
      undefined,
      "The vault or the connection changed.",
    );
  // Saving before they are read would replace every map with this one.
  return vault.areMapsLoaded
    ? null
    : refuse(
        "unavailable",
        "maps_unavailable",
        "The maps of this vault are not loaded yet. Try again in a few seconds.",
      );
}

/** Everything that can be refused before a file is written. */
async function prepareImage(
  deps: VaultMapImageWriterDeps,
  edit: Edit,
  isExpected: IsExpected,
  blocker: () => Refusal | null,
): Promise<{ ok: true; title: string; webp: Blob } | Refusal> {
  const entity = await deps.vault.readFullEntity(edit.entityId);
  const blocked = blocker();
  if (blocked) return blocked;
  if (!entity) {
    return refuse("invalid", "entity_not_found", "There is no such entry.");
  }
  const target = await findTarget(deps.vault, edit, isExpected);
  if (!target.ok) return target;
  const image = await readAttachedImage(deps, edit, target.map);
  if (!image.ok) return image;
  const { convert = convertToWebP } = deps;
  const webp = await convert(image.blob, 0.85).catch(() => null);
  return webp
    ? { ok: true, title: entity.title, webp }
    : refuse("invalid", "image_unusable", "The image could not be converted.");
}

const pictureOf = ({ assetPath, dimensions }: VaultMap) => ({
  assetPath,
  dimensions,
});

/** The same map with another picture, which the app measures when it opens. */
const withPicture = (map: VaultMap | null, assetPath: string) =>
  map && { ...map, assetPath, dimensions: { width: 0, height: 0 } };

/** Looks once more, because reading and writing the image took time. */
async function findTargetAgain(
  vault: MapWriteVault,
  edit: Edit,
  isExpected: IsExpected,
  blocker: () => Refusal | null,
) {
  const target = await findTarget(vault, edit, isExpected);
  return blocker() ?? target;
}

/** Throws when the map has to stay, and with it the file that it shows. */
function rollBack(vault: MapWriteVault, undo: MapImageUndoInfo) {
  if (restore(vault, undo)) return;
  if (vault.maps[undo.mapId]?.assetPath === undo.writtenPath) {
    throw new Error("The new map is in use, so it was kept.");
  }
}

/** Points the entry's map, or a new one, at a file that has been written. */
async function commitRecord(
  { vault, onSaved, uuid = newId }: VaultMapImageWriterDeps,
  edit: Edit,
  isExpected: IsExpected,
  blocker: () => Refusal | null,
  { title, writtenPath }: { title: string; writtenPath: string },
): Promise<CommitMapImageResult> {
  const target = await findTargetAgain(vault, edit, isExpected, blocker);
  if (!target.ok) return target;
  const before = target.map;
  const mapId = before ? before.id : uuid();
  if (before && vault.maps[mapId] !== before) return staleMap();
  const next =
    withPicture(before, writtenPath) ??
    newMap(mapId, `${title} Map`, edit.entityId, writtenPath);
  const undo: MapImageUndoInfo = {
    vaultId: vault.activeVaultId!,
    mapId,
    entityTitle: title,
    writtenPath,
    previous: before && pictureOf(before),
    written: contentsOf(next),
  };
  vault.maps[mapId] = next;
  if (!(await vault.saveMapsWithResult())) {
    rollBack(vault, undo);
    return refuse("unavailable", "save_failed", "The map could not be saved.");
  }
  onSaved?.(undo);
  return {
    ok: true,
    replaced: before !== null,
    map: toVaultSharedMap(vault, vault.maps[mapId]),
  };
}

/**
 * Copies an attached image into the vault's maps and points the entry's map at
 * it. Unlike the app's own upload, it never changes which map is open, and it
 * keeps the old file so that the user can undo.
 */
export function createVaultMapImageWriter(
  deps: VaultMapImageWriterDeps,
): CommitMapImage {
  const {
    vault,
    uuid = newId,
    writeFile = writeOpfsFile,
    deleteFile = deleteOpfsEntry,
  } = deps;

  return async (edit, current, isExpected) => {
    const vaultId = vault.activeVaultId;
    const blocker = () => blockerOf(vault, vaultId, current);
    const prepared =
      blocker() ?? (await prepareImage(deps, edit, isExpected, blocker));
    if (!prepared.ok) return prepared;
    const dir = await vault.getActiveVaultHandle();
    const blocked = blocker();
    if (blocked) return blocked;
    if (!dir) {
      return refuse("unavailable", undefined, "The vault is not open.");
    }

    const file = ["maps", `${uuid()}.webp`];
    const discard = () => deleteFile(dir, file, dir.name).catch(() => {});
    try {
      await writeFile(file, prepared.webp, dir, dir.name);
    } catch {
      await discard();
      return refuse(
        "unavailable",
        "save_failed",
        "The image could not be saved. The device may be out of space.",
      );
    }
    // If this throws, the map may have been saved, so the file has to stay.
    const result = await commitRecord(deps, edit, isExpected, blocker, {
      title: prepared.title,
      writtenPath: file.join("/"),
    });
    if (!result.ok) await discard();
    return result;
  };
}

/**
 * Undoes a picture that ChatGPT set, unless the map has changed since. A new
 * map is removed from the list first, and its file only once that is saved.
 */
export async function undoMapImage(
  vault: MapWriteVault,
  undo: MapImageUndoInfo,
  deleteFile: typeof deleteOpfsEntry = deleteOpfsEntry,
): Promise<boolean> {
  const { mapId, vaultId, writtenPath, previous } = undo;
  const isOpen = () => vault.activeVaultId === vaultId;
  if (!isOpen()) return false;
  const dir = await vault.getActiveVaultHandle();
  // Saving while maps are being read would replace them with an older list.
  if (!dir || vault.isGuest || !isOpen() || !vault.areMapsLoaded) return false;

  const live = vault.maps[mapId];
  if (!restore(vault, undo)) return false;
  if (await vault.saveMapsWithResult()) {
    if (!previous) {
      await deleteFile(dir, writtenPath.split("/"), dir.name).catch(() => {});
    }
    return true;
  }
  // Put it back as it was, unless another change got there first.
  const now = vault.maps[mapId];
  if (isOpen() && now?.assetPath === previous?.assetPath) {
    vault.maps[mapId] = { ...(now ?? live), ...pictureOf(live) };
  }
  return false;
}
