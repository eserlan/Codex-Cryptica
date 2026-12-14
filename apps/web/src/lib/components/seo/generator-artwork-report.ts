import {
  artworkGenreForTheme,
  isArtworkGenre,
  CANDIDATE_WORD_PROTOCOL,
  MAX_CANDIDATE_WORDS,
  generatorDemand,
  type CandidateEntry,
  type GeneratedSubject,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  readyArtworkCatalogue,
  ORIGIN_DEMAND_PROTOCOL,
  type ArtworkCatalogueReadiness,
  type OriginDemand,
} from "@codex/adventure-artwork-engine/demand";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy";
import { featureFlags } from "#lib/stores/feature-flags.svelte";

interface Dependencies {
  enabled: (signal: AbortSignal) => Promise<boolean>;
  catalogue: () => Promise<readonly ArtworkAsset[] | null>;
  /** The catalogue's readiness, with the seed's version. Defaults to hashing the assets. */
  readiness?: () => Promise<ArtworkCatalogueReadiness | null>;
  post: (url: string, init: RequestInit) => Promise<Response>;
  url: () => string;
  wait: (signal: AbortSignal) => Promise<void>;
}

async function retryable(response: Response) {
  if (response.status === 429) return true;
  if (response.status !== 503) return false;
  const data = await response.json();
  return (
    data?.protocolVersion === ORIGIN_DEMAND_PROTOCOL && data.retryable === true
  );
}

interface CandidateReportBatch {
  genre: string;
  candidates?: string[];
  candidateEntries?: CandidateEntry[];
  candidateType?: "npc" | "monster" | "location";
}

function resolveCandidatePayload(batch: CandidateReportBatch) {
  const resolvedGenre = artworkGenreForTheme(batch.genre);
  if (!isArtworkGenre(resolvedGenre)) return null;

  const entries = batch.candidateEntries?.slice(0, MAX_CANDIDATE_WORDS);
  const words = entries
    ? entries.map((entry) => entry.word)
    : (batch.candidates?.slice(0, MAX_CANDIDATE_WORDS) ?? []);
  if (!words.length) return null;

  const base = {
    protocol: CANDIDATE_WORD_PROTOCOL,
    type: batch.candidateType ?? "npc",
    requestedGenre: resolvedGenre,
    words,
  };
  return entries
    ? { ...base, sources: entries.map((entry) => entry.source) }
    : base;
}

export class GeneratorArtworkReporter {
  private readonly runs = new WeakSet<object>();
  constructor(private readonly deps: Dependencies) {}
  async report(
    run: object,
    batch: CandidateReportBatch & { subjects: GeneratedSubject[] },
    signal: AbortSignal,
  ) {
    if (!this.canStartReport(run, batch, signal)) return;
    this.runs.add(run);
    try {
      if (!(await this.deps.enabled(signal))) return;
      await Promise.allSettled([
        this.reportDemand(batch, signal),
        this.reportCandidates(batch, signal),
      ]);
    } catch {
      /* Reporting must never affect the generated document. */
    }
  }
  private canStartReport(
    run: object,
    batch: CandidateReportBatch & { subjects: GeneratedSubject[] },
    signal: AbortSignal,
  ): boolean {
    const candidateCount =
      batch.candidateEntries?.length ?? batch.candidates?.length ?? 0;
    return (
      !this.runs.has(run) &&
      !signal.aborted &&
      (batch.subjects.length > 0 || candidateCount > 0)
    );
  }
  private async reportDemand(
    batch: { genre: string; subjects: GeneratedSubject[] },
    signal: AbortSignal,
  ) {
    if (!batch.subjects.length) return;
    const assets = await this.deps.catalogue();
    if (!assets || signal.aborted) return;
    const readiness = await this.readiness(assets);
    if (signal.aborted) return;
    const rows = generatorDemand(readiness, batch.genre, batch.subjects);
    await Promise.allSettled(rows.map((row) => this.send(row, signal)));
  }
  /**
   * Unknown single words from the model's own cues. One attempt, no retry, and
   * any response is ignored: losing a count is better than counting twice.
   */
  private async reportCandidates(
    batch: CandidateReportBatch,
    signal: AbortSignal,
  ) {
    const payload = resolveCandidatePayload(batch);
    if (!payload || signal.aborted) return;
    if (!(await this.deps.enabled(signal)) || signal.aborted) return;
    await this.deps.post(
      this.deps.url().replace(/\/+$/, "") + "/api/artwork-demand/candidates",
      {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal,
      },
    );
  }
  private async readiness(
    assets: readonly ArtworkAsset[],
  ): Promise<ArtworkCatalogueReadiness> {
    return (
      (await this.deps.readiness?.()) ?? (await readyArtworkCatalogue(assets))
    );
  }
  private async send(row: OriginDemand, signal: AbortSignal) {
    const body = JSON.stringify(row);
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (
        signal.aborted ||
        !(await this.deps.enabled(signal)) ||
        signal.aborted
      )
        return;
      const response = await this.deps.post(
        this.deps.url().replace(/\/+$/, "") + "/api/artwork-demand/v4",
        {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal,
        },
      );
      if (attempt === 3 || signal.aborted || !(await retryable(response)))
        return;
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
 * deliberately ignored: it is deprecated and often switched on by default, so
 * respecting it would silence most reports of anonymous, aggregate counts.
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
  return new GeneratorArtworkReporter({
    enabled: async (signal) => {
      if (!eligible()) return false;
      if (Date.now() - refreshedAt >= 60000) {
        pending ??= featureFlags.refresh(signal).finally(() => {
          pending = undefined;
        });
        if (!(await pending)) return false;
        refreshedAt = Date.now();
      }
      return eligible() && featureFlags.isEnabled("artworkDemandTelemetry");
    },
    catalogue: () => defaultArtworkCatalogue.get(),
    readiness: () => defaultArtworkCatalogue.readiness(),
    url: resolveOracleProxyUrl,
    post: (url, init) => fetch(url, init),
    wait,
  });
}
