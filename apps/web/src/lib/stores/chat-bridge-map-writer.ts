import {
  resolveEntityImages,
  type Entity,
  type Map as VaultMap,
  type SetMapImageErrorCode,
} from "schema";
import type {
  CommitMapImage,
  CommitMapImageResult,
  OutboundImageReader,
} from "chat-bridge-engine";
import { convertToWebP } from "#lib/utils/image-processing.js";
import { parseMarkdown } from "#lib/utils/markdown.js";
import {
  deleteOpfsEntry,
  readFileAsText,
  writeOpfsFile,
} from "#lib/utils/opfs.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";
import { toVaultSharedMap } from "./chat-bridge-maps";
import { isAttachmentHidden } from "./chat-bridge-outbound-images";
import type { VaultStore } from "./vault.svelte";

type MapWriteVault = Pick<
  VaultStore,
  | "activeVaultId"
  | "areMapsCurrent"
  | "areMapsLoaded"
  | "defaultVisibility"
  | "entities"
  | "getActiveVaultHandle"
  | "isGuest"
  | "maps"
  | "readFullEntity"
  | "saveMapsWithResult"
>;

/** What it takes to give a map its former picture back. */
export interface MapImageUndoInfo {
  vaultId: string;
  mapId: string;
  writtenPath: string;
  previous: Pick<VaultMap, "assetPath" | "dimensions">;
}

export interface SavedMapImage {
  entityTitle: string;
  /** Null for a new map. Only the user removes a map, as it may hold work. */
  undo: MapImageUndoInfo | null;
}

export interface VaultMapImageWriterDeps {
  vault: MapWriteVault;
  readImage: OutboundImageReader;
  onSaved?: (saved: SavedMapImage) => void;
  uuid?: () => string;
  convert?: (blob: Blob, quality?: number) => Promise<Blob>;
  writeFile?: typeof writeOpfsFile;
  deleteFile?: typeof deleteOpfsEntry;
  readText?: typeof readFileAsText;
}

const newId = () => systemIdGenerator.uuid();

type Edit = Parameters<CommitMapImage>[0];
type IsExpected = Parameters<CommitMapImage>[2];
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

const hiddenImage = () =>
  refuse(
    "invalid",
    "image_hidden",
    "Players can see this map, and this image is hidden from them. Ask the user to change one of the two in Codex Cryptica first.",
  );

/** The attachment as the entry has it now. */
function attachmentOf(
  vault: MapWriteVault,
  { entityId, imageId }: Edit,
  entity: Entity | undefined = vault.entities[entityId],
) {
  const image =
    entity && resolveEntityImages(entity).find(({ id }) => id === imageId);
  return image
    ? {
        path: image.image,
        isHidden: isAttachmentHidden(entity, image, vault.defaultVisibility),
      }
    : null;
}

/**
 * Whether the entry's file still lets players see the image. Another tab may
 * have hidden it, which reaches this tab's memory only after a moment.
 */
async function isStoredImageShown(
  { vault, readText = readFileAsText }: VaultMapImageWriterDeps,
  edit: Edit,
  path: string | undefined,
): Promise<boolean> {
  const live = vault.entities[edit.entityId];
  const dir = await vault.getActiveVaultHandle();
  if (!live || !dir) return false;
  const text = await readText(
    dir,
    [live._path ?? `${live.id}.md`].flat(),
  ).catch(() => null);
  if (!text) return false;
  const stored = attachmentOf(vault, edit, {
    ...live,
    image: undefined,
    images: undefined,
    ...parseMarkdown(text).metadata,
  } as Entity);
  return stored !== null && stored.path === path && !stored.isHidden;
}

/** Why another tab's changes rule this edit out, or null. */
async function otherTabBlockerOf(
  deps: VaultMapImageWriterDeps,
  edit: Edit,
  path: string | undefined,
): Promise<Refusal | null> {
  const { vault } = deps;
  if (!(await vault.areMapsCurrent())) {
    return refuse(
      "conflict",
      "stale_revision",
      "The maps of this vault were changed in another tab. Ask the user to reload Codex Cryptica, then call list_entity_maps again.",
    );
  }
  const target = edit.mapId ? vault.maps[edit.mapId] : undefined;
  return !target?.playerVisible || (await isStoredImageShown(deps, edit, path))
    ? null
    : refuse(
        "invalid",
        "image_hidden",
        "Players can see this map, and the saved entry does not show them this image. Ask the user to check it in Codex Cryptica first.",
      );
}

/** Why the map or the image that was read may no longer be used, or null. */
function changeBlockerOf(
  vault: MapWriteVault,
  edit: Edit,
  path: string | undefined,
  target: VaultMap | null,
): Refusal | null {
  if (target && vault.maps[target.id] !== target) return staleMap();
  const now = attachmentOf(vault, edit);
  if (!now || now.path !== path) {
    return refuse(
      "invalid",
      "image_not_found",
      "The image was removed or replaced in the meantime.",
    );
  }
  return target?.playerVisible && now.isHidden ? hiddenImage() : null;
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
    return hiddenImage();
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

/** Gives a map its former picture back, unless it has changed since. */
function restore(
  vault: MapWriteVault,
  { mapId, writtenPath, previous }: MapImageUndoInfo,
): boolean {
  const live = vault.maps[mapId];
  if (live?.assetPath !== writtenPath) return false;
  vault.maps[mapId] = { ...live, ...previous };
  return true;
}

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
): Promise<
  | { ok: true; title: string; webp: Blob; imagePath: string | undefined }
  | Refusal
> {
  const entity = await deps.vault.readFullEntity(edit.entityId);
  const blocked = blocker();
  if (blocked) return blocked;
  if (!entity) {
    return refuse("invalid", "entity_not_found", "There is no such entry.");
  }
  const target = await findTarget(deps.vault, edit, isExpected);
  if (!target.ok) return target;
  const imagePath = attachmentOf(deps.vault, edit)?.path;
  const image = await readAttachedImage(deps, edit, target.map);
  if (!image.ok) return image;
  const { convert = convertToWebP } = deps;
  const webp = await convert(image.blob, 0.85).catch(() => null);
  return webp
    ? { ok: true, title: entity.title, webp, imagePath }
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

/**
 * Saves the maps, or puts a replaced picture back. A new map stays when this
 * fails: the user may already work on it, and the next save of any map stores
 * it. Throwing tells the client to look before it tries again.
 */
async function storeMaps(
  vault: MapWriteVault,
  undo: MapImageUndoInfo | null,
): Promise<Refusal | null> {
  if (await vault.saveMapsWithResult({ onlyIfCurrent: true })) return null;
  if (!undo) throw new Error("The new map has not been stored yet.");
  restore(vault, undo);
  return refuse("unavailable", "save_failed", "The map could not be saved.");
}

interface WrittenImage {
  title: string;
  writtenPath: string;
  /** Where the entry had the image when it was read. */
  imagePath: string | undefined;
}

/** Points the entry's map, or a new one, at a file that has been written. */
async function commitRecord(
  deps: VaultMapImageWriterDeps,
  edit: Edit,
  isExpected: IsExpected,
  blocker: () => Refusal | null,
  { title, writtenPath, imagePath }: WrittenImage,
): Promise<CommitMapImageResult> {
  const { vault, onSaved, uuid = newId } = deps;
  const target =
    (await otherTabBlockerOf(deps, edit, imagePath)) ??
    (await findTargetAgain(vault, edit, isExpected, blocker));
  if (!target.ok) return target;
  const before = target.map;
  const mapId = before ? before.id : uuid();
  // Nothing may be awaited from here until the map has changed.
  const blocked = changeBlockerOf(vault, edit, imagePath, before);
  if (blocked) return blocked;
  const undo = before && {
    vaultId: vault.activeVaultId!,
    mapId,
    writtenPath,
    previous: pictureOf(before),
  };
  vault.maps[mapId] =
    withPicture(before, writtenPath) ??
    newMap(mapId, `${title} Map`, edit.entityId, writtenPath);
  const failed = await storeMaps(vault, undo);
  if (failed) return failed;
  onSaved?.({ entityTitle: title, undo });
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
    // Once a map has named the file, it stays: another save may have stored it.
    const result = await commitRecord(deps, edit, isExpected, blocker, {
      title: prepared.title,
      writtenPath: file.join("/"),
      imagePath: prepared.imagePath,
    });
    if (!result.ok && result.code !== "save_failed") await discard();
    return result;
  };
}

/** Undoes a replaced picture, unless the map has changed since. */
export async function undoMapImage(
  vault: MapWriteVault,
  undo: MapImageUndoInfo,
): Promise<boolean> {
  const { mapId, vaultId, writtenPath, previous } = undo;
  const isOpen = () => vault.activeVaultId === vaultId;
  // Saving while maps are being read would replace them with an older list.
  if (vault.isGuest || !isOpen() || !vault.areMapsLoaded) return false;
  const live = vault.maps[mapId];
  if (!restore(vault, undo)) return false;
  if (await vault.saveMapsWithResult({ onlyIfCurrent: true })) return true;
  if (isOpen()) {
    restore(vault, {
      ...undo,
      writtenPath: previous.assetPath,
      previous: { ...pictureOf(live), assetPath: writtenPath },
    });
  }
  return false;
}
