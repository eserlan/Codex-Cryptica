import type { PageLoad } from "./$types";
import { GeneratorShareService } from "#lib/services/sharing/GeneratorShareService.js";
import type { PublicShareGalleryItem } from "schema";

export const prerender = false;
export const ssr = true;

export interface PublicShareGalleryPageData {
  items: PublicShareGalleryItem[];
  cursor: string | null;
  query: {
    generator: string;
    theme: string;
    q: string;
  };
  error: string;
}

export const load: PageLoad = async ({
  fetch,
  url,
}): Promise<PublicShareGalleryPageData> => {
  const generator = url.searchParams.get("generator")?.trim() ?? "";
  const theme = url.searchParams.get("theme")?.trim() ?? "";
  const q = url.searchParams.get("q")?.trim() ?? "";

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
      query: { generator, theme, q },
      error: "",
    };
  } catch {
    return {
      items: [],
      cursor: null,
      query: { generator, theme, q },
      error: "The public share gallery is unavailable right now.",
    };
  }
};
