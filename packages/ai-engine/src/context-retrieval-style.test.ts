import { describe, expect, it, vi } from "vitest";
import { RetrievalStyleCache } from "./context-retrieval-style";

describe("retrieval style cache", () => {
  const vault = (id = "vault"): any => ({
    activeVaultId: id,
    entities: { style: { title: "Art Direction", content: "old" } },
    loadEntityContent: vi.fn().mockResolvedValue({ content: "Painterly" }),
  });
  const styleHit = [{ id: "style", score: 0.8 }];

  it("hydrates the first eligible style, caches it per vault and supports explicit clearing", async () => {
    const search = vi.fn().mockResolvedValue(styleHit);
    const cache = new RetrievalStyleCache(search);
    const firstVault = vault();
    expect(await cache.retrieve(firstVault)).toEqual({
      context: "--- GLOBAL ART STYLE ---\nPainterly\n\n",
      title: "Art Direction",
    });
    await cache.retrieve(firstVault);
    expect(search).toHaveBeenCalledTimes(1);
    expect(firstVault.loadEntityContent).toHaveBeenCalledTimes(1);
    await cache.retrieve(vault("other"));
    expect(search).toHaveBeenCalledTimes(2);
    cache.clear();
    await cache.retrieve(firstVault);
    expect(search).toHaveBeenCalledTimes(3);
    expect(search).toHaveBeenCalledWith(
      "art style direction visual aesthetic style guide",
      firstVault,
      { limit: 3, includeDrafts: true },
    );
  });

  it("does not cache a miss or retry a different style after a hidden first match", async () => {
    const search = vi.fn().mockResolvedValue([{ id: "style", score: 0.4 }]);
    const cache = new RetrievalStyleCache(search);
    const hidden = vault();
    expect(await cache.retrieve(hidden)).toEqual({
      context: "",
      title: undefined,
    });
    search.mockResolvedValue([...styleHit, { id: "visible", score: 1 }]);
    hidden.isGuest = true;
    hidden.defaultVisibility = "visible";
    hidden.entities.style.labels = ["hidden"];
    hidden.entities.visible = {
      title: "Style Guide",
      content: "Visible style",
    };
    expect(await cache.retrieve(hidden)).toEqual({
      context: "",
      title: undefined,
    });
    expect(hidden.loadEntityContent).toHaveBeenCalledTimes(1);
  });
});
