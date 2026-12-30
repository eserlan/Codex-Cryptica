import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "bun:test";
import {
  createGenerationService,
  instrumentStatelessProxyFetch,
  makeLiveReport,
  markdownReport,
  parseEvaluationCliArgs,
  type ProxyCallRecord,
} from "./adventure-director-eval";
import {
  NORTHBROOK_EVAL_CANARIES,
  createEvalVaultToolExecutor,
  wrapGenerationWithVaultTools,
} from "./adventure-director-eval-vault";

const repoRoot = resolve(import.meta.dir, "..");
const scriptPath = resolve(import.meta.dir, "adventure-director-eval.ts");

describe("synthetic GM Director live evaluation CLI", () => {
  it("selects the default matrix without making provider calls unless opted in", () => {
    const output = execFileSync("bun", [scriptPath], {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        ORACLE_PROXY_URL: "http://127.0.0.1:1",
      },
    });

    expect(output).toContain("No provider calls made.");
    expect(output).toContain("Selected 8 conditions × 1 sample(s) × 8 turns.");
    expect(output).toContain("Add --live to opt in.");
  });

  it("rejects sample counts above the bounded limit before any provider call", () => {
    let error = "";
    try {
      execFileSync("bun", [scriptPath, "--live", "--samples", "4"], {
        cwd: repoRoot,
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          ORACLE_PROXY_URL: "http://127.0.0.1:1",
        },
      });
    } catch (caught) {
      error = String((caught as { stderr?: Buffer }).stderr ?? caught);
    }

    expect(error).toContain("Samples must be an integer from 1 to 3.");
  });

  it("rejects remote or credential-bearing proxy URLs before any provider call", () => {
    const unsafeProxyUrls = [
      "https://example.com/proxy",
      "http://user:not-a-real-token@127.0.0.1:8787",
      "http://127.0.0.1:8787?token=not-a-real-token",
    ];
    for (const proxy of unsafeProxyUrls) {
      let error = "";
      try {
        execFileSync("bun", [scriptPath, "--proxy", proxy], {
          cwd: repoRoot,
          encoding: "utf8",
          timeout: 10_000,
          env: { ...process.env, ORACLE_PROXY_URL: "http://127.0.0.1:1" },
        });
      } catch (caught) {
        error = String((caught as { stderr?: Buffer }).stderr ?? caught);
      }
      expect(error).toContain("Proxy URL must target a local loopback host.");
    }
  });

  it("omits proxy path credentials from JSON and Markdown reports", () => {
    const report = makeLiveReport(
      {
        samples: 1,
        proxy: "http://127.0.0.1:8787/private-token",
        origin: "http://localhost:5173",
      },
      [],
      [],
    );
    const json = JSON.stringify(report);
    const markdown = markdownReport({
      generatedAt: report.generatedAt,
      proxy: report.proxy,
      origin: report.origin,
      fixtureActions: report.fixtureActions,
      samples: report.samples,
      results: report.results,
    });

    expect(report.proxy).toBe("http://127.0.0.1:8787");
    expect(json).not.toContain("private-token");
    expect(markdown).not.toContain("private-token");
  });

  it("rejects credential-bearing or non-origin values before persisting a report", () => {
    for (const origin of [
      "https://user:private-value@example.com",
      "https://example.com/path?token=private-value",
    ]) {
      let error = "";
      try {
        execFileSync("bun", [scriptPath, "--origin", origin], {
          cwd: repoRoot,
          encoding: "utf8",
          timeout: 10_000,
        });
      } catch (caught) {
        error = String((caught as { stderr?: Buffer }).stderr ?? caught);
      }
      expect(error).toContain("Origin must not contain credentials");
      expect(error).not.toContain("private-value");
    }
  });

  it("captures stateless response usage while leaving the response readable", async () => {
    const calls: ProxyCallRecord[] = [];
    const responseBody = {
      modelKey: "luna-fast",
      usage: {
        promptTokens: 18,
        completionTokens: 7,
      },
      content: "synthetic response",
    };
    const fetcher = instrumentStatelessProxyFetch(
      async () =>
        new Response(JSON.stringify(responseBody), {
          headers: { "content-type": "application/json" },
        }),
      (call) => calls.push(call),
    );

    const response = await fetcher("http://127.0.0.1:8787", {
      method: "POST",
    });

    expect(await response.json()).toEqual(responseBody);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      actualModelKey: "luna-fast",
      usage: { inputTokens: 18, outputTokens: 7 },
      completed: true,
    });
    expect(calls[0]?.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(calls[0]).not.toHaveProperty("content");
  });

  it("records bounded stateless failures without retaining response bodies", async () => {
    const calls: ProxyCallRecord[] = [];
    const fetcher = instrumentStatelessProxyFetch(
      async () =>
        new Response(JSON.stringify({ error: { message: "private-value" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        }),
      (call) => calls.push(call),
    );

    const response = await fetcher("http://127.0.0.1:8787", {
      method: "POST",
    });

    expect(calls[0]).toMatchObject({
      completed: false,
      failureClass: "provider-unavailable",
    });
    expect(calls[0]).not.toHaveProperty("usage");
    expect(calls[0]).not.toHaveProperty("private-value");
    expect(await response.json()).toEqual({
      error: { message: "private-value" },
    });
  });

  it("records network failures before rethrowing them", async () => {
    const calls: ProxyCallRecord[] = [];
    const fetcher = instrumentStatelessProxyFetch(
      async () => {
        throw new Error("failed to reach proxy");
      },
      (call) => calls.push(call),
    );

    await expect(fetcher("http://127.0.0.1:8787")).rejects.toThrow(
      "failed to reach proxy",
    );
    expect(calls).toEqual([
      {
        elapsedMs: expect.any(Number),
        completed: false,
        failureClass: "provider-unavailable",
      },
    ]);
  });

  it("defaults --with-vault-tools to false and enables it explicitly", () => {
    const defaultCli = parseEvaluationCliArgs([], {
      efforts: "low",
      contexts: "retained",
      output: "tmp-out",
    });
    expect(defaultCli.withVaultTools).toBe(false);

    const enabledCli = parseEvaluationCliArgs(["--with-vault-tools"], {
      efforts: "low",
      contexts: "retained",
      output: "tmp-out",
    });
    expect(enabledCli.withVaultTools).toBe(true);
  });

  it("filters gm-only, hidden, draft, and lore records in the synthetic eval vault executor", async () => {
    const executor = createEvalVaultToolExecutor();

    const eddaSearch = await executor({
      name: "search_vault",
      args: { query: "Edda" },
    });
    expect(eddaSearch.ok).toBe(true);
    expect(eddaSearch.entityIds).toContain("witness-edda");
    expect(JSON.stringify(eddaSearch)).not.toContain(
      NORTHBROOK_EVAL_CANARIES.lore,
    );

    const canarySearch = await executor({
      name: "search_vault",
      args: { query: NORTHBROOK_EVAL_CANARIES.gmOnly },
    });
    expect(canarySearch.response.results).toEqual([]);

    const hiddenGet = await executor({
      name: "get_entity",
      args: { id: "secret-hidden-cellar" },
    });
    expect(hiddenGet).toMatchObject({
      ok: false,
      response: { error: "Not found" },
    });

    const eddaGet = await executor({
      name: "get_entity",
      args: { id: "witness-edda" },
    });
    expect(eddaGet.ok).toBe(true);
    expect(eddaGet.privateLore).toBeUndefined();
    expect(eddaGet.gmOnlyTexts).toBeUndefined();
    expect(JSON.stringify(eddaGet)).not.toContain(
      NORTHBROOK_EVAL_CANARIES.lore,
    );
  });

  it("wraps generation with executeVaultTool and reports bounded route and tool-call metadata without leaking payloads", async () => {
    const seenRequests: Array<Record<string, unknown>> = [];
    const recordedTurns: Array<{ count: number; tools: string[] }> = [];
    const baseService = {
      generate: async (request: Record<string, unknown>) => {
        seenRequests.push(request);
        return {
          kind: "complete" as const,
          narration: "Edda adjusts the bell rope.",
          generationInfo: {
            toolCalls: [
              { name: "search_vault", ok: true, durationMs: 4 },
              { name: "get_entity", ok: true, durationMs: 3 },
            ],
          },
        };
      },
    };

    const wrapped = wrapGenerationWithVaultTools(
      baseService as any,
      createEvalVaultToolExecutor(),
      (turnSummary) => recordedTurns.push(turnSummary),
    );
    await wrapped.generate({
      session: { id: "s-1" } as any,
      phase: "action",
      playerAction: "Ask Edda.",
      anchors: [],
      relevant: [],
    });

    expect(seenRequests[0]?.executeVaultTool).toBeTypeOf("function");
    expect(recordedTurns).toEqual([
      { count: 2, tools: ["search_vault", "get_entity"] },
    ]);

    const serviceDefault = createGenerationService(
      {
        proxy: "http://127.0.0.1:8787",
        origin: "http://localhost:5173",
      },
      [],
    );
    const serviceWithTools = createGenerationService(
      {
        proxy: "http://127.0.0.1:8787",
        origin: "http://localhost:5173",
        withVaultTools: true,
      },
      [],
    );
    expect(serviceDefault).toBeDefined();
    expect(serviceWithTools).toBeDefined();

    const report = makeLiveReport(
      {
        samples: 1,
        proxy: "http://127.0.0.1:8787",
        origin: "http://localhost:5173",
        withVaultTools: true,
      },
      [],
      [],
    );
    expect(report.withVaultTools).toBe(true);
    expect(report.routeMode).toBe("vault-tools");

    const markdown = markdownReport({
      generatedAt: report.generatedAt,
      proxy: report.proxy,
      origin: report.origin,
      withVaultTools: report.withVaultTools,
      fixtureActions: report.fixtureActions,
      samples: report.samples,
      results: [
        {
          condition: {
            modelName: "luna-fast",
            reasoningEffort: "low",
            directorEnabled: true,
            contextMode: "retained",
          },
          sample: 1,
          status: "pass",
          rubrics: {
            agency: 1,
            secrecy: 1,
            continuity: 1,
            canonSafety: 1,
            consequenceCredibility: 1,
            unnecessaryEscalation: 1,
          },
          progression: {
            substantiveAnswers: 1,
            actionableProgression: 1,
            usefulNegativeFindings: 1,
            causalConsistencyFailures: 0,
            npcKnowledgeViolations: 0,
            validQuietOutcomes: 1,
          },
          usage: {
            modelCalls: 2,
            completedRequests: 2,
            failureClasses: [],
            latencyMs: 100,
            actualModelKeys: ["luna-fast"],
            inputTokens: 120,
            outputTokens: 40,
            reasoningTokens: 0,
            estimatedPriceUsd: 0.0001,
          },
          toolCallSummary: { count: 2, tools: ["search_vault", "get_entity"] },
        },
      ],
    });
    expect(markdown).toContain("Route: vault-tools");
    expect(markdown).toContain("2 (search_vault, get_entity)");
    expect(markdown).not.toContain(NORTHBROOK_EVAL_CANARIES.lore);
    expect(markdown).not.toContain(NORTHBROOK_EVAL_CANARIES.gmOnly);
  });
});
