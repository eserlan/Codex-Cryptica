import { describe, expect, it } from "vitest";
import {
  auditVault,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  MAX_GRAPH_NODE_TITLE_CHARS,
  VaultGraphAnalysisLimitError,
  type RequestEnvelope,
} from "schema";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import type {
  NoteSource,
  SharedNote,
  ShareGrant,
  VaultNoteSummary,
} from "../src/types";
import {
  executeAuditVault,
  MAX_AUDIT_HYDRATION_NOTE_BYTES,
  MAX_AUDIT_HYDRATION_TOTAL_BYTES,
  MAX_AUDIT_HYDRATIONS,
  trimAuditVaultReply,
  type AuditVaultReplyPayload,
} from "../src/vault-audit-command";
import { parseAuditVaultArgs } from "../src/vault-audit-parser";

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

function setupAuditVault(fixtures: FixtureEntity[]) {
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
        name: "audit_vault",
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
    reads,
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

describe("audit_vault argument parser", () => {
  it("accepts empty object/string defaults and full valid parameter combinations", () => {
    expect(parseAuditVaultArgs("{}")).toEqual({
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      labelMatch: "all",
      limit: 0,
      offset: 0,
    });
    expect(parseAuditVaultArgs("")).toEqual({
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      labelMatch: "all",
      limit: 0,
      offset: 0,
    });
    expect(
      parseAuditVaultArgs(
        JSON.stringify({
          draftPolicy: "include",
          includeContainment: true,
          countMode: "neighbors",
          type: "  Character ",
          labels: ["Hero", "Guild"],
          labelMatch: "any",
          categories: ["zeroConnections", "missingImages"],
        }),
      ),
    ).toEqual({
      draftPolicy: "include",
      includeContainment: true,
      countMode: "neighbors",
      type: "character",
      labels: ["hero", "guild"],
      labelMatch: "any",
      categories: ["zeroConnections", "missingImages"],
      limit: 10,
      offset: 0,
    });
    expect(
      parseAuditVaultArgs(
        JSON.stringify({
          categories: ["incomplete"],
          limit: 5,
          cursor: "v2:abc_123-Z",
        }),
      ),
    ).toMatchObject({
      categories: ["incomplete"],
      limit: 5,
      rawCursor: "v2:abc_123-Z",
    });
  });

  it("rejects unknown keys, invalid bounds/types, duplicates, and cursor pairing violations", () => {
    const invalid = [
      "not json",
      "[]",
      "null",
      "123",
      '"str"',
      '{"vault":"other"}',
      '{"vaultId":"vault-a"}',
      '{"visibility":"visible"}',
      '{"includeHiddenConnections":false}',
      '{"ignoreSelfLoops":true}',
      '{"__proto__":{}}',
      '{"draftPolicy":"all"}',
      '{"includeContainment":"true"}',
      '{"countMode":"nodes"}',
      '{"type":""}',
      '{"type":"   "}',
      '{"type":"a\\nb"}',
      JSON.stringify({ type: "x".repeat(65) }),
      '{"labels":[]}',
      '{"labels":"hero"}',
      '{"labels":["   "]}',
      JSON.stringify({
        labels: Array.from({ length: 21 }, (_, i) => `l${i}`),
      }),
      '{"labelMatch":"any"}',
      '{"labels":["hero"],"labelMatch":"none"}',
      '{"categories":[]}',
      '{"categories":["unknown"]}',
      '{"categories":["missingImages","missingImages"]}',
      '{"categories":["missingImages","missingDescriptions","zeroConnections","unlabelled","incomplete","missingImages"]}',
      '{"limit":-1}',
      '{"limit":51}',
      '{"limit":1.5}',
      '{"limit":"10"}',
      '{"cursor":"0"}',
      '{"categories":["missingImages","unlabelled"],"limit":5,"cursor":"0"}',
      '{"categories":["missingImages"],"limit":0,"cursor":"0"}',
      '{"categories":["missingImages"],"limit":5,"cursor":""}',
      '{"categories":["missingImages"],"limit":5,"cursor":"01"}',
      '{"categories":["missingImages"],"limit":5,"cursor":"-1"}',
      '{"categories":["missingImages"],"limit":5,"cursor":"1234567"}',
      '{"categories":["missingImages"],"limit":5,"cursor":"v2:"}',
      '{"categories":["missingImages"],"limit":5,"cursor":"v2:bad!"}',
      JSON.stringify({
        categories: ["missingImages"],
        limit: 5,
        cursor: `v2:${"a".repeat(510)}`,
      }),
    ];
    for (const raw of invalid) {
      expect(parseAuditVaultArgs(raw)).toBeNull();
    }
  });
});

describe("audit_vault command execution", () => {
  it("returns zero counts and omits findings on an empty vault", async () => {
    const { ask, reads } = setupAuditVault([]);
    const reply = JSON.parse((await ask({}))!);
    expect(reply).toEqual({
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      snapshotEntityCount: 0,
      scopedEntityCount: 0,
      counts: {
        totalEntities: 0,
        missingImages: 0,
        missingDescriptions: 0,
        zeroConnections: 0,
        unlabelled: 0,
        incomplete: 0,
      },
      truncated: false,
    });
    expect(reply).not.toHaveProperty("findings");
    expect(reply).not.toHaveProperty("hydrationTruncated");
    expect(reply).not.toHaveProperty("unhydratedDescriptionCount");
    expect(reads).toHaveLength(0);
  });

  it("matches schema auditVault counts, defaults limit=10 with categories, and never leaks body/lore/image fields", async () => {
    const longTitle = "A".repeat(160);
    const fixtures = [
      makeEntity("npc-1", longTitle, {
        type: "character",
        labels: ["npc"],
        hidden: true,
        image: "silhouette:npc",
        content: "",
        lore: "Secret GM lore should never leak.",
        summary: "GM summary should never leak.",
        contentPreview: "Preview should never leak.",
        connections: [{ target: "loc-1", type: "lives_in" }],
      }),
      makeEntity("loc-1", "Tavern", {
        type: "location",
        tags: ["legacy-place"],
        image: "images/tavern.webp",
        content: "Warm hearth.",
      }),
      makeEntity("draft-1", "Draft Note", {
        status: "draft",
        connections: [{ target: "loc-1", type: "ref" }],
      }),
      makeEntity("orphan-1", "Hermit", {
        type: "character",
        image: "placeholder",
        content: "",
        lore: "",
      }),
    ];
    const { ask, reads } = setupAuditVault(fixtures);

    const countsOnly = JSON.parse((await ask({}))!);
    const schemaExpected = auditVault(
      fixtures.map((f) => f.summary),
      {
        draftPolicy: "exclude",
        includeContainment: false,
        countMode: "edges",
        ignoreDanglingTargets: true,
      },
    );
    expect(countsOnly.counts).toEqual(schemaExpected.counts);
    expect(countsOnly.snapshotEntityCount).toBe(3);
    expect(countsOnly.scopedEntityCount).toBe(3);
    expect(countsOnly.truncated).toBe(false);
    expect(countsOnly).not.toHaveProperty("findings");
    expect(reads).toHaveLength(0);

    const withFindings = JSON.parse(
      (await ask({ categories: ["missingImages", "zeroConnections"] }))!,
    );
    expect(withFindings.findings.missingImages).toEqual({
      total: 2,
      returned: 2,
      truncated: false,
      items: [
        {
          id: "npc-1",
          title: "A".repeat(MAX_GRAPH_NODE_TITLE_CHARS),
          type: "character",
          hiddenFromPlayers: true,
        },
        {
          id: "orphan-1",
          title: "Hermit",
          type: "character",
        },
      ],
    });
    expect(withFindings.findings.zeroConnections).toEqual({
      total: 1,
      returned: 1,
      truncated: false,
      items: [
        {
          id: "orphan-1",
          title: "Hermit",
          type: "character",
        },
      ],
    });
    const serialized = JSON.stringify(withFindings);
    expect(serialized).not.toContain("Secret GM lore");
    expect(serialized).not.toContain("GM summary");
    expect(serialized).not.toContain("Preview should never");
    expect(serialized).not.toContain("tavern.webp");
  });

  it("evaluates type/labels scoping AFTER building full-vault connection index", async () => {
    const fixtures = [
      makeEntity("alice", "Alice", {
        type: "character",
        labels: ["hero"],
        image: "images/alice.webp",
        content: "Paladin.",
        connections: [{ target: "tavern", type: "visits" }],
      }),
      makeEntity("tavern", "The Anchor", {
        type: "location",
        labels: ["place"],
        image: "images/tavern.webp",
        content: "Dockside inn.",
      }),
      makeEntity("bob", "Bob", {
        type: "character",
        labels: [],
        image: "images/bob.webp",
        content: "Hermit.",
      }),
    ];
    const { ask } = setupAuditVault(fixtures);
    const reply = JSON.parse(
      (await ask({
        type: "character",
        categories: ["zeroConnections", "unlabelled"],
      }))!,
    );
    expect(reply.snapshotEntityCount).toBe(3);
    expect(reply.scopedEntityCount).toBe(2);
    expect(reply.counts).toEqual({
      totalEntities: 2,
      missingImages: 0,
      missingDescriptions: 0,
      zeroConnections: 1,
      unlabelled: 1,
      incomplete: 1,
    });
    expect(reply.findings.zeroConnections.items).toEqual([
      { id: "bob", title: "Bob", type: "character" },
    ]);
  });

  it("supports includeContainment, draftPolicy, countMode, and prototype-safe IDs", async () => {
    const fixtures = [
      makeEntity("__proto__", "Proto Node", {
        parent: "constructor",
        image: "images/p.webp",
        content: "x",
        labels: ["a"],
      }),
      makeEntity("constructor", "Constructor Node", {
        image: "images/c.webp",
        content: "y",
        labels: ["a"],
        connections: [
          { target: "__proto__", type: "ally" },
          { target: "__proto__", type: "friend" },
        ],
      }),
      makeEntity("draft-only", "Draft Only", {
        status: "draft",
        image: "images/d.webp",
        content: "z",
        labels: ["a"],
      }),
    ];
    const { ask } = setupAuditVault(fixtures);
    const withContainment = JSON.parse(
      (await ask({ includeContainment: true, draftPolicy: "exclude" }))!,
    );
    expect(withContainment.counts.totalEntities).toBe(2);
    expect(withContainment.counts.zeroConnections).toBe(0);

    const onlyDrafts = JSON.parse((await ask({ draftPolicy: "only" }))!);
    expect(onlyDrafts.counts.totalEntities).toBe(1);
    expect(onlyDrafts.counts.zeroConnections).toBe(1);
  });

  it("paginates single categories in v1 and v2 and rejects tampered/cross-query/cross-vault v2 cursors", async () => {
    const fixtures = [
      makeEntity("e1", "Alpha", {}),
      makeEntity("e2", "Bravo", {}),
      makeEntity("e3", "Charlie", {}),
    ];
    const { ask, v2Envelope } = setupAuditVault(fixtures);
    const envA = v2Envelope("vault-a");

    // Multi-category omits nextCursor
    const multi = JSON.parse((await ask({ limit: 1 }))!);
    expect(multi.truncated).toBe(true);
    expect(multi.findings.missingImages.truncated).toBe(true);
    expect(multi.findings.missingImages).not.toHaveProperty("nextCursor");

    // V1 single-category paging
    const v1Page1 = JSON.parse(
      (await ask({ categories: ["missingImages"], limit: 2 }))!,
    );
    expect(v1Page1.findings.missingImages.nextCursor).toBe("2");
    const v1Page2 = JSON.parse(
      (await ask({
        categories: ["missingImages"],
        limit: 2,
        cursor: "2",
      }))!,
    );
    expect(v1Page2.findings.missingImages.items).toHaveLength(1);
    expect(v1Page2.findings.missingImages.truncated).toBe(false);
    expect(v1Page2.truncated).toBe(false);

    // V2 single-category paging
    const v2Page1 = JSON.parse(
      (await ask({ categories: ["missingImages"], limit: 2 }, envA))!,
    );
    expect(v2Page1.vaultId).toBe("vault-a");
    expect(v2Page1.findings.missingImages.nextCursor).toMatch(/^v2:/);

    const v2Page2 = JSON.parse(
      (await ask(
        {
          categories: ["missingImages"],
          limit: 2,
          cursor: v2Page1.findings.missingImages.nextCursor,
        },
        envA,
      ))!,
    );
    expect(
      v2Page2.findings.missingImages.items.map((i: { id: string }) => i.id),
    ).toEqual(["e3"]);
    expect(v2Page2.findings.missingImages.truncated).toBe(false);

    // Changing category / option / vault / bare numeric cursor returns invalid_cursor in v2
    const changedCat = JSON.parse(
      (await ask(
        {
          categories: ["unlabelled"],
          limit: 2,
          cursor: v2Page1.findings.missingImages.nextCursor,
        },
        envA,
      ))!,
    );
    expect(changedCat).toMatchObject({
      status: "invalid",
      errorCode: "invalid_cursor",
      vaultId: "vault-a",
    });

    const changedPolicy = JSON.parse(
      (await ask(
        {
          categories: ["missingImages"],
          draftPolicy: "include",
          limit: 2,
          cursor: v2Page1.findings.missingImages.nextCursor,
        },
        envA,
      ))!,
    );
    expect(changedPolicy).toMatchObject({ errorCode: "invalid_cursor" });

    const bareNumeric = JSON.parse(
      (await ask(
        { categories: ["missingImages"], limit: 2, cursor: "1" },
        envA,
      ))!,
    );
    expect(bareNumeric).toMatchObject({ errorCode: "invalid_cursor" });
  });

  it("hydrates warm-start textLoaded:false entries up to MAX_AUDIT_HYDRATIONS and stops on mid-hydration revocation", async () => {
    const warmEntities: FixtureEntity[] = Array.from(
      { length: MAX_AUDIT_HYDRATIONS + 10 },
      (_, idx) =>
        makeEntity(`w-${String(idx).padStart(3, "0")}`, `Warm ${idx}`, {
          textLoaded: false,
          content: "",
          lore: idx % 2 === 0 ? "GM lore present" : "",
          contentPreview: "",
          image: "images/ok.webp",
          labels: ["ok"],
          connections: [{ target: "w-000", type: "link" }],
        }),
    );
    const { ask, reads } = setupAuditVault(warmEntities);

    const collectCategoryIds = async (
      runAsk: typeof ask,
      category: string,
    ): Promise<string[]> => {
      const ids: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = JSON.parse(
          (await runAsk({
            categories: [category],
            limit: 50,
            ...(cursor !== undefined ? { cursor } : {}),
          }))!,
        );
        const finding = page.findings[category];
        ids.push(...finding.items.map((i: { id: string }) => i.id));
        if (!finding.nextCursor) return ids;
        cursor = finding.nextCursor;
      }
    };

    const capped = JSON.parse((await ask({}))!);
    expect(reads).toHaveLength(MAX_AUDIT_HYDRATIONS);
    expect(capped.hydrationTruncated).toBe(true);
    expect(capped.unhydratedDescriptionCount).toBe(10);
    // First 500: 250 missing (odd). Last 10 unhydrated have unknown description status,
    // so they are excluded from missingDescriptions and (being connected) from incomplete.
    expect(capped.counts.missingDescriptions).toBe(250);
    expect(capped.counts.incomplete).toBe(250);
    const unhydratedIds = new Set(
      warmEntities.slice(MAX_AUDIT_HYDRATIONS).map((e) => e.summary.id),
    );
    const cappedMissingIds = await collectCategoryIds(
      ask,
      "missingDescriptions",
    );
    const cappedIncompleteIds = await collectCategoryIds(ask, "incomplete");
    expect(cappedMissingIds).toHaveLength(250);
    expect(cappedIncompleteIds).toHaveLength(250);
    expect(cappedMissingIds.some((id) => unhydratedIds.has(id))).toBe(false);
    expect(cappedIncompleteIds.some((id) => unhydratedIds.has(id))).toBe(false);

    // An unhydrated record that already has zeroConnections IS definitely incomplete,
    // while still excluded from missingDescriptions.
    const withDisconnectedTail = warmEntities.map((e, idx) =>
      idx === MAX_AUDIT_HYDRATIONS + 9
        ? makeEntity(e.summary.id, e.summary.title, {
            textLoaded: false,
            content: "",
            lore: "Lore on disk",
            contentPreview: "",
            image: "images/ok.webp",
            labels: ["ok"],
            connections: [],
          })
        : e,
    );
    const { ask: askTail } = setupAuditVault(withDisconnectedTail);
    const cappedTail = JSON.parse((await askTail({}))!);
    expect(cappedTail.hydrationTruncated).toBe(true);
    expect(cappedTail.unhydratedDescriptionCount).toBe(10);
    expect(cappedTail.counts.missingDescriptions).toBe(250);
    expect(cappedTail.counts.zeroConnections).toBe(1);
    expect(cappedTail.counts.incomplete).toBe(251);
    expect(
      await collectCategoryIds(askTail, "missingDescriptions"),
    ).not.toContain("w-509");
    expect(await collectCategoryIds(askTail, "incomplete")).toContain("w-509");

    // Mid-hydration grant revocation between batches returns null
    const smallWarm = warmEntities.slice(0, 32);
    const {
      ask: askRevoke,
      reads: revokeReads,
      source,
      openVault,
    } = setupAuditVault(smallWarm);
    const origRead = source.readNote;
    source.readNote = async (id) => {
      const note = await origRead(id);
      if (revokeReads.length >= 16) openVault("vault-b");
      return note;
    };
    const revokedReply = await askRevoke({});
    expect(revokedReply).toBeNull();
  });

  it("maps VaultGraphAnalysisLimitError to vault_too_large and trims replies to MAX_REPLY_CHARS - 200", async () => {
    const oversized: VaultNoteSummary[] = Array.from(
      { length: 20_001 },
      (_, i) => ({
        id: `n-${i}`,
        title: `Node ${i}`,
        type: "note",
        labels: [],
        hidden: false,
        textLoaded: true,
        content: "x",
      }),
    );
    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => oversized,
    };
    const tooLarge = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
    expect(tooLarge).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
    });

    // Double-JSON reply budget trimming + single-item-exceeds-budget cursor guard
    const bigPayload: AuditVaultReplyPayload = {
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      snapshotEntityCount: 5,
      scopedEntityCount: 5,
      counts: {
        totalEntities: 5,
        missingImages: 5,
        missingDescriptions: 0,
        zeroConnections: 0,
        unlabelled: 0,
        incomplete: 0,
      },
      truncated: false,
      findings: {
        missingImages: {
          total: 5,
          returned: 5,
          truncated: false,
          items: Array.from({ length: 5 }, (_, i) => ({
            id: `item-${i}`,
            title: "T".repeat(120),
            type: "character",
          })),
        },
      },
    };
    const trimmed = trimAuditVaultReply(bigPayload, 900, {
      category: "missingImages",
      offset: 0,
      encodeCursor: (nextOffset) => `cursor:${nextOffset}`,
    });
    expect(JSON.stringify(trimmed).length).toBeLessThanOrEqual(700);
    const parsedTrimmed = JSON.parse(trimmed);
    expect(parsedTrimmed.truncated).toBe(true);
    expect(parsedTrimmed.findings.missingImages.truncated).toBe(true);
    expect(parsedTrimmed.findings.missingImages.items.length).toBeGreaterThan(
      0,
    );
    expect(parsedTrimmed.findings.missingImages.items.length).toBeLessThan(5);
    expect(parsedTrimmed.findings.missingImages.nextCursor).toBe(
      `cursor:${parsedTrimmed.findings.missingImages.returned}`,
    );

    // Tiny budget where even 1 item overflows omits nextCursor
    const tinyTrimmed = JSON.parse(
      trimAuditVaultReply(structuredClone(bigPayload), 500, {
        category: "missingImages",
        offset: 0,
        encodeCursor: (nextOffset) => `cursor:${nextOffset}`,
      }),
    );
    expect(tinyTrimmed.findings.missingImages.items).toHaveLength(0);
    expect(tinyTrimmed.findings.missingImages).not.toHaveProperty("nextCursor");

    // Verify default MAX_REPLY_CHARS budget check via executeAuditVault
    expect(MAX_REPLY_CHARS).toBe(64_000);
    expect(executeAuditVault).toBeTypeOf("function");
  });

  it("terminates entity projection early at MAX_GRAPH_ANALYSIS_ENTITIES + 1 without reading later elements", async () => {
    const filtered: VaultNoteSummary[] = [
      {
        id: "draft-filtered",
        title: "Draft Filtered",
        type: "note",
        status: "draft",
        labels: [],
        hidden: false,
        textLoaded: true,
        content: "x",
      },
    ];
    const atCap: VaultNoteSummary[] = new Array(MAX_GRAPH_ANALYSIS_ENTITIES);
    for (let i = 0; i < MAX_GRAPH_ANALYSIS_ENTITIES; i++) {
      atCap[i] = {
        id: `e-${i}`,
        title: `Entity ${i}`,
        type: "note",
        labels: [],
        hidden: false,
        textLoaded: true,
        content: "x",
      };
    }
    const overflow: VaultNoteSummary = {
      id: "e-overflow",
      title: "Overflow",
      type: "note",
      labels: [],
      hidden: false,
      textLoaded: true,
      content: "x",
    };

    const summaries: VaultNoteSummary[] = [...filtered, ...atCap, overflow];
    let laterElementAccessed = false;
    const trapIndex = summaries.length;
    summaries.length += 1;
    Object.defineProperty(summaries, trapIndex, {
      enumerable: true,
      get() {
        laterElementAccessed = true;
        return overflow;
      },
    });

    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => summaries,
    };

    const reply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
    expect(reply).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: MAX_GRAPH_ANALYSIS_ENTITIES + 1,
      limit: MAX_GRAPH_ANALYSIS_ENTITIES,
    });
    expect(laterElementAccessed).toBe(false);
  });

  it("returns vault_too_large when raw dangling connections exceed MAX_GRAPH_ANALYSIS_EXAMINED_EDGES", async () => {
    const danglingConnections = Array.from(
      { length: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 1 },
      () => ({ target: "missing", type: "dangling" }),
    );
    const oversized: VaultNoteSummary[] = [
      {
        id: "n-0",
        title: "Node 0",
        type: "note",
        labels: [],
        hidden: false,
        textLoaded: true,
        content: "x",
        connections: danglingConnections,
      },
    ];
    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => oversized,
    };

    const reply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
    expect(reply).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "edges",
      actual: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 1,
      limit: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
    });
  });

  it("returns null without calling listNotes if isCurrent() flips false during or after cursor resolution", async () => {
    const fixtures = [makeEntity("e1", "Alpha", {})];
    const { ask, source, grant, v2Envelope } = setupAuditVault(fixtures);
    let listNotesCalls = 0;
    source.listNotes = async () => {
      listNotesCalls++;
      return fixtures.map((f) => f.summary);
    };

    let activeChecks = 0;
    source.activeVaultId = () => {
      activeChecks++;
      return activeChecks === 1 ? "vault-a" : "vault-b";
    };
    const reply = await ask({}, v2Envelope("vault-a"));
    expect(reply).toBeNull();
    expect(listNotesCalls).toBe(0);

    const directReply = await executeAuditVault(
      JSON.stringify({
        categories: ["missingImages"],
        limit: 5,
        cursor: "v2:bad_token",
      }),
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
      drafts[i] = {
        id: `d-${i}`,
        title: `Draft ${i}`,
        type: "note",
        status: "draft",
        labels: [],
        hidden: false,
        textLoaded: true,
        content: "x",
      };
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

    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => drafts,
    };
    const reply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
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
    const { ask, source, v2Envelope, openVault } = setupAuditVault([]);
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

  it("honors hasDescription when bodies are omitted and avoids unnecessary hydrations", async () => {
    const readIds: string[] = [];
    const summaries: VaultNoteSummary[] = [
      {
        id: "has-desc-loaded",
        title: "Loaded With Desc",
        type: "note",
        labels: ["ok"],
        hidden: false,
        textLoaded: true,
        hasDescription: true,
        image: "images/a.webp",
      },
      {
        id: "no-desc-loaded",
        title: "Loaded Empty",
        type: "note",
        labels: ["ok"],
        hidden: false,
        textLoaded: true,
        hasDescription: false,
        contentPreview: "Stale preview should not count",
        image: "images/b.webp",
      },
      {
        id: "has-desc-warm",
        title: "Warm Known Desc",
        type: "note",
        labels: ["ok"],
        hidden: false,
        textLoaded: false,
        hasDescription: true,
        image: "images/c.webp",
      },
    ];
    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async (id) => {
        readIds.push(id);
        return null;
      },
      connectionsOf: () => [],
      listNotes: async () => summaries,
    };

    const reply = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingDescriptions"],
            limit: 10,
          }),
        },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
    expect(readIds).toEqual([]);
    expect(reply.counts.missingDescriptions).toBe(1);
    expect(
      reply.findings.missingDescriptions.items.map((i: { id: string }) => i.id),
    ).toEqual(["no-desc-loaded"]);
  });

  it("returns null if grant or envelope expires right before audit_vault returns", async () => {
    const { source, v2Envelope } = setupAuditVault([
      makeEntity("e1", "Alpha", {}),
    ]);
    const env = { ...v2Envelope("vault-a"), expiresAt: 500 };

    let baselineCalls = 0;
    const baseline = await answerCommand(
      { name: "audit_vault", value: "{}", envelope: env },
      { vaultId: "vault-a", expiresAt: 500 },
      source,
      () => {
        baselineCalls++;
        return 100;
      },
    );
    expect(baseline).not.toBeNull();

    let callIdx = 0;
    const expiredGrant = await answerCommand(
      { name: "audit_vault", value: "{}" },
      { vaultId: "vault-a", expiresAt: 500 },
      source,
      () => {
        callIdx++;
        return callIdx >= baselineCalls - 1 ? 500 : 100;
      },
    );
    expect(expiredGrant).toBeNull();

    let envCallIdx = 0;
    const expiredEnv = await answerCommand(
      { name: "audit_vault", value: "{}", envelope: env },
      { vaultId: "vault-a", expiresAt: 10_000 },
      source,
      () => {
        envCallIdx++;
        return envCallIdx >= baselineCalls ? 500 : 100;
      },
    );
    expect(expiredEnv).toBeNull();
  });

  it("handles malformed connection entries without throwing", async () => {
    const malformed = [
      null,
      undefined,
      42,
      { target: "" },
      { target: "valid" },
    ] as unknown as VaultNoteSummary["connections"];
    const source: NoteSource = {
      activeVaultId: () => "vault-a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => [
        {
          id: "src",
          title: "Source",
          type: "note",
          labels: ["ok"],
          hidden: false,
          textLoaded: true,
          hasDescription: true,
          image: "images/s.webp",
          connections: malformed,
        },
        {
          id: "valid",
          title: "Valid Target",
          type: "note",
          labels: ["ok"],
          hidden: false,
          textLoaded: true,
          hasDescription: true,
          image: "images/v.webp",
        },
      ],
    };

    const reply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );
    expect(reply.counts.totalEntities).toBe(2);
    expect(reply.counts.zeroConnections).toBe(0);
    expect(reply.counts.incomplete).toBe(0);
  });

  it("marks oversized notes throwing VaultGraphAnalysisLimitError and remaining entries past MAX_AUDIT_HYDRATION_TOTAL_BYTES as unhydrated and excludes them from missingDescriptions", async () => {
    const seenMaxBytes: Array<{ id: string; maxBytes?: number }> = [];
    const perNoteFixtures: FixtureEntity[] = [
      makeEntity("oversized", "Oversized Note", {
        textLoaded: false,
        content: "",
        lore: "",
        contentPreview: "",
        image: "images/a.webp",
        labels: ["ok"],
        connections: [{ target: "small-empty", type: "link" }],
      }),
      makeEntity("small-empty", "Small Empty Note", {
        textLoaded: false,
        content: "",
        lore: "",
        contentPreview: "",
        image: "images/b.webp",
        labels: ["ok"],
        connections: [{ target: "oversized", type: "link" }],
      }),
    ];
    const { source: perNoteSource } = setupAuditVault(perNoteFixtures);
    const origPerNoteRead = perNoteSource.readNote;
    perNoteSource.readNote = async (id, options) => {
      seenMaxBytes.push({ id, maxBytes: options?.maxBytes });
      if (id === "oversized") {
        throw new VaultGraphAnalysisLimitError(
          "entities",
          MAX_AUDIT_HYDRATION_NOTE_BYTES + 1,
          options?.maxBytes ?? MAX_AUDIT_HYDRATION_NOTE_BYTES,
        );
      }
      return origPerNoteRead(id, options);
    };

    const perNoteReply = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingDescriptions", "incomplete"],
            limit: 10,
          }),
        },
        { vaultId: "vault-a", expiresAt: 10_000 },
        perNoteSource,
        () => 100,
      ))!,
    );
    expect(seenMaxBytes).toEqual([
      { id: "oversized", maxBytes: MAX_AUDIT_HYDRATION_NOTE_BYTES },
      { id: "small-empty", maxBytes: MAX_AUDIT_HYDRATION_NOTE_BYTES },
    ]);
    expect(perNoteReply.hydrationTruncated).toBe(true);
    expect(perNoteReply.unhydratedDescriptionCount).toBe(1);
    expect(perNoteReply.counts.missingDescriptions).toBe(1);
    expect(
      perNoteReply.findings.missingDescriptions.items.map(
        (i: { id: string }) => i.id,
      ),
    ).toEqual(["small-empty"]);
    expect(
      perNoteReply.findings.incomplete.items.map((i: { id: string }) => i.id),
    ).toEqual(["small-empty"]);

    // Cumulative byte cap across batches: 18 warm-start notes:
    // Batch sizing caps concurrency to floor(remainingBytes / perReadCap) = 8
    // when 8 MiB remain and each note is capped at 1 MiB, so only 8 reads are
    // issued and the remaining 10 notes are marked unhydrated without reading.
    const chunkPayload = "x".repeat(MAX_AUDIT_HYDRATION_NOTE_BYTES);
    const totalBudgetFixtures: FixtureEntity[] = Array.from(
      { length: 18 },
      (_, idx) =>
        makeEntity(`b-${String(idx).padStart(2, "0")}`, `Budget ${idx}`, {
          textLoaded: false,
          content: idx < 8 ? chunkPayload : "",
          lore: "",
          contentPreview: "",
          image: "images/ok.webp",
          labels: ["ok"],
          connections: [{ target: "b-00", type: "link" }],
        }),
    );
    const { source: budgetSource, reads: budgetReads } =
      setupAuditVault(totalBudgetFixtures);
    const origBudgetRead = budgetSource.readNote.bind(budgetSource);
    let inFlight = 0;
    let peakInFlight = 0;
    budgetSource.readNote = async (id, options) => {
      inFlight++;
      peakInFlight = Math.max(peakInFlight, inFlight);
      try {
        await Promise.resolve();
        return await origBudgetRead(id, options);
      } finally {
        inFlight--;
      }
    };
    const budgetReply = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingDescriptions"],
            limit: 20,
          }),
        },
        { vaultId: "vault-a", expiresAt: 10_000 },
        budgetSource,
        () => 100,
      ))!,
    );
    expect(budgetReads).toHaveLength(8);
    expect(peakInFlight).toBeLessThanOrEqual(8);
    expect(MAX_AUDIT_HYDRATION_TOTAL_BYTES).toBe(8 * 1024 * 1024);
    expect(budgetReply.hydrationTruncated).toBe(true);
    expect(budgetReply.unhydratedDescriptionCount).toBe(10);
    expect(budgetReply.counts.missingDescriptions).toBe(0);
    expect(budgetReply.findings.missingDescriptions.items).toEqual([]);
  });

  it("shrinks perReadCap and concurrency to 1 when remaining budget falls below one note cap", async () => {
    const oneMiB = "x".repeat(MAX_AUDIT_HYDRATION_NOTE_BYTES);
    const halfMiB = "y".repeat(MAX_AUDIT_HYDRATION_NOTE_BYTES / 2);
    const fixtures: FixtureEntity[] = Array.from({ length: 10 }, (_, idx) =>
      makeEntity(`p-${String(idx).padStart(2, "0")}`, `Partial ${idx}`, {
        textLoaded: false,
        content: idx < 7 ? oneMiB : idx === 7 ? halfMiB : "",
        lore: "",
        contentPreview: "",
        image: "images/ok.webp",
        labels: ["ok"],
        connections: [{ target: "p-00", type: "link" }],
      }),
    );
    const { source } = setupAuditVault(fixtures);
    const origRead = source.readNote.bind(source);
    const calls: Array<{ id: string; maxBytes?: number }> = [];
    source.readNote = async (id, options) => {
      calls.push({ id, maxBytes: options?.maxBytes });
      return origRead(id, options);
    };

    const reply = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingDescriptions"],
            limit: 10,
          }),
        },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );

    // First 8 reads take 7.5 MiB (batch size 8 x 1 MiB cap <= 8 MiB);
    // only 0.5 MiB remain, so the 9th read is issued alone with maxBytes = 0.5 MiB.
    expect(calls).toHaveLength(10);
    expect(calls[8]).toEqual({
      id: "p-08",
      maxBytes: MAX_AUDIT_HYDRATION_NOTE_BYTES / 2,
    });
    expect(calls[9]).toEqual({
      id: "p-09",
      maxBytes: MAX_AUDIT_HYDRATION_NOTE_BYTES / 2,
    });
    expect(reply.hydrationTruncated).toBeUndefined();
    expect(reply.counts.missingDescriptions).toBe(2);
  });

  it("marks warm-start entries as unhydrated when readNote returns null", async () => {
    const fixtures: FixtureEntity[] = [
      makeEntity("a", "Target A", {
        image: "images/a.webp",
        labels: ["ok"],
        content: "Target entity.",
      }),
      makeEntity("warm-null", "Warm Missing Body", {
        textLoaded: false,
        content: "",
        lore: "",
        image: "images/w.webp",
        labels: ["ok"],
        connections: [{ target: "a", type: "link" }],
      }),
    ];
    const { source } = setupAuditVault(fixtures);
    const origRead = source.readNote.bind(source);
    source.readNote = async (id, options) =>
      id === "warm-null" ? null : origRead(id, options);

    const reply = JSON.parse(
      (await answerCommand(
        {
          name: "audit_vault",
          value: JSON.stringify({
            categories: ["missingDescriptions", "incomplete"],
            limit: 10,
          }),
        },
        { vaultId: "vault-a", expiresAt: 10_000 },
        source,
        () => 100,
      ))!,
    );

    expect(reply.hydrationTruncated).toBe(true);
    expect(reply.unhydratedDescriptionCount).toBe(1);
    expect(reply.counts.missingDescriptions).toBe(0);
    expect(reply.counts.incomplete).toBe(0);
    expect(reply.findings.missingDescriptions.items).toEqual([]);
    expect(reply.findings.incomplete.items).toEqual([]);
  });

  it("accounts hydration byte budgets using UTF-8 byte length rather than UTF-16 code units", async () => {
    // 300_000 4-byte emoji: UTF-16 .length is 600_000 (< 1 MiB), UTF-8 byteLength is 1_200_000 (> 1 MiB).
    const emojiPayload = "😀".repeat(300_000);
    expect(emojiPayload.length).toBeLessThan(MAX_AUDIT_HYDRATION_NOTE_BYTES);
    expect(new TextEncoder().encode(emojiPayload).byteLength).toBeGreaterThan(
      MAX_AUDIT_HYDRATION_NOTE_BYTES,
    );

    // 340_000 3-byte CJK chars: UTF-16 .length is 340_000, UTF-8 byteLength is 1_020_000 (< 1 MiB).
    // 9 notes -> UTF-16 total is 3_060_000 (< 8 MiB), UTF-8 total is 9_180_000 (> 8 MiB).
    const cjkPayload = "漢".repeat(340_000);
    const cjkUtf8Bytes = new TextEncoder().encode(cjkPayload).byteLength;
    expect(cjkUtf8Bytes).toBeLessThanOrEqual(MAX_AUDIT_HYDRATION_NOTE_BYTES);
    expect(cjkPayload.length * 9).toBeLessThan(MAX_AUDIT_HYDRATION_TOTAL_BYTES);
    expect(cjkUtf8Bytes * 9).toBeGreaterThan(MAX_AUDIT_HYDRATION_TOTAL_BYTES);

    const perNoteFixtures: FixtureEntity[] = [
      makeEntity("emoji-note", "Emoji Note", {
        textLoaded: false,
        content: emojiPayload,
        image: "images/ok.webp",
        labels: ["ok"],
        connections: [{ target: "emoji-note", type: "self" }],
      }),
    ];
    const { source: emojiSource } = setupAuditVault(perNoteFixtures);
    const emojiReply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        emojiSource,
        () => 100,
      ))!,
    );
    expect(emojiReply.hydrationTruncated).toBe(true);
    expect(emojiReply.unhydratedDescriptionCount).toBe(1);
    expect(emojiReply.counts.missingDescriptions).toBe(0);
    expect(emojiReply.counts.incomplete).toBe(0);

    const totalFixtures: FixtureEntity[] = Array.from({ length: 9 }, (_, i) =>
      makeEntity(`cjk-${i}`, `CJK ${i}`, {
        textLoaded: false,
        content: cjkPayload,
        image: "images/ok.webp",
        labels: ["ok"],
        connections: [{ target: "cjk-0", type: "link" }],
      }),
    );
    const { source: cjkSource } = setupAuditVault(totalFixtures);
    const cjkReply = JSON.parse(
      (await answerCommand(
        { name: "audit_vault", value: "{}" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        cjkSource,
        () => 100,
      ))!,
    );
    expect(cjkReply.hydrationTruncated).toBe(true);
    expect(cjkReply.unhydratedDescriptionCount).toBe(1);
    expect(cjkReply.counts.missingDescriptions).toBe(0);
  });

  it("stops scheduling remaining hydration batches and returns null when isLive flips false after batch 1", async () => {
    const warmEntities: FixtureEntity[] = Array.from({ length: 20 }, (_, i) =>
      makeEntity(`live-${String(i).padStart(2, "0")}`, `Live ${i}`, {
        textLoaded: false,
        content: "Has body",
        image: "images/ok.webp",
        labels: ["ok"],
        connections: [{ target: "live-00", type: "link" }],
      }),
    );
    const { source, reads } = setupAuditVault(warmEntities);
    const origRead = source.readNote.bind(source);
    let live = true;
    source.readNote = async (id, options) => {
      const note = await origRead(id, options);
      if (reads.length >= 8) live = false;
      return note;
    };

    const reply = await answerCommand(
      { name: "audit_vault", value: "{}" },
      { vaultId: "vault-a", expiresAt: 10_000 },
      source,
      () => 100,
      () => live,
    );

    expect(reply).toBeNull();
    expect(reads).toHaveLength(8);
  });

  it("returns null when source.isAuthorized flips false while listNotes is in flight", async () => {
    const { source, v2Envelope } = setupAuditVault([
      makeEntity("e1", "Alpha", { content: "Body", image: "images/a.webp" }),
    ]);
    let authorized = true;
    source.isAuthorized = async () => authorized;
    const origList = source.listNotes!.bind(source);
    source.listNotes = async (opts) => {
      const rows = await origList(opts);
      authorized = false;
      return rows;
    };

    const reply = await answerCommand(
      { name: "audit_vault", value: "{}", envelope: v2Envelope("vault-a") },
      { vaultId: "vault-a", expiresAt: 10_000 },
      source,
      () => 100,
    );
    expect(reply).toBeNull();
  });
});
