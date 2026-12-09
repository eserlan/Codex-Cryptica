import type {
  PublicGeneratorCtaImpressionInput,
  PublicGeneratorCtaPlacement,
  PublicGeneratorCtaVariant,
} from "#lib/services/analytics/zaraz-analytics.js";

export const CTA_IMPRESSION_THRESHOLD = 0.5;

export interface CtaImpressionGuard {
  has: (key: string) => boolean;
  mark: (key: string) => void;
}

/**
 * Per-card deduplication store so remounting or scrolling a CTA element back
 * into view never emits a second impression for the same result and placement.
 */
export function createCtaImpressionGuard(): CtaImpressionGuard {
  const seen = new Set<string>();
  return {
    has: (key) => seen.has(key),
    mark: (key) => {
      seen.add(key);
    },
  };
}

export interface ObserveCtaImpressionParams {
  enabled: boolean;
  /**
   * Internal in-memory identity for deduplication (sequence number or result
   * object reference). Never included in any analytics payload.
   */
  resultIdentity: object | number | string | null | undefined;
  generatorType: string;
  placement: PublicGeneratorCtaPlacement;
  variant: PublicGeneratorCtaVariant;
  impressionGuard?: CtaImpressionGuard;
  onImpression: (input: PublicGeneratorCtaImpressionInput) => void;
}

const objectIdentities = new WeakMap<object, number>();
let nextObjectIdentity = 1;

function resolveIdentityToken(
  identity: object | number | string | null | undefined,
): string | null {
  if (identity === null || identity === undefined) return null;
  if (typeof identity === "object") {
    let token = objectIdentities.get(identity);
    if (token === undefined) {
      token = nextObjectIdentity++;
      objectIdentities.set(identity, token);
    }
    return `obj:${token}`;
  }
  return `val:${identity}`;
}

function buildDedupeKey(
  params: ObserveCtaImpressionParams | null | undefined,
): string | null {
  if (!params || !params.enabled || !params.generatorType) return null;
  const token = resolveIdentityToken(params.resultIdentity);
  if (!token) return null;
  return `${token}:${params.generatorType}:${params.placement}`;
}

function isIntersectingAboveThreshold(
  entry: IntersectionObserverEntry,
): boolean {
  return (
    entry.isIntersecting && entry.intersectionRatio >= CTA_IMPRESSION_THRESHOLD
  );
}

/**
 * Svelte action that emits at most one CTA impression per
 * `(resultIdentity, generatorType, placement)` when the element actually
 * enters the viewport at or above `CTA_IMPRESSION_THRESHOLD`.
 * No-ops gracefully when `IntersectionObserver` is unavailable (SSR/legacy).
 */
export function observeCtaImpression(
  node: HTMLElement,
  params: ObserveCtaImpressionParams,
) {
  let current: ObserveCtaImpressionParams | null = params;
  const localSeen = new Set<string>();
  let observer: IntersectionObserver | null = null;
  let observedKey: string | null = null;

  function disconnect() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    observedKey = null;
  }

  function hasBeenEmitted(key: string, guard?: CtaImpressionGuard): boolean {
    return localSeen.has(key) || (guard?.has(key) ?? false);
  }

  function sync() {
    const nextKey = buildDedupeKey(current);
    if (
      !nextKey ||
      !current ||
      hasBeenEmitted(nextKey, current.impressionGuard)
    ) {
      disconnect();
      return;
    }
    if (observer && observedKey === nextKey) return;

    disconnect();
    if (typeof IntersectionObserver !== "function") return;

    observedKey = nextKey;
    const activeObserver = new IntersectionObserver(
      (entries, obs) => {
        if (!entries.some(isIntersectingAboveThreshold)) return;
        const liveKey = buildDedupeKey(current);
        if (
          !current ||
          liveKey !== nextKey ||
          hasBeenEmitted(nextKey, current.impressionGuard)
        ) {
          obs.disconnect();
          if (observer === activeObserver) {
            observer = null;
            observedKey = null;
          }
          return;
        }
        localSeen.add(nextKey);
        current.impressionGuard?.mark(nextKey);
        obs.disconnect();
        if (observer === activeObserver) {
          observer = null;
          observedKey = null;
        }
        current.onImpression({
          generatorType: current.generatorType,
          placement: current.placement,
          variant: current.variant,
        });
      },
      { threshold: CTA_IMPRESSION_THRESHOLD },
    );

    if (!hasBeenEmitted(nextKey, current.impressionGuard)) {
      observer = activeObserver;
      activeObserver.observe(node);
    }
  }

  sync();

  return {
    update(next: ObserveCtaImpressionParams) {
      current = next;
      sync();
    },
    destroy() {
      current = null;
      disconnect();
    },
  };
}
