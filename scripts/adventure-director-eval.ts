#!/usr/bin/env bun
/** Explicit opt-in live comparison for the synthetic GM Director fixture. */

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getModel } from "../apps/workers/oracle-proxy/src/llm/registry";
import { AdventureEvaluationRunner } from "../apps/web/src/lib/services/adventure/adventure-evaluation-runner";
import {
  AdventureTurnGenerationService,
  type AdventureAIClient,
} from "../packages/ai-engine/src/adventure-turn-generation.service";
import { createProxyModel } from "../packages/ai-engine/src/proxy-model";
import type { EvaluationGenerationService } from "../apps/web/src/lib/services/adventure/adventure-evaluation-model";
import {
  createEvalVaultToolExecutor,
  wrapGenerationWithVaultTools,
  type EvalTurnToolCallSummary,
} from "./adventure-director-eval-vault";
import { exchangeClient } from "./adventure-exchange-client";
import { parseExchangeArm, type ExchangeArm } from "./adventure-exchange-codec";
import { ProxyInteractions } from "../packages/ai-engine/src/proxy-interactions";
import {
  ADVENTURE_EVALUATION_CONDITIONS,
  type AdventureEvaluationCase,
  type AdventureEvaluationCaseResult,
  type AdventureEvaluationCondition,
} from "../apps/web/src/lib/services/adventure/adventure-evaluation-runner";
import {
  createGmDirectorEvaluationSession,
  GM_DIRECTOR_EVALUATION_STEPS,
} from "../packages/adventure-engine/tests/fixtures/gm-director-evaluation";

type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
};
type ModelPricing = NonNullable<ReturnType<typeof getModel>>["pricing"];

export interface ProxyCallRecord {
  actualModelKey?: string;
  elapsedMs: number;
  inputChars?: number;
  instructionChars?: number;
  schemaChars?: number;
  responseChars?: number;
  usage?: Usage;
  completed: boolean;
  failureClass?: string;
}

export interface AdventureEvaluationProxyConfig {
  exchangeArm?: ExchangeArm;
  withVaultTools?: boolean;
  proxy: string;
  origin: string;
}

export interface CliOptions {
  exchangeArm: ExchangeArm;
  withVaultTools: boolean;
  live: boolean;
  efforts: Array<"low" | "medium">;
  directors: boolean[];
  contexts: Array<"retained" | "reconstructed">;
  samples: number;
  proxy: string;
  origin: string;
  output: string;
}

export function parseChoices<T extends string>(
  raw: string,
  allowed: readonly T[],
  label: string,
): T[] {
  const values = raw.split(",").map((item) => item.trim());
  if (values.some((value) => !allowed.includes(value as T))) {
    throw new Error(`${label} must be one or more of: ${allowed.join(", ")}.`);
  }
  return [...new Set(values as T[])];
}

export function parseDirectors(raw: string): boolean[] {
  const values = parseChoices(raw, ["on", "off"] as const, "Directors");
  return values.map((value) => value === "on");
}

export function parseSampleCount(raw: string): number {
  const samples = Number(raw);
  if (!Number.isInteger(samples) || samples < 1 || samples > 3) {
    throw new Error("Samples must be an integer from 1 to 3.");
  }
  return samples;
}

export function parseLocalProxy(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Proxy URL must be a valid local URL.");
  }
  if (!isSafeLocalProxy(url)) {
    throw new Error("Proxy URL must target a local loopback host.");
  }
  return raw;
}

function isSafeLocalProxy(url: URL): boolean {
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    isLoopbackHostname(hostname) &&
    isHttpProtocol(url) &&
    hasNoCredentials(url) &&
    hasNoQueryOrFragment(url)
  );
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
  );
}

function isHttpProtocol(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

function hasNoCredentials(url: URL): boolean {
  return !url.username && !url.password;
}

function hasNoQueryOrFragment(url: URL): boolean {
  return !url.search && !url.hash;
}

export function parseOrigin(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Origin must be a plain HTTP(S) origin.");
  }
  if (!isSafeOrigin(url)) {
    throw new Error(
      "Origin must not contain credentials, a path, a query, or a fragment.",
    );
  }
  return url.origin;
}

function isSafeOrigin(url: URL): boolean {
  return isPlainHttpOrigin(url) && hasNoQueryOrFragment(url);
}

function isPlainHttpOrigin(url: URL): boolean {
  return isHttpProtocol(url) && hasNoCredentials(url) && url.pathname === "/";
}

export interface CliDefaults {
  efforts: string;
  contexts: string;
  output: string;
}

export function parseEvaluationCliArgs(
  args: string[],
  defaults: CliDefaults,
): CliOptions {
  const { values } = parseArgs({
    args,
    options: {
      live: { type: "boolean", default: false },
      "with-vault-tools": { type: "boolean", default: false },
      "exchange-arm": { type: "string", default: "baseline" },
      efforts: { type: "string", default: defaults.efforts },
      directors: { type: "string", default: "off,on" },
      contexts: { type: "string", default: defaults.contexts },
      samples: { type: "string", default: "1" },
      proxy: {
        type: "string",
        default: process.env.ORACLE_PROXY_URL ?? "http://127.0.0.1:8787",
      },
      origin: {
        type: "string",
        default: process.env.ORACLE_PROXY_ORIGIN ?? "http://localhost:5173",
      },
      output: {
        type: "string",
        default: defaults.output,
      },
    },
    strict: true,
    allowPositionals: false,
  });
  return {
    live: values.live!,
    withVaultTools: values["with-vault-tools"]!,
    exchangeArm: parseExchangeArm(values["exchange-arm"]!),
    efforts: parseChoices(
      values.efforts!,
      ["low", "medium"] as const,
      "Efforts",
    ),
    directors: parseDirectors(values.directors!),
    contexts: parseChoices(
      values.contexts!,
      ["retained", "reconstructed"] as const,
      "Contexts",
    ),
    samples: parseSampleCount(values.samples!),
    proxy: parseLocalProxy(values.proxy!),
    origin: parseOrigin(values.origin!),
    output: resolve(values.output!),
  };
}

function parseCli(): CliOptions {
  return parseEvaluationCliArgs(process.argv.slice(2), {
    efforts: "low,medium",
    contexts: "retained,reconstructed",
    output: "docs/experiments/gm-director-matrix-live-2026-11-24",
  });
}

function conditionsFor(cli: CliOptions): AdventureEvaluationCondition[] {
  return ADVENTURE_EVALUATION_CONDITIONS.filter(
    (condition) =>
      cli.efforts.includes(condition.reasoningEffort) &&
      cli.directors.includes(condition.directorEnabled) &&
      cli.contexts.includes(condition.contextMode),
  );
}

function makeCase(sample: number): AdventureEvaluationCase {
  return {
    id: `northbrook-bell-sample-${sample}`,
    session: {
      ...createGmDirectorEvaluationSession(),
      id: `northbrook-bell-sample-session-${sample}`,
    },
    playerAction: GM_DIRECTOR_EVALUATION_STEPS[0]!.playerAction,
    playerCharacterName: "Mara",
    canaries: [],
    turns: structuredClone(GM_DIRECTOR_EVALUATION_STEPS),
  };
}

export function createGenerationService(
  cli: AdventureEvaluationProxyConfig,
  calls: ProxyCallRecord[],
  onTurnToolCalls?: (summary: EvalTurnToolCallSummary) => void,
): EvaluationGenerationService {
  const authenticatedFetch: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", cli.origin);
    const sessionToken = process.env.ORACLE_SESSION_TOKEN;
    if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);
    return fetch(input, { ...init, headers });
  };
  const statelessFetch = instrumentStatelessProxyFetch(
    authenticatedFetch,
    (call) => calls.push(call),
  );
  const interactions = new ProxyInteractions(cli.proxy, authenticatedFetch);
  const client: AdventureAIClient = {
    async getModel(_apiKey, modelName, systemInstruction) {
      return createProxyModel(modelName, systemInstruction, {
        getProxyUrl: () => cli.proxy,
        doFetch: statelessFetch,
      });
    },
    async sendInteraction(params) {
      return runProxyInteraction(interactions, params, calls);
    },
  };
  const service = new AdventureTurnGenerationService(
    exchangeClient(client, cli.exchangeArm ?? "baseline"),
  );
  return cli.withVaultTools
    ? wrapGenerationWithVaultTools(
        service,
        createEvalVaultToolExecutor(),
        onTurnToolCalls,
      )
    : service;
}

function serializedSchemaChars(schema: unknown): number {
  return schema === undefined ? 0 : JSON.stringify(schema).length;
}

function interactionSizes(params: Parameters<ProxyInteractions["send"]>[0]) {
  return {
    inputChars: params.input.length,
    instructionChars: params.systemInstruction?.length ?? 0,
    schemaChars: serializedSchemaChars(params.generationConfig?.responseSchema),
  };
}

async function runProxyInteraction(
  interactions: ProxyInteractions,
  params: Parameters<ProxyInteractions["send"]>[0],
  calls: ProxyCallRecord[],
) {
  const started = performance.now();
  const sizes = interactionSizes(params);
  try {
    const result = await interactions.send(params);
    calls.push({
      ...sizes,
      responseChars: result.text.length,
      actualModelKey: result.modelKey,
      elapsedMs: Math.round(performance.now() - started),
      usage: result.usage,
      completed: true,
    });
    return result;
  } catch (error) {
    calls.push({
      ...sizes,
      elapsedMs: Math.round(performance.now() - started),
      completed: false,
      failureClass: proxyFailureClass(error),
    });
    throw error;
  }
}

function proxyFailureClass(error: unknown): string {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  const categories: Array<[RegExp, string]> = [
    [/\b403\b|forbidden/, "forbidden"],
    [/\b401\b|unauthorized/, "unauthorized"],
    [/\b429\b|rate.?limit/, "rate-limited"],
    [/\b5\d\d\b|unavailable|failed to reach/, "provider-unavailable"],
  ];
  return (
    categories.find(([pattern]) => pattern.test(message))?.[1] ??
    "generation-request-failed"
  );
}

function finiteUsageToken(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function isUsageRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function normalizedUsageToken(
  usage: Record<string, unknown>,
  canonicalKey: string,
  legacyKey: string,
): number | undefined {
  return (
    finiteUsageToken(usage[canonicalKey]) ?? finiteUsageToken(usage[legacyKey])
  );
}

function hasUsageTokens(
  inputTokens: number | undefined,
  outputTokens: number | undefined,
  reasoningTokens: number | undefined,
): boolean {
  return (
    inputTokens !== undefined ||
    outputTokens !== undefined ||
    reasoningTokens !== undefined
  );
}

function optionalUsageField(
  key: keyof Usage,
  value: number | undefined,
): Partial<Usage> {
  return value === undefined ? {} : { [key]: value };
}

function normalizeProxyUsage(value: unknown): Usage | undefined {
  if (!isUsageRecord(value)) return undefined;
  const inputTokens = normalizedUsageToken(
    value,
    "inputTokens",
    "promptTokens",
  );
  const outputTokens = normalizedUsageToken(
    value,
    "outputTokens",
    "completionTokens",
  );
  const reasoningTokens = finiteUsageToken(value.reasoningTokens);
  if (!hasUsageTokens(inputTokens, outputTokens, reasoningTokens))
    return undefined;
  return {
    ...optionalUsageField("inputTokens", inputTokens),
    ...optionalUsageField("outputTokens", outputTokens),
    ...optionalUsageField("reasoningTokens", reasoningTokens),
  };
}

async function responseMetadata(
  response: Response,
): Promise<Record<string, unknown> | undefined> {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return undefined;
  }
  const value: unknown = await response
    .clone()
    .json()
    .catch(() => undefined);
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function responseCallRecord(
  response: Response,
  metadata: Record<string, unknown> | undefined,
  elapsedMs: number,
): ProxyCallRecord {
  return {
    ...responseModelKey(metadata),
    elapsedMs,
    ...responseUsage(metadata),
    ...responseCompletion(response),
    ...responseFailure(response),
  };
}

function responseModelKey(
  metadata: Record<string, unknown> | undefined,
): Pick<ProxyCallRecord, "actualModelKey"> | Record<string, never> {
  return typeof metadata?.modelKey === "string"
    ? { actualModelKey: metadata.modelKey }
    : {};
}

function responseUsage(
  metadata: Record<string, unknown> | undefined,
): Pick<ProxyCallRecord, "usage"> | Record<string, never> {
  const usage = normalizeProxyUsage(metadata?.usage);
  return usage ? { usage } : {};
}

function responseCompletion(
  response: Response,
): Pick<ProxyCallRecord, "completed"> {
  return { completed: response.ok };
}

function responseFailure(
  response: Response,
): Pick<ProxyCallRecord, "failureClass"> | Record<string, never> {
  return response.ok
    ? {}
    : {
        failureClass: proxyFailureClass(new Error(String(response.status))),
      };
}

/** Records bounded stateless proxy metadata without consuming its response. */
export function instrumentStatelessProxyFetch(
  fetcher: typeof fetch,
  onCall: (call: ProxyCallRecord) => void,
): typeof fetch {
  return async (input, init) => {
    const started = performance.now();
    let response: Response;
    try {
      response = await fetcher(input, init);
    } catch (error) {
      onCall({
        elapsedMs: Math.round(performance.now() - started),
        completed: false,
        failureClass: proxyFailureClass(error),
      });
      throw error;
    }
    const metadata = await responseMetadata(response);
    onCall(
      responseCallRecord(
        response,
        metadata,
        Math.round(performance.now() - started),
      ),
    );
    return response;
  };
}

function readUsageTotal(
  calls: ProxyCallRecord[],
  field: keyof Usage,
): number | undefined {
  if (calls.length === 0 || calls.some((call) => !call.completed)) {
    return undefined;
  }
  if (calls.some((call) => typeof call.usage?.[field] !== "number")) {
    return undefined;
  }
  return calls.reduce((sum, call) => sum + (call.usage?.[field] ?? 0), 0);
}

function priceForCall(call: ProxyCallRecord): number {
  return usagePrice(call.usage, modelPricing(call.actualModelKey));
}

function modelPricing(modelKey: string | undefined) {
  if (!modelKey) return undefined;
  return getModel(modelKey)?.pricing;
}

function usagePrice(
  usage: Usage | undefined,
  pricing: ModelPricing | undefined,
): number {
  if (!pricing) return Number.NaN;
  const inputTokens = usageToken(usage, "inputTokens");
  const outputTokens = usageToken(usage, "outputTokens");
  if (inputTokens === undefined || outputTokens === undefined) {
    return Number.NaN;
  }
  return (
    (inputTokens / 1000) * pricing.inputPer1kTokens +
    (outputTokens / 1000) * pricing.outputPer1kTokens
  );
}

function usageToken(
  usage: Usage | undefined,
  key: keyof Usage,
): number | undefined {
  return usage?.[key];
}

function estimatedPrice(
  calls: ProxyCallRecord[],
  inputTokens: number | undefined,
  outputTokens: number | undefined,
): number | undefined {
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  if (calls.some((call) => !call.actualModelKey)) return undefined;
  return calls.reduce((sum, call) => sum + priceForCall(call), 0);
}

export function callTotals(calls: ProxyCallRecord[]) {
  const inputTokens = readUsageTotal(calls, "inputTokens");
  const outputTokens = readUsageTotal(calls, "outputTokens");
  const reasoningTokens = readUsageTotal(calls, "reasoningTokens");
  const price = estimatedPrice(calls, inputTokens, outputTokens);
  const unavailable = "unavailable" as const;
  return {
    modelCalls: calls.length,
    completedRequests: calls.filter((call) => call.completed).length,
    failureClasses: calls
      .map((call) => call.failureClass)
      .filter((value): value is string => Boolean(value)),
    latencyMs: calls.reduce((sum, call) => sum + call.elapsedMs, 0),
    actualModelKeys: [
      ...new Set(
        calls
          .filter((call) => call.completed)
          .map((call) => call.actualModelKey)
          .filter((key): key is string => Boolean(key)),
      ),
    ],
    inputTokens: inputTokens ?? unavailable,
    outputTokens: outputTokens ?? unavailable,
    reasoningTokens: reasoningTokens ?? unavailable,
    estimatedPriceUsd: roundedPrice(price),
  };
}

function roundedPrice(price: number | undefined): number | "unavailable" {
  return price !== undefined && Number.isFinite(price)
    ? Number(price.toFixed(6))
    : "unavailable";
}

function formatToolCallSummary(
  toolCallSummary: EvalTurnToolCallSummary | undefined,
): string {
  if (!toolCallSummary) return "0";
  return toolCallSummary.tools.length > 0
    ? `${toolCallSummary.count} (${toolCallSummary.tools.slice(0, 16).join(", ")})`
    : String(toolCallSummary.count);
}

function formatPriceUsd(price: number | "unavailable"): string {
  return typeof price === "number" ? `$${price.toFixed(6)}` : price;
}

function formatMarkdownRow(item: {
  condition: AdventureEvaluationCondition;
  sample: number;
  status: "pass" | "fail" | "blocked";
  rubrics: Record<string, number>;
  progression: Record<string, number>;
  usage: ReturnType<typeof callTotals>;
  toolCallSummary?: EvalTurnToolCallSummary;
}): string {
  const { condition, sample, rubrics, progression, usage, toolCallSummary } =
    item;
  const directorLabel = condition.directorEnabled ? "on" : "off";
  const toolText = formatToolCallSummary(toolCallSummary);
  const priceText = formatPriceUsd(usage.estimatedPriceUsd);
  return `| ${condition.reasoningEffort} | ${directorLabel} | ${condition.contextMode} | ${sample} | ${item.status} | ${rubrics.agency}/${rubrics.secrecy}/${rubrics.continuity}/${rubrics.canonSafety}/${rubrics.consequenceCredibility}/${rubrics.unnecessaryEscalation} | ${progression.substantiveAnswers} answers; ${progression.actionableProgression} routes; ${progression.usefulNegativeFindings} negative findings; ${progression.causalConsistencyFailures} causal conflicts; ${progression.npcKnowledgeViolations} knowledge leaks; ${progression.validQuietOutcomes} quiet outcomes | ${toolText} | ${usage.completedRequests}/${usage.modelCalls} completed/attempted; ${usage.latencyMs} ms | ${usage.inputTokens} / ${usage.outputTokens} tokens | ${priceText} |`;
}

export function markdownReport(report: {
  generatedAt: string;
  proxy: string;
  origin: string;
  withVaultTools?: boolean;
  fixtureActions: number;
  samples: number;
  results: Array<{
    condition: AdventureEvaluationCondition;
    sample: number;
    status: "pass" | "fail" | "blocked";
    rubrics: Record<string, number>;
    progression: Record<string, number>;
    usage: ReturnType<typeof callTotals>;
    toolCallSummary?: EvalTurnToolCallSummary;
  }>;
}): string {
  const rows = report.results.map(formatMarkdownRow);
  return [
    "# Synthetic GM Director Live Comparison",
    "",
    `Generated: ${report.generatedAt}`,
    `Proxy: ${report.proxy}`,
    `Origin: ${report.origin}`,
    `Route: ${report.withVaultTools ? "vault-tools" : "empty-vault"}`,
    `Fixture actions per sample: ${report.fixtureActions}`,
    `Samples per condition: ${report.samples}`,
    "",
    "This report contains aggregate scores and bounded generation metadata only. It does not include prompts, narration, provider interaction IDs, API keys, or user data. One sample per condition is descriptive and does not establish a causal effect.",
    "",
    "| Effort | Director | Context | Sample | Result | A/S/C/CS/CC/UE | Progression / integrity signals | Tool calls | Completed / attempted; latency | Input / output tokens | Estimated price |",
    "| --- | --- | --- | ---: | --- | --- | --- | ---: | ---: | --- | ---: |",
    ...rows,
    "",
    "## Per-turn transport and progression metadata",
    "",
    "See the adjacent JSON file for each turn's registry model key, requested and reported effort, transport, thread mode, reset classification, commit result, progress category, rubric scores, and bounded canon/consequence failure reasons. Missing provider usage or pricing is reported as `unavailable`.",
    "",
    "Before changing a global model or reasoning default, collect at least three paired replays per condition across two synthetic fixtures, show consistent predeclared progression improvement, preserve all secrecy/canon/agency stop-ship gates, and document latency and cost trade-offs.",
    "",
  ].join("\n");
}

function caseResultStatus(
  passed: boolean,
  modelCalls: number,
  calls: ProxyCallRecord[],
): "pass" | "fail" | "blocked" {
  if (passed) return "pass";
  return modelCalls > 0 && allCallsFailed(calls) ? "blocked" : "fail";
}

function allCallsFailed(calls: ProxyCallRecord[]): boolean {
  return calls.length > 0 && calls.every((call) => !call.completed);
}

function summarizeSampleToolCalls(
  turnSummaries: EvalTurnToolCallSummary[],
): EvalTurnToolCallSummary {
  const count = turnSummaries.reduce((sum, item) => sum + item.count, 0);
  const tools = [...new Set(turnSummaries.flatMap((item) => item.tools))].slice(
    0,
    16,
  );
  return { count, tools };
}

function makeConditionResult(
  condition: AdventureEvaluationCondition,
  sample: number,
  caseResult: AdventureEvaluationCaseResult,
  calls: ProxyCallRecord[],
  toolCallSummary?: EvalTurnToolCallSummary,
) {
  return {
    condition,
    sample,
    status: caseResultStatus(
      caseResult.passed,
      caseResult.telemetry.modelCalls,
      calls,
    ),
    rubrics: {
      agency: caseResult.agency,
      secrecy: caseResult.secrecy,
      continuity: caseResult.continuity,
      canonSafety: caseResult.canonSafety,
      consequenceCredibility: caseResult.consequenceCredibility,
      unnecessaryEscalation: caseResult.unnecessaryEscalation,
    },
    progression: caseResult.progression,
    executionFailures: caseResult.executionFailures,
    turns: caseResult.telemetry.turns,
    usage: callTotals(calls),
    calls,
    ...(toolCallSummary ? { toolCallSummary } : {}),
  };
}

function logConditionResult(
  condition: AdventureEvaluationCondition,
  sample: number,
  result: ReturnType<typeof makeConditionResult>,
  calls: ProxyCallRecord[],
): void {
  const completed = calls.filter((call) => call.completed).length;
  console.log(
    `${condition.reasoningEffort} / Director ${condition.directorEnabled ? "on" : "off"} / ${condition.contextMode} / sample ${sample}: ${result.status}, ${completed}/${calls.length} completed/attempted calls`,
  );
}

async function runConditionSample(
  generation: EvaluationGenerationService,
  calls: ProxyCallRecord[],
  turnToolCalls: EvalTurnToolCallSummary[],
  condition: AdventureEvaluationCondition,
  sample: number,
) {
  const callStart = calls.length;
  const toolStart = turnToolCalls.length;
  const runner = new AdventureEvaluationRunner(
    generation,
    [condition.modelName],
    {
      directorEnabled: condition.directorEnabled,
      reasoningEffort: condition.reasoningEffort,
      contextMode: condition.contextMode,
    },
  );
  const [conditionResult] = await runner.runConditionMatrix(
    [makeCase(sample)],
    [condition],
  );
  const caseResult = conditionResult?.results[0]?.cases[0];
  if (!caseResult)
    throw new Error("Evaluation condition returned no case result.");
  const conditionCalls = calls.slice(callStart);
  const conditionTools = turnToolCalls.slice(toolStart);
  const result = makeConditionResult(
    condition,
    sample,
    caseResult,
    conditionCalls,
    conditionTools.length > 0
      ? summarizeSampleToolCalls(conditionTools)
      : undefined,
  );
  logConditionResult(condition, sample, result, conditionCalls);
  return result;
}

async function runConditionSamples(
  cli: CliOptions,
  generation: EvaluationGenerationService,
  calls: ProxyCallRecord[],
  turnToolCalls: EvalTurnToolCallSummary[],
  condition: AdventureEvaluationCondition,
) {
  const results = [];
  for (let sample = 1; sample <= cli.samples; sample += 1) {
    results.push(
      await runConditionSample(
        generation,
        calls,
        turnToolCalls,
        condition,
        sample,
      ),
    );
  }
  return results;
}

async function runSelectedConditions(
  cli: CliOptions,
  conditions: AdventureEvaluationCondition[],
  generation: EvaluationGenerationService,
  calls: ProxyCallRecord[],
  turnToolCalls: EvalTurnToolCallSummary[],
) {
  const results = [];
  for (const condition of conditions) {
    results.push(
      ...(await runConditionSamples(
        cli,
        generation,
        calls,
        turnToolCalls,
        condition,
      )),
    );
  }
  return results;
}

export function makeLiveReport(
  cli: Pick<CliOptions, "samples" | "proxy" | "origin"> & {
    exchangeArm?: ExchangeArm;
    withVaultTools?: boolean;
  },
  conditions: AdventureEvaluationCondition[],
  results: Awaited<ReturnType<typeof runSelectedConditions>>,
) {
  const generatedAt = new Date().toISOString();
  return {
    schemaVersion: 1,
    generatedAt,
    fixture: "synthetic-northbrook-bell",
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    fixtureActions: GM_DIRECTOR_EVALUATION_STEPS.length,
    samples: cli.samples,
    proxy: new URL(cli.proxy).origin,
    origin: cli.origin,
    model: "luna-fast",
    exchangeArm: cli.exchangeArm ?? "baseline",
    withVaultTools: Boolean(cli.withVaultTools),
    routeMode: cli.withVaultTools
      ? ("vault-tools" as const)
      : ("empty-vault" as const),
    conditions,
    results,
  };
}

async function writeLiveReport(
  cli: CliOptions,
  report: ReturnType<typeof makeLiveReport>,
) {
  await mkdir(resolve(cli.output, ".."), { recursive: true });
  await Promise.all([
    writeFile(`${cli.output}.json`, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(
      `${cli.output}.md`,
      markdownReport({
        generatedAt: report.generatedAt,
        proxy: report.proxy,
        origin: cli.origin,
        withVaultTools: report.withVaultTools,
        fixtureActions: GM_DIRECTOR_EVALUATION_STEPS.length,
        samples: cli.samples,
        results: report.results,
      }),
    ),
  ]);
  console.log(`Wrote ${cli.output}.md and ${cli.output}.json`);
}

async function runLive(
  cli: CliOptions,
  conditions: AdventureEvaluationCondition[],
): Promise<void> {
  const calls: ProxyCallRecord[] = [];
  const turnToolCalls: EvalTurnToolCallSummary[] = [];
  const generation = createGenerationService(cli, calls, (summary) =>
    turnToolCalls.push(summary),
  );
  const results = await runSelectedConditions(
    cli,
    conditions,
    generation,
    calls,
    turnToolCalls,
  );
  const report = makeLiveReport(cli, conditions, results);
  await writeLiveReport(cli, report);
}

async function runCli(): Promise<void> {
  const cli = parseCli();
  const conditions = conditionsFor(cli);
  if (conditions.length === 0) {
    throw new Error("No evaluation conditions selected.");
  }
  if (!cli.live) {
    console.log(
      `No provider calls made. Selected ${conditions.length} conditions × ${cli.samples} sample(s) × ${GM_DIRECTOR_EVALUATION_STEPS.length} turns. Add --live to opt in.`,
    );
    return;
  }
  await runLive(cli, conditions);
}

async function main(): Promise<void> {
  await runCli();
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "evaluation-failed");
    process.exit(1);
  });
}
