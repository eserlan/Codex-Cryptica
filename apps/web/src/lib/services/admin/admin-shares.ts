import type {
  AdminShareDeleteResponse,
  AdminShareListItem,
  AdminShareModerateResponse,
  AdminShareModerationPatch,
  AdminShareStatus,
  AdminShareVisibilityFilter,
  AdminSharesResponse,
} from "schema";
import { AdminConsoleService } from "./admin-console";

export type {
  AdminShareDeleteResponse,
  AdminShareListItem,
  AdminShareModerateResponse,
  AdminShareModerationPatch,
  AdminShareStatus,
  AdminShareVisibilityFilter,
  AdminSharesResponse,
};

export interface AdminSharesFilters {
  readonly status?: AdminShareStatus;
  readonly visibility?: AdminShareVisibilityFilter;
  readonly generatorId?: string;
  readonly theme?: string;
  readonly q?: string;
  readonly cursor?: string | null;
  readonly limit?: number;
}

export class AdminSharesService extends AdminConsoleService {
  list(
    token: string,
    filters: AdminSharesFilters = {},
  ): Promise<AdminSharesResponse> {
    const params = new URLSearchParams();
    if (filters.status) params.set("status", filters.status);
    if (filters.visibility) params.set("visibility", filters.visibility);
    const generatorId = filters.generatorId?.trim();
    if (generatorId) params.set("generatorId", generatorId);
    const theme = filters.theme?.trim();
    if (theme) params.set("theme", theme);
    const q = filters.q?.trim();
    if (q) params.set("q", q);
    if (filters.cursor) params.set("cursor", filters.cursor);
    if (filters.limit !== undefined) params.set("limit", String(filters.limit));
    const query = params.toString();
    return this.call<AdminSharesResponse>(
      `/api/admin/shares${query ? `?${query}` : ""}`,
      token,
    );
  }

  moderate(
    token: string,
    shareId: string,
    patch: AdminShareModerationPatch,
  ): Promise<AdminShareModerateResponse> {
    return this.call<AdminShareModerateResponse>(
      `/api/admin/shares/${encodeURIComponent(shareId)}`,
      token,
      {
        method: "PATCH",
        body: patch,
      },
    );
  }

  revoke(token: string, shareId: string): Promise<AdminShareDeleteResponse> {
    return this.call<AdminShareDeleteResponse>(
      `/api/admin/shares/${encodeURIComponent(shareId)}`,
      token,
      { method: "DELETE" },
    );
  }
}
