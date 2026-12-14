import {
  CANDIDATE_RETENTION_DAYS,
  CANDIDATE_SOURCES,
  MIN_CANDIDATE_DAYS,
  MIN_CANDIDATE_RUNS,
  MIN_STRUCTURED_CANDIDATE_DAYS,
  MIN_STRUCTURED_CANDIDATE_RUNS,
  isCandidateWordShape,
  type CandidateSource,
} from "@codex/adventure-artwork-engine/candidate-words";
import { appendAuditEntry } from "./admin-audit";
import { readJson, type AdminArtworkEnv } from "./admin-artwork";
import { json } from "./cloud-backup-http";

/**
 * Operator view of candidate words (#5885, #5949).
 *
 *   GET /api/admin/artwork/candidates?view=open|ignored|added&environment=all|production|staging&source=all|structured|role|ancestry|visual-cue|unknown
 *   PUT /api/admin/artwork/candidates/decision   { word, decision: "ignored" | "added" | null }
 *
 * Structured candidates (`role`, `ancestry`) surface after
 * MIN_STRUCTURED_CANDIDATE_RUNS runs on MIN_STRUCTURED_CANDIDATE_DAYS distinct
 * UTC days (1 run, 1 day); `visual-cue` and `unknown` candidates surface after
 * MIN_CANDIDATE_RUNS runs on MIN_CANDIDATE_DAYS distinct UTC days (5 runs, 2
 * distinct UTC days). The threshold is enforced in SQL, so a sub-threshold word
 * never reaches this code.
 */

const MAX_WORDS = 200;
const MAX_DECISION_BODY_BYTES = 256;
const DAY_MS = 86_400_000;
const VIEWS = {
  open: "d.decision IS NULL",
  ignored: "d.decision = 'ignored'",
  added: "d.decision = 'added'",
} as const;
const ENVIRONMENTS = ["production", "staging"] as const;
const SOURCE_FILTERS = ["all", "structured", ...CANDIDATE_SOURCES] as const;
const SOURCE_HAVING: Readonly<Record<(typeof SOURCE_FILTERS)[number], string>> =
  {
    all: "",
    structured: " AND source_rank <= 1",
    role: " AND source_rank = 0",
    ancestry: " AND source_rank = 1",
    "visual-cue": " AND source_rank = 2",
    unknown: " AND source_rank = 3",
  };
const SOURCE_BY_RANK: readonly CandidateSource[] = [
  "role",
  "ancestry",
  "visual-cue",
  "unknown",
];
const SOURCE_RANK_SQL = `MIN(CASE w.source
 WHEN 'role' THEN 0
 WHEN 'ancestry' THEN 1
 WHEN 'visual-cue' THEN 2
 ELSE 3
END)`;
const AUDIT_ACTIONS = {
  ignored: "artwork.candidate-ignore",
  added: "artwork.candidate-add",
  reset: "artwork.candidate-reset",
} as const;

interface WordRow {
  word: string;
  runs: number;
  days: number;
  first_seen: string;
  last_seen: string;
  decision: "ignored" | "added" | null;
  source_rank: number;
}
interface SliceRow {
  word: string;
  type: string;
  genre: string;
  environment: string;
  source_rank: number;
  runs: number;
}

const sourceFromRank = (rank: number): CandidateSource =>
  SOURCE_BY_RANK[rank] ?? "unknown";

const fail = (request: Request, message: string, status: number) =>
  json(request, { error: { message } }, status);

export async function handleAdminArtworkCandidates(
  request: Request,
  env: AdminArtworkEnv,
  now: () => Date = () => new Date(),
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return fail(request, "Database unavailable", 500);
  const params = new URL(request.url).searchParams;
  const view = params.get("view") ?? "open";
  const environment = params.get("environment") ?? "all";
  const source = params.get("source") ?? "all";
  if (!(view in VIEWS)) return fail(request, "Invalid view", 400);
  if (environment !== "all" && !ENVIRONMENTS.some((e) => e === environment))
    return fail(request, "Invalid environment", 400);
  if (!SOURCE_FILTERS.some((s) => s === source))
    return fail(request, "Invalid source", 400);
  // The threshold always counts every environment; the filter only picks which
  // qualified words to show and which slices to break them down by.
  const environmentFilter =
    environment === "all" ? "" : " AND w.environment = ?";
  const environmentHaving =
    environment === "all"
      ? ""
      : " AND SUM(CASE WHEN w.environment = ? THEN 1 ELSE 0 END) > 0";
  const environmentBinds = environment === "all" ? [] : [environment];
  const sourceHaving = SOURCE_HAVING[source as (typeof SOURCE_FILTERS)[number]];
  const cutoff = new Date(now().getTime() - CANDIDATE_RETENTION_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);
  try {
    await db
      .prepare("DELETE FROM artwork_candidate_words WHERE day < ?")
      .bind(cutoff)
      .run();
    const words = (
      await db
        .prepare(
          `SELECT w.word AS word, SUM(w.run_count) AS runs, COUNT(DISTINCT w.day) AS days,
 MIN(w.day) AS first_seen, MAX(w.day) AS last_seen, d.decision AS decision,
 ${SOURCE_RANK_SQL} AS source_rank
 FROM artwork_candidate_words w
 LEFT JOIN artwork_candidate_word_decisions d ON d.word = w.word
 WHERE ${VIEWS[view as keyof typeof VIEWS]}
 GROUP BY w.word
 HAVING ((source_rank <= 1 AND runs >= ? AND days >= ?)
  OR (source_rank > 1 AND runs >= ? AND days >= ?))${environmentHaving}${sourceHaving}
 ORDER BY CASE WHEN source_rank <= 1 THEN 0 ELSE 1 END ASC, runs DESC, source_rank ASC, days DESC, w.word ASC
 LIMIT ?`,
        )
        .bind(
          MIN_STRUCTURED_CANDIDATE_RUNS,
          MIN_STRUCTURED_CANDIDATE_DAYS,
          MIN_CANDIDATE_RUNS,
          MIN_CANDIDATE_DAYS,
          ...environmentBinds,
          MAX_WORDS + 1,
        )
        .all<WordRow>()
    ).results;
    const page = words.slice(0, MAX_WORDS);
    const slices = page.length
      ? (
          await db
            .prepare(
              `SELECT w.word AS word, w.type AS type, w.genre AS genre,
 w.environment AS environment, ${SOURCE_RANK_SQL} AS source_rank, SUM(w.run_count) AS runs
 FROM artwork_candidate_words w
 WHERE w.word IN (SELECT value FROM json_each(?))${environmentFilter}
 GROUP BY w.word, w.type, w.genre, w.environment
 ORDER BY runs DESC, source_rank ASC`,
            )
            .bind(
              JSON.stringify(page.map((row) => row.word)),
              ...environmentBinds,
            )
            .all<SliceRow>()
        ).results
      : [];
    return json(request, {
      protocol: 1,
      threshold: { minRuns: MIN_CANDIDATE_RUNS, minDays: MIN_CANDIDATE_DAYS },
      structuredThreshold: {
        minRuns: MIN_STRUCTURED_CANDIDATE_RUNS,
        minDays: MIN_STRUCTURED_CANDIDATE_DAYS,
      },
      retentionDays: CANDIDATE_RETENTION_DAYS,
      items: page.map((row) => ({
        word: row.word,
        source: sourceFromRank(row.source_rank),
        runs: row.runs,
        days: row.days,
        firstSeenDay: row.first_seen,
        lastSeenDay: row.last_seen,
        decision: row.decision,
        slices: slices
          .filter((slice) => slice.word === row.word)
          .map(({ type, genre, environment: env, source_rank, runs }) => ({
            type,
            genre,
            environment: env,
            source: sourceFromRank(source_rank),
            runs,
          })),
      })),
      truncated: words.length > MAX_WORDS,
    });
  } catch {
    return fail(request, "Candidate words unavailable", 500);
  }
}

export async function handleAdminArtworkCandidateDecision(
  request: Request,
  env: AdminArtworkEnv,
  now: () => Date = () => new Date(),
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return fail(request, "Database unavailable", 500);
  const body = await readJson(request, MAX_DECISION_BODY_BYTES);
  if ("error" in body)
    return fail(
      request,
      body.error === "too-large" ? "Request too large" : "Invalid request",
      body.error === "too-large" ? 413 : 400,
    );
  const raw = body.value as { word?: unknown; decision?: unknown } | null;
  const decision = raw?.decision;
  if (
    !raw ||
    typeof raw !== "object" ||
    !isCandidateWordShape(raw.word) ||
    (decision !== null && decision !== "ignored" && decision !== "added")
  )
    return fail(request, "Invalid decision", 400);
  const word = raw.word;
  try {
    await (
      decision === null
        ? db
            .prepare(
              "DELETE FROM artwork_candidate_word_decisions WHERE word = ?",
            )
            .bind(word)
        : db
            .prepare(
              `INSERT INTO artwork_candidate_word_decisions (word, decision, decided_at)
 VALUES (?, ?, ?)
 ON CONFLICT(word) DO UPDATE SET decision = excluded.decision, decided_at = excluded.decided_at`,
            )
            .bind(word, decision, now().toISOString())
    ).run();
  } catch {
    return fail(request, "Decision not saved", 500);
  }
  const audited = await appendAuditEntry(env, {
    action: AUDIT_ACTIONS[decision ?? "reset"],
    target: { kind: "artwork", id: `candidate:${word}` },
  });
  return json(
    request,
    audited ? { word, decision } : { word, decision, auditFailed: true },
  );
}
