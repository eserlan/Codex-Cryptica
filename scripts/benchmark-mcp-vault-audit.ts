import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  MAX_GRAPH_ANALYSIS_ENTITIES,
  normalizeEntityLabels,
  type Entity,
} from "../packages/schema/src/index";
import {
  answerCommand,
  MAX_REPLY_CHARS,
} from "../packages/chat-bridge-engine/src/answer";
import { toSharedNote } from "../packages/chat-bridge-engine/src/entries";
import type {
  NoteSource,
  ShareGrant,
  VaultNoteSummary,
} from "../packages/chat-bridge-engine/src/types";

export type BenchmarkEntitySeed = Omit<
  Entity,
  "connections" | "status" | "visibility"
> & {
  status?: "active" | "draft";
  visibility?: "visible" | "hidden";
  tags?: string[];
  summary?: string;
  connections: Array<{ target: string; type: string; hidden?: boolean }>;
};
export interface BenchmarkOptions {
  largeEntityCount?: number;
  seed?: number;
  iterations?: number;
}
export interface ScenarioMetrics {
  name: string;
  mcpCalls: number;
  callReductionPct: number;
  requestBytes: number;
  responseBytes: number;
  totalPayloadBytes: number;
  payloadReductionPct: number;
  readNoteCalls: number;
  maxReplyCharsObserved: number;
  latencyMs: number;
  heapDeltaBytes: number;
  extra?: Record<string, unknown>;
}
export interface DatasetBenchmarkReport {
  dataset: string;
  entityCount: number;
  baselinePerTypeCalls: number;
  baseline: ScenarioMetrics;
  searchOrphanAudit: ScenarioMetrics;
  auditVault: ScenarioMetrics;
  analyzeGraph: ScenarioMetrics;
}
export interface BenchmarkReport {
  maxReplyCharsBudget: number;
  datasets: [DatasetBenchmarkReport, DatasetBenchmarkReport];
}

const DEFAULT_LARGE_COUNT = 1000;
const DEFAULT_SEED = 6763;
const DEFAULT_ITERATIONS = 5;
const encoder = new TextEncoder();

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickType(r: number): Entity["type"] {
  if (r < 0.65) return "note";
  if (r < 0.83) return "character";
  return r < 0.93 ? "location" : "faction";
}

const repeatText = (u: string, len: number) =>
  u.repeat(Math.ceil(len / u.length)).slice(0, len);
const seedLabels = (type: string, cluster: number, roll: number) =>
  roll >= 0.05 ? [type, `cluster-${cluster}`] : [];

function buildSeedProse(id: string, cluster: number, rand: () => number) {
  const len = 400 + Math.floor(rand() * 401);
  return {
    content:
      rand() >= 0.02
        ? repeatText(`Chronicle record for ${id} in sector ${cluster}. `, len)
        : "",
    lore: rand() < 0.2 ? repeatText(`GM secret note for ${id}. `, 200) : "",
  };
}

function createSyntheticSeed(
  i: number,
  rand: () => number,
  clusters: number,
): BenchmarkEntitySeed {
  const type = pickType(rand());
  const id = `${type}-${String(i + 1).padStart(4, "0")}`;
  const cluster = (i % clusters) + 1;
  const { content, lore } = buildSeedProse(id, cluster, rand);
  const image = rand() >= 0.08 ? `images/${id}.webp` : undefined;
  return {
    id,
    title: `${type} ${i + 1}`,
    type,
    labels: seedLabels(type, cluster, rand()),
    aliases: i % 4 === 0 ? [`Alias ${i + 1}`] : [],
    visibility: "visible",
    ...(image ? { image } : {}),
    content,
    lore,
    connections: [],
  };
}

function addSecondaryLinks(
  entities: BenchmarkEntitySeed[],
  i: number,
  start: number,
  size: number,
) {
  if (i % 5 === 0 && size > 2) {
    const jump = start + ((i - start + 2) % size);
    entities[i].connections.push({ target: entities[jump].id, type: "ally" });
  }
  if (i % 10 === 2 && i > start) entities[i].parent = entities[start].id;
}

function linkClusterNode(
  entities: BenchmarkEntitySeed[],
  i: number,
  entityCount: number,
) {
  if (i % 50 === 49) return;
  const start = Math.floor(i / 50) * 50;
  const size = Math.min(49, entityCount - start);
  if (size <= 1) return;
  const next = start + ((i - start + 1) % size);
  entities[i].connections.push({
    target: entities[next].id,
    type: "linked_to",
  });
  addSecondaryLinks(entities, i, start, size);
}

function assertValidEntityCount(entityCount: number) {
  if (!Number.isInteger(entityCount))
    throw new RangeError(
      `entityCount must be an integer, received ${entityCount}`,
    );
  if (entityCount <= 0 || entityCount > MAX_GRAPH_ANALYSIS_ENTITIES)
    throw new RangeError(
      `entityCount must be 1..${MAX_GRAPH_ANALYSIS_ENTITIES}, received ${entityCount}`,
    );
}

/** Deterministically builds a synthetic vault matching representative proportions. */
export function buildSyntheticVault(
  entityCount: number,
  seed = DEFAULT_SEED,
): BenchmarkEntitySeed[] {
  assertValidEntityCount(entityCount);
  const rand = createPrng(seed);
  const clusters = Math.max(2, Math.floor(entityCount / 50));
  const entities = Array.from({ length: entityCount }, (_, i) =>
    createSyntheticSeed(i, rand, clusters),
  );
  for (let i = 0; i < entityCount; i++)
    linkClusterNode(entities, i, entityCount);
  return entities;
}

function toBenchSummary(s: BenchmarkEntitySeed): VaultNoteSummary {
  const raw = (s.content.trim() || s.lore)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
  return {
    id: s.id,
    title: s.title,
    type: s.type,
    status: s.status ?? "active",
    labels: normalizeEntityLabels(s.labels),
    aliases: [...s.aliases],
    hidden: s.visibility === "hidden",
    contentPreview: raw,
    textLoaded: false,
    image: s.image,
    parent: s.parent,
    tags: s.tags,
    summary: s.summary,
    connections: s.connections,
  };
}

function createSource(vaultId: string, seeds: readonly BenchmarkEntitySeed[]) {
  const byId = new Map(seeds.map((s) => [s.id, s]));
  const summaries = seeds.map(toBenchSummary);
  let reads = 0;
  const source: NoteSource = {
    activeVaultId: () => vaultId,
    connectionsOf: () => [],
    listNotes: async () => summaries,
    findNotes: async (q, l) =>
      seeds
        .filter((s) => s.title.toLowerCase().includes(q.toLowerCase()))
        .slice(0, l)
        .map((s) => s.id),
    readNote: async (id) => {
      reads++;
      const e = byId.get(id);
      return e ? toSharedNote(e, e, e.visibility === "hidden") : null;
    },
  };
  return {
    source,
    getReads: () => reads,
    resetReads: () => {
      reads = 0;
    },
  };
}

function heapUsed() {
  (globalThis as { Bun?: { gc?: (f?: boolean) => void } }).Bun?.gc?.(true);
  return process.memoryUsage().heapUsed;
}
function median(vals: number[]) {
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Number((s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m]).toFixed(2));
}

type Sample = {
  mcpCalls: number;
  requestBytes: number;
  responseBytes: number;
  maxReplyCharsObserved: number;
  extra?: Record<string, unknown>;
};
const pctReduction = (base: number, cur: number) =>
  Number((((base - cur) / base) * 100).toFixed(4));

async function measure(
  name: string,
  iterations: number,
  reset: () => void,
  getReads: () => number,
  fn: () => Promise<Sample>,
  base?: { mcpCalls: number; totalPayloadBytes: number },
): Promise<ScenarioMetrics> {
  await fn();
  const times: number[] = [];
  let last: Sample = {
    mcpCalls: 0,
    requestBytes: 0,
    responseBytes: 0,
    maxReplyCharsObserved: 0,
  };
  let readNoteCalls = 0;
  const heapBefore = heapUsed();
  for (let i = 0; i < iterations; i++) {
    reset();
    const t0 = performance.now();
    last = await fn();
    times.push(performance.now() - t0);
    readNoteCalls = getReads();
  }
  const totalPayloadBytes = last.requestBytes + last.responseBytes;
  return {
    name,
    mcpCalls: last.mcpCalls,
    callReductionPct: base ? pctReduction(base.mcpCalls, last.mcpCalls) : 0,
    requestBytes: last.requestBytes,
    responseBytes: last.responseBytes,
    totalPayloadBytes,
    payloadReductionPct: base
      ? pctReduction(base.totalPayloadBytes, totalPayloadBytes)
      : 0,
    readNoteCalls,
    maxReplyCharsObserved: last.maxReplyCharsObserved,
    latencyMs: median(times),
    heapDeltaBytes: Math.max(0, heapUsed() - heapBefore),
    extra: last.extra,
  };
}

async function execCmd(
  source: NoteSource,
  grant: ShareGrant,
  name: "search_entities" | "get_entity" | "audit_vault" | "analyze_graph",
  args: Record<string, unknown> | string,
) {
  const value = typeof args === "string" ? args : JSON.stringify(args);
  const reply = (await answerCommand({ name, value }, grant, source, () =>
    Date.now(),
  ))!;
  return {
    reply,
    reqBytes: encoder.encode(JSON.stringify({ name, arguments: args }))
      .byteLength,
    resBytes: encoder.encode(reply).byteLength,
    doubleChars: JSON.stringify(reply).length,
  };
}

const pageArgs = (cursor?: string) => ({
  minConnections: 0,
  draftPolicy: "include",
  limit: 50,
  ...(cursor ? { cursor } : {}),
});

async function paginateAllIds(source: NoteSource, grant: ShareGrant) {
  const totals = {
    mcpCalls: 0,
    requestBytes: 0,
    responseBytes: 0,
    maxReplyCharsObserved: 0,
  };
  const ids: string[] = [];
  for (let cursor: string | undefined; ;) {
    const r = await execCmd(source, grant, "search_entities", pageArgs(cursor));
    totals.mcpCalls++;
    totals.requestBytes += r.reqBytes;
    totals.responseBytes += r.resBytes;
    totals.maxReplyCharsObserved = Math.max(
      totals.maxReplyCharsObserved,
      r.doubleChars,
    );
    const p = JSON.parse(r.reply) as {
      results: Array<{ id: string }>;
      truncated: boolean;
      nextCursor?: string;
    };
    for (const item of p.results) ids.push(item.id);
    if (!p.truncated) break;
    cursor = p.nextCursor;
  }
  return { totals, ids };
}

async function runBaselineSample(
  source: NoteSource,
  grant: ShareGrant,
): Promise<Sample> {
  const { totals, ids } = await paginateAllIds(source, grant);
  for (const id of ids) {
    const r = await execCmd(source, grant, "get_entity", id);
    totals.mcpCalls++;
    totals.requestBytes += r.reqBytes;
    totals.responseBytes += r.resBytes;
    totals.maxReplyCharsObserved = Math.max(
      totals.maxReplyCharsObserved,
      r.doubleChars,
    );
  }
  return { ...totals, extra: { entitiesEnumerated: ids.length } };
}

async function runOneCallSample(
  source: NoteSource,
  grant: ShareGrant,
  name: "search_entities" | "audit_vault" | "analyze_graph",
  args: Record<string, unknown>,
): Promise<Sample> {
  const r = await execCmd(source, grant, name, args);
  const p = JSON.parse(r.reply) as {
    totalMatches?: number;
    counts?: unknown;
    snapshotEntityCount?: number;
  };
  return {
    mcpCalls: 1,
    requestBytes: r.reqBytes,
    responseBytes: r.resBytes,
    maxReplyCharsObserved: r.doubleChars,
    extra: {
      totalMatches: p.totalMatches,
      counts: p.counts,
      snapshotEntityCount: p.snapshotEntityCount,
    },
  };
}

function countPerTypeBaseline(seeds: readonly BenchmarkEntitySeed[]) {
  const counts = new Map<string, number>();
  for (const s of seeds) counts.set(s.type, (counts.get(s.type) ?? 0) + 1);
  return (
    [...counts.values()].reduce((sum, n) => sum + Math.ceil(n / 50), 0) +
    seeds.length
  );
}

async function benchmarkDataset(
  dataset: string,
  vaultId: string,
  seeds: readonly BenchmarkEntitySeed[],
  iterations: number,
): Promise<DatasetBenchmarkReport> {
  const { source, getReads, resetReads } = createSource(vaultId, seeds);
  const grant: ShareGrant = { vaultId, expiresAt: Date.now() + 600_000 };
  const baseline = await measure(
    "baseline_n_plus_1",
    iterations,
    resetReads,
    getReads,
    () => runBaselineSample(source, grant),
  );
  const baseRef = {
    mcpCalls: baseline.mcpCalls,
    totalPayloadBytes: baseline.totalPayloadBytes,
  };
  const one = (
    name: "search_entities" | "audit_vault" | "analyze_graph",
    args: Record<string, unknown>,
    label = name,
  ) =>
    measure(
      label,
      iterations,
      resetReads,
      getReads,
      () => runOneCallSample(source, grant, name, args),
      baseRef,
    );
  const cats = [
    "zeroConnections",
    "missingDescriptions",
    "missingImages",
    "unlabelled",
    "incomplete",
  ];
  return {
    dataset,
    entityCount: seeds.length,
    baselinePerTypeCalls: countPerTypeBaseline(seeds),
    baseline,
    searchOrphanAudit: await one(
      "search_entities",
      { maxConnections: 0, includeContainment: true, limit: 50 },
      "search_entities_orphan_audit",
    ),
    auditVault: await one("audit_vault", {
      includeContainment: true,
      categories: cats,
      limit: 50,
    }),
    analyzeGraph: await one("analyze_graph", { includeContainment: true }),
  };
}

function assertPositiveInt(value: number) {
  if (!Number.isInteger(value) || value <= 0)
    throw new RangeError(
      `iterations must be positive integer, received ${value}`,
    );
}

/** Runs the repeatable MCP vault audit benchmark across small (123) and large (synthetic) vaults. */
export async function runVaultAuditBenchmark(
  options: BenchmarkOptions = {},
): Promise<BenchmarkReport> {
  const largeCount = options.largeEntityCount ?? DEFAULT_LARGE_COUNT;
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  assertPositiveInt(iterations);
  const smallPath = resolve(
    import.meta.dir,
    "../fixtures/mcp/graph-audit-123-vault.json",
  );
  const small = JSON.parse(readFileSync(smallPath, "utf8")) as {
    vaultId: string;
    entities: BenchmarkEntitySeed[];
  };
  const large = buildSyntheticVault(largeCount, options.seed ?? DEFAULT_SEED);
  return {
    maxReplyCharsBudget: MAX_REPLY_CHARS - 200,
    datasets: [
      await benchmarkDataset(
        "fixture-123",
        small.vaultId,
        small.entities,
        iterations,
      ),
      await benchmarkDataset(
        `synthetic-${largeCount}`,
        `synthetic-${largeCount}`,
        large,
        iterations,
      ),
    ],
  };
}

function formatReport(report: BenchmarkReport) {
  const out = [
    `# MCP Vault Audit Benchmark (reply budget <= ${report.maxReplyCharsBudget} chars)`,
  ];
  for (const ds of report.datasets) {
    out.push(
      `\n## ${ds.dataset} (${ds.entityCount} entities; per-type baseline = ${ds.baselinePerTypeCalls} calls)`,
    );
    out.push(
      "| Scenario | MCP Calls | Call Reduction | Req B | Resp B | Total B | Payload Reduction | readNote | Max Double-JSON | Median ms | Heap B |",
    );
    out.push(
      "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const s of [
      ds.baseline,
      ds.searchOrphanAudit,
      ds.auditVault,
      ds.analyzeGraph,
    ]) {
      out.push(
        `| ${s.name} | ${s.mcpCalls} | ${s.callReductionPct}% | ${s.requestBytes} | ${s.responseBytes} | ${s.totalPayloadBytes} | ${s.payloadReductionPct}% | ${s.readNoteCalls} | ${s.maxReplyCharsObserved} | ${s.latencyMs} | ${s.heapDeltaBytes} |`,
      );
    }
  }
  return out.join("\n");
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      json: { type: "boolean", default: false },
      "large-count": { type: "string" },
    },
  });
  const raw = values["large-count"];
  const report = await runVaultAuditBenchmark({
    largeEntityCount: raw !== undefined ? Number(raw) : DEFAULT_LARGE_COUNT,
  });
  console.log(
    values.json ? JSON.stringify(report, null, 2) : formatReport(report),
  );
}
