import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { collectArtworkDemandPayloads } from "@codex/adventure-artwork-engine";
import {
  ORIGIN_DEMAND_PROTOCOL,
  attributeDemand,
  type ArtworkCatalogueReadiness,
  type OriginDemand,
} from "@codex/adventure-artwork-engine/demand";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";

export interface ArtworkDemandReporterDeps {
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
  resolveProxyUrl?: () => string;
  isOnline?: () => boolean;
  isEnabled?: () => boolean;
  isAllowed?: () => boolean;
  now?: () => number;
}

type DeliveryState =
  | "pending"
  | "acknowledged"
  | "retryable"
  | "rejected"
  | "uncertain"
  | "exhausted";
interface DeliveryEntry {
  controller?: AbortController;
  state: DeliveryState;
  attempts: number;
  retryAt: number;
}

const MAX_SESSIONS = 8;
const MAX_OBSERVATIONS_PER_SESSION = 512;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 60_000;

function acknowledgementState(
  response: Response,
  body: { ok?: boolean; protocolVersion?: number; retryable?: boolean },
): DeliveryState {
  if (body.protocolVersion !== ORIGIN_DEMAND_PROTOCOL) return "uncertain";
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
  private readonly isAllowed: () => boolean;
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
    this.isAllowed =
      deps.isAllowed ??
      (() =>
        typeof navigator === "undefined" ||
        (!navigator.webdriver &&
          !(navigator as Navigator & { globalPrivacyControl?: boolean })
            .globalPrivacyControl));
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
      if (oldest !== undefined) {
        for (const entry of this.sessions.get(oldest)!.values())
          entry.controller?.abort();
        this.sessions.delete(oldest);
      }
    }
    return entries;
  }

  private enqueue(
    entries: Map<string, DeliveryEntry>,
    payload: OriginDemand,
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
    entry.controller = new AbortController();
    entries.set(signature, entry);
    void this.send(entry, payload, baseUrl);
  }

  suspend() {
    for (const entries of this.sessions.values()) {
      for (const entry of entries.values()) {
        if (entry.state === "retryable") entry.state = "exhausted";
        if (entry.state === "pending") {
          entry.state = "uncertain";
          entry.controller?.abort();
        }
      }
    }
  }

  private reportingUrl(disabled?: boolean): string | null {
    try {
      if (disabled || !this.isEnabled() || !this.isAllowed()) {
        this.suspend();
        return null;
      }
      if (!this.isOnline()) return null;
      return this.resolveProxyUrl().replace(/\/+$/, "") || null;
    } catch {
      this.suspend();
      return null;
    }
  }

  reportFromSummary(
    summary: ArtworkCueIndicator | null,
    sessionId: string | null,
    catalogue: ArtworkCatalogueReadiness,
  ): void {
    const baseUrl = this.reportingUrl(summary?.reportingDisabled);
    if (!baseUrl || !sessionId || !summary || catalogue.status !== "ready")
      return;
    const payloads = collectArtworkDemandPayloads(summary, catalogue);
    if (!payloads.length) return;
    const entries = this.sessionEntries(sessionId);
    for (const base of payloads) {
      const payload = encounterDemand(base, catalogue);
      if (payload) this.enqueue(entries, payload, baseUrl);
    }
  }

  private async send(
    entry: DeliveryEntry,
    payload: OriginDemand,
    baseUrl: string,
  ): Promise<void> {
    try {
      if (!this.isAllowed() || !this.isEnabled()) {
        this.suspend();
        return;
      }
      const response = await this.fetchFn(`${baseUrl}/api/artwork-demand/v4`, {
        method: "POST",
        signal: entry.controller?.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      const state = await responseState(response);
      if (entry.controller?.signal.aborted) return;
      entry.state = state;
      if (entry.state === "retryable") {
        if (entry.attempts >= MAX_ATTEMPTS) entry.state = "exhausted";
        else entry.retryAt = this.now() + RETRY_DELAY_MS;
      }
    } catch {
      // A failed fetch can mean the write succeeded but the response was lost.
      // Replaying it would inflate counts; never mark it acknowledged.
      entry.state = "uncertain";
    } finally {
      delete entry.controller;
    }
  }
}

export const artworkDemandReporter = new ArtworkDemandReporter();

function encounterDemand(
  base: Parameters<typeof attributeDemand>[0],
  catalogue: Extract<ArtworkCatalogueReadiness, { status: "ready" }>,
) {
  const asset = base.matchedAssetId
    ? catalogue.publicAssets?.get(base.matchedAssetId)
    : undefined;
  return attributeDemand(base, asset, {
    origin: "adventure",
    signalKind: "encountered",
    requestedGenre: base.genre === "neutral" ? null : base.genre,
  });
}
