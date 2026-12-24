import {
  artworkGenreForTheme,
  compareMonsterCuePriority,
  isArtworkGenre,
  matchArtworkWithEvidence,
  normalizeArtworkCues,
  normalizeMonsterCue,
  partitionVisualCues,
  type ArtworkAliases,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  ArtworkGapReportSchema,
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

interface Dependencies {
  enabled: (signal: AbortSignal) => Promise<boolean>;
  catalogue: () => Promise<readonly ArtworkAsset[] | null>;
  aliases?: () => Promise<ArtworkAliases | undefined>;
  post: (url: string, init: RequestInit) => Promise<Response>;
  url: () => string;
  wait: (signal: AbortSignal) => Promise<void>;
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

const CATEGORY_MAX = 4;

type PartitionedCategories = Partial<
  Record<"settingCues" | "moodCues" | "timeCues", readonly string[]>
>;

function collectBoundedCues(
  values: readonly string[],
  seen: Set<string>,
  aliases: ArtworkAliases | undefined,
): string[] {
  if (!values.length) return [];
  const out: string[] = [];
  for (const cue of normalizeArtworkCues(values, 16, aliases)) {
    if (seen.has(cue)) continue;
    seen.add(cue);
    out.push(cue);
    if (out.length >= CATEGORY_MAX) break;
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

function buildGapReport(
  genre: string,
  subject: PublicGeneratorSubject,
  assets: readonly ArtworkAsset[],
  aliases?: ArtworkAliases,
): ArtworkGapReport | null {
  if (!isArtworkGenre(genre) || subject.cues.length === 0) return null;
  const effectiveCues = resolveEffectiveCues(subject, aliases);
  if (effectiveCues.length === 0) return null;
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
  if (outcome === "exact") return null;

  const raw: Record<string, unknown> = {
    genre,
    type: subject.type,
    requestedCues,
    ...categorized,
    matchedAssetId,
    outcome,
    ...(subject.type === "npc" && subject.demographicCues.length > 0
      ? { demographicCues: subject.demographicCues }
      : {}),
    ...(subject.type === "npc" && subject.identityHints !== undefined
      ? { identityHints: subject.identityHints }
      : {}),
  };

  const parsed = ArtworkGapReportSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export class GeneratorArtworkReporter {
  private readonly runs = new WeakSet<object>();
  constructor(private readonly deps: Dependencies) {}

  async report(run: object, batch: PublicGeneratorBatch, signal: AbortSignal) {
    if (!this.canStartReport(run, batch, signal)) return;
    this.runs.add(run);
    try {
      if (!(await this.deps.enabled(signal)) || signal.aborted) return;
      const genre = artworkGenreForTheme(batch.genre);
      if (!isArtworkGenre(genre)) return;
      const [assets, aliases] = await Promise.all([
        this.deps.catalogue(),
        this.deps.aliases ? this.deps.aliases() : Promise.resolve(undefined),
      ]);
      if (!assets || signal.aborted) return;
      const reports = batch.subjects
        .map((subject) => buildGapReport(genre, subject, assets, aliases))
        .filter((row): row is ArtworkGapReport => row !== null);
      if (!reports.length) return;
      await Promise.allSettled(reports.map((row) => this.send(row, signal)));
    } catch {
      /* Reporting must never affect the generated document. */
    }
  }

  private canStartReport(
    run: object,
    batch: PublicGeneratorBatch,
    signal: AbortSignal,
  ): boolean {
    return (
      !this.runs.has(run) &&
      !signal.aborted &&
      batch.subjects.some((subject) => subject.cues.length > 0)
    );
  }

  private async send(row: ArtworkGapReport, signal: AbortSignal) {
    const endpoint = this.deps.url().replace(/\/+$/, "") + "/api/artwork-gaps";
    const body = JSON.stringify(row);
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (
        signal.aborted ||
        !(await this.deps.enabled(signal)) ||
        signal.aborted
      )
        return;
      const response = await this.deps.post(endpoint, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal,
      });
      const retryable = response.status === 429 || response.status === 503;
      if (attempt === 3 || signal.aborted || !retryable) return;
      await this.deps.wait(signal);
    }
  }
}

function wait(signal: AbortSignal) {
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

const origins = new Set([
  "https://codexcryptica.com",
  "https://www.codexcryptica.com",
  "https://staging.codexcryptica.com",
  "https://staging.codex-cryptica.pages.dev",
]);

type ReportingClient = Pick<Navigator, "onLine" | "webdriver"> & {
  globalPrivacyControl?: boolean;
};

/**
 * Global Privacy Control is the opt-out honoured here. Do Not Track is
 * deliberately ignored.
 */
export function reportingAllowed(client: ReportingClient, origin: string) {
  return (
    origins.has(origin) &&
    client.onLine &&
    !client.webdriver &&
    !client.globalPrivacyControl
  );
}

function eligible() {
  return reportingAllowed(navigator, location.origin);
}

export function browserReporter() {
  let refreshedAt = 0;
  let pending: Promise<boolean> | undefined;
  const ensureFlags = async (signal: AbortSignal) => {
    if (!eligible()) return false;
    if (Date.now() - refreshedAt >= 60000) {
      pending ??= featureFlags.refresh(signal).finally(() => {
        pending = undefined;
      });
      if (!(await pending)) return false;
      refreshedAt = Date.now();
    }
    return eligible();
  };
  return new GeneratorArtworkReporter({
    enabled: async (signal) =>
      (await ensureFlags(signal)) &&
      featureFlags.isEnabled("artworkDemandTelemetry"),
    catalogue: () => defaultArtworkCatalogue.get(),
    aliases: () => defaultArtworkCatalogue.getAliases(),
    url: resolveOracleProxyUrl,
    post: (url, init) => fetch(url, init),
    wait,
  });
}
