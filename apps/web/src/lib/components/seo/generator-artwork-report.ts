import {
  artworkGenreForTheme,
  compareMonsterCuePriority,
  hasUnrequestedNpcAncestry,
  isArtworkGenre,
  matchArtworkWithEvidence,
  normalizeArtworkCues,
  normalizeMonsterCue,
  partitionVisualCues,
  type ArtworkAliases,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  APPARENT_AGE_CUE,
  ArtworkGapReportSchema,
  MAX_CATEGORY_CUES,
  type ArtworkGapReport,
  type GapOutcome,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy";
import { featureFlags } from "#lib/stores/feature-flags.svelte";
import type {
  PublicGeneratorBatch,
  PublicGeneratorSubject,
} from "./generator-artwork-subjects";
import {
  abortableWait,
  buildGapReportPayload,
  createBaseSubjectDiagnostic,
  createDisabledTelemetryDiagnostic,
  createRunSkipDiagnostic,
  dispatchGapReport,
  finalizeDiagnosticSnapshot,
  finalizeSubjectEvaluation,
  type ArtworkCueDiagnostic,
  type ArtworkMatchOutcome,
  type ArtworkRawCues,
  type ArtworkSubjectDiagnostic,
} from "./generator-artwork-diagnostics";

export interface ReportMeta {
  slug: string;
  theme?: string;
  raw: ArtworkRawCues;
}

interface Dependencies {
  enabled: (signal: AbortSignal) => Promise<boolean>;
  catalogue: () => Promise<readonly ArtworkAsset[] | null>;
  aliases?: () => Promise<ArtworkAliases | undefined>;
  post: (url: string, init: RequestInit) => Promise<Response>;
  url: () => string;
  wait: (signal: AbortSignal) => Promise<void>;
  inspectEnabled?: () => boolean;
  onDiagnostic?: (snapshot: ArtworkCueDiagnostic) => void;
  resolveDisabledReason?: () => string;
}

function resolveEffectiveCues(
  subject: PublicGeneratorSubject,
  aliases: ArtworkAliases | undefined,
): string[] {
  if (subject.type === "monster") {
    const normalized = [
      ...new Set(
        subject.cues.flatMap((cue) => normalizeMonsterCue(cue, aliases)),
      ),
    ];
    const effective = normalized.length ? normalized : [...subject.cues];
    return [...new Set(effective)].sort(compareMonsterCuePriority).slice(0, 16);
  }
  return normalizeArtworkCues(subject.cues, 16, aliases);
}

type PartitionedCategories = Partial<
  Record<"settingCues" | "moodCues" | "timeCues", readonly string[]>
>;

function collectBoundedCues(
  values: readonly string[],
  seen: Set<string>,
  aliases: ArtworkAliases | undefined,
): string[] {
  if (!values.length) return [];
  // Kept as sent: the aliases would fold it into "adult" and drop it.
  const out = values.includes(APPARENT_AGE_CUE) ? [APPARENT_AGE_CUE] : [];
  for (const cue of normalizeArtworkCues(values, 16, aliases)) {
    if (seen.has(cue)) continue;
    seen.add(cue);
    out.push(cue);
    if (out.length >= MAX_CATEGORY_CUES) break;
  }
  return out;
}

function normalizeSubjectCategories(
  subject: PublicGeneratorSubject,
  requestedCues: readonly string[],
  aliases: ArtworkAliases | undefined,
  extra: PartitionedCategories = {},
) {
  const seen = new Set<string>([
    ...requestedCues,
    ...(subject.type === "npc" ? subject.demographicCues : []),
  ]);
  const featureCues =
    subject.type === "npc"
      ? collectBoundedCues(subject.featureCues ?? [], seen, aliases)
      : [];
  const [settingCues, moodCues, timeCues] = (
    ["settingCues", "moodCues", "timeCues"] as const
  ).map((key) =>
    collectBoundedCues(
      [...(subject[key] ?? []), ...(extra[key] ?? [])],
      seen,
      aliases,
    ),
  ) as [string[], string[], string[]];
  return { featureCues, settingCues, moodCues, timeCues };
}

function partitionLocationGapCues(
  type: PublicGeneratorSubject["type"],
  effectiveCues: string[],
  aliases: ArtworkAliases | undefined,
): { requestedCues: string[]; extra: PartitionedCategories } {
  if (type !== "location") {
    return { requestedCues: effectiveCues, extra: {} };
  }
  const partitioned = partitionVisualCues("location", effectiveCues, aliases);
  if (partitioned.primaryCues.length === 0) {
    return { requestedCues: effectiveCues, extra: {} };
  }
  return {
    requestedCues: partitioned.primaryCues.slice(0, 16),
    extra: {
      settingCues: partitioned.settingCues,
      moodCues: partitioned.moodCues,
      timeCues: partitioned.timeCues,
    },
  };
}

function buildMatchQuery(
  genre: string,
  subject: PublicGeneratorSubject,
  primaryCues: readonly string[],
  categorized: ReturnType<typeof normalizeSubjectCategories>,
): Parameters<typeof matchArtworkWithEvidence>[1] {
  return {
    type: subject.type,
    genre: genre as Parameters<typeof matchArtworkWithEvidence>[1]["genre"],
    primaryCues,
    demographicCues: subject.demographicCues,
    ...(subject.type === "npc" && categorized.featureCues.length
      ? { featureCues: categorized.featureCues }
      : {}),
    ...(categorized.settingCues.length
      ? { settingCues: categorized.settingCues }
      : {}),
    ...(categorized.moodCues.length ? { moodCues: categorized.moodCues } : {}),
    ...(categorized.timeCues.length ? { timeCues: categorized.timeCues } : {}),
    npcIdentity: subject.npcIdentity,
  };
}

function isPartialGapMatch(
  subjectType: PublicGeneratorSubject["type"],
  primaryCues: readonly string[],
  match: NonNullable<ReturnType<typeof matchArtworkWithEvidence>>,
): boolean {
  const { evidence } = match;
  const incompleteIdentity =
    evidence.identityCoverage !== undefined &&
    evidence.identityCoverage !== "not-requested" &&
    evidence.identityCoverage !== "complete";
  if (
    (subjectType !== "npc" && evidence.coverage !== "complete") ||
    (subjectType === "npc" && hasUnrequestedNpcAncestry(evidence)) ||
    evidence.missingPrimary.length > 0 ||
    evidence.missingDemographic.length > 0 ||
    incompleteIdentity
  ) {
    return true;
  }
  if (subjectType === "monster") return false;
  const assetPrimary = new Set(match.asset.primaryCues);
  return primaryCues.some((cue) => !assetPrimary.has(cue));
}

function classifyGapOutcome(
  genre: string,
  subject: PublicGeneratorSubject,
  primaryCues: readonly string[],
  categorized: ReturnType<typeof normalizeSubjectCategories>,
  assets: readonly ArtworkAsset[],
): { outcome: "exact" | GapOutcome; matchedAssetId: string | null } {
  const match = matchArtworkWithEvidence(
    assets,
    buildMatchQuery(genre, subject, primaryCues, categorized),
  );
  if (!match) {
    return { outcome: "missing", matchedAssetId: null };
  }
  if (!match.asset.genres.includes(genre as ArtworkAsset["genres"][number])) {
    return { outcome: "fallback", matchedAssetId: match.asset.id };
  }
  const outcome = isPartialGapMatch(subject.type, primaryCues, match)
    ? "partial"
    : "exact";
  return { outcome, matchedAssetId: match.asset.id };
}

type SubjectEvalInput = Parameters<typeof finalizeSubjectEvaluation>[0];

function parseSubjectReport(
  genre: string,
  evalInput: SubjectEvalInput,
  categorized: ReturnType<typeof normalizeSubjectCategories>,
  captureDiagnostic: boolean,
): { report: ArtworkGapReport | null; diagnostic?: ArtworkSubjectDiagnostic } {
  if (evalInput.outcome === "exact") {
    return {
      report: null,
      diagnostic: captureDiagnostic
        ? finalizeSubjectEvaluation(evalInput)
        : undefined,
    };
  }
  const parsed = ArtworkGapReportSchema.safeParse(
    buildGapReportPayload({
      genre,
      subject: evalInput.subject,
      requestedCues: evalInput.requestedCues,
      categorized,
      matchedAssetId: evalInput.matchedAssetId,
      outcome: evalInput.outcome,
    }),
  );
  return {
    report: parsed.success ? parsed.data : null,
    diagnostic: captureDiagnostic
      ? finalizeSubjectEvaluation({
          ...evalInput,
          ...(parsed.success ? {} : { issues: parsed.error.issues }),
        })
      : undefined,
  };
}

function evaluateGapSubject(
  genre: string,
  subject: PublicGeneratorSubject,
  assets: readonly ArtworkAsset[],
  aliases: ArtworkAliases | undefined,
  captureDiagnostic: boolean,
): { report: ArtworkGapReport | null; diagnostic?: ArtworkSubjectDiagnostic } {
  const base = captureDiagnostic
    ? createBaseSubjectDiagnostic(subject)
    : undefined;
  if (!isArtworkGenre(genre) || subject.cues.length === 0) {
    return { report: null, diagnostic: base };
  }
  const effectiveCues = resolveEffectiveCues(subject, aliases);
  if (effectiveCues.length === 0) return { report: null, diagnostic: base };
  const { requestedCues, extra } = partitionLocationGapCues(
    subject.type,
    effectiveCues,
    aliases,
  );
  const categorized = normalizeSubjectCategories(
    subject,
    requestedCues,
    aliases,
    extra,
  );
  const { outcome, matchedAssetId } = classifyGapOutcome(
    genre,
    subject,
    requestedCues,
    categorized,
    assets,
  );
  const evalInput: SubjectEvalInput = {
    subject,
    outcome: outcome as ArtworkMatchOutcome,
    matchedAssetId,
    requestedCues,
    demographicCues: subject.type === "npc" ? [...subject.demographicCues] : [],
    ...categorized,
    identityHints: subject.type === "npc" ? subject.identityHints : undefined,
  };
  return parseSubjectReport(genre, evalInput, categorized, captureDiagnostic);
}

type ReportCtx = { slug: string; theme: string; raw: ArtworkRawCues };

export class GeneratorArtworkReporter {
  private readonly runs = new WeakSet<object>();
  constructor(private readonly deps: Dependencies) {}

  async report(
    run: object,
    batch: PublicGeneratorBatch,
    signal: AbortSignal,
    meta?: ReportMeta,
  ) {
    const ctx: ReportCtx = {
      slug: meta?.slug ?? "unknown",
      theme: meta?.theme ?? batch.genre,
      raw: meta?.raw ?? {},
    };
    if (!this.canStartRun(run, batch, signal, ctx)) return;
    this.runs.add(run);
    try {
      await this.executeRun(batch, signal, ctx);
    } catch (err) {
      this.emitUnexpectedError(err, batch, ctx);
    }
  }

  private canStartRun(
    run: object,
    batch: PublicGeneratorBatch,
    signal: AbortSignal,
    ctx: ReportCtx,
  ): boolean {
    if (this.runs.has(run)) {
      this.emitSkip(ctx, batch.genre, "duplicate run");
      return false;
    }
    if (signal.aborted) {
      this.emitSkip(ctx, batch.genre, "aborted");
      return false;
    }
    if (!batch.subjects.some((subject) => subject.cues.length > 0)) {
      this.emitSkip(
        ctx,
        batch.genre,
        "no surviving primary cues",
        batch.subjects.map((subject) => createBaseSubjectDiagnostic(subject)),
      );
      return false;
    }
    return true;
  }

  private resolveEligibleGenre(
    batch: PublicGeneratorBatch,
    signal: AbortSignal,
    inspect: boolean,
    ctx: ReportCtx,
  ): string | null {
    if (signal.aborted) {
      if (inspect) this.emitSkip(ctx, batch.genre, "aborted");
      return null;
    }
    const genre = artworkGenreForTheme(batch.genre);
    if (!isArtworkGenre(genre)) {
      if (inspect) {
        const reason = `unsupported genre (${batch.genre})`;
        this.emitSkip(
          ctx,
          null,
          reason,
          batch.subjects.map((s) => createBaseSubjectDiagnostic(s, reason)),
        );
      }
      return null;
    }
    return genre;
  }

  private async executeRun(
    batch: PublicGeneratorBatch,
    signal: AbortSignal,
    ctx: ReportCtx,
  ) {
    const telemetryEnabled = await this.deps.enabled(signal);
    const inspect = this.deps.inspectEnabled?.() ?? false;
    if (!telemetryEnabled && !inspect) return;
    const genre = this.resolveEligibleGenre(batch, signal, inspect, ctx);
    if (!genre) return;
    const loaded = await this.loadCatalogue(signal, inspect, ctx, genre);
    if (!loaded) return;
    await this.evaluateAndDispatch(
      genre,
      batch,
      loaded,
      signal,
      ctx,
      telemetryEnabled,
      inspect,
    );
  }

  private async evaluateAndDispatch(
    genre: string,
    batch: PublicGeneratorBatch,
    loaded: { assets: readonly ArtworkAsset[]; aliases?: ArtworkAliases },
    signal: AbortSignal,
    ctx: ReportCtx,
    telemetryEnabled: boolean,
    inspect: boolean,
  ) {
    const evaluated = batch.subjects.map((subject) =>
      evaluateGapSubject(
        genre,
        subject,
        loaded.assets,
        loaded.aliases,
        inspect,
      ),
    );
    if (!telemetryEnabled) {
      this.deps.onDiagnostic?.(
        createDisabledTelemetryDiagnostic({
          ...ctx,
          genre,
          subjects: batch.subjects,
          diagnostics: evaluated.map((entry) => entry.diagnostic),
          disabledReason:
            this.deps.resolveDisabledReason?.() ??
            "artworkDemandTelemetry disabled",
        }),
      );
      return;
    }
    const outcomes = await Promise.allSettled(
      evaluated.map((entry) =>
        entry.report
          ? dispatchGapReport(entry.report, signal, this.deps)
          : Promise.resolve(null),
      ),
    );
    if (!inspect) return;
    this.deps.onDiagnostic?.(
      finalizeDiagnosticSnapshot({
        ...ctx,
        genre,
        subjects: batch.subjects,
        diagnostics: evaluated.map((entry) => entry.diagnostic),
        hasReport: evaluated.map((entry) => entry.report !== null),
        outcomes,
      }),
    );
  }

  private emitUnexpectedError(
    err: unknown,
    batch: PublicGeneratorBatch,
    ctx: ReportCtx,
  ) {
    if (!this.deps.inspectEnabled?.()) return;
    const message = err instanceof Error ? err.message : String(err);
    this.deps.onDiagnostic?.(
      createRunSkipDiagnostic({
        ...ctx,
        genre: artworkGenreForTheme(batch.genre) || null,
        reason: `unexpected error: ${message}`,
        postStatus: "failed",
      }),
    );
  }

  private emitSkip(
    ctx: ReportCtx,
    genre: string | null,
    reason: string,
    subjects: readonly ArtworkSubjectDiagnostic[] = [],
  ) {
    if (!this.deps.inspectEnabled?.()) return;
    this.deps.onDiagnostic?.(
      createRunSkipDiagnostic({ ...ctx, genre, subjects, reason }),
    );
  }

  private async loadCatalogue(
    signal: AbortSignal,
    inspect: boolean,
    ctx: ReportCtx,
    genre: string,
  ): Promise<{
    assets: readonly ArtworkAsset[];
    aliases?: ArtworkAliases;
  } | null> {
    let assets: readonly ArtworkAsset[] | null = null;
    try {
      assets = await this.deps.catalogue();
    } catch {
      /* Handled below as unavailable when inspecting. */
    }
    if (signal.aborted) {
      if (inspect) this.emitSkip(ctx, genre, "aborted");
      return null;
    }
    if (!assets) {
      if (inspect) this.emitSkip(ctx, genre, "catalogue unavailable");
      return null;
    }
    return {
      assets,
      aliases: this.deps.aliases ? await this.deps.aliases() : undefined,
    };
  }
}

const origins = new Set([
  "https://codexcryptica.com",
  "https://www.codexcryptica.com",
  "https://staging.codexcryptica.com",
  "https://staging.codex-cryptica.pages.dev",
]);

type ReportingClient = Pick<Navigator, "onLine" | "webdriver"> & {
  globalPrivacyControl?: boolean;
};

/** Returns specific reasons why reporting is disallowed on this client/origin. */
export function getReportingBlockReasons(
  client: ReportingClient,
  origin: string,
): string[] {
  const reasons: string[] = [];
  if (!origins.has(origin))
    reasons.push(`origin not allowed (${origin || "unknown"})`);
  if (!client.onLine) reasons.push("offline");
  if (client.webdriver) reasons.push("webdriver");
  if (client.globalPrivacyControl) reasons.push("GPC");
  return reasons;
}

/**
 * Global Privacy Control is the opt-out honoured here. Do Not Track is
 * deliberately ignored.
 */
export function reportingAllowed(client: ReportingClient, origin: string) {
  return getReportingBlockReasons(client, origin).length === 0;
}

export function browserReporter(options?: {
  onDiagnostic?: (snapshot: ArtworkCueDiagnostic) => void;
}) {
  let refreshedAt = 0;
  let pending: Promise<boolean> | undefined;
  let lastDisabledReason = "artworkDemandTelemetry disabled";
  const checkEligible = () => {
    const reasons = getReportingBlockReasons(navigator, location.origin);
    if (reasons.length > 0) {
      lastDisabledReason = `reportingAllowed false (${reasons.join(", ")})`;
      return false;
    }
    return true;
  };
  const ensureFlags = async (signal: AbortSignal) => {
    if (!checkEligible()) return false;
    if (Date.now() - refreshedAt >= 60000) {
      pending ??= featureFlags.refresh(signal).finally(() => {
        pending = undefined;
      });
      if (!(await pending)) {
        lastDisabledReason = "feature flags refresh failed";
        return false;
      }
      refreshedAt = Date.now();
    }
    return checkEligible();
  };
  return new GeneratorArtworkReporter({
    enabled: async (signal) => {
      if (!(await ensureFlags(signal))) return false;
      if (!featureFlags.isEnabled("artworkDemandTelemetry")) {
        lastDisabledReason = "artworkDemandTelemetry disabled";
        return false;
      }
      return true;
    },
    catalogue: () => defaultArtworkCatalogue.get(),
    aliases: () => defaultArtworkCatalogue.getAliases(),
    url: resolveOracleProxyUrl,
    post: (url, init) => fetch(url, init),
    wait: abortableWait,
    inspectEnabled: () => featureFlags.isEnabled("artworkCueInspector"),
    onDiagnostic: options?.onDiagnostic,
    resolveDisabledReason: () => lastDisabledReason,
  });
}
