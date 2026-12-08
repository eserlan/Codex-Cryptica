import { describe, expect, it } from "vitest";
import { entityContentHash } from "@codex/oracle-engine";
import { RetrievalContextAssembly } from "./context-retrieval-assembly";
import { RetrievalDiagnostics } from "./context-retrieval-diagnostics";

describe("retrieval context assembly", () => {
  const entity = (id: string, content = `${id} body`) => ({
    id,
    title: id,
    content,
    lore: `${id} secret`,
    connections: [],
  });
  const setup = (
    entities: Record<string, any>,
    options: Record<string, any> = {},
  ) => {
    const vault: any = { entities, inboundConnections: {}, ...options.vault };
    const diagnostics = new RetrievalDiagnostics(
      !!vault.isGuest,
      options.results || [],
    );
    const assembly = new RetrievalContextAssembly({
      vault,
      diagnostics,
      exclusions: options.exclusions || new Set(),
      activeId: options.activeId ?? null,
      styleContext: options.styleContext || "",
      hydratedPinnedOverflow: options.overflow || new Set(),
    });
    return { assembly, diagnostics };
  };

  it("stores each entity once with active headers and stable body hashes", () => {
    const { assembly, diagnostics } = setup(
      { a: entity("a") },
      { activeId: "a", results: [{ id: "a", score: 1, matchType: "title" }] },
    );
    assembly.addEntity("a", { matchType: "active" });
    assembly.addEntity("a");
    expect(assembly.sourceIds).toEqual(["a"]);
    expect(assembly.entries).toEqual([
      {
        id: "a",
        snippet: "--- [ACTIVE FILE] File: a ---\na secret\n\na body",
        hash: entityContentHash("a body"),
      },
    ]);
    expect(assembly.content([])).toBe(assembly.entries[0].snippet);
    expect(diagnostics.candidates[0]).toMatchObject({
      id: "a",
      score: 1,
      matchType: "title",
      status: "delivered",
    });
  });

  it("omits excluded, missing, empty and hidden guest records", () => {
    const { assembly, diagnostics } = setup(
      { a: entity("a"), empty: { ...entity("empty", ""), lore: "" } },
      { exclusions: new Set(["a"]) },
    );
    assembly.addEntity("a");
    assembly.addEntity("missing");
    assembly.addEntity("empty");
    expect(assembly.isEmpty).toBe(true);
    expect(
      diagnostics.candidates.map(({ id, reason }) => [id, reason]),
    ).toEqual([
      ["a", "excluded"],
      ["missing", "excluded"],
      ["empty", "empty"],
    ]);
    const guest = setup(
      { a: { ...entity("a"), labels: ["hidden"] } },
      { vault: { isGuest: true, defaultVisibility: "visible" } },
    );
    guest.assembly.addEntity("a");
    expect(guest.assembly.sourceIds).toEqual([]);
  });

  it("adds connection-only records and uses only short bodies for enrichment", () => {
    const a = {
      ...entity("a", ""),
      lore: "",
      connections: [{ target: "b", type: "knows" }],
    };
    const { assembly } = setup({ a, b: entity("b") });
    assembly.addEntity("a");
    assembly.addEntity("b", { enrichment: true });
    expect(assembly.content([])).toContain("a → knows → b");
    expect(assembly.content([])).toContain("b body");
    expect(assembly.content([])).not.toContain("b secret");
  });

  it("keeps truncated body lengths and hashes stable when the active file changes", () => {
    const a = entity("a", "x".repeat(12000));
    const active = setup({ a }, { activeId: "a" });
    const inactive = setup({ a });
    active.assembly.addEntity("a");
    inactive.assembly.addEntity("a");
    expect(
      active.assembly.entries[0].snippet.replace("[ACTIVE FILE] ", ""),
    ).toBe(inactive.assembly.entries[0].snippet);
    expect(active.assembly.entries[0].hash).toBe(
      inactive.assembly.entries[0].hash,
    );
    expect(active.assembly.entries[0].snippet).toContain(
      "... [truncated content]",
    );
    expect(active.diagnostics.candidates[0]).toMatchObject({
      status: "truncated",
      reason: "budget",
    });
  });

  it("marks loaded pins after budget exhaustion while enforcing the budget on overflow pins", () => {
    const { assembly, diagnostics } = setup(
      {
        large: entity("large", "x".repeat(12000)),
        pin: entity("pin"),
        overflow: entity("overflow"),
      },
      { overflow: new Set(["overflow"]) },
    );
    assembly.addEntity("large");
    assembly.addEntity("pin", { pinned: true, matchType: "pinned" });
    assembly.addEntity("overflow", { pinned: true, matchType: "pinned" });
    expect(assembly.sourceIds).toEqual(["large", "pin"]);
    expect(assembly.entries[1]).toEqual({
      id: "pin",
      snippet: "--- File: pin ---\n[truncated content]",
      hash: entityContentHash("pin body"),
    });
    expect(
      diagnostics.candidates.find((candidate) => candidate.id === "overflow"),
    ).toMatchObject({ status: "omitted", reason: "budget" });
  });

  it("emits overflow markers within budget and omits oversized enrichment", () => {
    const { assembly, diagnostics } = setup(
      { overflow: entity("overflow"), big: entity("big", "x".repeat(12000)) },
      { overflow: new Set(["overflow"]) },
    );
    assembly.addEntity("overflow", { pinned: true });
    assembly.addEntity("big", { enrichment: true });
    expect(assembly.sourceIds).toEqual(["overflow"]);
    expect(assembly.entries[0].snippet).toContain("[truncated content]");
    expect(
      diagnostics.candidates.find((candidate) => candidate.id === "big"),
    ).toMatchObject({ status: "omitted", reason: "budget" });
  });

  it("preserves source priority and enriches only the first three search hits", () => {
    const ids = [
      "pin",
      "active",
      "primary",
      "focus",
      "hit1",
      "hit2",
      "hit3",
      "hit4",
      "last",
      "neighbor",
      "ignored",
      "related",
    ];
    const entities = Object.fromEntries(ids.map((id) => [id, entity(id)]));
    (entities.hit1.connections as any[]).push({
      target: "neighbor",
      type: "knows",
    });
    (entities.hit4.connections as any[]).push({
      target: "ignored",
      type: "knows",
    });
    const { assembly } = setup(entities);
    assembly.addSources({
      pinned: ["pin"],
      activeId: "active",
      primaryEntityId: "primary",
      focusIds: ["focus"],
      results: ["hit1", "hit2", "hit3", "hit4"].map((id) => ({ id, score: 1 })),
      lastEntityId: "last",
      rejectedSuggestedHits: false,
      relatedIds: ["related"],
    });
    expect(assembly.sourceIds).toEqual(ids.filter((id) => id !== "ignored"));
  });

  it("reports omitted search hits after budget exhaustion and suppresses rejected follow-up lore", () => {
    const results = [
      { id: "large", score: 1 },
      { id: "small", score: 0.8 },
    ];
    const { assembly, diagnostics } = setup(
      {
        large: entity("large", "x".repeat(12000)),
        small: entity("small"),
        last: entity("last"),
      },
      { results },
    );
    assembly.addSources({
      pinned: [],
      activeId: null,
      focusIds: [],
      results,
      rejectedSuggestedHits: true,
      lastEntityId: "last",
      relatedIds: [],
    });
    expect(assembly.sourceIds).toEqual(["large"]);
    expect(diagnostics.candidates).toMatchObject([
      { id: "large", status: "truncated" },
      { id: "small", status: "omitted", reason: "budget" },
    ]);
  });

  it("stops reading search-result connections after the context budget is full", () => {
    let targetsRead = 0;
    const connections = Array.from({ length: 1000 }, (_, index) => ({
      get target() {
        targetsRead += 1;
        return `neighbor-${index}`;
      },
      type: "knows",
    }));
    const results = [{ id: "large", score: 1 }];
    const { assembly } = setup(
      { large: { ...entity("large", "x".repeat(12000)), connections } },
      { results },
    );

    assembly.addSources({
      pinned: [],
      activeId: null,
      focusIds: [],
      results,
      rejectedSuggestedHits: false,
      relatedIds: [],
    });

    expect(assembly.sourceIds).toEqual(["large"]);
    // Connection formatting reads each target once; budgeted enrichment must not
    // read all targets again to build an intermediate array.
    expect(targetsRead).toBe(connections.length);
  });
});
