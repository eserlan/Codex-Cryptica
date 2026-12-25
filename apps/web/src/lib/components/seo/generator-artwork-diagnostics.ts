import type {
  ArtworkGapReport,
  IdentityHints,
} from "@codex/adventure-artwork-engine/gaps-contract";
import type { VisualCueGroups } from "generator-engine/public-generator-types";
import type {
  PublicGeneratorSubject,
  PublicSubjectType,
} from "./generator-artwork-subjects";

export type ArtworkPostStatus = "pending" | "sent" | "skipped" | "failed";
export type ArtworkMatchOutcome = "exact" | "partial" | "missing" | "fallback";

export interface ArtworkRawCues {
  visualCues?: readonly string[];
  visualCueGroups?: VisualCueGroups;
  coverLocation?: string;
}

export interface ArtworkSubjectDiagnostic {
  type: PublicSubjectType;
  survivingCues: readonly string[];
  survivingDemographicCues: readonly string[];
  survivingFeatureCues: readonly string[];
  survivingSettingCues: readonly string[];
  survivingMoodCues: readonly string[];
  survivingTimeCues: readonly string[];
  outcome?: ArtworkMatchOutcome;
  matchedAssetId?: string | null;
  requestedCues?: readonly string[];
  demographicCues?: readonly string[];
  featureCues?: readonly string[];
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  identityHints?: IdentityHints;
  postStatus: ArtworkPostStatus;
  postReason: string;
  httpStatus?: number;
  attempts?: number;
}

export interface ArtworkCueDiagnostic {
  slug: string;
  theme: string;
  genre: string | null;
  raw: ArtworkRawCues;
  subjects: readonly ArtworkSubjectDiagnostic[];
  postStatus: ArtworkPostStatus;
  postReason: string;
  httpStatus?: number;
  attempts?: number;
}

export const CUE_GROUP_KEYS = [
  "primary",
  "demographics",
  "features",
  "setting",
  "mood",
  "time",
] as const;

function toStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

function toVisualCueGroups(value: unknown): VisualCueGroups | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const groups: VisualCueGroups = {};
  let hasAny = false;
  for (const key of CUE_GROUP_KEYS) {
    const items = toStringArray(record[key]);
    if (items !== undefined) {
      groups[key] = items;
      hasAny = true;
    }
  }
  return hasAny ? groups : undefined;
}

/** Captures raw LLM cue fields from a generator output without mutating it. */
export function extractRawCueSnapshot(output: unknown): ArtworkRawCues {
  if (!output || typeof output !== "object" || Array.isArray(output)) {
    return {};
  }
  const record = output as Record<string, unknown>;
  const visualCues = toStringArray(record.visualCues);
  const visualCueGroups = toVisualCueGroups(record.visualCueGroups);
  const coverLocation =
    typeof record.coverLocation === "string" && record.coverLocation.trim()
      ? record.coverLocation
      : undefined;
  return {
    ...(visualCues !== undefined ? { visualCues } : {}),
    ...(visualCueGroups !== undefined ? { visualCueGroups } : {}),
    ...(coverLocation !== undefined ? { coverLocation } : {}),
  };
}

/** Formats Zod validation issues into a compact human-readable string. */
export function formatSchemaIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string {
  if (!issues.length) return "unknown validation issue";
  return issues
    .map((issue) => {
      const path = issue.path.length
        ? issue.path.map(String).join(".")
        : "payload";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

function resolveAggregatePostStatus(
  subjects: readonly ArtworkSubjectDiagnostic[],
): ArtworkPostStatus {
  if (subjects.some((s) => s.postStatus === "sent")) return "sent";
  if (subjects.some((s) => s.postStatus === "failed")) return "failed";
  if (subjects.some((s) => s.postStatus === "pending")) return "pending";
  return "skipped";
}

function formatAggregateReason(
  subjects: readonly ArtworkSubjectDiagnostic[],
): string {
  const uniqueReasons = [...new Set(subjects.map((s) => s.postReason))];
  if (uniqueReasons.length <= 2) return uniqueReasons.join("; ");
  return `${uniqueReasons.slice(0, 2).join("; ")} (+${uniqueReasons.length - 2} more)`;
}

/** Summarizes run-level POST status and reason across evaluated subjects. */
export function formatPostSummary(
  subjects: readonly ArtworkSubjectDiagnostic[],
): Pick<
  ArtworkCueDiagnostic,
  "postStatus" | "postReason" | "httpStatus" | "attempts"
> {
  if (!subjects.length) {
    return { postStatus: "skipped", postReason: "no surviving primary cues" };
  }
  const postStatus = resolveAggregatePostStatus(subjects);
  const primary =
    subjects.find((s) => s.postStatus === postStatus) ?? subjects[0]!;
  return {
    postStatus,
    postReason:
      subjects.length === 1
        ? primary.postReason
        : formatAggregateReason(subjects),
    ...(primary.httpStatus !== undefined
      ? { httpStatus: primary.httpStatus }
      : {}),
    ...(primary.attempts !== undefined ? { attempts: primary.attempts } : {}),
  };
}

/** Builds an in-memory diagnostic snapshot for a run-level skip or failure. */
export function createRunSkipDiagnostic(input: {
  slug: string;
  theme: string;
  reason: string;
  genre?: string | null;
  raw?: ArtworkRawCues;
  subjects?: readonly ArtworkSubjectDiagnostic[];
  postStatus?: ArtworkPostStatus;
}): ArtworkCueDiagnostic {
  return {
    slug: input.slug,
    theme: input.theme,
    genre: input.genre ?? null,
    raw: input.raw ?? {},
    subjects: input.subjects ?? [],
    postStatus: input.postStatus ?? "skipped",
    postReason: input.reason,
  };
}

/** Creates an initial subject diagnostic preserving surviving projected cues. */
export function createBaseSubjectDiagnostic(
  subject: PublicGeneratorSubject,
  postReason = "no surviving primary cues",
): ArtworkSubjectDiagnostic {
  return {
    type: subject.type,
    survivingCues: [...subject.cues],
    survivingDemographicCues: [...subject.demographicCues],
    survivingFeatureCues: [...(subject.featureCues ?? [])],
    survivingSettingCues: [...(subject.settingCues ?? [])],
    survivingMoodCues: [...(subject.moodCues ?? [])],
    survivingTimeCues: [...(subject.timeCues ?? [])],
    postStatus: "skipped",
    postReason,
  };
}

export interface SendDiagnosticOutcome {
  postStatus: ArtworkPostStatus;
  postReason: string;
  httpStatus?: number;
  attempts?: number;
}

/** Builds a read-only diagnostic snapshot when telemetry sending is disabled. */
export function createDisabledTelemetryDiagnostic(input: {
  slug: string;
  theme: string;
  genre: string;
  raw: ArtworkRawCues;
  subjects: readonly PublicGeneratorSubject[];
  diagnostics: readonly (ArtworkSubjectDiagnostic | undefined)[];
  disabledReason: string;
}): ArtworkCueDiagnostic {
  const subjects = input.subjects.map((subject, idx) => {
    const diag = input.diagnostics[idx];
    if (!diag)
      return createBaseSubjectDiagnostic(subject, input.disabledReason);
    if (
      diag.postReason === "exact match" ||
      diag.postReason === "no surviving primary cues"
    ) {
      return diag;
    }
    return {
      ...diag,
      postStatus: "skipped" as const,
      postReason: input.disabledReason,
    };
  });
  return createRunSkipDiagnostic({
    slug: input.slug,
    theme: input.theme,
    genre: input.genre,
    raw: input.raw,
    subjects,
    reason: input.disabledReason,
  });
}

/** Merges per-subject send results into a final run diagnostic snapshot. */
export function finalizeDiagnosticSnapshot(input: {
  slug: string;
  theme: string;
  genre: string;
  raw: ArtworkRawCues;
  subjects: readonly PublicGeneratorSubject[];
  diagnostics: readonly (ArtworkSubjectDiagnostic | undefined)[];
  hasReport: readonly boolean[];
  outcomes: readonly PromiseSettledResult<SendDiagnosticOutcome | null>[];
}): ArtworkCueDiagnostic {
  const subjects = input.subjects.map((subject, idx) => {
    const diag = input.diagnostics[idx] ?? createBaseSubjectDiagnostic(subject);
    const settled = input.outcomes[idx];
    if (!input.hasReport[idx] || !settled) return diag;
    if (settled.status === "rejected") {
      const msg =
        settled.reason instanceof Error
          ? settled.reason.message
          : String(settled.reason);
      return {
        ...diag,
        postStatus: "failed" as const,
        postReason: `unexpected error: ${msg}`,
      };
    }
    return settled.value ? { ...diag, ...settled.value } : diag;
  });
  return {
    slug: input.slug,
    theme: input.theme,
    genre: input.genre,
    raw: input.raw,
    subjects,
    ...formatPostSummary(subjects),
  };
}

function buildMatchedSubjectDiagnostic(input: {
  subject: PublicGeneratorSubject;
  outcome: ArtworkMatchOutcome;
  matchedAssetId: string | null;
  requestedCues: readonly string[];
  demographicCues: readonly string[];
  featureCues: readonly string[];
  settingCues: readonly string[];
  moodCues: readonly string[];
  timeCues: readonly string[];
  identityHints?: IdentityHints;
}): ArtworkSubjectDiagnostic {
  return {
    ...createBaseSubjectDiagnostic(input.subject),
    outcome: input.outcome,
    matchedAssetId: input.matchedAssetId,
    requestedCues: input.requestedCues,
    demographicCues: input.demographicCues,
    featureCues: input.featureCues,
    settingCues: input.settingCues,
    moodCues: input.moodCues,
    timeCues: input.timeCues,
    ...(input.identityHints !== undefined
      ? { identityHints: input.identityHints }
      : {}),
  };
}

/** Finalizes subject diagnostic state from matcher outcome and Zod parse result. */
export function finalizeSubjectEvaluation(input: {
  subject: PublicGeneratorSubject;
  outcome: ArtworkMatchOutcome;
  matchedAssetId: string | null;
  requestedCues: readonly string[];
  demographicCues: readonly string[];
  featureCues: readonly string[];
  settingCues: readonly string[];
  moodCues: readonly string[];
  timeCues: readonly string[];
  identityHints?: IdentityHints;
  issues?: readonly { path: readonly PropertyKey[]; message: string }[];
}): ArtworkSubjectDiagnostic {
  const base = buildMatchedSubjectDiagnostic(input);
  if (input.outcome === "exact") {
    return { ...base, postStatus: "skipped", postReason: "exact match" };
  }
  if (input.issues) {
    return {
      ...base,
      postStatus: "skipped",
      postReason: `schema validation failed: ${formatSchemaIssues(input.issues)}`,
    };
  }
  return { ...base, postStatus: "pending", postReason: "pending" };
}

/** Assembles the raw gap payload prior to Zod schema validation. */
export function buildGapReportPayload(input: {
  genre: string;
  subject: PublicGeneratorSubject;
  requestedCues: readonly string[];
  categorized: {
    featureCues: readonly string[];
    settingCues: readonly string[];
    moodCues: readonly string[];
    timeCues: readonly string[];
  };
  matchedAssetId: string | null;
  outcome: ArtworkMatchOutcome;
}): Record<string, unknown> {
  const { subject } = input;
  return {
    genre: input.genre,
    type: subject.type,
    requestedCues: input.requestedCues,
    ...input.categorized,
    matchedAssetId: input.matchedAssetId,
    outcome: input.outcome,
    ...(subject.type === "npc" && subject.demographicCues.length > 0
      ? { demographicCues: subject.demographicCues }
      : {}),
    ...(subject.type === "npc" && subject.identityHints !== undefined
      ? { identityHints: subject.identityHints }
      : {}),
  };
}

type GapPostDeps = {
  url: () => string;
  enabled: (signal: AbortSignal) => Promise<boolean>;
  post: (url: string, init: RequestInit) => Promise<Response>;
  wait: (signal: AbortSignal) => Promise<void>;
};

function resolveHttpAttemptOutcome(
  status: number,
  attempt: number,
  aborted: boolean,
): SendDiagnosticOutcome | null {
  const isSuccess = status >= 200 && status < 300;
  const retryable = status === 429 || status === 503;
  if (attempt < 3 && !aborted && retryable) return null;
  if (isSuccess) {
    return {
      postStatus: "sent",
      postReason: `POST sent (HTTP ${status}, attempt ${attempt})`,
      httpStatus: status,
      attempts: attempt,
    };
  }
  if (aborted) {
    return {
      postStatus: "skipped",
      postReason: "aborted",
      httpStatus: status,
      attempts: attempt,
    };
  }
  return {
    postStatus: "failed",
    postReason: `POST failed (HTTP ${status}, attempt ${attempt})`,
    httpStatus: status,
    attempts: attempt,
  };
}

async function attemptGapPost(
  endpoint: string,
  body: string,
  signal: AbortSignal,
  attempt: number,
  deps: GapPostDeps,
): Promise<SendDiagnosticOutcome | null> {
  if (signal.aborted) return { postStatus: "skipped", postReason: "aborted" };
  if (!(await deps.enabled(signal))) {
    return signal.aborted
      ? { postStatus: "skipped", postReason: "aborted" }
      : {
          postStatus: "skipped",
          postReason: `re-check disabled before attempt ${attempt}`,
          attempts: attempt,
        };
  }
  if (signal.aborted) return { postStatus: "skipped", postReason: "aborted" };
  try {
    const response = await deps.post(endpoint, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal,
    });
    return resolveHttpAttemptOutcome(response.status, attempt, signal.aborted);
  } catch (err) {
    if (signal.aborted) {
      return {
        postStatus: "skipped",
        postReason: "aborted",
        attempts: attempt,
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    return {
      postStatus: "failed",
      postReason: `POST failed (network error: ${message}, attempt ${attempt})`,
      attempts: attempt,
    };
  }
}

/** Dispatches one gap report with 429/503 retries and captures diagnostic status. */
export async function dispatchGapReport(
  row: ArtworkGapReport,
  signal: AbortSignal,
  deps: GapPostDeps,
): Promise<SendDiagnosticOutcome> {
  const endpoint = deps.url().replace(/\/+$/, "") + "/api/artwork-gaps";
  const body = JSON.stringify(row);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const outcome = await attemptGapPost(endpoint, body, signal, attempt, deps);
    if (outcome) return outcome;
    await deps.wait(signal);
  }
  return { postStatus: "skipped", postReason: "aborted" };
}

/** Formats identity hints into `"key: value"` display lines. */
export function formatIdentityHints(identityHints?: IdentityHints): string[] {
  if (!identityHints) return [];
  return Object.entries(identityHints).flatMap(([key, value]) =>
    Array.isArray(value) && value.length > 0
      ? [`${key}: ${value.join(", ")}`]
      : typeof value === "string" && value.length > 0
        ? [`${key}: ${value}`]
        : [],
  );
}

function formatCueList(items: readonly string[] | undefined): string {
  return items?.length ? items.join(", ") : "None";
}

/** Formats an in-memory artwork cue diagnostic snapshot for clipboard copy. */
export function formatDiagnosticForCopy(
  diagnostic: ArtworkCueDiagnostic,
): string {
  const lines: string[] = [
    "## Artwork Cue & Signal Diagnostic",
    `- slug: ${diagnostic.slug}`,
    `- theme: ${diagnostic.theme}`,
    `- genre: ${diagnostic.genre ?? "none"}`,
    "",
    "### 1. Raw LLM Cues",
    `- visualCues: ${formatCueList(diagnostic.raw.visualCues)}`,
  ];

  const groupEntries = CUE_GROUP_KEYS.map((key) => ({
    key,
    values: diagnostic.raw.visualCueGroups?.[key] ?? [],
  })).filter((entry) => entry.values.length > 0);

  if (groupEntries.length > 0) {
    lines.push("- visualCueGroups:");
    for (const group of groupEntries) {
      lines.push(`  - ${group.key}: ${formatCueList(group.values)}`);
    }
  } else {
    lines.push("- visualCueGroups: None");
  }

  lines.push(`- coverLocation: ${diagnostic.raw.coverLocation ?? "None"}`);
  lines.push("");
  lines.push("### 2. Surviving Projected Cues (Post-Scrub)");

  if (diagnostic.subjects.length === 0) {
    lines.push("- No projected subjects.");
  } else {
    diagnostic.subjects.forEach((subject, idx) => {
      lines.push(`- Subject #${idx + 1} (${subject.type}):`);
      lines.push(`  - cues: ${formatCueList(subject.survivingCues)}`);
      lines.push(
        `  - demographicCues: ${formatCueList(subject.survivingDemographicCues)}`,
      );
      lines.push(
        `  - featureCues: ${formatCueList(subject.survivingFeatureCues)}`,
      );
      lines.push(
        `  - settingCues: ${formatCueList(subject.survivingSettingCues)}`,
      );
      lines.push(`  - moodCues: ${formatCueList(subject.survivingMoodCues)}`);
      lines.push(`  - timeCues: ${formatCueList(subject.survivingTimeCues)}`);
    });
  }

  lines.push("");
  lines.push("### 3. Matcher Decision");

  if (diagnostic.subjects.length === 0) {
    lines.push(`- Matcher did not run (${diagnostic.postReason}).`);
  } else {
    diagnostic.subjects.forEach((subject, idx) => {
      lines.push(
        `- Subject #${idx + 1} (${subject.type}): outcome=${subject.outcome ?? "not evaluated"} | matchedAssetId=${subject.matchedAssetId ?? "null"}`,
      );
      lines.push(`  - requestedCues: ${formatCueList(subject.requestedCues)}`);
      lines.push(
        `  - demographicCues: ${formatCueList(subject.demographicCues)}`,
      );
      lines.push(`  - featureCues: ${formatCueList(subject.featureCues)}`);
      lines.push(`  - settingCues: ${formatCueList(subject.settingCues)}`);
      lines.push(`  - moodCues: ${formatCueList(subject.moodCues)}`);
      lines.push(`  - timeCues: ${formatCueList(subject.timeCues)}`);
      lines.push(
        `  - identityHints: ${formatCueList(formatIdentityHints(subject.identityHints))}`,
      );
    });
  }

  lines.push("");
  lines.push("### 4. POST /api/artwork-gaps");
  lines.push(`- status: ${diagnostic.postStatus}`);
  if (diagnostic.httpStatus !== undefined) {
    lines.push(`- HTTP: ${diagnostic.httpStatus}`);
  }
  if (diagnostic.attempts !== undefined) {
    lines.push(`- attempts: ${diagnostic.attempts}`);
  }
  lines.push(`- reason: ${diagnostic.postReason}`);

  if (diagnostic.subjects.length > 1) {
    diagnostic.subjects.forEach((subject, idx) => {
      lines.push(
        `- #${idx + 1} (${subject.type}): ${subject.postStatus} — ${subject.postReason}`,
      );
    });
  }

  return lines.join("\n");
}

/** Resolves after 60s or immediately when the signal aborts. */
export function abortableWait(signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, 60000);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}
