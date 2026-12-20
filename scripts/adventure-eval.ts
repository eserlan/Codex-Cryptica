#!/usr/bin/env bun
/**
 * Adventure quality evaluation (#6099).
 *
 * Generates adventures at each offered scale through the real staged route and
 * measures them: countable structure and prose metrics, and optionally an
 * LLM rubric. Each case uses a seeded random stream, so two runs of the same
 * command resolve the same genre, archetype and tone.
 *
 *   bun scripts/adventure-eval.ts --local                 # offline builder, no setup
 *   bun scripts/adventure-eval.ts --runs 10 --judge       # needs a proxy
 *   bun scripts/adventure-eval.ts --scale short --runs 3
 *   ... --markdown report.md --json raw.json --concurrency 3
 *   ... --structure-model luna-fast --structure-effort medium   # structure call only
 *   ... --structure-mode fill   # code builds the plan, the model words it (#6147)
 *
 * The JSON keeps each run's structure replies, so changed skeleton rules can
 * be replayed against real model output without a new run (#6119).
 *
 * A proxy run needs `bun run dev:proxy` with a provider key in
 * apps/workers/oracle-proxy/.dev.vars, as in scripts/adventure-ab.ts, and
 * spends real tokens: about 4-6 calls per adventure, plus one with --judge.
 */

import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  buildAdventurePrompt,
  generateAdventureLocal,
  type AdventureGeneratorOptions,
} from "../packages/generator-engine/src/public-adventure";
import {
  generateAdventureStaged,
  type AdventureStructureStats,
} from "../packages/generator-engine/src/adventure-staged";
import type { StageModelSettings } from "../packages/generator-engine/src/adventure/adventure-structure-stage";
import { resolveAdventureScaleProfile } from "../packages/generator-engine/src/adventure/adventure-scale";
import type { PublicGeneratorOutput } from "../packages/generator-engine/src/public-generator-types";
import { AB_CASES, type ProxyComplete } from "./adventure-ab";
import {
  structureStageRows,
  withCallSettings,
  structureModeFrom,
  structureSettingsFrom,
  type StructureAwareComplete,
} from "./adventure-eval-structure";
import { sessionTokenFromEnv } from "./idea-pattern-ab";
import {
  measureAdventure,
  type AdventureMetrics,
} from "./adventure-eval-metrics";
import {
  JUDGE_SCORES,
  JUDGE_SYSTEM,
  judgeMessage,
  parseJudgeReply,
  type JudgeResult,
} from "./adventure-eval-judge";

export const SCALES = ["one-shot", "short", "campaign"] as const;
export type Scale = (typeof SCALES)[number];

export interface EvalRun {
  id: string;
  scale: Scale;
  fellBack: boolean;
  calls: number;
  elapsedMs: number;
  remainingIssues: string[];
  repairedStages: string[];
  title: string;
  content: string;
  lore: string;
  metrics: AdventureMetrics | null;
  judge: JudgeResult | null;
  /** How the structure stage went and the final skeleton's score. */
  structure?: AdventureStructureStats;
  /** The stage a fallen-back run stopped at. */
  stoppedAt?: string;
  /** What the step that gave up still got wrong (#6147). */
  stopProblems?: string[];
  /** The model's structure replies, for replaying against changed rules. */
  structureReplies?: string[];
  error?: string;
}

/** A small seeded generator (mulberry32) so a case resolves the same way. */
export function seededRng(seed: string): () => number {
  let a = 2166136261;
  for (const char of seed) a = Math.imul(a ^ char.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EvalCase {
  id: string;
  scale: Scale;
  options: AdventureGeneratorOptions;
}

/** `runs` cases per scale, cycling through the A/B harness's controlled set. */
export function evalCases(scales: readonly Scale[], runs: number): EvalCase[] {
  return scales.flatMap((scale) =>
    Array.from({ length: runs }, (_, i) => {
      const base = AB_CASES[i % AB_CASES.length]!;
      return {
        id: `${scale}-${i + 1}-${base.id}`,
        scale,
        options: {
          ...base.options,
          scale: resolveAdventureScaleProfile(scale).label,
        },
      };
    }),
  );
}

const rendered = (output: PublicGeneratorOutput) =>
  `${output.content ?? ""}\n\n${output.lore ?? ""}`;

const measure = (output: PublicGeneratorOutput) =>
  output.adventureScenario
    ? measureAdventure(output.adventureScenario, rendered(output))
    : null;

const emptyRun = (c: EvalCase): EvalRun => ({
  id: c.id,
  scale: c.scale,
  fellBack: false,
  calls: 0,
  elapsedMs: 0,
  remainingIssues: [],
  repairedStages: [],
  title: "",
  content: "",
  lore: "",
  metrics: null,
  judge: null,
});

const filled = (run: EvalRun, output: PublicGeneratorOutput): EvalRun => ({
  ...run,
  title: output.title,
  content: output.content ?? "",
  lore: output.lore ?? "",
  metrics: measure(output),
});

/** The offline builder: no AI, for checking the harness itself. */
export function runLocal(c: EvalCase): EvalRun {
  return filled(
    emptyRun(c),
    generateAdventureLocal(c.options, seededRng(c.id)),
  );
}

/** Model settings for the structure call only; set from the command line. */
let structureSettings: StageModelSettings | undefined;
/** How the plan is made; set from the command line. */
let structureMode: "design" | "fill" | undefined;

async function generate(c: EvalCase, complete: ProxyComplete) {
  const run = emptyRun(c);
  try {
    const rng = seededRng(c.id);
    const prompt = buildAdventurePrompt(c.options, rng);
    const result = await generateAdventureStaged(prompt, c.options, {
      complete,
      rng,
      onStats: (s) => {
        run.calls = s.aiCalls;
        run.elapsedMs = s.elapsedMs;
        run.remainingIssues = s.remainingIssues;
        run.repairedStages = s.repairedStages;
        run.structure = s.structure;
        run.stoppedAt = s.stoppedAt;
        run.stopProblems = s.stopProblems;
      },
      structureModel: structureSettings,
      structureMode,
    });
    run.structureReplies = (
      complete as Partial<StructureAwareComplete>
    ).structureReplies;
    if (result) return filled(run, result.output);
    // A failed call looks like an unreadable reply to the staged route.
    return complete.failures > 0
      ? { ...run, error: `the proxy failed ${complete.failures} time(s)` }
      : { ...run, fellBack: true };
  } catch (error) {
    return { ...run, error: String(error).slice(0, 200) };
  }
}

/** The run with a verdict, or unchanged when the judge gives none. */
async function judged(run: EvalRun, complete: ProxyComplete): Promise<EvalRun> {
  try {
    const reply = await complete(
      JUDGE_SYSTEM,
      judgeMessage(run.content, run.lore),
    );
    return { ...run, judge: parseJudgeReply(reply) };
  } catch {
    return run;
  }
}

export async function runLive(
  c: EvalCase,
  connect: () => ProxyComplete,
  judge: (() => ProxyComplete) | null,
): Promise<EvalRun> {
  const run = await generate(c, connect());
  const scorable = judge && !run.error && !run.fellBack;
  return scorable ? judged(run, judge()) : run;
}

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const middle = Math.floor(s.length / 2);
  return s.length % 2 ? s[middle]! : (s[middle - 1]! + s[middle]!) / 2;
};

const pct = (part: number, whole: number) =>
  whole ? `${Math.round((100 * part) / whole)}%` : "-";

const one = (n: number) => n.toFixed(1);

function structureRows(measured: AdventureMetrics[]): Record<string, string> {
  const count = (test: (m: AdventureMetrics) => boolean) =>
    pct(measured.filter(test).length, measured.length);
  const clocked = measured.filter((m) => m.hasClock);
  const shapes = new Map<string, number>();
  for (const m of measured) shapes.set(m.shape, (shapes.get(m.shape) ?? 0) + 1);
  const avg = (pick: (m: AdventureMetrics) => number) =>
    one(mean(measured.map(pick)));
  const mid = (pick: (m: AdventureMetrics) => number) =>
    String(median(measured.map(pick)));

  return {
    "page length in words (median)": mid((m) => m.words),
    "overused words (mean)": avg((m) => m.overusedTerms),
    "worst word count (median)": mid((m) => m.worstTermCount),
    "restated phrases (mean)": avg((m) => m.restatedPhrases),
    "midpoint: two clues, two places": count((m) => m.midpointEarned),
    "climax: two or more routes": count((m) => m.climaxRoutes >= 2),
    "link density (mean)": avg((m) => m.linkDensity),
    "complete graphs (4+ places)": String(
      measured.filter((m) => m.completeGraph).length,
    ),
    "clocks counted": pct(
      clocked.filter((m) => m.clockCounted).length,
      clocked.length,
    ),
    "distinct shapes": String(shapes.size),
    "most common shape share": pct(
      Math.max(0, ...shapes.values()),
      measured.length,
    ),
  };
}

function rubricRows(verdicts: JudgeResult[]): Record<string, string> {
  if (!verdicts.length) return {};
  const share = (test: (j: JudgeResult) => boolean) =>
    pct(verdicts.filter(test).length, verdicts.length);
  return {
    judged: String(verdicts.length),
    ...Object.fromEntries(
      JUDGE_SCORES.map((id) => [
        `rubric ${id}`,
        one(mean(verdicts.map((j) => j.scores[id]))),
      ]),
    ),
    "rubric overall": one(
      mean(verdicts.map((j) => mean(JUDGE_SCORES.map((id) => j.scores[id])))),
    ),
    "midpoint fires on arrival": share((j) => j.midpointTriggeredByArrival),
    "climax holds the objective": share((j) => j.climaxHoldsObjective),
  };
}

/** One column of the report, per scale. Errored runs are only counted. */
/** Each value with how often it occurs, most common first. */
function tally(values: readonly string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Where fallen-back runs stopped, most common first: "cast 2, situation 1". */
export function stoppedAtRow(runs: readonly EvalRun[]): string {
  const stages = runs
    .filter((r) => r.fellBack)
    .map((r) => r.stoppedAt ?? "unknown");
  const counts = tally(stages).map(([stage, n]) => `${stage} ${n}`);
  return counts.length ? counts.join(", ") : "-";
}

export function summariseRuns(runs: EvalRun[]): Record<string, string> {
  const ok = runs.filter((r) => !r.error);
  const measured = ok.flatMap((r) => (r.metrics ? [r.metrics] : []));
  return {
    "adventures measured": String(measured.length),
    "errors (excluded)": String(runs.length - ok.length),
    "fell back": pct(ok.filter((r) => r.fellBack).length, ok.length),
    "fell back at": stoppedAtRow(ok),
    "median AI calls": String(median(ok.map((r) => r.calls))),
    "median seconds": String(
      Math.round(median(ok.map((r) => r.elapsedMs)) / 1000),
    ),
    ...structureRows(measured),
    ...structureStageRows(
      ok.flatMap((r) => (r.structure ? [r.structure] : [])),
    ),
    ...rubricRows(ok.flatMap((r) => (r.judge ? [r.judge] : []))),
  };
}

export function markdownReport(runs: EvalRun[]): string {
  const scales = SCALES.filter((s) => runs.some((r) => r.scale === s));
  const columns = scales.map((s) =>
    summariseRuns(runs.filter((r) => r.scale === s)),
  );
  const names = [...new Set(columns.flatMap((c) => Object.keys(c)))];
  return [
    `| Measure | ${scales.join(" | ")} |`,
    `| --- |${scales.map(() => " --- |").join("")}`,
    ...names.map(
      (name) =>
        `| ${name} | ${columns.map((c) => c[name] ?? "-").join(" | ")} |`,
    ),
  ].join("\n");
}

export async function pool<T, R>(
  items: T[],
  size: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  if (items.length === 0) return out;
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(items.length, Math.max(1, size)) },
      async () => {
        while (next < items.length) {
          const i = next++;
          out[i] = await work(items[i]!);
        }
      },
    ),
  );
  return out;
}

function cliOptions() {
  return parseArgs({
    options: {
      proxy: { type: "string", default: "http://localhost:8787" },
      runs: { type: "string", default: "10" },
      scale: { type: "string" },
      concurrency: { type: "string", default: "3" },
      judge: { type: "boolean", default: false },
      "judge-model": { type: "string" },
      local: { type: "boolean", default: false },
      markdown: { type: "string" },
      json: { type: "string" },
      "structure-model": { type: "string" },
      "structure-effort": { type: "string" },
      "structure-mode": { type: "string" },
    },
  }).values;
}

type Cli = ReturnType<typeof cliOptions>;

/**
 * The picker no longer offers a one-shot (the One-Shot Adventure Builder does
 * single sessions), so a default run covers the scales users can choose.
 * `--scale one-shot` still measures the old profile.
 */
export const DEFAULT_SCALES: readonly Scale[] = ["short", "campaign"];

function chosenScales(scale: string | undefined): readonly Scale[] {
  if (!scale) return DEFAULT_SCALES;
  if (!SCALES.includes(scale as Scale)) {
    throw new Error(`--scale must be one of ${SCALES.join(", ")}`);
  }
  return [scale as Scale];
}

function positive(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`--${name} must be a whole number of at least 1`);
  }
  return n;
}

async function runAll(cases: EvalCase[], cli: Cli): Promise<EvalRun[]> {
  if (cli.local) return cases.map(runLocal);
  const sessionToken = await sessionTokenFromEnv(cli.proxy);
  const connect = (modelKey?: string) => () =>
    withCallSettings(cli.proxy, { sessionToken, modelKey });
  const judge = cli.judge ? connect(cli["judge-model"]) : null;
  return pool(cases, positive("concurrency", cli.concurrency), async (c) => {
    const run = await runLive(c, connect(), judge);
    const state = run.error ? "ERR" : run.fellBack ? "back" : "ok";
    process.stderr.write(`  ${state} ${c.id}\n`);
    return run;
  });
}

async function writeOutputs(runs: EvalRun[], cli: Cli): Promise<void> {
  const report = markdownReport(runs);
  console.log(report);
  if (cli.markdown) await writeFile(cli.markdown, `${report}\n`);
  if (cli.json) await writeFile(cli.json, JSON.stringify(runs, null, 2));
}

function reportErrors(runs: EvalRun[]): void {
  const failed = runs.filter((r) => r.error);
  for (const run of failed) console.log(`error ${run.id}: ${run.error}`);
  if (failed.length) process.exitCode = 1;
}

async function main() {
  const cli = cliOptions();
  structureSettings = structureSettingsFrom(
    cli["structure-model"],
    cli["structure-effort"],
  );
  structureMode = structureModeFrom(cli["structure-mode"]);
  const cases = evalCases(chosenScales(cli.scale), positive("runs", cli.runs));
  const runs = await runAll(cases, cli);
  await writeOutputs(runs, cli);
  reportErrors(runs);
}

if (import.meta.main) {
  await main();
}
