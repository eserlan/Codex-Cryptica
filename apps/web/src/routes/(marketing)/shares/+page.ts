import type { PageLoad } from "./$types";
import { GeneratorShareService } from "#lib/services/sharing/GeneratorShareService.js";
import {
  PublicShareGalleryResponseSchema,
  type PublicShareGalleryItem,
  type PublicShareGalleryResponse,
} from "schema";

export const prerender = false;
export const ssr = true;

const SHARES_INITIAL_DATA_ID = "codex-shares-initial-data";

export interface PublicShareGalleryPageData {
  items: PublicShareGalleryItem[];
  cursor: string | null;
  query: {
    generator: string;
    theme: string;
    q: string;
  };
  isFiltered: boolean;
  error: string;
}

function matchesGalleryQuery(
  rawQuery: unknown,
  query: { generator: string; theme: string; q: string },
): boolean {
  if (!rawQuery || typeof rawQuery !== "object" || Array.isArray(rawQuery)) {
    return false;
  }
  const qRecord = rawQuery as Record<string, unknown>;
  return (
    qRecord.generator === query.generator &&
    qRecord.theme === query.theme &&
    qRecord.q === query.q
  );
}

function consumeInitialGalleryData(query: {
  generator: string;
  theme: string;
  q: string;
}): PublicShareGalleryResponse | null {
  if (typeof document === "undefined") return null;
  const el = document.getElementById(SHARES_INITIAL_DATA_ID);
  if (!el) return null;
  const text = el.textContent;
  el.remove();
  if (!text) return null;

  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    if (!matchesGalleryQuery(record.query, query)) return null;
    const parsed = PublicShareGalleryResponseSchema.safeParse({
      items: record.items,
      cursor: record.cursor,
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const load: PageLoad = async ({
  fetch,
  url,
}): Promise<PublicShareGalleryPageData> => {
  const generator = url.searchParams.get("generator")?.trim() ?? "";
  const theme = url.searchParams.get("theme")?.trim() ?? "";
  const q = url.searchParams.get("q")?.trim() ?? "";
  const isFiltered = [...url.searchParams.keys()].length > 0;
  const query = { generator, theme, q };

  const initial = consumeInitialGalleryData(query);
  if (initial) {
    return {
      items: initial.items,
      cursor: initial.cursor,
      query,
      isFiltered,
      error: "",
    };
  }

  try {
    const service = new GeneratorShareService({ fetch });
    const response = await service.listPublic({
      generatorId: generator || undefined,
      theme: theme || undefined,
      q: q || undefined,
    });
    return {
      items: response.items,
      cursor: response.cursor,
      query,
      isFiltered,
      error: "",
    };
  } catch {
    return {
      items: [],
      cursor: null,
      query,
      isFiltered,
      error: "The public share gallery is unavailable right now.",
    };
  }
};
