import { describe, expect, it, vi } from "vitest";
import { MAX_GROUNDING_RECORDS } from "@codex/adventure-engine";
import {
  resolveScenarioAnchorReferences,
  resolveScenarioBackfill,
  scenarioSearchTerms,
} from "./adventure-scenario-sources";
import { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import {
  contextRecord,
  contextResolver,
  contextScenario,
  contextSession,
} from "./adventure-context-fixtures";

describe("scenario context sources", () => {
  const session = contextSession({
    scenarioCollection: {
      version: 1,
      focusedScenarioId: null,
      items: [
        contextScenario("first", {
          anchorRefs: ["shared", "missing"],
          gmOnly: { truth: "first truth", ifInvestigated: "first discovery" },
        }),
        contextScenario("second", { anchorRefs: ["shared", "later"] }),
      ],
    },
  });

  it("keeps all authored scenario search terms in their original order", () => {
    expect(scenarioSearchTerms(session)).toEqual([
      "first rumour",
      "first lead",
      "first truth",
      "first discovery",
      "second rumour",
      "second lead",
      "second truth",
    ]);
    expect(scenarioSearchTerms(contextSession())).toEqual([]);
  });

  it("deduplicates anchor IDs before limiting and skips unavailable bodies without backfilling", async () => {
    const getById = vi.fn(async (_vault: string, id: string) =>
      id === "missing"
        ? null
        : contextRecord(id, { visibility: "hidden", lore: "GM detail" }),
    );
    const trace = new AdventureRetrievalDiagnostics("action");
    const result = await resolveScenarioAnchorReferences(
      contextResolver({ getById }),
      session,
      MAX_GROUNDING_RECORDS - 2,
      trace,
    );
    expect(getById.mock.calls.map(([, id]) => id)).toEqual([
      "shared",
      "missing",
    ]);
    expect(result.map(({ recordId }) => recordId)).toEqual(["shared"]);
    expect(result[0].role).toBe("anchor");
    expect(result[0].lore).toContain("GM detail");
    expect(result[0].content).not.toContain("shared body");
    expect(trace.snapshot([], result).candidates).toEqual([
      expect.objectContaining({
        recordId: "shared",
        disposition: "selected",
        rawLoreChars: 9,
      }),
      expect.objectContaining({
        recordId: "missing",
        disposition: "unavailable",
      }),
      expect.objectContaining({ recordId: "later", disposition: "limit" }),
    ]);
  });

  it("does not load anchors after the budget is spent, and propagates read failures", async () => {
    const getById = vi.fn(async () => {
      throw new Error("read-failed");
    });
    const resolver = contextResolver({ getById });
    await expect(
      resolveScenarioAnchorReferences(resolver, session, MAX_GROUNDING_RECORDS),
    ).resolves.toEqual([]);
    expect(getById).not.toHaveBeenCalled();
    await expect(
      resolveScenarioAnchorReferences(resolver, contextSession(), 0),
    ).resolves.toEqual([]);
    await expect(
      resolveScenarioAnchorReferences(resolver, session, 0),
    ).rejects.toThrow("read-failed");
  });

  it("backfills with the primary search's projection policy and the remaining limit", async () => {
    const search = vi
      .fn()
      .mockResolvedValue([
        contextRecord("bridge", { text: "x".repeat(5_000) }),
        contextRecord("spare"),
      ]);
    const result = await resolveScenarioBackfill(
      contextResolver({ search }),
      session,
      1,
      true,
      { classify: () => "future" },
    );
    expect(search).toHaveBeenCalledExactlyOnceWith(
      session.vaultId,
      expect.stringContaining("first truth"),
      1,
    );
    expect(result).toHaveLength(1);
    expect(result[0].content).toContain("Period applicability: future");
    expect(result[0].lore).toHaveLength(4_000);
  });

  it("keeps GM scenario terms out of OOC backfill and skips empty or spent searches", async () => {
    const search = vi.fn().mockResolvedValue([]);
    const resolver = contextResolver({ search });
    await resolveScenarioBackfill(resolver, session, 1, false, null);
    expect(search.mock.calls[0][1]).toContain("first rumour");
    expect(search.mock.calls[0][1]).not.toContain("truth");
    await expect(
      resolveScenarioBackfill(resolver, contextSession(), 1, true, null),
    ).resolves.toEqual([]);
    await expect(
      resolveScenarioBackfill(resolver, session, 0, true, null),
    ).resolves.toEqual([]);
    expect(search).toHaveBeenCalledTimes(1);
  });
});
