import type {
  ArtworkCatalogueGenre,
  ArtworkGapType,
  GapEnvironment,
  GapOutcome,
  GapStatus,
  IdentityHints,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { normalizeAdminActor } from "schema";
import { AdminConsoleService, type Audited } from "./admin-console";

export interface ArtworkGapRow {
  readonly gapKey: string;
  readonly environment: GapEnvironment;
  readonly genre: ArtworkCatalogueGenre;
  readonly type: ArtworkGapType;
  readonly requestedCues: readonly string[];
  readonly demographicCues: readonly string[];
  readonly featureCues?: readonly string[];
  readonly settingCues?: readonly string[];
  readonly moodCues?: readonly string[];
  readonly timeCues?: readonly string[];
  readonly matchedAssetId: string | null;
  readonly outcome: GapOutcome;
  readonly identityHints: IdentityHints | null;
  readonly status: GapStatus;
  readonly hits: number;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
}

export interface ArtworkGapsResponse {
  readonly items: ArtworkGapRow[];
  readonly totals: {
    readonly openCount: number;
    readonly openHits: number;
  };
}

export interface ArtworkGapFilters {
  readonly status?: GapStatus | "all";
  readonly type?: ArtworkGapType | "";
  readonly genre?: ArtworkCatalogueGenre | "";
  readonly outcome?: GapOutcome | "";
  readonly environment?: GapEnvironment | "";
  readonly q?: string;
  readonly limit?: number;
}

export class ArtworkGapsService extends AdminConsoleService {
  list(token: string, filters: ArtworkGapFilters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set("status", filters.status);
    if (filters.type) params.set("type", filters.type);
    if (filters.genre) params.set("genre", filters.genre);
    if (filters.outcome) params.set("outcome", filters.outcome);
    if (filters.environment) params.set("environment", filters.environment);
    const q = filters.q?.trim();
    if (q) params.set("q", q);
    if (filters.limit) params.set("limit", String(filters.limit));
    const query = params.toString();
    return this.call<ArtworkGapsResponse>(
      `/api/admin/artwork/gaps${query ? `?${query}` : ""}`,
      token,
    );
  }

  setStatus(
    token: string,
    gapKey: string,
    status: GapStatus,
    reviewer?: string,
  ) {
    const actor = normalizeAdminActor(reviewer);
    return this.call<{ ok: true; gapKey: string; status: GapStatus } & Audited>(
      `/api/admin/artwork/gaps/${encodeURIComponent(gapKey)}`,
      token,
      {
        method: "PATCH",
        body: { status, ...(actor ? { reviewer: actor } : {}) },
        ...(actor ? { headers: { "X-Admin-Actor": actor } } : {}),
      },
    );
  }
}
