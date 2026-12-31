import { parseGetMapPreview } from "schema";
import {
  createOutboundGuard,
  encodePreview,
  errorReply,
  finishPreviewReply,
  parseJson,
  readAndValidate,
  resolveOutboundResponseVaultId,
  type OutboundImageDependencies,
} from "./image-outbound";
import { mapErrorReply, mapRevision } from "./map-reads";
import type { MapPreviewReader } from "./types";

const MAP_PREVIEW_TIMEOUT_MS = 15_000;
const MAX_NAME_CHARS = 80;

export interface MapPreviewDependencies extends OutboundImageDependencies {
  readMapForPreview?: MapPreviewReader;
}

/** Answers `get_map_preview`: a small picture of the map's image. */
export async function handleGetMapPreview(
  rawValue: string,
  deps: MapPreviewDependencies,
): Promise<string> {
  const vaultId = resolveOutboundResponseVaultId(deps);
  const args = parseGetMapPreview(parseJson(rawValue));
  if (!args) {
    return errorReply(
      "invalid_image_source",
      "Invalid arguments for get_map_preview.",
      vaultId,
    );
  }
  const guard = createOutboundGuard(deps, MAP_PREVIEW_TIMEOUT_MS);
  try {
    if (!guard.checkAllowed()) return guard.abortReply();
    const read = deps.readMapForPreview;
    if (!read) {
      return errorReply(
        "unavailable",
        "Map previews are not available on this device.",
        vaultId,
      );
    }
    const targetVaultId = deps.envelope?.vaultId ?? deps.getGrant().vaultId;
    const loaded = await readAndValidate(
      () => read(args.mapId, guard.signal, targetVaultId),
      guard,
      vaultId,
    );
    if (!loaded.ok) return loaded.reply;
    const { map } = loaded.asset;

    const revision = await mapRevision(
      map,
      deps.envelope?.contractVersion === 2 ? targetVaultId : undefined,
    );
    if (
      args.expectedRevision !== undefined &&
      args.expectedRevision !== revision
    ) {
      return mapErrorReply(
        "stale_revision",
        "This map has changed since that revision. Call list_entity_maps again and use the new one.",
        vaultId,
      );
    }

    const encoded = await encodePreview(loaded, deps, guard, vaultId);
    if (!encoded.ok) return encoded.reply;
    const { preview } = encoded;
    return finishPreviewReply(
      {
        status: "ok",
        ...(vaultId ? { vaultId } : {}),
        mapId: map.id,
        name: map.name.slice(0, MAX_NAME_CHARS),
        revision,
        hiddenFromPlayers: map.hiddenFromPlayers,
        width: preview.width,
        height: preview.height,
        mimeType: preview.mimeType,
        byteLength: preview.bytes.byteLength,
        sourceWidth: loaded.validated.width,
        sourceHeight: loaded.validated.height,
      },
      preview,
      vaultId,
    );
  } finally {
    guard.dispose();
  }
}
