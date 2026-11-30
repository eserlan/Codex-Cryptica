import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { type ArtworkAssessment } from "@codex/adventure-artwork-engine";
import {
  ARTWORK_MATCHER_VERSION,
  effectiveResolutionStatus,
  isCatalogueVersion,
  isDemandGenre,
  type ArtworkCatalogueReadiness,
  type ArtworkDemandGenre,
} from "@codex/adventure-artwork-engine/demand";
import {
  CLASSIFIED_DEMAND_PROTOCOL,
  assessmentFields,
  classifiedPublicCues,
  isReportableArtworkOutcome,
  validClassifiedDemand,
  type ClassifiedArtworkDemand,
} from "@codex/adventure-artwork-engine/demand";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";

export interface ArtworkDemandReporterDeps {
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
  resolveProxyUrl?: () => string;
  isOnline?: () => boolean;
  isEnabled?: () => boolean;
  now?: () => number;
}

type ReadyCatalogue = Extract<ArtworkCatalogueReadiness, { status: "ready" }>;
type ReportSlot = {
  cues: readonly string[];
  demographicCues?: readonly string[];
  match: string | null;
  settingCues?: readonly string[];
  assessment?: ArtworkAssessment;
};
type DeliveryState =
  | "pending"
  | "acknowledged"
  | "retryable"
  | "rejected"
  | "uncertain"
  | "exhausted";
interface DeliveryEntry {
  state: DeliveryState;
  attempts: number;
  retryAt: number;
}

const MAX_SESSIONS = 8;
const MAX_OBSERVATIONS_PER_SESSION = 512;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 60_000;

function normalizeMatch(
  match: string | null,
  catalogue: ReadyCatalogue,
): string | null | undefined {
  if (match === null) return null;
  if (match.startsWith("vault:") || match.startsWith("snapshot:"))
    return "vault-custom";
  if (catalogue.publicAssetIds.has(match)) return match;
  return undefined; // Invalid/private ID: abstain, do not transform it into a miss.
}

function buildPayload(
  type: ClassifiedArtworkDemand["type"],
  genre: ArtworkDemandGenre,
  slot: ReportSlot,
  catalogue: ReadyCatalogue,
): ClassifiedArtworkDemand | null {
  const assessment = slot.assessment;
  if (!assessment || !isReportableArtworkOutcome(assessment.outcome))
    return null;
  const matchedAssetId = normalizeMatch(slot.match, catalogue);
  if (matchedAssetId === undefined) return null;
  const knownCues = classifiedPublicCues(type, [
    ...slot.cues,
    ...(slot.settingCues ?? []),
  ]);
  const demographicCues = classifiedPublicCues(
    type,
    slot.demographicCues,
    true,
  );
  const payload: ClassifiedArtworkDemand = {
    type,
    genre,
    knownCues,
    demographicCues,
    unmappedCues: [],
    matchedAssetId,
    catalogueVersion: catalogue.catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: effectiveResolutionStatus(matchedAssetId),
    ...assessmentFields(assessment),
  };
  const asset = matchedAssetId
    ? catalogue.publicAssets?.get(matchedAssetId)
    : undefined;
  return validClassifiedDemand(payload, asset) ? payload : null;
}

function getSlots(summary: ArtworkCueIndicator): Array<{
  type: ClassifiedArtworkDemand["type"];
  slot: ReportSlot | null | undefined;
}> {
  return [
    { type: "location", slot: summary.place },
    { type: "scene", slot: summary.scene },
    { type: "atmosphere", slot: summary.atmosphere },
    ...summary.npcs.map((slot) => ({ type: "npc" as const, slot })),
    ...(summary.monsters ?? []).map((slot) => ({
      type: "monster" as const,
      slot,
    })),
  ];
}

function acknowledgementState(
  response: Response,
  body: { ok?: boolean; protocolVersion?: number; retryable?: boolean },
): DeliveryState {
  if (body.protocolVersion !== CLASSIFIED_DEMAND_PROTOCOL) return "uncertain";
  if (response.ok && body.ok === true) return "acknowledged";
  return response.status === 503 && body.retryable === true
    ? "retryable"
    : "uncertain";
}

async function responseState(response: Response): Promise<DeliveryState> {
  if (response.status === 429) return "retryable"; // Worker rate limit precedes writes.
  if (response.status >= 400 && response.status < 500) return "rejected";
  try {
    return acknowledgementState(response, await response.json());
  } catch {
    return "uncertain";
  }
}

/**
 * Counts anonymous observations, not people. Bounded, in-memory dedup across
 * recent sessions; no durable IDs/outbox or retries of potentially committed writes.
 */
export class ArtworkDemandReporter {
  private readonly sessions = new Map<string, Map<string, DeliveryEntry>>();
  private readonly fetchFn: NonNullable<ArtworkDemandReporterDeps["fetchFn"]>;
  private readonly resolveProxyUrl: () => string;
  private readonly isOnline: () => boolean;
  private readonly isEnabled: () => boolean;
  private readonly now: () => number;

  constructor(deps: ArtworkDemandReporterDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init));
    this.resolveProxyUrl = deps.resolveProxyUrl ?? resolveOracleProxyUrl;
    this.isOnline =
      deps.isOnline ??
      (() => typeof navigator === "undefined" || navigator.onLine);
    this.isEnabled =
      deps.isEnabled ??
      (() => featureFlags.isEnabled("artworkDemandTelemetry"));
    this.now = deps.now ?? Date.now;
  }

  get deliveryCounts(): Record<DeliveryState, number> {
    const counts: Record<DeliveryState, number> = {
      pending: 0,
      acknowledged: 0,
      retryable: 0,
      rejected: 0,
      uncertain: 0,
      exhausted: 0,
    };
    for (const entries of this.sessions.values()) {
      for (const entry of entries.values()) counts[entry.state]++;
    }
    return counts;
  }

  private sessionEntries(sessionId: string): Map<string, DeliveryEntry> {
    const entries =
      this.sessions.get(sessionId) ?? new Map<string, DeliveryEntry>();
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, entries);
    if (this.sessions.size > MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest !== undefined) this.sessions.delete(oldest);
    }
    return entries;
  }

  private enqueue(
    entries: Map<string, DeliveryEntry>,
    payload: ClassifiedArtworkDemand,
    baseUrl: string,
  ): void {
    const signature = JSON.stringify(payload);
    const existing = entries.get(signature);
    if (existing) {
      if (existing.state !== "retryable" || existing.retryAt > this.now())
        return;
    } else if (entries.size >= MAX_OBSERVATIONS_PER_SESSION) return;
    const entry: DeliveryEntry = existing ?? {
      state: "pending",
      attempts: 0,
      retryAt: 0,
    };
    entry.state = "pending";
    entry.attempts++;
    entries.set(signature, entry);
    void this.send(entry, payload, baseUrl);
  }

  private reportingUrl(): string | null {
    try {
      if (!this.isEnabled() || !this.isOnline()) return null;
      return this.resolveProxyUrl().replace(/\/+$/, "") || null;
    } catch {
      return null;
    }
  }

  private reportSlots(
    summary: ArtworkCueIndicator,
    genre: ArtworkDemandGenre,
    catalogue: ReadyCatalogue,
    entries: Map<string, DeliveryEntry>,
    baseUrl: string,
  ): void {
    for (const { type, slot } of getSlots(summary)) {
      if (!slot) continue;
      if (!slot.assessment) continue;
      const resolution = buildPayload(
        type,
        genre,
        {
          ...slot,
          assessment: { ...slot.assessment, displayStatus: "not-observed" },
        },
        catalogue,
      );
      if (resolution) this.enqueue(entries, resolution, baseUrl);
      if (
        slot.assessment.displayStatus === "loaded" ||
        slot.assessment.displayStatus === "failed"
      ) {
        const display = buildPayload(type, genre, slot, catalogue);
        if (display) this.enqueue(entries, display, baseUrl);
      }
    }
  }

  reportFromSummary(
    summary: ArtworkCueIndicator | null,
    sessionId: string | null,
    catalogue: ArtworkCatalogueReadiness,
  ): void {
    if (
      !sessionId ||
      !summary ||
      summary.reportingDisabled ||
      catalogue.status !== "ready"
    )
      return;
    if (
      !isCatalogueVersion(catalogue.catalogueVersion) ||
      !isDemandGenre(summary.genre)
    )
      return;
    const baseUrl = this.reportingUrl();
    if (!baseUrl) return;
    this.reportSlots(
      summary,
      summary.genre,
      catalogue,
      this.sessionEntries(sessionId),
      baseUrl,
    );
  }

  private async send(
    entry: DeliveryEntry,
    payload: ClassifiedArtworkDemand,
    baseUrl: string,
  ): Promise<void> {
    try {
      const response = await this.fetchFn(`${baseUrl}/api/artwork-demand/v3`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      entry.state = await responseState(response);
      if (entry.state === "retryable") {
        if (entry.attempts >= MAX_ATTEMPTS) entry.state = "exhausted";
        else entry.retryAt = this.now() + RETRY_DELAY_MS;
      }
    } catch {
      // A failed fetch can mean the write succeeded but the response was lost.
      // Replaying it would inflate counts; never mark it acknowledged.
      entry.state = "uncertain";
    }
  }
}

export const artworkDemandReporter = new ArtworkDemandReporter();
