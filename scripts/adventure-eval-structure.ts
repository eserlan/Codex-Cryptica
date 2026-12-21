/**
 * The structure stage in the adventure evaluation (#6119): per-call model
 * settings for the structure call, a copy of each structure reply for replaying
 * against new rules, and the report rows for how the stage went and how much
 * room the final skeletons give the party.
 */
import type { AdventureStructureStats } from "../packages/generator-engine/src/adventure-staged";
import {
  STRUCTURE_STAGE_MODEL,
  type StageModelSettings,
} from "../packages/generator-engine/src/adventure/adventure-structure-stage";
import { proxyComplete, type ProxyComplete } from "./adventure-ab";

/** A proxy client that also keeps the replies to calls sent with settings. */
export type StructureAwareComplete = ProxyComplete & {
  /** Replies to the structure call, in order; "" when the call failed. */
  structureReplies: string[];
};

/**
 * A proxy client that sends per-call settings (reasoningEffort,
 * modelKeyOverride) with that one request. Only the structure stage passes
 * settings, so the replies to those calls are the structure replies.
 */
export function withCallSettings(
  proxy: string,
  options: { sessionToken?: string; modelKey?: string },
  fetcher: typeof fetch = fetch,
): StructureAwareComplete {
  // Read synchronously by the fetcher, before the call's first await.
  let pending: StageModelSettings | undefined;
  const withSettings: typeof fetch = (url, init) =>
    fetcher(
      url,
      pending && typeof init?.body === "string"
        ? {
            ...init,
            body: JSON.stringify({ ...JSON.parse(init.body), ...pending }),
          }
        : init,
    );
  const base = proxyComplete(proxy, withSettings, options);
  const replies: string[] = [];
  const complete = (system: string, message: string, settings?: unknown) => {
    pending = settings as StageModelSettings | undefined;
    const reply = base(system, message);
    pending = undefined;
    if (settings) {
      reply.then(
        (text) => replies.push(text),
        () => replies.push(""),
      );
    }
    return reply;
  };
  for (const key of ["calls", "failures", "models"] as const) {
    Object.defineProperty(complete, key, { get: () => base[key] });
  }
  Object.defineProperty(complete, "structureReplies", { get: () => replies });
  return complete as unknown as StructureAwareComplete;
}

/**
 * How the structure stage makes the plan, from `--structure-mode`: "design"
 * (the model designs it) or "fill" (code builds it, the model words it;
 * #6147). Undefined keeps the engine's default.
 */
export function structureModeFrom(
  value: string | undefined,
): "design" | "fill" | undefined {
  if (value === undefined) return undefined;
  if (value === "design" || value === "fill") return value;
  throw new Error("--structure-mode must be design or fill");
}

/**
 * Settings for the structure call from the command line, with the production
 * setting for whichever flag is missing; undefined keeps the engine's default.
 */
export function structureSettingsFrom(
  model: string | undefined,
  effort: string | undefined,
): StageModelSettings | undefined {
  const given = Object.fromEntries(
    Object.entries({ modelKeyOverride: model, reasoningEffort: effort }).filter(
      ([, value]) => value,
    ),
  );
  return Object.keys(given).length
    ? { ...STRUCTURE_STAGE_MODEL, ...given }
    : undefined;
}

const pct = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "-";
const mean = (xs: number[]) =>
  xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "-";

/** The distinct values, smallest first: "2, 3" when runs had 2 or 3. */
export const spread = (values: readonly number[]): string =>
  [...new Set(values)].sort((a, b) => a - b).join(", ");

/** Report rows for the structure stage; empty when no run reached it. */
export function structureStageRows(
  stages: readonly AdventureStructureStats[],
): Record<string, string> {
  if (!stages.length) return {};
  const shapes = new Map<string, number>();
  for (const st of stages)
    shapes.set(st.shape, (shapes.get(st.shape) ?? 0) + 1);
  const share = (test: (st: AdventureStructureStats) => boolean) =>
    pct(stages.filter(test).length, stages.length);
  const slack = stages.flatMap((st) =>
    st.score.clockSlack === null ? [] : [st.score.clockSlack * 100],
  );
  return {
    "structure: code-built fallback": share((st) => st.source === "built"),
    "structure: code plan, model wording": share(
      (st) => st.source === "filled",
    ),
    "structure: valid before repair": share((st) => st.validBeforeRepair),
    "structure: asked twice": share((st) => st.retried),
    "structure: repairs per run": mean(stages.map((st) => st.repairCount)),
    "structure: premise wording": share((st) => st.premiseText),
    "structure: declared shapes": String(shapes.size),
    "structure: top shape share": pct(
      Math.max(0, ...shapes.values()),
      stages.length,
    ),
    "score: shape fit": share((st) => st.score.shapeFit),
    "score: choice points (mean)": mean(
      stages.map((st) => st.score.choicePoints),
    ),
    "score: clock slack % (mean)": mean(slack),
    "score: side trips (mean)": mean(stages.map((st) => st.score.sideTrips)),
    "score: routes into climax (mean)": mean(
      stages.map((st) => st.score.routesIntoClimax),
    ),
    // Variety across runs (#6147): how many different values appear.
    "variety: route counts seen": spread(
      stages.map((st) => st.score.routesIntoClimax),
    ),
    "variety: side-trip counts seen": spread(
      stages.map((st) => st.score.sideTrips),
    ),
  };
}
