import { isPlayerSafeEntity, type Map as VaultMap } from "schema";
import {
  toSharedMap,
  type MapPreviewReader,
  type MapPreviewReaderResult,
  type SharedMap,
} from "chat-bridge-engine";
import { readOpfsBlob } from "#lib/utils/opfs.js";
import {
  readOpfsImageBlob,
  resolveVaultLocalImageSegments,
  validateVaultImageBlob,
  type ReadBlobFn,
} from "./chat-bridge-outbound-images";
import type { VaultStore } from "./vault.svelte";

type MapView = Pick<VaultStore, "defaultVisibility" | "entities" | "isGuest"> &
  Partial<Pick<VaultStore, "areMapsLoaded" | "maps">>;

/** The active vault's maps, or null while they are not loaded. */
export function listSharedMaps(view: MapView): SharedMap[] | null {
  if (view.isGuest || !view.areMapsLoaded || !view.maps) return null;
  return Object.values(view.maps).map((map) => toVaultSharedMap(view, map));
}

export const toVaultSharedMap = (view: MapView, map: VaultMap): SharedMap =>
  toSharedMap(map, (id) => {
    const entity = view.entities[id];
    return !entity || !isPlayerSafeEntity(entity, view.defaultVisibility);
  });

export interface VaultMapPreviewReaderDeps {
  vault: MapView &
    Pick<
      VaultStore,
      "activeVaultId" | "isInitialized" | "getActiveVaultHandle"
    >;
  isAiDisabled: () => boolean;
  readBlob?: ReadBlobFn;
}

const fail = (
  errorCode: Extract<MapPreviewReaderResult, { ok: false }>["errorCode"],
  message: string,
): Extract<MapPreviewReaderResult, { ok: false }> => ({
  ok: false,
  errorCode,
  message,
});

/** Finds a map and the vault file its picture is in. */
function findMapImage(
  view: MapView,
  mapId: string,
):
  | { ok: true; map: SharedMap; segments: string[] }
  | Extract<MapPreviewReaderResult, { ok: false }> {
  const map = listSharedMaps(view)?.find((item) => item.id === mapId);
  if (!view.areMapsLoaded) {
    return fail(
      "maps_unavailable",
      "The maps of this vault are not loaded yet. Try again in a few seconds.",
    );
  }
  if (!map) return fail("map_not_found", "No map with that ID in this vault.");
  if (!map.imageKey) {
    return fail(
      "no_map_image",
      "This map exists but has no background image, so there is no picture of it.",
    );
  }
  const segments = resolveVaultLocalImageSegments(map.imageKey);
  return segments
    ? { ok: true, map, segments }
    : fail(
        "invalid_image_source",
        "Only map images stored in the vault can be shown.",
      );
}

/** Reads the picture that View Map draws. */
export function createVaultMapPreviewReader(
  deps: VaultMapPreviewReaderDeps,
): MapPreviewReader {
  const { vault, readBlob = readOpfsBlob } = deps;

  return async (mapId, signal, expectedVaultId) => {
    const vaultId = vault.activeVaultId;
    const isStillCurrent = () =>
      !signal?.aborted &&
      vault.isInitialized &&
      !vault.isGuest &&
      Boolean(vaultId) &&
      vault.activeVaultId === vaultId &&
      (expectedVaultId === undefined || vaultId === expectedVaultId) &&
      !deps.isAiDisabled();
    if (!isStillCurrent()) {
      return fail("unavailable", "The active vault is not available.");
    }
    const found = findMapImage(vault, mapId);
    if (!found.ok) return found;
    const { map, segments } = found;

    const read = await readOpfsImageBlob(
      deps,
      readBlob,
      segments,
      isStillCurrent,
    );
    if (!read.ok) return read.result as MapPreviewReaderResult;
    const checked = await validateVaultImageBlob(read.blob, isStillCurrent);
    if (!checked.ok) return checked.result as MapPreviewReaderResult;
    return { ok: true, asset: { map, bytes: checked.bytes } };
  };
}
