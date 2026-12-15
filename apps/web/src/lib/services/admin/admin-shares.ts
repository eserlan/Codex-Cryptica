import type {
  AdminShareDeleteResponse,
  AdminShareListItem,
  AdminShareStatus,
  AdminSharesResponse,
} from "schema";
import { AdminConsoleService } from "./admin-console";

export type {
  AdminShareDeleteResponse,
  AdminShareListItem,
  AdminShareStatus,
  AdminSharesResponse,
};

export interface AdminSharesFilters {
  readonly status?: AdminShareStatus;
  readonly generatorId?: string;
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
    const generatorId = filters.generatorId?.trim();
    if (generatorId) params.set("generatorId", generatorId);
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

  revoke(token: string, shareId: string): Promise<AdminShareDeleteResponse> {
    return this.call<AdminShareDeleteResponse>(
      `/api/admin/shares/${encodeURIComponent(shareId)}`,
      token,
      { method: "DELETE" },
    );
  }
}
