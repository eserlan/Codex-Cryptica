import {
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  parseStageMapImageExport,
  type StageMapImageExportInput,
} from "schema";
import { attachVaultIdToReply } from "./edits";
import {
  createOutboundGuard,
  errorReply,
  parseJson,
  readAndValidate,
  resolveOutboundResponseVaultId,
  uploadOutboundExportBytes,
  verifyOutboundExportScope,
  type StageOutboundExportDependencies,
} from "./image-outbound";
import type { ValidatedImageMeta } from "./image-validation";
import { mapErrorReply, mapRevision, type SharedMap } from "./map-reads";
import type { MapPreviewReader } from "./types";

const MAP_EXPORT_TIMEOUT_MS = 15_000;
const MAX_NAME_CHARS = 80;

const UNCALIBRATED_REASON =
  "Native map display dimensions have not been recorded yet (the map has not been opened in Codex Cryptica since its image was set). Pixel dimensions width/height reflect the exported source image; open the map once before placing native coordinates.";

export type MapCoordinateSpace =
  | {
      calibrated: true;
      origin: { x: 0; y: 0 };
      topLeft: { x: number; y: number };
      bottomRight: { x: number; y: number };
      extent: { width: number; height: number };
      pixelToMapScale: { x: number; y: number };
      physicalScaleCalibrated: false;
    }
  | {
      calibrated: false;
      physicalScaleCalibrated: false;
      reason: string;
    };

function hasPositiveDimensions(
  size: { width: number; height: number } | null | undefined,
): size is { width: number; height: number } {
  return Boolean(size && size.width > 0 && size.height > 0);
}

/**
 * Computes how exported background pixels `(0..imageWidth, 0..imageHeight)` map
 * onto Codex Cryptica's centered native map coordinate space (`renderMap` draws
 * the image across `[-displayWidth / 2, +displayWidth / 2]` horizontally and
 * `[-displayHeight / 2, +displayHeight / 2]` vertically).
 *
 * Physical world units (feet/metres/miles) are never inferred.
 */
export function buildMapCoordinateSpace(
  map: Pick<SharedMap, "dimensions">,
  imageSize: { width: number; height: number },
): MapCoordinateSpace {
  const display = map.dimensions;
  if (!hasPositiveDimensions(display) || !hasPositiveDimensions(imageSize)) {
    return {
      calibrated: false,
      physicalScaleCalibrated: false,
      reason: UNCALIBRATED_REASON,
    };
  }
  return {
    calibrated: true,
    origin: { x: 0, y: 0 },
    topLeft: { x: -display.width / 2, y: -display.height / 2 },
    bottomRight: { x: display.width / 2, y: display.height / 2 },
    extent: { width: display.width, height: display.height },
    pixelToMapScale: {
      x: display.width / imageSize.width,
      y: display.height / imageSize.height,
    },
    physicalScaleCalibrated: false,
  };
}

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function buildMapExportFileName(map: SharedMap, mimeType: string): string {
  const ext = MIME_TO_EXT[mimeType] ?? "bin";
  const slug = map.name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const base = slug || `map-${map.id.slice(0, 32)}`;
  return `${base}.${ext}`;
}

export interface StageMapExportDependencies extends StageOutboundExportDependencies {
  readMapForPreview?: MapPreviewReader;
}

interface VerifiedMapAsset {
  map: SharedMap;
  bytes: Uint8Array;
  validated: ValidatedImageMeta;
  revision: string;
}

async function readAndVerifyMapAsset(
  parsed: StageMapImageExportInput,
  targetVaultId: string,
  responseVaultId: string | undefined,
  deps: StageMapExportDependencies,
  guard: ReturnType<typeof createOutboundGuard>,
): Promise<
  { ok: true; verified: VerifiedMapAsset } | { ok: false; reply: string }
> {
  const read = deps.readMapForPreview;
  if (!read) {
    return {
      ok: false,
      reply: errorReply(
        "unavailable",
        "Map image export is not available on this device.",
        responseVaultId,
      ),
    };
  }
  const loaded = await readAndValidate(
    () => read(parsed.mapId, guard.signal, targetVaultId),
    guard,
    responseVaultId,
  );
  if (!loaded.ok) return loaded;

  const {
    asset: { map, bytes },
    validated,
  } = loaded;
  const revision = await mapRevision(
    map,
    deps.envelope?.contractVersion === 2 ? targetVaultId : undefined,
  );
  if (!guard.checkAllowed()) return { ok: false, reply: guard.abortReply() };
  if (
    parsed.expectedRevision !== undefined &&
    parsed.expectedRevision !== revision
  ) {
    return {
      ok: false,
      reply: mapErrorReply(
        "stale_revision",
        "This map has changed since that revision. Call list_entity_maps again and use the new one.",
        responseVaultId,
      ),
    };
  }
  return { ok: true, verified: { map, bytes, validated, revision } };
}

function buildStagedMapReply(
  parsed: StageMapImageExportInput,
  verified: VerifiedMapAsset,
  responseVaultId: string | undefined,
): string {
  const { map, validated, revision } = verified;
  return attachVaultIdToReply(
    JSON.stringify({
      status: "staged",
      exportId: parsed.exportId,
      mapId: map.id,
      name: map.name.slice(0, MAX_NAME_CHARS),
      revision,
      hiddenFromPlayers: map.hiddenFromPlayers,
      mimeType: validated.mimeType,
      width: validated.width,
      height: validated.height,
      byteLength: validated.bytes,
      sha256: validated.sourceSha256,
      mode: parsed.mode,
      fileName: buildMapExportFileName(map, validated.mimeType),
      coordinateSpace: buildMapCoordinateSpace(map, {
        width: validated.width,
        height: validated.height,
      }),
    }),
    responseVaultId,
  );
}

async function runStagedMapExport(
  parsed: StageMapImageExportInput,
  targetVaultId: string,
  responseVaultId: string | undefined,
  deps: StageMapExportDependencies,
  guard: ReturnType<typeof createOutboundGuard>,
): Promise<string> {
  if (!guard.checkAllowed()) return guard.abortReply();
  const loaded = await readAndVerifyMapAsset(
    parsed,
    targetVaultId,
    responseVaultId,
    deps,
    guard,
  );
  if (!loaded.ok) return loaded.reply;

  const { verified } = loaded;
  if (
    parsed.mode === "resource" &&
    verified.validated.bytes > MAX_RESOURCE_EXPORT_RAW_BYTES
  ) {
    return errorReply(
      "too_large_for_resource",
      'Map image exceeds the 48 KiB limit for embedded resource mode. Retry export_map_image with mode: "url".',
      responseVaultId,
    );
  }
  if (!guard.checkAllowed()) return guard.abortReply();

  const uploaded = await uploadOutboundExportBytes(
    parsed,
    verified.bytes,
    verified.validated.sourceSha256,
    deps,
    guard,
    responseVaultId,
  );
  if (!uploaded.ok) return uploaded.reply;
  return buildStagedMapReply(parsed, verified, responseVaultId);
}

/**
 * Validates a vault-local native map background image (without pins, tokens,
 * fog, or annotations) and streams its original bytes at full source resolution
 * to the single-use authenticated `POST /outbound/:exportId` endpoint.
 */
export async function handleStageMapImageExport(
  rawValue: string,
  deps: StageMapExportDependencies,
): Promise<string> {
  const responseVaultId = resolveOutboundResponseVaultId(deps);
  const parsed = parseStageMapImageExport(parseJson(rawValue));
  if (!parsed) {
    return errorReply(
      "invalid_image_source",
      "Invalid stage_map_image_export payload.",
      responseVaultId,
    );
  }
  const scope = verifyOutboundExportScope(parsed, deps);
  if (!scope.ok) return scope.reply;

  const guard = createOutboundGuard(
    deps,
    deps.timeoutMs ?? MAP_EXPORT_TIMEOUT_MS,
  );
  try {
    return await runStagedMapExport(
      parsed,
      scope.targetVaultId,
      scope.responseVaultId,
      deps,
      guard,
    );
  } catch {
    if (guard.signal.aborted) return guard.abortReply();
    return errorReply(
      "unavailable",
      "Could not upload the map image to the relay.",
      responseVaultId,
    );
  } finally {
    guard.dispose();
  }
}
