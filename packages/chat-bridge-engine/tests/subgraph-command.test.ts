import { describe, expect, it } from "bun:test";
import {
  computeCursorFingerprint,
  encodeScopedCursor,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  type RequestEnvelope,
} from "schema";
import { answerCommand } from "../src/answer";
import { storedVault } from "../src/background";
import type { DiagnosticCommandOps } from "../src/diagnostics-shared";
import { parseGetSubgraphArgs } from "../src/subgraph-parser";
import { executeGetSubgraph } from "../src/subgraph-command";
import { measureUtf8Bytes } from "../src/utf8";
import type {
  NoteSource,
  SharedNote,
  ShareGrant,
  VaultNoteSummary,
} from "../src/types";

function makeGrant(vaultId = "vault-a"): ShareGrant {
  return { vaultId, expiresAt: 10_000 };
}

function makeEnvelope(vaultId = "vault-a"): RequestEnvelope {
  return {
    contractVersion: 2,
    requestId: "req-1",
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: "grant-1",
    vaultId,
    scope: "read_only",
    expectedVaultId: vaultId,
    grantVersion: 1,
    admittedAt: 1_000,
    expiresAt: 10_000,
  };
}

function makeSummary(
  overrides: Partial<VaultNoteSummary> & { id: string; title?: string },
): VaultNoteSummary {
  return {
    title: overrides.id,
    type: "location",
    status: "published",
    hidden: false,
    aliases: [],
    labels: [],
    connections: [],
    textLoaded: false,
    ...overrides,
  };
}

function makeNote(
  overrides: Partial<SharedNote> & { id: string; title?: string },
): SharedNote {
  return {
    title: overrides.id,
    type: "location",
    hidden: false,
    content: "",
    lore: "",
    aliases: [],
    labels: [],
    ...overrides,
  };
}

function makeOps(
  summaries: VaultNoteSummary[],
  notes: Map<string, SharedNote>,
  extra?: Partial<DiagnosticCommandOps>,
): DiagnosticCommandOps & { readCalls: string[] } {
  const readCalls: string[] = [];
  const source: NoteSource = {
    activeVaultId: () => extra?.grant?.vaultId ?? "vault-a",
    findNotes: async () => [],
    listNotes: async () => summaries,
    readNote: async (id) => {
      readCalls.push(id);
      return notes.get(id) ?? null;
    },
    connectionsOf: () => [],
  };
  return {
    grant: makeGrant(),
    source,
    now: () => 2_000,
    envelope: makeEnvelope(),
    isCurrent: () => true,
    readNote: async (id, opts) => {
      readCalls.push(id);
      const n = notes.get(id) ?? null;
      if (!n || opts?.maxBytes === undefined) return n;
      return n;
    },
    structuredErrors: true,
    ...extra,
    readCalls,
  };
}

describe("parseGetSubgraphArgs", () => {
  it("parses valid defaults and normalises roots & connectionTypes", () => {
    const parsed = parseGetSubgraphArgs(
      JSON.stringify({
        roots: ["tavern", " city "],
        connectionTypes: [" Ally ", "ally", "PARENT"],
      }),
    );
    expect(parsed).toMatchObject({
      roots: ["city", "tavern"],
      direction: "both",
      connectionTypes: ["ally", "parent"],
      includeContainment: true,
      includeRelationships: true,
      maxDepth: 1,
      draftPolicy: "exclude",
      maxNodes: 25,
      maxEdges: 100,
      maxBytes: 32_000,
      includeText: false,
      includeLore: false,
      includeRevision: true,
      offset: 0,
    });
  });

  it("rejects unknown keys, empty/duplicate roots, control chars, out-of-range bounds, and false/false pairing", () => {
    const badPayloads = [
      "",
      "not-json",
      "{}",
      JSON.stringify({ roots: [] }),
      JSON.stringify({ roots: ["a", "a"] }),
      JSON.stringify({ roots: ["bad\nid"] }),
      JSON.stringify({ roots: Array.from({ length: 21 }, (_, i) => `n${i}`) }),
      JSON.stringify({ roots: ["a"], extra: true }),
      JSON.stringify({
        roots: ["a"],
        includeContainment: false,
        includeRelationships: false,
      }),
      JSON.stringify({ roots: ["a"], maxDepth: 6 }),
      JSON.stringify({ roots: ["a"], maxDepth: -1 }),
      JSON.stringify({ roots: ["a"], maxNodes: 0 }),
      JSON.stringify({ roots: ["a"], maxNodes: 101 }),
      JSON.stringify({ roots: ["a"], maxEdges: 501 }),
      JSON.stringify({ roots: ["a"], maxBytes: 512 }),
      JSON.stringify({ roots: ["a"], maxBytes: 63_000 }),
      JSON.stringify({ roots: ["a"], direction: "sideways" }),
      JSON.stringify({ roots: ["a"], draftPolicy: "all" }),
      JSON.stringify({ roots: ["a"], connectionTypes: ["bad\0type"] }),
    ];
    for (const raw of badPayloads) {
      expect(parseGetSubgraphArgs(raw)).toBeNull();
    }
  });
});

describe("executeGetSubgraph", () => {
  it("supports containment-tree mode (incoming descendants vs outgoing ancestors)", async () => {
    const summaries = [
      makeSummary({ id: "city", title: "Port City" }),
      makeSummary({ id: "tavern", title: "Rusty Anchor", parent: "city" }),
      makeSummary({ id: "cellar", title: "Wine Cellar", parent: "tavern" }),
      makeSummary({ id: "vault-room", title: "Secret Room", parent: "cellar" }),
    ];
    const notes = new Map(
      summaries.map((s) => [s.id, makeNote({ id: s.id, title: s.title })]),
    );

    const descOps = makeOps(summaries, notes);
    const descReply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["tavern"],
          includeContainment: true,
          includeRelationships: false,
          direction: "incoming",
          maxDepth: 2,
        }),
        descOps,
      ))!,
    );
    expect(descReply.nodes.map((n: { id: string }) => n.id)).toEqual([
      "tavern",
      "cellar",
      "vault-room",
    ]);
    expect(descReply.edges).toEqual([
      {
        sourceId: "cellar",
        targetId: "tavern",
        type: "parent",
        kind: "containment",
      },
      {
        sourceId: "vault-room",
        targetId: "cellar",
        type: "parent",
        kind: "containment",
      },
    ]);

    const ancOps = makeOps(summaries, notes);
    const ancReply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["cellar"],
          includeContainment: true,
          includeRelationships: false,
          direction: "outgoing",
          maxDepth: 2,
        }),
        ancOps,
      ))!,
    );
    expect(ancReply.nodes.map((n: { id: string }) => n.id)).toEqual([
      "cellar",
      "tavern",
      "city",
    ]);
  });

  it("handles cycles, self-loops, parallel/reciprocal edges, dangling targets, and connectionTypes", async () => {
    const summaries = [
      makeSummary({
        id: "a",
        connections: [
          { target: "a", type: "self" },
          { target: "b", type: "ally" },
          { target: "b", type: "ally" }, // duplicate parallel
          { target: "b", type: "rival" },
          { target: "missing", type: "ally" }, // dangling
        ],
      }),
      makeSummary({
        id: "b",
        connections: [{ target: "a", type: "ally" }], // reciprocal
      }),
    ];
    const notes = new Map(summaries.map((s) => [s.id, makeNote({ id: s.id })]));
    const ops = makeOps(summaries, notes);
    const reply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["a"],
          connectionTypes: ["ALLY"],
          maxDepth: 2,
        }),
        ops,
      ))!,
    );
    expect(reply.nodes.map((n: { id: string }) => n.id)).toEqual(["a", "b"]);
    expect(reply.edges).toEqual([
      {
        sourceId: "a",
        targetId: "b",
        type: "ally",
        kind: "relationship",
      },
      {
        sourceId: "b",
        targetId: "a",
        type: "ally",
        kind: "relationship",
      },
    ]);
  });

  it("collapses absent, hidden, and draft-excluded roots identically and suppresses lore on restricted visibility", async () => {
    const summaries = [
      makeSummary({
        id: "pub",
        title: "Public Hall",
        connections: [{ target: "secret", type: "ally" }],
      }),
      makeSummary({
        id: "secret",
        title: "Secret Cabal",
        hidden: true,
        visibility: "hidden",
      }),
      makeSummary({ id: "draft-node", status: "draft" }),
    ];
    const notes = new Map([
      [
        "pub",
        makeNote({
          id: "pub",
          title: "Public Hall",
          content: "Open to all.",
          lore: "GM secret note.",
        }),
      ],
      [
        "secret",
        makeNote({
          id: "secret",
          title: "Secret Cabal",
          hidden: true,
          lore: "Top secret.",
        }),
      ],
    ]);

    const restrictedOps = makeOps(summaries, notes, {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
    });
    const restricted = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["pub", "secret", "draft-node", "absent"],
          includeText: true,
          includeLore: true,
          maxDepth: 2,
        }),
        restrictedOps,
      ))!,
    );
    expect(restricted.unresolvedRoots).toEqual([
      "absent",
      "draft-node",
      "secret",
    ]);
    expect(restricted.nodes.map((n: { id: string }) => n.id)).toEqual(["pub"]);
    expect(restricted.nodes[0].text).toBe("Open to all.");
    expect(restricted.nodes[0].gmOnlyLore).toBeUndefined();
    expect(restricted.boundary).toEqual([]);

    // On GM session (visibility unset), hidden entities/edges carry hiddenFromPlayers: true
    const gmOps = makeOps(summaries, notes);
    const gm = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["pub"],
          includeLore: true,
          maxDepth: 2,
        }),
        gmOps,
      ))!,
    );
    const secretNode = gm.nodes.find((n: { id: string }) => n.id === "secret");
    expect(secretNode.hiddenFromPlayers).toBe(true);
    expect(secretNode.gmOnlyLore).toBe("Top secret.");
    expect(gm.edges[0].hiddenFromPlayers).toBe(true);
  });

  it("never copies lore into excerpt and enforces :t= truncation masks on revision", async () => {
    const summaries = [makeSummary({ id: "lore-only", title: "Oracle" })];
    const notes = new Map([
      [
        "lore-only",
        makeNote({
          id: "lore-only",
          title: "Oracle",
          content: "Public body.",
          lore: "Secret GM prophecy.",
        }),
      ],
    ]);

    const ops = makeOps(summaries, notes);
    const compact = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["lore-only"],
          includeText: false,
          includeLore: false,
          includeRevision: true,
        }),
        ops,
      ))!,
    );
    expect(compact.nodes[0].excerpt).toBe("Public body.");
    expect(compact.nodes[0].text).toBeUndefined();
    expect(compact.nodes[0].content).toBeUndefined();
    expect(compact.nodes[0].gmOnlyLore).toBeUndefined();
    expect(compact.nodes[0].revision).toMatch(/:t=cl$/);

    // Lore-only empty content must not leak lore into excerpt
    notes.set(
      "lore-only",
      makeNote({
        id: "lore-only",
        title: "Oracle",
        content: "",
        lore: "SECRET LORE ONLY",
      }),
    );
    const noLeak = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["lore-only"],
          includeText: false,
          includeLore: false,
          includeRevision: true,
        }),
        ops,
      ))!,
    );
    expect(noLeak.nodes[0].excerpt).toBe("");
    expect(noLeak.nodes[0].revision).toMatch(/:t=l$/);
  });

  it("hydrates only returned page nodes and aborts on cancellation mid-hydration", async () => {
    const summaries = [
      makeSummary({
        id: "root",
        connections: Array.from({ length: 4 }, (_, i) => ({
          target: `c${i}`,
          type: "ally",
        })),
      }),
      ...Array.from({ length: 4 }, (_, i) => makeSummary({ id: `c${i}` })),
    ];
    const notes = new Map(summaries.map((s) => [s.id, makeNote({ id: s.id })]));

    const ops = makeOps(summaries, notes);
    const page1 = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["root"],
          maxDepth: 1,
          maxNodes: 2,
          includeRevision: true,
        }),
        ops,
      ))!,
    );
    expect(page1.nodes).toHaveLength(2);
    expect(ops.readCalls).toHaveLength(2);
    expect(page1.nextCursor).toMatch(/^v2:/);

    // Same snapshotFingerprint across pages
    const page2 = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["root"],
          maxDepth: 1,
          maxNodes: 2,
          includeRevision: true,
          cursor: page1.nextCursor,
        }),
        ops,
      ))!,
    );
    expect(page2.snapshotFingerprint).toBe(page1.snapshotFingerprint);
    expect(page2.nodes).toHaveLength(2);

    // Cross-tool cursor rejection
    const otherFp = await computeCursorFingerprint(
      '{"tool":"search_entities"}',
    );
    const badCursor = encodeScopedCursor({
      v: 2,
      vaultId: "vault-a",
      tool: "search_entities",
      offset: 0,
      fp: otherFp,
    });
    const invalid = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["root"],
          cursor: badCursor,
        }),
        ops,
      ))!,
    );
    expect(invalid.errorCode).toBe("invalid_cursor");

    // Cancellation mid-hydration returns null
    let calls = 0;
    const cancelOps = makeOps(summaries, notes, {
      isCurrent: () => ++calls <= 3,
    });
    expect(
      await executeGetSubgraph(
        JSON.stringify({ roots: ["root"], maxNodes: 2 }),
        cancelOps,
      ),
    ).toBeNull();
  });

  it("falls back to a compact node summary when the first node exceeds maxBytes so later nodes stay reachable", async () => {
    const summaries = [
      makeSummary({
        id: "big",
        title: "Huge Node",
        connections: [{ target: "small", type: "ally" }],
      }),
      makeSummary({ id: "small", title: "Small Node" }),
    ];
    const notes = new Map([
      [
        "big",
        makeNote({ id: "big", title: "Huge Node", content: "x".repeat(4000) }),
      ],
      ["small", makeNote({ id: "small", title: "Small Node", content: "ok" })],
    ]);
    const ops = makeOps(summaries, notes);
    const rawPage1 = (await executeGetSubgraph(
      JSON.stringify({
        roots: ["big"],
        maxBytes: 1024,
        includeText: true,
      }),
      ops,
    ))!;
    expect(measureUtf8Bytes(rawPage1)).toBeLessThanOrEqual(1024);
    const page1 = JSON.parse(rawPage1);
    expect(page1.nodes).toHaveLength(1);
    expect(page1.nodes[0]).toEqual({
      id: "big",
      title: "Huge Node",
      type: "location",
      depth: 0,
      compactFallback: true,
    });
    expect(page1.nodes[0].text).toBeUndefined();
    expect(page1.nodes[0].gmOnlyLore).toBeUndefined();
    expect(page1.truncated).toBe(true);
    expect(page1.truncationReasons).toContain("maxBytes");
    expect(page1.nextCursor).toMatch(/^v2:/);

    const page2 = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["big"],
          maxBytes: 1024,
          includeText: true,
          cursor: page1.nextCursor,
        }),
        ops,
      ))!,
    );
    expect(page2.nodes.map((n: { id: string }) => n.id)).toEqual(["small"]);
    expect(page2.nodes[0].text).toBe("ok");
  });

  it("suppresses nextCursor when even the compact fallback exceeds maxBytes", async () => {
    const summaries = [
      makeSummary({
        id: "big",
        title: "Huge Title",
        connections: [{ target: "small", type: "ally" }],
      }),
      makeSummary({ id: "small", title: "Small Node" }),
    ];
    const notes = new Map([
      [
        "big",
        makeNote({ id: "big", title: "Huge Title", content: "x".repeat(4000) }),
      ],
      ["small", makeNote({ id: "small", title: "Small Node", content: "ok" })],
    ]);
    // With maxReplyChars=500, budget is 500 - 200 = 300 chars, so even the compact node cannot fit.
    const ops = makeOps(summaries, notes, { maxReplyChars: 500 });
    const reply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["big"],
          maxBytes: 1024,
          includeText: true,
        }),
        ops,
      ))!,
    );
    expect(reply.nodes).toHaveLength(0);
    expect(reply.truncated).toBe(true);
    expect(reply.truncationReasons).toContain("maxBytes");
    expect(reply.nextCursor).toBeUndefined();
  });

  it("measureUtf8Bytes matches TextEncoder byteLength without allocation", () => {
    const enc = new TextEncoder();
    const samples = [
      undefined,
      "",
      "hello ascii",
      "café résumé",
      "€100 日本語",
      "🎲🐉✨",
      "\ud800",
      "\udc00",
      "\udc00\ud800",
      "a\ud83d\ude00b\ud800c",
    ];
    for (const s of samples) {
      expect(measureUtf8Bytes(s)).toBe(s ? enc.encode(s).byteLength : 0);
    }
  });

  it("supports prototype-safe IDs and returns vault_too_large when exceeding limits", async () => {
    const protoIds = ["__proto__", "constructor", "toString"];
    const summaries = protoIds.map((id, i) =>
      makeSummary({
        id,
        title: id,
        connections:
          i + 1 < protoIds.length
            ? [{ target: protoIds[i + 1], type: "ally" }]
            : [],
      }),
    );
    const notes = new Map(
      summaries.map((s) => [s.id, makeNote({ id: s.id, title: s.title })]),
    );
    const ops = makeOps(summaries, notes);
    const reply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({ roots: ["__proto__"], maxDepth: 2 }),
        ops,
      ))!,
    );
    expect(reply.nodes.map((n: { id: string }) => n.id)).toEqual(protoIds);

    const oversized = Array.from(
      { length: MAX_GRAPH_ANALYSIS_ENTITIES + 1 },
      (_, i) => makeSummary({ id: `n${i}` }),
    );
    const bigOps = makeOps(oversized, new Map());
    const errReply = JSON.parse(
      (await executeGetSubgraph(JSON.stringify({ roots: ["n0"] }), bigOps))!,
    );
    expect(errReply.errorCode).toBe("vault_too_large");
  });

  it("completes 500-node / 2,000-edge traversal under 250 ms", async () => {
    const nodeCount = 500;
    const summaries: VaultNoteSummary[] = [];
    for (let i = 0; i < nodeCount; i++) {
      const connections = [];
      for (let k = 1; k <= 4; k++) {
        connections.push({
          target: `n${(i + k) % nodeCount}`,
          type: k % 2 === 0 ? "ally" : "rival",
        });
      }
      summaries.push(
        makeSummary({ id: `n${i}`, title: `Node ${i}`, connections }),
      );
    }
    const ops = makeOps(summaries, new Map());
    const start = performance.now();
    const reply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["n0"],
          maxDepth: 3,
          maxNodes: 25,
          includeRevision: false,
        }),
        ops,
      ))!,
    );
    const elapsedMs = performance.now() - start;
    expect(reply.nodes).toHaveLength(25);
    expect(elapsedMs).toBeLessThan(250);
  });

  it("enforces per-note (128 KiB) and aggregate (4 MiB) hydration budgets on background storedVault", async () => {
    const oversizedEntries = [
      {
        id: "ok",
        title: "Normal Note",
        type: "location",
        connections: [{ target: "huge", type: "ally" }],
      },
      { id: "huge", title: "Oversized Note", type: "location" },
    ];
    const oversizedTexts = new Map([
      ["ok", { content: "Short content", lore: "" }],
      ["huge", { content: "a".repeat(128 * 1024 + 1), lore: "" }],
    ]);
    const bgSource = storedVault(
      "vault-a",
      oversizedEntries,
      oversizedTexts,
      () => false,
    );
    const rawOversized = await answerCommand(
      {
        name: "get_subgraph",
        value: JSON.stringify({
          roots: ["ok"],
          maxDepth: 1,
          includeText: true,
          includeRevision: true,
        }),
        envelope: makeEnvelope("vault-a"),
      },
      makeGrant("vault-a"),
      bgSource,
      () => 2_000,
    );
    const oversizedReply = JSON.parse(rawOversized!);
    expect(oversizedReply.revisionsTruncated).toBe(true);
    expect(oversizedReply.unhydratedRevisionCount).toBe(1);
    const okNode = oversizedReply.nodes.find(
      (n: { id: string }) => n.id === "ok",
    );
    const hugeNode = oversizedReply.nodes.find(
      (n: { id: string }) => n.id === "huge",
    );
    expect(okNode.text).toBe("Short content");
    expect(okNode.revision).toBeDefined();
    expect(hugeNode.text).toBeUndefined();
    expect(hugeNode.revision).toBeUndefined();

    // 34 x 128 KiB = 4,352 KiB > 4 MiB (32 notes fit exactly, 2 must remain unhydrated)
    const noteCount = 34;
    const bulkEntries = Array.from({ length: noteCount }, (_, i) => ({
      id: `n${String(i).padStart(2, "0")}`,
      title: `Node ${String(i).padStart(2, "0")}`,
      type: "location",
      connections:
        i === 0
          ? Array.from({ length: noteCount - 1 }, (_, j) => ({
              target: `n${String(j + 1).padStart(2, "0")}`,
              type: "ally",
            }))
          : [],
    }));
    const fullChunkText = "b".repeat(128 * 1024);
    const bulkTexts = new Map(
      bulkEntries.map((e) => [e.id, { content: fullChunkText, lore: "" }]),
    );
    const bulkSource = storedVault(
      "vault-a",
      bulkEntries,
      bulkTexts,
      () => false,
    );
    let readNoteCalls = 0;
    const countedSource: NoteSource = {
      ...bulkSource,
      readNote: async (id, opts) => {
        readNoteCalls++;
        return bulkSource.readNote(id, opts);
      },
    };
    const rawBulk = await answerCommand(
      {
        name: "get_subgraph",
        value: JSON.stringify({
          roots: ["n00"],
          maxDepth: 1,
          maxNodes: 40,
          includeRevision: true,
        }),
        envelope: makeEnvelope("vault-a"),
      },
      makeGrant("vault-a"),
      countedSource,
      () => 2_000,
    );
    const bulkReply = JSON.parse(rawBulk!);
    expect(bulkReply.nodes).toHaveLength(34);
    expect(bulkReply.revisionsTruncated).toBe(true);
    expect(bulkReply.unhydratedRevisionCount).toBe(2);
    expect(readNoteCalls).toBe(32);
    const hydratedWithRev = bulkReply.nodes.filter(
      (n: { revision?: string }) => typeof n.revision === "string",
    );
    expect(hydratedWithRev).toHaveLength(32);
  });

  it("defensively rejects >128 KiB notes when a custom NoteSource ignores ReadNoteOptions.maxBytes", async () => {
    const summaries = [
      makeSummary({
        id: "small",
        connections: [{ target: "big", type: "ally" }],
      }),
      makeSummary({ id: "big" }),
    ];
    const notes = new Map([
      ["small", makeNote({ id: "small", content: "ok" })],
      ["big", makeNote({ id: "big", content: "x".repeat(128 * 1024 + 10) })],
    ]);
    const ops = makeOps(summaries, notes);
    const reply = JSON.parse(
      (await executeGetSubgraph(
        JSON.stringify({
          roots: ["small"],
          maxDepth: 1,
          includeText: true,
          includeRevision: true,
        }),
        ops,
      ))!,
    );
    expect(reply.revisionsTruncated).toBe(true);
    expect(reply.unhydratedRevisionCount).toBe(1);
    const bigNode = reply.nodes.find((n: { id: string }) => n.id === "big");
    expect(bigNode.text).toBeUndefined();
    expect(bigNode.revision).toBeUndefined();
  });

  it("trims echoed roots and unresolvedRoots to strictly respect tight maxBytes budgets", async () => {
    const longRoots = Array.from(
      { length: 20 },
      (_, i) => `missing-root-${String(i).padStart(2, "0")}-${"r".repeat(280)}`,
    );
    const ops = makeOps([], new Map());
    const raw = (await executeGetSubgraph(
      JSON.stringify({
        roots: longRoots,
        maxBytes: 1024,
      }),
      ops,
    ))!;
    expect(JSON.stringify(raw).length).toBeLessThanOrEqual(1024);
    expect(Buffer.byteLength(raw, "utf8")).toBeLessThanOrEqual(1024);

    const reply = JSON.parse(raw);
    expect(reply.truncated).toBe(true);
    expect(reply.truncationReasons).toContain("maxBytes");
    expect(reply.unresolvedRootsTruncated).toBe(true);
    expect(
      reply.omittedUnresolvedRootsCount + reply.unresolvedRoots.length,
    ).toBe(20);
    expect(reply.rootsTruncated).toBe(true);
    expect(reply.omittedRootsCount + reply.roots.length).toBe(20);
  });
});
