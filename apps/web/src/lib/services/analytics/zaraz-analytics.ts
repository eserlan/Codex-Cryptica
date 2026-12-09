/**
 * Cloudflare Zaraz event tracking (#1796).
 *
 * Fails silently by design: tracking must never be able to block generation,
 * saving, or navigation, and must be a no-op when Zaraz isn't loaded/blocked
 * (ad blockers, consent tools, local dev). Every event is merged with
 * whatever attribution (see attribution.ts) is currently on record.
 *
 * Scope: wired only from the (marketing) route group — see
 * (marketing)/+layout.svelte. Never called from anywhere inside the actual
 * app; see the module docstring on generator-save-tracking.ts for why.
 *
 * `initCodexAnalyticsBridge()` additionally fulfills the forwarding hook
 * onboarding-funnel.ts already documents and calls
 * (`window.__codexAnalytics.track`) — but since that bridge is only ever
 * defined here, on marketing pages, onboarding-funnel events (which only
 * fire from inside the actual app) never reach Zaraz through it. Nothing
 * needs to change there; this is just picking up an already-designed,
 * previously-unfulfilled extension point.
 */

import { attributionStore } from "./attribution";

interface ZarazLike {
  track: (eventName: string, properties?: Record<string, unknown>) => void;
}

export type PublicGeneratorAction =
  | "save_to_codex"
  | "copy"
  | "open_codex"
  | "reroll";

export type PublicGeneratorCtaPlacement =
  | "result_actions"
  | "benefits_card"
  | "draft_actions"
  | "session_hub";

export type PublicGeneratorCtaVariant =
  | "near_result_compact"
  | "benefits_card_compact"
  | "inline_save"
  | "hub_batch";

export interface PublicGeneratorCtaMetadata {
  placement: PublicGeneratorCtaPlacement;
  variant: PublicGeneratorCtaVariant;
}

export interface PublicGeneratorCtaImpressionInput extends PublicGeneratorCtaMetadata {
  generatorType: string;
}

function flatAcquisitionProperties(
  attribution: ReturnType<typeof attributionStore.getLatestTouch>,
): Record<string, string> {
  if (typeof attribution?.landing_path !== "string") return {};

  if (
    attribution.channel === "ai_referral" &&
    typeof attribution.provider === "string" &&
    typeof attribution.source === "string"
  ) {
    return {
      acquisition_channel: attribution.channel,
      acquisition_provider: attribution.provider,
      acquisition_source: attribution.source,
      acquisition_landing_path: attribution.landing_path,
    };
  }

  if (
    attribution.channel === "organic_search" &&
    typeof attribution.search_engine === "string"
  ) {
    return {
      acquisition_channel: attribution.channel,
      acquisition_search_engine: attribution.search_engine,
      acquisition_landing_path: attribution.landing_path,
    };
  }

  return {};
}

/** Tracks a public-generator action without coupling UI code to Zaraz. */
export function trackPublicGeneratorAction(
  action: PublicGeneratorAction,
  properties: Record<string, unknown> = {},
  win: any = typeof window !== "undefined" ? window : undefined,
): void {
  trackEvent("public_generator_action_clicked", { ...properties, action }, win);
}

/**
 * Tracks a viewport impression for an eligible explicit-success public
 * generator CTA. Content-free by contract: emits only low-cardinality
 * generator_type, placement, and variant.
 */
export function trackPublicGeneratorCtaImpression(
  input: PublicGeneratorCtaImpressionInput,
  win: any = typeof window !== "undefined" ? window : undefined,
): void {
  trackEvent(
    "public_generator_cta_impression",
    {
      generator_type: input.generatorType,
      placement: input.placement,
      variant: input.variant,
    },
    win,
  );
}

function getZaraz(win: any): ZarazLike | undefined {
  return win?.zaraz;
}

/**
 * Emits a Zaraz custom event, merged with current attribution. No-ops
 * silently when `window.zaraz` isn't present or throws.
 */
export function trackEvent(
  name: string,
  properties: Record<string, unknown> = {},
  win: any = typeof window !== "undefined" ? window : undefined,
): void {
  try {
    const zaraz = getZaraz(win);
    if (!zaraz || typeof zaraz.track !== "function") return;

    const firstTouch = attributionStore.getFirstTouch();
    const latestTouch = attributionStore.getLatestTouch();
    const acquisitionTouch =
      latestTouch?.channel === "organic_search"
        ? attributionStore.getSessionTouch()
        : latestTouch;

    zaraz.track(name, {
      ...properties,
      ...(firstTouch ? { first_touch: firstTouch } : {}),
      ...(latestTouch ? { latest_touch: latestTouch } : {}),
      ...flatAcquisitionProperties(acquisitionTouch),
    });
  } catch {
    // tracking must never break the page
  }
}

let bridgeInitialized = false;

/**
 * Defines `window.__codexAnalytics.track`, the forwarding hook
 * onboarding-funnel.ts already calls. Idempotent — safe to call more than
 * once (e.g. HMR, re-mount).
 */
export function initCodexAnalyticsBridge(
  win: any = typeof window !== "undefined" ? window : undefined,
): void {
  if (!win || bridgeInitialized) return;
  try {
    win.__codexAnalytics = {
      ...(win.__codexAnalytics ?? {}),
      track: (eventName: string, payload?: Record<string, unknown>) =>
        trackEvent(eventName, payload, win),
    };
    bridgeInitialized = true;
  } catch {
    // never let analytics wiring break the app
  }
}

/**
 * Resets the bridge-initialized guard and, when a window-like object is
 * given (or the real `window` is available), removes the
 * `__codexAnalytics.track` hook from it. Used both by tests and by the
 * marketing layout's teardown when navigating away from the (marketing)
 * route group, so the hook doesn't outlive the pages it's scoped to — see
 * the module docstring's "nothing inside the app is ever tracked" boundary.
 */
export function resetCodexAnalyticsBridge(
  win: any = typeof window !== "undefined" ? window : undefined,
): void {
  bridgeInitialized = false;
  try {
    if (win?.__codexAnalytics) {
      delete win.__codexAnalytics.track;
    }
  } catch {
    // never let analytics wiring break the app
  }
}
