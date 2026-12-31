import { describe, expect, it } from "vitest";
import { answerCommand } from "../src/answer";
import { parseSearchEntitiesArgs } from "../src/search";
import { filterSearchSummariesWithGraph } from "../src/search-graph";
import type {
  NoteSource,
  SharedNote,
  ShareGrant,
  VaultNoteSummary,
} from "../src/types";
import type { RequestEnvelope } from "schema";

interface FixtureEntity {
  summary: VaultNoteSummary;
  note: SharedNote;
}

function makeEntity(
  id: string,
  title: string,
  opts: {
    type?: string;
    status?: string;
    labels?: string[];
    tags?: string[];
    aliases?: string[];
    hidden?: boolean;
    image?: string;
    parent?: string;
    connections?: Array<{ target: string; type?: string; hidden?: boolean }>;
    summary?: string;
    contentPreview?: string;
    content?: string;
    lore?: string;
    textLoaded?: boolean;
  } = {},
): FixtureEntity {
  const {
    type = "note",
    labels = [],
    aliases = [],
    hidden = false,
    content = "",
    lore = "",
    textLoaded = true,
    ...rest
  } = opts;
  const summary: VaultNoteSummary = {
    id,
    title,
    type,
    labels,
    aliases,
    hidden,
    textLoaded,
    ...rest,
  };
  if (!textLoaded) {
    delete summary.content;
    delete summary.lore;
  } else {
    summary.content = content;
    summary.lore = lore;
  }
  return {
    summary,
    note: {
      id,
      title,
      type,
      aliases,
      labels,
      parentId: rest.parent ?? null,
      content,
      lore,
      hidden,
    },
  };
}

function setupGraphVault(fixtures: FixtureEntity[]) {
  let vault: string | null = "vault-a";
  let time = 100;
  const reads: string[] = [];
  const byId = new Map(fixtures.map((f) => [f.note.id, f.note]));
  const source: NoteSource = {
    activeVaultId: () => vault,
    findNotes: async () => fixtures.map((f) => f.note.id),
    readNote: async (id) => {
      reads.push(id);
      return byId.get(id) ?? null;
    },
    connectionsOf: () => [],
    listNotes: async () => fixtures.map((f) => f.summary),
  };
  const grant: ShareGrant = { vaultId: "vault-a", expiresAt: 10_000 };
  const ask = (args: string | object, envelope?: RequestEnvelope) =>
    answerCommand(
      {
        name: "search_entities",
        value: typeof args === "string" ? args : JSON.stringify(args),
        ...(envelope ? { envelope } : {}),
      },
      grant,
      source,
      () => time,
    );
  const v2Envelope = (requestId = "req-1"): RequestEnvelope => ({
    contractVersion: 2,
    requestId,
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: "grant-1",
    vaultId: "vault-a",
    scope: "read",
    grantVersion: 1,
    admittedAt: 0,
    expiresAt: 10_000,
  });
  return {
    ask,
    reads,
    source,
    openVault: (id: string | null) => {
      vault = id;
    },
    advanceTo: (at: number) => {
      time = at;
    },
    v2Envelope,
  };
}

describe("search-graph parser validation", () => {
  it("normalises connectionTypes, trims connectedTo, and accepts valid bounds and targets", () => {
    const parsed = parseSearchEntitiesArgs(
      JSON.stringify({
        minConnections: 0,
        maxConnections: 100_000,
        connectionTypes: ["  Ally ", "ally", "ENEMY"],
        connectedTo: "  hero-1  ",
        connectionDirection: "incoming",
        includeContainment: true,
        includeConnectionCount: true,
        countMode: "neighbors",
        missingDescription: false,
        missingSummary: true,
        missingImage: true,
        missingLabels: false,
        incomplete: true,
        draftPolicy: "only",
      }),
    );
    expect(parsed).toMatchObject({
      minConnections: 0,
      maxConnections: 100_000,
      connectionTypes: ["ally", "enemy"],
      connectedTo: "hero-1",
      connectionDirection: "incoming",
      includeContainment: true,
      includeConnectionCount: true,
      countMode: "neighbors",
      missingDescription: false,
      missingSummary: true,
      missingImage: true,
      missingLabels: false,
      incomplete: true,
      draftPolicy: "only",
      structured: true,
    });

    expect(parseSearchEntitiesArgs('{"draftPolicy":"only"}')).not.toBeNull();
    expect(parseSearchEntitiesArgs('{"incomplete":false}')).not.toBeNull();
    expect(parseSearchEntitiesArgs('{"missingImage":true}')).not.toBeNull();
    expect(parseSearchEntitiesArgs('{"maxConnections":0}')).not.toBeNull();
    expect(
      parseSearchEntitiesArgs('{"incomplete":true,"includeContainment":true}'),
    ).not.toBeNull();
    expect(
      parseSearchEntitiesArgs(
        '{"query":"hero","includeConnectionCount":true,"countMode":"neighbors"}',
      ),
    ).not.toBeNull();
  });

  it("rejects unknown keys, invalid bounds/types, empty targets, and pairing violations", () => {
    const invalidInputs = [
      "{}",
      '{"limit":5}',
      '{"cursor":"0"}',
      '{"query":"   "}',
      '{"includeConnectionCount":true}',
      '{"draftPolicy":"exclude"}',
      '{"draftPolicy":"include"}',
      '{"includeContainment":true,"includeConnectionCount":true}',
      '{"maxConnections":0,"vault":"other"}',
      '{"maxConnections":0,"vaultId":"vault-a"}',
      '{"maxConnections":0,"visibility":"visible"}',
      '{"maxConnections":0,"includeHiddenConnections":false}',
      '{"maxConnections":0,"ignoreSelfLoops":true}',
      '{"minConnections":-1}',
      '{"minConnections":100001}',
      '{"minConnections":1.5}',
      '{"minConnections":"1"}',
      '{"maxConnections":-1}',
      '{"maxConnections":100001}',
      '{"maxConnections":2.5}',
      '{"minConnections":5,"maxConnections":4}',
      '{"connectionTypes":[]}',
      '{"connectionTypes":"ally"}',
      '{"connectionTypes":[""]}',
      '{"connectionTypes":["   "]}',
      '{"connectionTypes":["ally\\nfriend"]}',
      JSON.stringify({ connectionTypes: ["x".repeat(65)] }),
      JSON.stringify({
        connectionTypes: Array.from({ length: 21 }, (_, i) => `t${i}`),
      }),
      '{"connectedTo":""}',
      '{"connectedTo":"   "}',
      '{"connectedTo":123}',
      '{"connectedTo":"a\\nb"}',
      JSON.stringify({ connectedTo: "x".repeat(301) }),
      '{"maxConnections":0,"connectionDirection":"sideways"}',
      '{"query":"hero","connectionDirection":"both"}',
      '{"incomplete":true,"connectionDirection":"incoming"}',
      '{"query":"hero","includeConnectionCount":true,"connectionDirection":"incoming"}',
      '{"query":"hero","includeContainment":true}',
      '{"query":"hero","includeConnectionCount":false,"includeContainment":true}',
      '{"query":"hero","countMode":"neighbors"}',
      '{"incomplete":true,"countMode":"neighbors"}',
      '{"maxConnections":0,"countMode":"nodes"}',
      '{"maxConnections":0,"includeContainment":"true"}',
      '{"query":"hero","includeConnectionCount":"true"}',
      '{"missingDescription":"true"}',
      '{"missingSummary":1}',
      '{"missingImage":null}',
      '{"missingLabels":"false"}',
      '{"incomplete":0}',
      '{"maxConnections":0,"draftPolicy":"all"}',
    ];
    for (const raw of invalidInputs) {
      expect(parseSearchEntitiesArgs(raw)).toBeNull();
    }
    // Malformed brace-prefixed text still falls back to literal query
    expect(parseSearchEntitiesArgs("{not-json")).toMatchObject({
      query: "{not-json",
      structured: false,
    });
  });
});

describe("search-graph predicates & connection counting", () => {
  const hero = makeEntity("hero", "Aldric", {
    type: "character",
    content: "Knight of the realm.",
    image: "images/aldric.webp",
    labels: ["hero"],
    connections: [
      { target: "guild", type: "Ally" },
      { target: "guild", type: "mentor" },
      { target: "missing-target", type: "ally" },
      { target: "draft-npc", type: "enemy" },
      { target: "hero", type: "self" },
    ],
  });
  const guild = makeEntity("guild", "Iron Guild", {
    type: "faction",
    content: "Mercenary guild.",
    image: "images/guild.webp",
    labels: ["faction"],
    connections: [{ target: "hero", type: "employer" }],
  });
  const cellar = makeEntity("cellar", "Guild Cellar", {
    type: "location",
    parent: "guild",
    content: "Below the hall.",
    image: "images/cellar.webp",
    labels: ["room"],
  });
  const orphan = makeEntity("orphan", "Lost Scroll", {
    type: "note",
    content: "Forgotten parchment.",
    image: "images/scroll.webp",
    labels: ["item"],
  });
  const draftNpc = makeEntity("draft-npc", "Draft Assassin", {
    type: "character",
    status: "draft",
    content: "Work in progress.",
    connections: [{ target: "hero", type: "enemy" }],
  });

  const allFixtures = [hero, guild, cellar, orphan, draftNpc];

  it("finds orphans with maxConnections: 0 and respects includeContainment", async () => {
    const { ask, reads } = setupGraphVault(allFixtures);

    // Without containment, cellar has 0 connection edges so both cellar and orphan match
    const noContain = JSON.parse(
      (await ask({ maxConnections: 0, includeContainment: false }))!,
    );
    expect(noContain.results.map((r: { id: string }) => r.id)).toEqual([
      "cellar",
      "orphan",
    ]);
    expect(noContain.totalMatches).toBe(2);

    // With containment, cellar is linked to guild; only orphan remains
    reads.length = 0;
    const withContain = JSON.parse(
      (await ask({ maxConnections: 0, includeContainment: true }))!,
    );
    expect(withContain.results.map((r: { id: string }) => r.id)).toEqual([
      "orphan",
    ]);
    expect(withContain.totalMatches).toBe(1);
    expect(reads).toEqual(["orphan"]);

    // Zero-orphan vault audit makes zero readNote calls
    const zeroOrphan = setupGraphVault([hero, guild, cellar]);
    const zeroRes = JSON.parse(
      (await zeroOrphan.ask({
        maxConnections: 0,
        includeContainment: true,
        limit: 50,
      }))!,
    );
    expect(zeroRes).toEqual({
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(zeroOrphan.reads).toEqual([]);
  });

  it("supports edges vs neighbors countMode, self-loops, direction, connectionTypes, and connectedTo", async () => {
    const { ask } = setupGraphVault(allFixtures);

    // Hero has: outbound to guild (x2), self-loop (x1), inbound from guild (x1).
    // Dangling "missing-target" and draft-excluded "draft-npc" are dropped.
    // Edges mode: inbound=2 (guild + self), outbound=3 (guild x2 + self), total=5
    const edgesMode = JSON.parse(
      (await ask({
        connectedTo: "guild",
        includeConnectionCount: true,
        countMode: "edges",
      }))!,
    );
    expect(edgesMode.results).toHaveLength(1);
    expect(edgesMode.results[0]).toMatchObject({
      id: "hero",
      connectionCount: { inbound: 2, outbound: 3, total: 5 },
    });

    // Neighbors mode: hero distinct neighbors = {guild, hero} -> inbound=2, outbound=2, total=2
    const neighborsMode = JSON.parse(
      (await ask({
        connectedTo: "guild",
        includeConnectionCount: true,
        countMode: "neighbors",
      }))!,
    );
    expect(neighborsMode.results[0]).toMatchObject({
      id: "hero",
      connectionCount: { inbound: 2, outbound: 2, total: 2 },
    });

    // Direction incoming + connectionTypes ["mentor"] matches guild (from hero)
    const incomingMentor = JSON.parse(
      (await ask({
        connectionTypes: ["MENTOR"],
        connectionDirection: "incoming",
      }))!,
    );
    expect(incomingMentor.results.map((r: { id: string }) => r.id)).toEqual([
      "guild",
    ]);

    // Containment edge type is "parent"
    const parentEdges = JSON.parse(
      (await ask({
        connectionTypes: ["parent"],
        includeContainment: true,
      }))!,
    );
    expect(parentEdges.results.map((r: { id: string }) => r.id)).toEqual([
      "cellar",
      "guild",
    ]);

    // connectedTo + maxConnections: 0 returns projected non-draft entities NOT connected to "guild"
    const notGuild = JSON.parse(
      (await ask({
        connectedTo: "guild",
        maxConnections: 0,
        includeContainment: false,
      }))!,
    );
    expect(notGuild.results.map((r: { id: string }) => r.id)).toEqual([
      "cellar",
      "guild",
      "orphan",
    ]);

    // Out-of-scope or nonexistent connectedTo ID acts as 0 edges (no existence oracle)
    const ghost = JSON.parse((await ask({ connectedTo: "draft-npc" }))!);
    expect(ghost).toEqual({
      results: [],
      truncated: false,
      totalMatches: 0,
    });
  });

  it("isolates hidden entities under restricted visibility and handles __proto__ IDs safely", async () => {
    const visible = makeEntity("vis", "Visible", {
      visibility: undefined,
      content: "Open.",
      connections: [{ target: "sec", type: "knows" }],
    });
    const secret = makeEntity("sec", "Secret", {
      hidden: true,
      content: "Hidden.",
      connections: [{ target: "vis", type: "watches" }],
    });
    const protoNode = makeEntity("__proto__", "Proto Node", {
      content: "Prototype test.",
      connections: [{ target: "constructor", type: "ref" }],
    });
    const ctorNode = makeEntity("constructor", "Constructor Node", {
      content: "Ctor test.",
    });

    // Restricted visibility projection excludes hidden entities and their edges
    const restricted = await filterSearchSummariesWithGraph(
      [
        { ...visible.summary, visibility: "visible" } as VaultNoteSummary & {
          visibility?: string;
        },
        { ...secret.summary, visibility: "hidden" } as VaultNoteSummary & {
          visibility?: string;
        },
      ],
      parseSearchEntitiesArgs(
        JSON.stringify({ maxConnections: 0, includeConnectionCount: true }),
      )!,
      {
        isCurrent: () => true,
        readNote: async () => null,
      },
      { visibility: { sharedMode: true, defaultVisibility: "visible" } },
    );
    expect(restricted?.matched.map((m) => m.id)).toEqual(["vis"]);
    expect(restricted?.connectionIndex?.counts.vis).toEqual({
      inbound: 0,
      outbound: 0,
      total: 0,
    });

    // __proto__ and constructor IDs work cleanly
    const protoVault = setupGraphVault([protoNode, ctorNode]);
    const protoRes = JSON.parse(
      (await protoVault.ask({
        connectedTo: "constructor",
        includeConnectionCount: true,
      }))!,
    );
    expect(protoRes.results[0]).toMatchObject({
      id: "__proto__",
      connectionCount: { inbound: 0, outbound: 1, total: 1 },
    });
  });
});

describe("search-graph missing-field predicates, lore hydration, and draftPolicy", () => {
  it("distinguishes missingSummary vs missingDescription on lore-only entities including warm-start contentPreview", async () => {
    const loreWarm = makeEntity("lore-warm", "Lore Warm", {
      content: "",
      lore: "Secret GM lore only.",
      contentPreview: "Secret GM lore only.",
      textLoaded: false,
      image: "silhouette:npc",
      connections: [{ target: "full-loaded", type: "ally" }],
    });
    const loreLoaded = makeEntity("lore-loaded", "Lore Loaded", {
      content: "",
      lore: "Loaded GM lore.",
      contentPreview: "Loaded GM lore.",
      textLoaded: true,
      image: "placeholder",
      tags: ["legacy-tag"],
    });
    const fullLoaded = makeEntity("full-loaded", "Full Loaded", {
      content: "Public summary.",
      lore: "",
      textLoaded: true,
      image: "https://www.scabard.com/images/cross_categories/event.png",
      labels: ["verified"],
      connections: [{ target: "lore-warm", type: "ally" }],
    });
    const emptyWarm = makeEntity("empty-warm", "Empty Warm", {
      content: "",
      lore: "",
      contentPreview: "",
      textLoaded: false,
    });

    const { ask, reads } = setupGraphVault([
      loreWarm,
      loreLoaded,
      fullLoaded,
      emptyWarm,
    ]);

    // missingSummary: true excludes lore -> finds lore-warm, lore-loaded, empty-warm
    const missSum = JSON.parse((await ask({ missingSummary: true }))!);
    expect(missSum.results.map((r: { id: string }) => r.id)).toEqual([
      "empty-warm",
      "lore-loaded",
      "lore-warm",
    ]);
    // Only textLoaded:false entries were read during filtering; lore-warm & empty-warm read ONCE total!
    expect(reads.filter((id) => id === "lore-warm")).toHaveLength(1);
    expect(reads.filter((id) => id === "empty-warm")).toHaveLength(1);
    expect(reads.filter((id) => id === "lore-loaded")).toHaveLength(1); // once for page output
    expect(reads).not.toContain("full-loaded");

    // missingDescription: false includes lore -> finds full-loaded, lore-loaded, lore-warm
    reads.length = 0;
    const hasDesc = JSON.parse((await ask({ missingDescription: false }))!);
    expect(hasDesc.results.map((r: { id: string }) => r.id)).toEqual([
      "full-loaded",
      "lore-loaded",
      "lore-warm",
    ]);
    // lore-warm has non-empty contentPreview, so filtering didn't re-hydrate; only page formatting read it once
    expect(reads.filter((id) => id === "lore-warm")).toHaveLength(1);
    // empty-warm has empty contentPreview and textLoaded:false, so it was hydrated to verify no lore
    expect(reads.filter((id) => id === "empty-warm")).toHaveLength(1);

    // missingDescription: true finds only empty-warm
    const missDesc = JSON.parse((await ask({ missingDescription: true }))!);
    expect(missDesc.results.map((r: { id: string }) => r.id)).toEqual([
      "empty-warm",
    ]);

    // missingImage: true catches absent, silhouette:*, placeholder, and placeholder URL
    reads.length = 0;
    const missImg = JSON.parse((await ask({ missingImage: true }))!);
    expect(missImg.results).toHaveLength(4);

    // missingLabels: true excludes both labels and legacy tags
    reads.length = 0;
    const missLbl = JSON.parse((await ask({ missingLabels: true }))!);
    expect(missLbl.results.map((r: { id: string }) => r.id)).toEqual([
      "empty-warm",
      "lore-warm",
    ]);
    // No readNote calls for non-matching entities (full-loaded, lore-loaded)
    expect(reads).toEqual(["empty-warm", "lore-warm"]);

    // incomplete: true = missing description OR 0 connections
    // lore-warm has lore + connection -> NOT incomplete!
    // lore-loaded has lore + 0 connections -> incomplete!
    // empty-warm has neither -> incomplete!
    const inc = JSON.parse((await ask({ incomplete: true }))!);
    expect(inc.results.map((r: { id: string }) => r.id)).toEqual([
      "empty-warm",
      "lore-loaded",
    ]);
  });

  it("enforces draftPolicy defaults and overrides and isolates draft-only graphs", async () => {
    const active = makeEntity("active-1", "Active Note", {
      content: "Alpha",
      connections: [{ target: "draft-1", type: "ref" }],
    });
    const draft = makeEntity("draft-1", "Draft Note", {
      status: "draft",
      content: "Alpha draft",
      connections: [{ target: "active-1", type: "ref" }],
    });
    const { ask } = setupGraphVault([active, draft]);

    // Structured text + includeConnectionCount without audit/graph keeps draftPolicy: "include" and omits totalMatches
    const withCount = JSON.parse(
      (await ask({ query: "alpha", includeConnectionCount: true }))!,
    );
    expect(withCount.results.map((r: { id: string }) => r.id)).toEqual([
      "active-1",
      "draft-1",
    ]);
    expect(withCount).not.toHaveProperty("totalMatches");
    expect(withCount.results[0].connectionCount).toEqual({
      inbound: 1,
      outbound: 1,
      total: 2,
    });

    // Audit/graph query defaults draftPolicy to "exclude" and emits totalMatches
    const auditDefault = JSON.parse((await ask({ maxConnections: 0 }))!);
    expect(auditDefault).toMatchObject({
      results: [{ id: "active-1" }],
      truncated: false,
      totalMatches: 1,
    });

    // Explicit draftPolicy: "include" includes draft-1 (so active-1 now has 2 connections)
    const auditInclude = JSON.parse(
      (await ask({ maxConnections: 0, draftPolicy: "include" }))!,
    );
    expect(auditInclude).toEqual({
      results: [],
      truncated: false,
      totalMatches: 0,
    });

    // Explicit draftPolicy: "only" isolates drafts; edge from draft-1 to active-1 is dropped
    const draftOnly = JSON.parse(
      (await ask({ draftPolicy: "only", includeConnectionCount: true }))!,
    );
    expect(draftOnly.totalMatches).toBe(1);
    expect(draftOnly.results[0]).toMatchObject({
      id: "draft-1",
      connectionCount: { inbound: 0, outbound: 0, total: 0 },
    });
  });

  it("orders combined text+graph queries by score then title/id, paginates with totalMatches, invalidates changed cursors, and aborts on vault switch mid-hydration", async () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      makeEntity(
        `n-${String(i).padStart(2, "0")}`,
        `Note ${String(i).padStart(2, "0")}`,
        {
          type: "note",
          labels: ["pack"],
          content: i === 15 ? "dragon fire" : "dragon",
          textLoaded: false,
        },
      ),
    );
    const { ask, source, openVault, v2Envelope } = setupGraphVault(many);
    const env = v2Envelope();

    // Combined query + graph + missingSummary hydrates once and sorts by score desc ("n-15" first)
    const page1 = JSON.parse(
      (await ask(
        {
          query: "dragon fire",
          labels: ["pack"],
          maxConnections: 0,
          missingSummary: false,
          limit: 5,
        },
        env,
      ))!,
    );
    expect(page1.vaultId).toBe("vault-a");
    expect(page1.totalMatches).toBe(20);
    expect(page1.truncated).toBe(true);
    expect(page1.results[0].id).toBe("n-15");
    expect(page1.nextCursor).toMatch(/^v2:/);

    // Equivalent query with explicit defaults shares the same cursor fingerprint
    const page2 = JSON.parse(
      (await ask(
        {
          query: "dragon fire",
          labels: ["pack"],
          maxConnections: 0,
          missingSummary: false,
          draftPolicy: "exclude",
          connectionDirection: "both",
          countMode: "edges",
          includeContainment: false,
          includeConnectionCount: false,
          limit: 5,
          cursor: page1.nextCursor,
        },
        v2Envelope("req-2"),
      ))!,
    );
    expect(page2.results).toHaveLength(5);
    expect(page2.totalMatches).toBe(20);

    // Changing any new parameter invalidates the cursor
    for (const mutated of [
      {
        query: "dragon fire",
        labels: ["pack"],
        maxConnections: 1,
        missingSummary: false,
        cursor: page1.nextCursor,
      },
      {
        query: "dragon fire",
        labels: ["pack"],
        maxConnections: 0,
        missingSummary: true,
        cursor: page1.nextCursor,
      },
      {
        query: "dragon fire",
        labels: ["pack"],
        maxConnections: 0,
        missingSummary: false,
        includeContainment: true,
        cursor: page1.nextCursor,
      },
      {
        query: "dragon fire",
        labels: ["pack"],
        maxConnections: 0,
        missingSummary: false,
        draftPolicy: "include",
        cursor: page1.nextCursor,
      },
      {
        query: "dragon fire",
        labels: ["pack"],
        maxConnections: 0,
        missingSummary: false,
        includeConnectionCount: true,
        cursor: page1.nextCursor,
      },
    ]) {
      const badCursor = JSON.parse(
        (await ask(mutated, v2Envelope("req-bad")))!,
      );
      expect(badCursor.errorCode).toBe("invalid_cursor");
    }

    // Missing listNotes fails closed
    const origListNotes = source.listNotes;
    delete source.listNotes;
    expect(await ask({ maxConnections: 0 })).toBeNull();
    source.listNotes = origListNotes;

    // Vault switch mid-hydration (between READ_BATCH_SIZE=16 batches) drops reply
    const origRead = source.readNote;
    let readCount = 0;
    source.readNote = async (id) => {
      readCount += 1;
      if (readCount === 17) openVault("vault-b");
      return origRead(id);
    };
    expect(await ask({ missingSummary: false })).toBeNull();
  });

  it("drops non-matching notes per READ_BATCH_SIZE chunk during hydration and scoring while preserving exact results and ordering for 40+ candidates", async () => {
    const matchScores = new Map<number, string>([
      [2, "dragon"],
      [15, "dragon fire"],
      [17, "dragon"],
      [24, "dragon fire"],
      [33, "dragon"],
      [39, "dragon fire"],
    ]);
    const hasSummaryOnly = new Set([5, 19, 28, 37]);

    const fixtures = Array.from({ length: 40 }, (_, i) => {
      const idx = String(i).padStart(2, "0");
      const matchedBody = matchScores.get(i);
      const content = matchedBody
        ? matchedBody
        : hasSummaryOnly.has(i)
          ? "ordinary stone"
          : "";
      const lore = !matchedBody && !hasSummaryOnly.has(i) ? "dragon fire" : "";
      return makeEntity(`c-${idx}`, `Candidate ${idx}`, {
        type: "note",
        labels: ["batch-test"],
        content,
        lore,
        textLoaded: false,
      });
    });

    // 1. Direct filterSearchSummariesWithGraph: hydratedNotes only retains entries passing missingSummary:false (10 of 40)
    const byId = new Map(fixtures.map((f) => [f.note.id, f.note]));
    let inFlight = 0;
    let peakInFlight = 0;
    const filtered = await filterSearchSummariesWithGraph(
      fixtures.map((f) => f.summary),
      parseSearchEntitiesArgs(JSON.stringify({ missingSummary: false }))!,
      {
        isCurrent: () => true,
        readNote: async (id) => {
          inFlight += 1;
          peakInFlight = Math.max(peakInFlight, inFlight);
          await Promise.resolve();
          inFlight -= 1;
          return byId.get(id) ?? null;
        },
      },
    );
    expect(filtered).not.toBeNull();
    expect(peakInFlight).toBeLessThanOrEqual(16);
    expect(peakInFlight).toBe(16);
    expect(filtered!.matched.map((m) => m.id)).toEqual([
      "c-02",
      "c-05",
      "c-15",
      "c-17",
      "c-19",
      "c-24",
      "c-28",
      "c-33",
      "c-37",
      "c-39",
    ]);
    // Non-matching notes (30 lore-only entries across all 3 chunks) were discarded per chunk
    expect(filtered!.hydratedNotes.size).toBe(10);
    for (const id of filtered!.hydratedNotes.keys()) {
      expect(filtered!.matched.some((m) => m.id === id)).toBe(true);
    }

    // 2. Unfiltered readAndScoreIds over all 40 candidates drops non-matching notes per chunk and orders by score desc then title/id
    const unfilteredVault = setupGraphVault(fixtures);
    const origUnfilteredRead = unfilteredVault.source.readNote;
    let unfilteredInFlight = 0;
    let unfilteredPeak = 0;
    unfilteredVault.source.readNote = async (id) => {
      unfilteredInFlight += 1;
      unfilteredPeak = Math.max(unfilteredPeak, unfilteredInFlight);
      await Promise.resolve();
      unfilteredInFlight -= 1;
      return origUnfilteredRead(id);
    };

    const unfilteredPage = JSON.parse(
      (await unfilteredVault.ask({ query: "dragon fire", limit: 50 }))!,
    );
    expect(unfilteredPeak).toBe(16);
    // 6 with "dragon fire" in content (3) or lore (30) -> wait: 3 have "dragon fire" in content + 30 have "dragon fire" in lore + 3 have "dragon" in content = 36 matches;
    // Test exact top ordering and exclusion of the 4 "ordinary stone" non-matches:
    const returnedIds = unfilteredPage.results.map((r: { id: string }) => r.id);
    expect(returnedIds).toHaveLength(36);
    for (const nonMatch of ["c-05", "c-19", "c-28", "c-37"]) {
      expect(returnedIds).not.toContain(nonMatch);
    }
    expect(returnedIds.slice(0, 3)).toEqual(["c-00", "c-01", "c-03"]);

    // 3. Combined filtered + text query: drops lore-only at hydration and "ordinary stone" at scoring, reading each candidate once
    const combinedVault = setupGraphVault(fixtures);
    const combinedPage = JSON.parse(
      (await combinedVault.ask({
        query: "dragon fire",
        labels: ["batch-test"],
        missingSummary: false,
        limit: 50,
      }))!,
    );
    expect(combinedPage.totalMatches).toBe(6);
    expect(combinedPage.results.map((r: { id: string }) => r.id)).toEqual([
      "c-15",
      "c-24",
      "c-39",
      "c-02",
      "c-17",
      "c-33",
    ]);
    expect(combinedVault.reads).toHaveLength(40);
  });
});
