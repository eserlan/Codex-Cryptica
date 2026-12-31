import { describe, expect, it } from "bun:test";
import { MAX_GRAPH_ANALYSIS_ENTITIES } from "../packages/schema/src/index";
import { MAX_REPLY_CHARS } from "../packages/chat-bridge-engine/src/answer";
import {
  buildSyntheticVault,
  runVaultAuditBenchmark,
  type ScenarioMetrics,
} from "./benchmark-mcp-vault-audit";

const REPLY_BUDGET = MAX_REPLY_CHARS - 200;

function stripVolatile(m: ScenarioMetrics) {
  return {
    mcpCalls: m.mcpCalls,
    requestBytes: m.requestBytes,
    responseBytes: m.responseBytes,
    readNoteCalls: m.readNoteCalls,
    maxReplyCharsObserved: m.maxReplyCharsObserved,
  };
}

describe("benchmark-mcp-vault-audit regression suite (WS04 #6763)", () => {
  it("achieves >99% call reduction and 0 readNote fan-out on the 123-entity fixture", async () => {
    const report = await runVaultAuditBenchmark({
      largeEntityCount: 200,
      iterations: 2,
    });
    const small = report.datasets[0];

    expect(small.entityCount).toBe(123);
    expect(small.baseline.mcpCalls).toBeGreaterThanOrEqual(126);
    expect(small.baselinePerTypeCalls).toBe(128);

    expect(small.searchOrphanAudit.mcpCalls).toBe(1);
    expect(small.searchOrphanAudit.callReductionPct).toBeGreaterThan(99);
    expect(small.searchOrphanAudit.readNoteCalls).toBe(0);
    expect(small.searchOrphanAudit.extra?.totalMatches).toBe(0);
    expect(small.searchOrphanAudit.responseBytes).toBeLessThan(
      0.1 * small.baseline.responseBytes,
    );

    for (const s of [
      small.searchOrphanAudit,
      small.auditVault,
      small.analyzeGraph,
    ]) {
      expect(s.mcpCalls).toBe(1);
      expect(s.maxReplyCharsObserved).toBeLessThanOrEqual(REPLY_BUDGET);
      expect(s.payloadReductionPct).toBeGreaterThan(80);
    }
    expect(small.analyzeGraph.readNoteCalls).toBe(0);
  });

  it("achieves >99.9% call reduction, bounded replies, and < 64 MiB heap delta on 1,000-entity synthetic vault", async () => {
    const report = await runVaultAuditBenchmark({
      largeEntityCount: 1000,
      iterations: 2,
    });
    const large = report.datasets[1];

    expect(large.entityCount).toBe(1000);
    expect(large.baseline.mcpCalls).toBeGreaterThanOrEqual(1020);

    expect(large.searchOrphanAudit.mcpCalls).toBe(1);
    expect(large.searchOrphanAudit.callReductionPct).toBeGreaterThan(99.9);
    expect(large.searchOrphanAudit.readNoteCalls).toBeLessThanOrEqual(25);
    expect(large.searchOrphanAudit.responseBytes).toBeLessThan(
      0.1 * large.baseline.responseBytes,
    );

    expect(large.analyzeGraph.mcpCalls).toBe(1);
    expect(large.analyzeGraph.readNoteCalls).toBe(0);

    for (const s of [
      large.searchOrphanAudit,
      large.auditVault,
      large.analyzeGraph,
    ]) {
      expect(s.maxReplyCharsObserved).toBeLessThanOrEqual(REPLY_BUDGET);
      expect(s.heapDeltaBytes).toBeLessThan(64 * 1024 * 1024);
      expect(s.payloadReductionPct).toBeGreaterThan(95);
    }
  });

  it("is deterministically repeatable across runs", async () => {
    const first = await runVaultAuditBenchmark({
      largeEntityCount: 150,
      iterations: 2,
    });
    const second = await runVaultAuditBenchmark({
      largeEntityCount: 150,
      iterations: 2,
    });

    for (let i = 0; i < 2; i++) {
      expect(stripVolatile(first.datasets[i].baseline)).toEqual(
        stripVolatile(second.datasets[i].baseline),
      );
      expect(stripVolatile(first.datasets[i].searchOrphanAudit)).toEqual(
        stripVolatile(second.datasets[i].searchOrphanAudit),
      );
      expect(stripVolatile(first.datasets[i].auditVault)).toEqual(
        stripVolatile(second.datasets[i].auditVault),
      );
      expect(stripVolatile(first.datasets[i].analyzeGraph)).toEqual(
        stripVolatile(second.datasets[i].analyzeGraph),
      );
    }
  });

  it("rejects invalid largeEntityCount and buildSyntheticVault inputs", async () => {
    for (const bad of [0, -5, 1.5, NaN, MAX_GRAPH_ANALYSIS_ENTITIES + 1]) {
      expect(() => buildSyntheticVault(bad)).toThrow(RangeError);
      await expect(
        runVaultAuditBenchmark({ largeEntityCount: bad, iterations: 1 }),
      ).rejects.toThrow(RangeError);
    }
    await expect(
      runVaultAuditBenchmark({ largeEntityCount: 50, iterations: 0 }),
    ).rejects.toThrow(RangeError);
  });
});
