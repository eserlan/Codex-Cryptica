import {
  ARTWORK_GENRES,
  validateOpenCatalogueAsset,
  type ArtworkCatalogueGenre,
  type OpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { normalizeAdminActor } from "schema";
import { AdminConsoleService, type Audited } from "./admin-console";
import { parseCueInput, parseStudioCrop } from "./artwork-studio-seed";

export interface EditedAssetInput {
  readonly alt: string;
  readonly genresInput: string;
  readonly primaryInput: string;
  readonly settingInput: string;
  readonly moodInput: string;
  readonly timeInput: string;
  readonly demographicInput: string;
  readonly featureInput: string;
  readonly excludesInput: string;
  readonly cropX: string;
  readonly cropY: string;
}

export function buildEditedCatalogueAsset(
  base: OpenCatalogueAsset,
  input: EditedAssetInput,
): { ok: true; asset: OpenCatalogueAsset } | { ok: false; error: string } {
  const genres = input.genresInput
    .split(",")
    .map((g) => g.trim().toLowerCase())
    .filter(Boolean) as ArtworkCatalogueGenre[];
  if (!genres.length || genres.some((g) => !ARTWORK_GENRES.includes(g))) {
    return { ok: false, error: "Genres must be valid catalogue genre slugs." };
  }
  const fields = {
    primary: parseCueInput(input.primaryInput),
    setting: parseCueInput(input.settingInput),
    mood: parseCueInput(input.moodInput),
    time: parseCueInput(input.timeInput),
    demographic: parseCueInput(input.demographicInput),
    feature: parseCueInput(input.featureInput),
    excludes: parseCueInput(input.excludesInput),
  };
  const invalid = Object.values(fields).flatMap((f) => f.invalid);
  if (invalid.length > 0) {
    return { ok: false, error: `Invalid cue(s): ${invalid.join(", ")}` };
  }
  const hasCrop = input.cropX.trim() !== "" || input.cropY.trim() !== "";
  const crop = hasCrop ? parseStudioCrop(input.cropX, input.cropY) : undefined;
  if (hasCrop && !crop) {
    return { ok: false, error: "Crop coordinates must be between 0 and 1." };
  }
  const next: OpenCatalogueAsset = {
    ...base,
    alt: input.alt.trim(),
    genres,
    primaryCues: fields.primary.cues,
    settingCues: fields.setting.cues,
    moodCues: fields.mood.cues,
    timeCues: fields.time.cues,
    excludes: fields.excludes.cues,
    ...(base.type === "npc"
      ? { demographicCues: fields.demographic.cues }
      : {}),
  };
  if (base.type === "npc") {
    if (fields.feature.cues.length) next.featureCues = fields.feature.cues;
    else delete next.featureCues;
  }
  if (crop) next.crop = crop;
  else delete next.crop;
  const checked = validateOpenCatalogueAsset(next);
  return checked.ok
    ? { ok: true, asset: checked.asset }
    : { ok: false, error: checked.message };
}

function rowSearchText(row: CatalogueAssetRow): string {
  return [
    row.assetId,
    row.asset.alt,
    ...row.asset.primaryCues,
    ...row.asset.settingCues,
    ...row.asset.moodCues,
    ...row.asset.timeCues,
    ...(row.asset.demographicCues ?? []),
    ...(row.asset.featureCues ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

function matchesCatalogueStatus(
  withdrawn: boolean | undefined,
  status: "all" | "active" | "withdrawn",
): boolean {
  if (status === "active") return !withdrawn;
  if (status === "withdrawn") return Boolean(withdrawn);
  return true;
}

export function filterCatalogueRows(
  items: readonly CatalogueAssetRow[],
  filters: {
    readonly query: string;
    readonly type: string;
    readonly genre: ArtworkCatalogueGenre | "";
    readonly status: "all" | "active" | "withdrawn";
  },
): CatalogueAssetRow[] {
  const q = filters.query.trim().toLowerCase();
  return items.filter((row) => {
    if (filters.type && row.asset.type !== filters.type) return false;
    if (filters.genre && !row.asset.genres.includes(filters.genre))
      return false;
    if (!matchesCatalogueStatus(row.asset.withdrawn, filters.status)) {
      return false;
    }
    return !q || rowSearchText(row).includes(q);
  });
}

export interface CatalogueAssetRow {
  readonly assetId: string;
  readonly source: "seed" | "studio";
  readonly revision: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
  readonly asset: OpenCatalogueAsset;
}

export interface CatalogueListResponse {
  readonly seedImported: boolean;
  readonly items: CatalogueAssetRow[];
}

export interface CatalogueSaveResponse extends Audited {
  readonly ok: true;
  readonly assetId: string;
  readonly source: "seed" | "studio";
  readonly revision: number;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export class ArtworkCatalogueService extends AdminConsoleService {
  list(token: string) {
    return this.call<CatalogueListResponse>(
      "/api/admin/artwork/catalogue/assets",
      token,
    );
  }

  save(
    token: string,
    asset: OpenCatalogueAsset,
    options: { reviewer?: string; expectedRevision?: number } = {},
  ) {
    const actor = normalizeAdminActor(options.reviewer);
    return this.call<CatalogueSaveResponse>(
      `/api/admin/artwork/catalogue/assets/${encodeURIComponent(asset.id)}`,
      token,
      {
        method: "PUT",
        body: {
          asset,
          ...(actor ? { reviewer: actor } : {}),
          ...(options.expectedRevision !== undefined
            ? { expectedRevision: options.expectedRevision }
            : {}),
        },
        ...(actor ? { headers: { "X-Admin-Actor": actor } } : {}),
      },
    );
  }

  remove(
    token: string,
    assetId: string,
    options: { reviewer?: string; expectedRevision?: number } = {},
  ) {
    const actor = normalizeAdminActor(options.reviewer);
    const params = new URLSearchParams();
    if (options.expectedRevision !== undefined) {
      params.set("expectedRevision", String(options.expectedRevision));
    }
    const query = params.toString();
    return this.call<{ ok: true; assetId: string } & Audited>(
      `/api/admin/artwork/catalogue/assets/${encodeURIComponent(assetId)}${query ? `?${query}` : ""}`,
      token,
      {
        method: "DELETE",
        ...(actor ? { headers: { "X-Admin-Actor": actor } } : {}),
      },
    );
  }
}
