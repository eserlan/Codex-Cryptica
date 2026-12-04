import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CALENDAR } from "chronology-engine";
import {
  searchEligibleSources,
  searchSources,
} from "./adventure-source-search";
import { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import type { AdventureSourceResolver } from "./adventure-context-records";
import {
  contextRecord,
  contextResolver,
  contextSession,
  contextWorldEntry,
} from "./adventure-context-fixtures";

describe("context source search", () => {
  it("retains the three-argument resolver call for untraced play searches", async () => {
    const search = vi.fn().mockResolvedValue([contextRecord("bridge")]);
    const result = await searchSources(
      contextResolver({ search }),
      contextSession(),
      ["ferry", undefined, "bridge"],
    );
    expect(search).toHaveBeenCalledWith("vault-context", "ferry bridge", 8);
    expect(result.records.map(({ id }) => id)).toEqual(["bridge"]);
    expect(result.policy).toBeNull();
    expect(result.rankedIds).toBeUndefined();
  });

  it("captures ranked candidates for player-safe search even without diagnostics", async () => {
    const search = vi.fn<AdventureSourceResolver["search"]>(
      async (_vault, _query, _limit, candidates) => {
        candidates?.(
          ["missing", "bridge"],
          [{ id: "missing", status: "unavailable" }],
        );
        return [contextRecord("bridge")];
      },
    );
    const result = await searchSources(
      contextResolver({ search }),
      contextSession(),
      ["bridge"],
      undefined,
      0,
      12,
      false,
    );
    expect(search).toHaveBeenCalledWith(
      "vault-context",
      "bridge",
      12,
      expect.any(Function),
      { includeHidden: false },
    );
    expect(result.rankedIds).toEqual(["missing", "bridge"]);
    expect(result.hydration).toEqual([
      { id: "missing", status: "unavailable" },
    ]);
  });

  it("records only query lengths and captures ranked results when tracing play", async () => {
    const trace = new AdventureRetrievalDiagnostics("action");
    const search = vi.fn<AdventureSourceResolver["search"]>(
      async (_vault, _query, _limit, candidates) => {
        candidates?.(["bridge"], [{ id: "bridge", status: "loaded" }]);
        return [contextRecord("bridge")];
      },
    );
    const result = await searchSources(
      contextResolver({ search }),
      contextSession(),
      ["private query"],
      trace,
      7,
    );
    expect(search.mock.calls[0]).toHaveLength(4);
    expect(result.rankedIds).toEqual(["bridge"]);
    expect(trace.snapshot([], [])).toMatchObject({
      queryChars: 13,
      scenarioQueryChars: 7,
    });
    expect(JSON.stringify(trace.snapshot([], []))).not.toContain(
      "private query",
    );
  });

  it("marks failed searches and propagates the same resolver failure", async () => {
    const trace = new AdventureRetrievalDiagnostics("action");
    const failure = new Error("vault-unavailable");
    await expect(
      searchSources(
        contextResolver({
          search: async () => {
            throw failure;
          },
        }),
        contextSession(),
        ["bridge"],
        trace,
      ),
    ).rejects.toBe(failure);
    expect(trace.snapshot([], []).search).toBe("failed");
  });

  it("uses one small play window, including GM-only records but excluding canonical anchors", async () => {
    const session = contextSession({
      playerCharacter: { kind: "canonical", recordId: "pc", name: "Mara" },
    });
    const search = vi
      .fn()
      .mockResolvedValue([
        contextRecord("pc"),
        contextRecord("spy", { visibility: "hidden" }),
      ]);
    const result = await searchEligibleSources(
      contextResolver({ search }),
      session,
      ["spy"],
      23,
      true,
    );
    expect(search).toHaveBeenCalledExactlyOnceWith("vault-context", "spy", 8);
    expect(result.eligible.map(({ id }) => id)).toEqual(["spy"]);
  });

  it("widens using ranked-hit counts when hydration yields too few eligible records", async () => {
    const search = vi.fn<AdventureSourceResolver["search"]>(
      async (_vault, _query, limit, candidates) => {
        candidates?.(Array.from({ length: limit }, (_, i) => `ranked-${i}`));
        return limit < 32
          ? [contextRecord("hidden", { visibility: "hidden" })]
          : [
              contextRecord("hidden", { visibility: "hidden" }),
              contextRecord("capital"),
              contextRecord("port"),
            ];
      },
    );
    const trace = new AdventureRetrievalDiagnostics("ooc");
    const filtered = vi.spyOn(trace, "filtered");
    const result = await searchEligibleSources(
      contextResolver({ search }),
      contextSession(),
      ["capital"],
      2,
      false,
      trace,
    );
    expect(search.mock.calls.map((call) => call[2])).toEqual([16, 32]);
    expect(result.eligible.map(({ id }) => id)).toEqual(["capital", "port"]);
    expect(filtered).toHaveBeenCalledExactlyOnceWith("search", "hidden");
  });

  it("stops at 2,048 results when every loaded record is filtered", async () => {
    const search = vi.fn<AdventureSourceResolver["search"]>(
      async (_vault, _query, limit) =>
        Array.from({ length: limit }, (_, i) =>
          contextRecord(`hidden-${i}`, { visibility: "hidden" }),
        ),
    );
    const result = await searchEligibleSources(
      contextResolver({ search }),
      contextSession(),
      ["capital"],
      1,
      false,
    );
    expect(search.mock.calls.map((call) => call[2])).toEqual([
      16, 32, 64, 128, 256, 512, 1024, 2048,
    ]);
    expect(result.eligible).toEqual([]);
  });

  it("stops on exhaustion and filters future and undated records at the session date", async () => {
    const search = vi
      .fn()
      .mockResolvedValue([
        contextRecord("future", { start_date: { year: 620 } }),
        contextRecord("uncertain"),
        contextRecord("historic", { end_date: { year: 610 } }),
        contextRecord("established", { start_date: { year: 600 } }),
      ]);
    const result = await searchEligibleSources(
      contextResolver({
        search,
        getWorldSnapshot: async () => ({
          entities: [],
          calendar: DEFAULT_CALENDAR,
        }),
      }),
      contextSession({ worldEntry: contextWorldEntry({ at: { year: 618 } }) }),
      ["history"],
      4,
      false,
    );
    expect(search).toHaveBeenCalledTimes(1);
    expect(result.eligible.map(({ id }) => id)).toEqual([
      "historic",
      "established",
    ]);
  });
});
