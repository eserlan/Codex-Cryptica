import { describe, expect, it } from "vitest";
import {
  GRAPH_ANALYSIS_SECTIONS,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  MAX_GRAPH_NODE_TITLE_CHARS,
  VaultGraphAnalysisLimitError,
  type RequestEnvelope,
  type VaultGraphAnalysisResult,
} from "schema";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import {
  executeAnalyzeGraph,
  formatAnalyzeGraphReply,
} from "../src/graph-analysis-command";
import { parseAnalyzeGraphArgs } from "../src/graph-analysis-parser";
import type {
  NoteSource,
  SharedNote,
  ShareGrant,
  VaultNoteSummary,
} from "../src/types";

function makeSummary(
  id: string,
  title: string,
  opts: Partial<VaultNoteSummary> = {},
): VaultNoteSummary {
  return {
    id,
    title,
    type: "character",
    labels: [],
    hidden: false,
    textLoaded: true,
    content: "Entity body should never leak.",
    lore: "Secret GM lore should never leak.",
    summary: "Summary should never leak.",
    contentPreview: "Preview should never leak.",
    image: "images/secret.webp",
    ...opts,
  };
}

function setupGraphCommandVault(summaries: VaultNoteSummary[]) {
  let vault: string | null = "vault-a";
  let time = 100;
  const source: NoteSource = {
    activeVaultId: () => vault,
    findNotes: async () => summaries.map((s) => s.id),
    readNote: async (id): Promise<SharedNote | null> => {
      const s = summaries.find((entry) => entry.id === id);
      return s
        ? {
            id: s.id,
            title: s.title,
            type: s.type,
            aliases: s.aliases ?? [],
            labels: s.labels,
            content: s.content ?? "",
            lore: s.lore ?? "",
            hidden: s.hidden,
          }
        : null;
    },
    connectionsOf: () => [],
    listNotes: async () => summaries,
  };
  const grant: ShareGrant = { vaultId: "vault-a", expiresAt: 10_000 };
  const ask = (args: string | object, envelope?: RequestEnvelope) =>
    answerCommand(
      {
        name: "analyze_graph",
        value: typeof args === "string" ? args : JSON.stringify(args),
        ...(envelope ? { envelope } : {}),
      },
      grant,
      source,
      () => time,
    );
  const v2Envelope = (vaultId = "vault-a"): RequestEnvelope => ({
    contractVersion: 2,
    requestId: "req-1",
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: "grant-1",
    vaultId,
    scope: "read",
    grantVersion: 1,
    admittedAt: 0,
    expiresAt: 10_000,
  });
  return {
    ask,
    source,
    grant,
    openVault: (id: string | null) => {
      vault = id;
    },
    advanceTo: (at: number) => {
      time = at;
    },
    v2Envelope,
  };
}

describe("analyze_graph argument parser", () => {
  it("accepts defaults and valid options including paginatable single-section cursors", () => {
    expect(parseAnalyzeGraphArgs("{}")).toEqual({
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      limit: 10,
      offset: 0,
      underconnectedMaxDegree: 1,
      componentSort: "largest",
      includeIsolatedComponents: false,
    });
    expect(parseAnalyzeGraphArgs("")).toEqual(parseAnalyzeGraphArgs("{}"));

    const full = parseAnalyzeGraphArgs(
      JSON.stringify({
        draftPolicy: "include",
        includeContainment: true,
        countMode: "neighbors",
        sections: ["underconnected", "disconnectedComponents", "directedStats"],
        limit: 25,
        underconnectedMaxDegree: 3,
        componentSort: "smallest",
        includeIsolatedComponents: true,
        reachabilityFrom: "  hero-1  ",
      }),
    );
    expect(full).toMatchObject({
      draftPolicy: "include",
      includeContainment: true,
      countMode: "neighbors",
      sections: ["underconnected", "disconnectedComponents", "directedStats"],
      limit: 25,
      underconnectedMaxDegree: 3,
      componentSort: "smallest",
      includeIsolatedComponents: true,
      reachabilityFrom: "hero-1",
    });

    for (const sec of [
      "orphans",
      "disconnectedComponents",
      "hubs",
      "underconnected",
      "bridges",
      "articulationPoints",
      "relationshipDistribution",
    ]) {
      expect(
        parseAnalyzeGraphArgs(
          JSON.stringify({ sections: [sec], cursor: "v2:token_1-A" }),
        ),
      ).toMatchObject({
        sections: [sec],
        rawCursor: "v2:token_1-A",
      });
    }
  });

  it("rejects unknown keys, invalid bounds/types, and section pairing violations", () => {
    const invalid = [
      "not json",
      "[]",
      "null",
      '{"vault":"other"}',
      '{"vaultId":"vault-a"}',
      '{"visibility":"visible"}',
      '{"includeHiddenConnections":false}',
      '{"ignoreSelfLoops":true}',
      '{"__proto__":{}}',
      '{"draftPolicy":"all"}',
      '{"includeContainment":"true"}',
      '{"countMode":"nodes"}',
      '{"sections":[]}',
      '{"sections":["unknown"]}',
      '{"sections":["hubs","hubs"]}',
      JSON.stringify({ sections: [...GRAPH_ANALYSIS_SECTIONS, "hubs"] }),
      '{"limit":0}',
      '{"limit":51}',
      '{"limit":1.5}',
      '{"underconnectedMaxDegree":0}',
      '{"underconnectedMaxDegree":100001}',
      '{"underconnectedMaxDegree":2.5}',
      '{"componentSort":"newest"}',
      '{"includeIsolatedComponents":"yes"}',
      '{"reachabilityFrom":""}',
      '{"reachabilityFrom":"   "}',
      '{"reachabilityFrom":"a\\nb"}',
      JSON.stringify({ reachabilityFrom: "x".repeat(301) }),
      // Cursor pairing rules
      '{"cursor":"0"}',
      '{"sections":["hubs","orphans"],"cursor":"0"}',
      '{"sections":["degreeDistribution"],"cursor":"0"}',
      '{"sections":["directedStats"],"cursor":"0"}',
      '{"sections":["hubs"],"cursor":"01"}',
      '{"sections":["hubs"],"cursor":"v2:"}',
      // Section-specific option pairing rules
      '{"sections":["hubs"],"underconnectedMaxDegree":2}',
      '{"sections":["hubs"],"componentSort":"smallest"}',
      '{"sections":["hubs"],"includeIsolatedComponents":true}',
      '{"sections":["hubs"],"reachabilityFrom":"a"}',
    ];
    for (const raw of invalid) {
      expect(parseAnalyzeGraphArgs(raw)).toBeNull();
    }
  });
});

describe("analyze_graph command execution", () => {
  it("computes all 9 sections accurately, preserves invariants, and never leaks bodies/lore", async () => {
    // Cluster 1: triangle (a-b-c) + bridge (c->d) + pendant d (AP: c)
    // Cluster 2: parallel pair (p1 <-> p2) (not bridges)
    // Self-loop-only node: loop
    // True orphan: orphan
    // Draft excluded by default
    const summaries = [
      makeSummary("a", "A".repeat(150), {
        hidden: true,
        connections: [
          { target: "b", type: "ally" },
          { target: "c", type: "ally" },
        ],
      }),
      makeSummary("b", "Bravo", {
        connections: [{ target: "c", type: "ally" }],
      }),
      makeSummary("c", "Charlie", {
        connections: [{ target: "d", type: "mentor", hidden: true }],
      }),
      makeSummary("d", "Delta", {}),
      makeSummary("p1", "Peer One", {
        connections: [{ target: "p2", type: "rival" }],
      }),
      makeSummary("p2", "Peer Two", {
        connections: [{ target: "p1", type: "rival" }],
      }),
      makeSummary("loop", "Self Loop", {
        connections: [{ target: "loop", type: "self" }],
      }),
      makeSummary("orphan", "True Orphan", {}),
      makeSummary("draft-node", "Draft Node", {
        status: "draft",
        connections: [{ target: "d", type: "ref" }],
      }),
    ];
    const { ask } = setupGraphCommandVault(summaries);

    const res = JSON.parse((await ask({ reachabilityFrom: "a" }))!);
    expect(res.snapshotEntityCount).toBe(8);
    expect(res.edgeCount).toBe(7);
    expect(res.draftPolicy).toBe("exclude");
    expect(res.includeContainment).toBe(false);
    expect(res.countMode).toBe("edges");

    expect(res.orphans.total).toBe(1);
    expect(res.orphans.items[0].id).toBe("orphan");
    expect(res.disconnectedComponents).toMatchObject({
      componentCount: 4,
      isolatedNodeCount: 2,
      clusterCount: 2,
      largestComponentSize: 4,
      isConnected: false,
    });
    expect(res.disconnectedComponents.isolatedNodeCount).toBe(
      res.orphans.total + res.directedStats.selfLoopOnlyNodeCount,
    );
    expect(res.bridges).toMatchObject({
      total: 1,
      returned: 1,
      truncated: false,
      items: [
        {
          sourceId: "c",
          targetId: "d",
          type: "mentor",
          hiddenFromPlayers: true,
        },
      ],
    });
    expect(
      res.articulationPoints.items.map((i: { id: string }) => i.id),
    ).toEqual(["c"]);
    expect(res.hubs.items[0].id).toBe("c");
    const hubA = res.hubs.items.find((i: { id: string }) => i.id === "a");
    expect(hubA?.title.length).toBe(MAX_GRAPH_NODE_TITLE_CHARS);
    expect(res.directedStats.reachability).toEqual({
      originId: "a",
      existsInSnapshot: true,
      directedReachableCount: 4,
      undirectedReachableCount: 4,
      directedUnreachableCount: 4,
      maxDirectedDistance: 2,
      maxUndirectedDistance: 2,
    });
    expect(res.directedStats).toMatchObject({
      sourcesTruncated: false,
      sinksTruncated: false,
    });

    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain("Entity body should never leak");
    expect(serialized).not.toContain("Secret GM lore");
    expect(serialized).not.toContain("Summary should never");
    expect(serialized).not.toContain("Preview should never");
    expect(serialized).not.toContain("secret.webp");
  });

  it("handles absent reachabilityFrom without existence oracle and supports section pagination + v2 cursor invalidation", async () => {
    const summaries = [
      makeSummary("a", "Alpha", {}),
      makeSummary("b", "Bravo", {}),
      makeSummary("c", "Charlie", {}),
      makeSummary("draft-hidden", "Draft", { status: "draft" }),
    ];
    const { ask, v2Envelope } = setupGraphCommandVault(summaries);
    const envA = v2Envelope("vault-a");

    const absentReach = JSON.parse(
      (await ask({
        sections: ["directedStats"],
        reachabilityFrom: "draft-hidden",
      }))!,
    );
    expect(absentReach.directedStats.reachability).toEqual({
      originId: "draft-hidden",
      existsInSnapshot: false,
      directedReachableCount: 0,
      undirectedReachableCount: 0,
      directedUnreachableCount: 0,
      maxDirectedDistance: 0,
      maxUndirectedDistance: 0,
    });
    expect(absentReach).not.toHaveProperty("orphans");

    const page1 = JSON.parse(
      (await ask({ sections: ["orphans"], limit: 2 }, envA))!,
    );
    expect(page1.vaultId).toBe("vault-a");
    expect(page1.truncated).toBe(true);
    expect(page1.orphans.nextCursor).toMatch(/^v2:/);

    const page2 = JSON.parse(
      (await ask(
        {
          sections: ["orphans"],
          limit: 2,
          cursor: page1.orphans.nextCursor,
        },
        envA,
      ))!,
    );
    expect(page2.orphans.items.map((i: { id: string }) => i.id)).toEqual(["c"]);
    expect(page2.orphans.truncated).toBe(false);
    expect(page2.truncated).toBe(false);

    // Past-end cursor
    const page3 = JSON.parse(
      (await ask({ sections: ["orphans"], limit: 2, cursor: "50" }))!,
    );
    expect(page3.orphans).toEqual({
      total: 3,
      returned: 0,
      truncated: false,
      items: [],
    });

    // Changed section or countMode invalidates v2 cursor
    const wrongSection = JSON.parse(
      (await ask(
        {
          sections: ["hubs"],
          limit: 2,
          cursor: page1.orphans.nextCursor,
        },
        envA,
      ))!,
    );
    expect(wrongSection).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-a",
    });

    const wrongMode = JSON.parse(
      (await ask(
        {
          sections: ["orphans"],
          countMode: "neighbors",
          limit: 2,
          cursor: page1.orphans.nextCursor,
        },
        envA,
      ))!,
    );
    expect(wrongMode).toMatchObject({ errorCode: "invalid_cursor" });
  });

  it("maps VaultGraphAnalysisLimitError to vault_too_large and trims replies to MAX_REPLY_CHARS - 200", async () => {
    const oversized = Array.from({ length: 20_001 }, (_, i) =>
      makeSummary(`n-${i}`, `Node ${i}`),
    );
    const { ask, source, openVault } = setupGraphCommandVault(oversized);
    const tooLarge = JSON.parse((await ask({}))!);
    expect(tooLarge).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
    });

    // Missing listNotes / mid-flight vault switch fail closed
    openVault("vault-b");
    expect(await ask({})).toBeNull();
    openVault("vault-a");
    delete source.listNotes;
    expect(await ask({})).toBeNull();

    // Tight reply-budget trimming on formatAnalyzeGraphReply + cursor guard
    const syntheticResult: VaultGraphAnalysisResult = {
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      snapshotEntityCount: 6,
      edgeCount: 0,
      orphans: {
        total: 6,
        items: Array.from({ length: 6 }, (_, i) => ({
          id: `id-${i}`,
          title: "X".repeat(120),
          type: "character",
        })),
      },
    };
    const req = parseAnalyzeGraphArgs(
      JSON.stringify({ sections: ["orphans"], limit: 6 }),
    )!;
    const trimmedRaw = formatAnalyzeGraphReply(syntheticResult, req, 0, 1000, {
      vaultId: "vault-a",
      fp: "0123456789abcdef",
      includeVaultId: true,
    });
    expect(JSON.stringify(trimmedRaw).length).toBeLessThanOrEqual(800);
    const trimmed = JSON.parse(trimmedRaw);
    expect(trimmed.truncated).toBe(true);
    expect(trimmed.orphans.truncated).toBe(true);
    expect(trimmed.orphans.items.length).toBeGreaterThan(0);
    expect(trimmed.orphans.items.length).toBeLessThan(6);
    expect(trimmed.orphans.nextCursor).toMatch(/^v2:/);

    // Tiny budget that cannot hold even 1 item omits nextCursor
    const tiny = JSON.parse(
      formatAnalyzeGraphReply(syntheticResult, req, 0, 450, {
        vaultId: "vault-a",
        fp: "0123456789abcdef",
        includeVaultId: true,
      }),
    );
    expect(tiny.orphans.items).toHaveLength(0);
    expect(tiny.orphans).not.toHaveProperty("nextCursor");
    expect(MAX_REPLY_CHARS).toBe(64_000);
  });

  it("still attaches all remaining sections when orphans truncates at default limit 10", async () => {
    const orphans = Array.from({ length: 11 }, (_, i) =>
      makeSummary(
        `orphan-${String(i + 1).padStart(2, "0")}`,
        `Orphan ${i + 1}`,
      ),
    );
    const hubComponent = [
      makeSummary("h1", "Hub One", {
        connections: [
          { target: "h2", type: "ally" },
          { target: "h3", type: "ally" },
        ],
      }),
      makeSummary("h2", "Hub Two", {
        connections: [{ target: "h3", type: "ally" }],
      }),
      makeSummary("h3", "Hub Three", {
        connections: [{ target: "h4", type: "mentor" }],
      }),
      makeSummary("h4", "Hub Four", {}),
    ];
    const { ask } = setupGraphCommandVault([...orphans, ...hubComponent]);

    const res = JSON.parse((await ask({}))!);
    expect(res.truncated).toBe(true);
    expect(res.orphans).toMatchObject({
      total: 11,
      returned: 10,
      truncated: true,
    });
    expect(res.orphans.items).toHaveLength(10);

    expect(res.hubs).toBeDefined();
    expect(res.hubs.items.length).toBeGreaterThan(0);
    expect(res.hubs.items[0].id).toBe("h3");

    expect(res.disconnectedComponents).toBeDefined();
    expect(res.disconnectedComponents.clusterCount).toBe(1);
    expect(res.disconnectedComponents.items).toHaveLength(1);

    expect(res.bridges).toBeDefined();
    expect(res.bridges.total).toBe(1);
    expect(res.bridges.items).toHaveLength(1);

    expect(res.articulationPoints).toBeDefined();
    expect(
      res.articulationPoints.items.map((i: { id: string }) => i.id),
    ).toEqual(["h3"]);

    expect(res.underconnected).toBeDefined();
    expect(res.underconnected.items.map((i: { id: string }) => i.id)).toContain(
      "h4",
    );

    expect(res.relationshipDistribution).toBeDefined();
    expect(res.relationshipDistribution.totalEdges).toBe(4);
    expect(res.relationshipDistribution.items).toHaveLength(2);

    expect(res.degreeDistribution).toBeDefined();
    expect(res.degreeDistribution.zeroCount).toBe(11);

    expect(res.directedStats).toBeDefined();
    expect(res.directedStats.directedEdgeCount).toBe(4);
  });

  it("returns null without calling listNotes if isCurrent() flips false during or after cursor resolution", async () => {
    const summaries = [makeSummary("a", "Alpha")];
    const { ask, source, grant, v2Envelope } =
      setupGraphCommandVault(summaries);
    let listNotesCalls = 0;
    source.listNotes = async () => {
      listNotesCalls++;
      return summaries;
    };

    // Simulate vault switching while resolveDiagnosticsCursor awaits fingerprint computation.
    let activeChecks = 0;
    source.activeVaultId = () => {
      activeChecks++;
      return activeChecks === 1 ? "vault-a" : "vault-b";
    };
    const reply = await ask({}, v2Envelope("vault-a"));
    expect(reply).toBeNull();
    expect(listNotesCalls).toBe(0);

    // Direct executeAnalyzeGraph check with an invalid v2 cursor when grant is no longer current.
    const directReply = await executeAnalyzeGraph(
      JSON.stringify({ sections: ["orphans"], cursor: "v2:bad_token" }),
      {
        grant,
        source,
        now: () => 100,
        envelope: v2Envelope("vault-a"),
        isCurrent: () => false,
        readNote: source.readNote,
      },
    );
    expect(directReply).toBeNull();
    expect(listNotesCalls).toBe(0);
  });

  it("returns vault_too_large on over-limit all-draft snapshots and stops before later elements", async () => {
    const drafts: VaultNoteSummary[] = new Array(
      MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
    );
    for (let i = 0; i < MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES; i++) {
      drafts[i] = makeSummary(`d-${i}`, `Draft ${i}`, { status: "draft" });
    }
    let trapAccessed = false;
    const trapIndex = drafts.length;
    drafts.length += 1;
    Object.defineProperty(drafts, trapIndex, {
      enumerable: true,
      get() {
        trapAccessed = true;
        return drafts[0];
      },
    });

    const { ask } = setupGraphCommandVault(drafts);
    const reply = JSON.parse((await ask({}))!);
    expect(reply).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
      limit: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
    });
    expect(trapAccessed).toBe(false);
  });

  it("passes maxExamined to listNotes, maps VaultGraphAnalysisLimitError, and fails closed if revoked", async () => {
    const { ask, source, v2Envelope, openVault } = setupGraphCommandVault([]);
    const seenOptions: Array<{ maxExamined?: number } | undefined> = [];
    source.listNotes = async (options) => {
      seenOptions.push(options);
      throw new VaultGraphAnalysisLimitError(
        "entities",
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
      );
    };

    const reply = JSON.parse((await ask({}, v2Envelope("vault-a")))!);
    expect(seenOptions).toEqual([
      {
        maxExamined: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
        includeBodies: false,
      },
    ]);
    expect(reply).toMatchObject({
      vaultId: "vault-a",
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
      limit: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
    });

    source.listNotes = async () => {
      openVault("vault-b");
      throw new VaultGraphAnalysisLimitError(
        "entities",
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
      );
    };
    openVault("vault-a");
    expect(await ask({}, v2Envelope("vault-a"))).toBeNull();
  });

  it("returns null if grant or envelope expires right before analyze_graph returns", async () => {
    const summaries = [makeSummary("a", "Alpha")];
    const { source, v2Envelope } = setupGraphCommandVault(summaries);
    const grant = { vaultId: "vault-a", expiresAt: 500 };
    const env = { ...v2Envelope("vault-a"), expiresAt: 500 };
    source.listNotes = async () => summaries;

    let grantChecks = 0;
    const baseline = await answerCommand(
      { name: "analyze_graph", value: "{}", envelope: env },
      grant,
      source,
      () => {
        grantChecks++;
        return 100;
      },
    );
    expect(baseline).not.toBeNull();

    // Advance clock to expiresAt on the final post-handler check in answerCommand.
    let callIdx = 0;
    const expiredGrantRes = await answerCommand(
      { name: "analyze_graph", value: "{}" },
      grant,
      source,
      () => {
        callIdx++;
        return callIdx >= grantChecks - 1 ? 500 : 100;
      },
    );
    expect(expiredGrantRes).toBeNull();

    let envCallIdx = 0;
    const expiredEnvRes = await answerCommand(
      { name: "analyze_graph", value: "{}", envelope: env },
      { vaultId: "vault-a", expiresAt: 10_000 },
      source,
      () => {
        envCallIdx++;
        return envCallIdx >= grantChecks ? 500 : 100;
      },
    );
    expect(expiredEnvRes).toBeNull();
  });

  it("handles malformed numeric title and non-string type without crashing analyze_graph", async () => {
    const summaries = [
      makeSummary("malformed-num", 12345 as unknown as string, {
        type: 999 as unknown as string,
      }),
      makeSummary("valid", "Alpha", {
        connections: [{ target: "malformed-num", type: "knows" }],
      }),
    ];
    const { ask } = setupGraphCommandVault(summaries);
    const reply = JSON.parse((await ask({}))!);
    expect(reply.snapshotEntityCount).toBe(2);
    expect(reply.edgeCount).toBe(1);
    const node = reply.hubs.items.find(
      (item: { id: string }) => item.id === "malformed-num",
    );
    expect(node).toMatchObject({
      id: "malformed-num",
      title: "",
      type: "note",
    });
  });

  it("returns null when source.isAuthorized flips false while listNotes is in flight", async () => {
    const summaries = [makeSummary("a", "Alpha")];
    const { source, v2Envelope } = setupGraphCommandVault(summaries);
    let authorized = true;
    source.isAuthorized = async () => authorized;
    source.listNotes = async () => {
      authorized = false;
      return summaries;
    };

    const reply = await answerCommand(
      { name: "analyze_graph", value: "{}", envelope: v2Envelope("vault-a") },
      { vaultId: "vault-a", expiresAt: 10_000 },
      source,
      () => 100,
    );
    expect(reply).toBeNull();
  });
});
