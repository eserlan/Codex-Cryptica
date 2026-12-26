/** Asset statuses are planning labels, not words for the page (#6334). */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";

type Json = Record<string, unknown>;

function mapJsonStrings(
  value: unknown,
  transform: (text: string) => string,
  skipKeys?: ReadonlySet<string>,
): unknown {
  if (typeof value === "string") return transform(value);
  if (Array.isArray(value)) {
    return value.map((item) => mapJsonStrings(item, transform, skipKeys));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        skipKeys?.has(k) ? v : mapJsonStrings(v, transform, skipKeys),
      ]),
    );
  }
  return value;
}

/** `part` with "the Essential First Crown" written as "the First Crown" everywhere. */
export function withoutStatusLabels(part: Json, situation: Json): Json {
  const names = asArray(situation.assets)
    .map((a) => text(asRecord(a).name).replace(/^the\s+/i, ""))
    .filter(Boolean)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (names.length === 0) return part;
  const labelled = new RegExp(
    `\\b(?:Essential|Expendable|Optional|Secretly Critical)\\s+(?=(?:${names.join("|")})\\b)`,
    "g",
  );
  return mapJsonStrings(part, (s) => s.replace(labelled, "")) as Json;
}

const META_SKIP_FIELDS = new Set([
  "coldOpen",
  "hiddenTruth",
  "midpointTurn",
  "villainMotive",
  "phase",
  "slot",
  "visualCues",
  "operatesAt",
  "opposes",
  "involves",
  "connectsTo",
  "foundAt",
  "opens",
  "conclusion",
  "gatedBy",
  "pronouns",
  "detailState",
  "id",
  "seed",
  "themeId",
  "genre",
  "archetype",
  "scale",
  "tone",
]);

const META_TERM_RE =
  /\b(?:midpoint\s+turns?|hidden\s+truths?|cold\s+opens?|climax\s+crucibles?|climax\s+set[- ]pieces?|escalation\s+beats?|midpointTurn|hiddenTruth|coldOpen|climaxSetPiece|escalationBeat|initialSituation|primaryObjective|villainMotive)\b/i;

const TRAILING_META_TURN_RE =
  /\s*[;,.]\s*(?:doing so|which|this)\s+(?:triggers?|sets?\s+off|starts?|begins?|launches?)\s+(?:the\s+)?(?:midpoint\s+turn|midpointTurn)\b[^.!?]*(?=[.!?]*\s*$)/gi;

function visitJsonStrings(
  value: unknown,
  path: string,
  onString: (text: string, path: string) => void,
): void {
  if (typeof value === "string") {
    onString(value, path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) =>
      visitJsonStrings(item, `${path}[${i}]`, onString),
    );
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [k, v] of Object.entries(value)) {
    if (!META_SKIP_FIELDS.has(k)) {
      visitJsonStrings(v, path ? `${path}.${k}` : k, onString);
    }
  }
}

/**
 * Soft-check helper: flags internal schema or craft labels leaked into
 * diegetic prose fields, while skipping headings/phases and canonical GM fields.
 */
export function findMetaTermProblems(part: Json, scope = ""): string[] {
  const problems: string[] = [];
  visitJsonStrings(part, "", (value, path) => {
    const match = META_TERM_RE.exec(value);
    if (!match) return;
    const target = path || scope || "text";
    problems.push(
      `${target} uses internal schema label "${match[0]}"; rewrite it as concrete in-world action or consequence without meta-labels`,
    );
  });
  return problems;
}

/**
 * Conservatively strips only trailing trigger clauses such as
 * `"; doing so triggers the midpoint turn."` -> `"."`, preserving
 * mid-sentence meta phrases for retry detection rather than breaking syntax.
 */
export function withoutTrailingMetaTurnClauses(part: Json): Json {
  return mapJsonStrings(
    part,
    (s) => s.replace(TRAILING_META_TURN_RE, ""),
    META_SKIP_FIELDS,
  ) as Json;
}
