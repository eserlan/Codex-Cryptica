import { afterEach, describe, expect, it, vi } from "vitest";
import { configureAIEngine } from "./config";
import {
  DefaultContextRetrievalService,
  contextRetrievalService,
} from "./context-retrieval.service";

afterEach(() =>
  configureAIEngine({ searchService: { search: async () => [] } }),
);

describe("retrieval public API compatibility", () => {
  const vault = (): any => ({
    entities: {
      a: { id: "a", title: "Alpha", content: "Alpha body" },
      style: { id: "style", title: "Art Style", content: "Painterly" },
    },
    selectedEntityId: null,
    inboundConnections: {},
  });

  it("retains the original singleton and resolves default search configuration at call time", async () => {
    expect(contextRetrievalService).toBeInstanceOf(
      DefaultContextRetrievalService,
    );
    const service = new DefaultContextRetrievalService();
    const search = vi.fn().mockResolvedValue([{ id: "a", score: 1 }]);
    configureAIEngine({ searchService: { search } });
    const result = await service.retrieveContext("Alpha", new Set(), vault());
    expect(search).toHaveBeenCalled();
    expect(result.primaryEntityId).toBe("a");
    expect(result.content).toContain("Alpha body");
  });

  it("preserves formatter overrides for both style and entity context", async () => {
    class CustomContextService extends DefaultContextRetrievalService {
      override getConsolidatedContext(entity: any) {
        return `custom:${entity.title}`;
      }
    }
    const search = vi.fn(async (query: string) =>
      query.startsWith("art style") ? [{ id: "style", score: 1 }] : [],
    );
    const service = new CustomContextService({ search });
    const result = await service.retrieveContext("Alpha", new Set(), vault());
    expect(result.content).toContain("custom:Art Style");
    expect(result.content).toContain("custom:Alpha");
    expect(result.content).not.toContain("Alpha body");
    service.clearStyleCache();
    await service.retrieveContext("Alpha", new Set(), vault());
    expect(
      search.mock.calls.filter(([query]) => query.startsWith("art style")),
    ).toHaveLength(2);
  });
});
