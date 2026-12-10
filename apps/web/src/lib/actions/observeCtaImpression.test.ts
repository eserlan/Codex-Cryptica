/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CTA_IMPRESSION_THRESHOLD,
  createCtaImpressionGuard,
  observeCtaImpression,
  type ObserveCtaImpressionParams,
} from "./observeCtaImpression";

interface FakeObserverInstance {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  trigger: (
    entries: Array<
      Partial<IntersectionObserverEntry> & { isIntersecting: boolean }
    >,
  ) => void;
}

function installFakeIntersectionObserver() {
  const instances: FakeObserverInstance[] = [];
  class FakeIntersectionObserver {
    callback: IntersectionObserverCallback;
    options: IntersectionObserverInit | undefined;
    observe = vi.fn();
    disconnect = vi.fn();
    unobserve = vi.fn();
    takeRecords = vi.fn(() => []);
    root = null;
    rootMargin = "";
    thresholds = [];

    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      this.callback = callback;
      this.options = options;
      const instance: FakeObserverInstance = {
        callback,
        options,
        observe: this.observe,
        disconnect: this.disconnect,
        trigger: (entries) => {
          callback(
            entries.map(
              (e) =>
                ({
                  intersectionRatio: e.intersectionRatio ?? 0,
                  ...e,
                }) as IntersectionObserverEntry,
            ),
            this as unknown as IntersectionObserver,
          );
        },
      };
      instances.push(instance);
    }
  }

  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  return instances;
}

function makeParams(
  overrides: Partial<ObserveCtaImpressionParams> = {},
): ObserveCtaImpressionParams {
  return {
    enabled: true,
    resultIdentity: 1,
    generatorType: "star-system",
    placement: "result_actions",
    variant: "near_result_compact",
    onImpression: vi.fn(),
    ...overrides,
  };
}

describe("observeCtaImpression", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("no-ops gracefully when IntersectionObserver is unavailable (SSR/legacy)", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const node = document.createElement("button");
    const params = makeParams();

    const handle = observeCtaImpression(node, params);
    expect(params.onImpression).not.toHaveBeenCalled();
    expect(() => handle.destroy()).not.toThrow();
  });

  it("requires intersection at or above the 0.5 threshold and disconnects once emitted", () => {
    const observers = installFakeIntersectionObserver();
    const node = document.createElement("button");
    const params = makeParams();

    const handle = observeCtaImpression(node, params);
    expect(observers).toHaveLength(1);
    expect(observers[0].options).toEqual({
      threshold: CTA_IMPRESSION_THRESHOLD,
    });
    expect(observers[0].observe).toHaveBeenCalledWith(node);

    // Not intersecting or below threshold -> 0 impressions, stays subscribed
    observers[0].trigger([{ isIntersecting: false, intersectionRatio: 1 }]);
    observers[0].trigger([{ isIntersecting: true, intersectionRatio: 0.49 }]);
    expect(params.onImpression).not.toHaveBeenCalled();
    expect(observers[0].disconnect).not.toHaveBeenCalled();

    // At threshold -> emits once and disconnects immediately
    observers[0].trigger([
      { isIntersecting: true, intersectionRatio: 0.5 },
      { isIntersecting: true, intersectionRatio: 0.9 },
    ]);
    expect(params.onImpression).toHaveBeenCalledTimes(1);
    expect(params.onImpression).toHaveBeenCalledWith({
      generatorType: "star-system",
      placement: "result_actions",
      variant: "near_result_compact",
    });
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);

    // Subsequent callback batches (e.g. scroll out & back in) must never re-emit
    observers[0].trigger([{ isIntersecting: false, intersectionRatio: 0 }]);
    observers[0].trigger([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(params.onImpression).toHaveBeenCalledTimes(1);

    handle.destroy();
  });

  it("deduplicates across updates/remounts for the same result and resets on a new result", () => {
    const observers = installFakeIntersectionObserver();
    const node = document.createElement("button");
    const guard = createCtaImpressionGuard();
    const onImpression = vi.fn();
    const resultA = { title: "Alpha Centauri" };

    const handle1 = observeCtaImpression(
      node,
      makeParams({
        resultIdentity: resultA,
        impressionGuard: guard,
        onImpression,
      }),
    );
    observers[0].trigger([{ isIntersecting: true, intersectionRatio: 0.8 }]);
    expect(onImpression).toHaveBeenCalledTimes(1);

    // Reactive prop update for the same result -> no new observer or emit
    handle1.update(
      makeParams({
        resultIdentity: resultA,
        impressionGuard: guard,
        onImpression,
      }),
    );
    expect(observers).toHaveLength(1);
    expect(onImpression).toHaveBeenCalledTimes(1);

    // Remounting for the exact same result + placement -> still blocked by guard
    handle1.destroy();
    const handle2 = observeCtaImpression(
      node,
      makeParams({
        resultIdentity: resultA,
        impressionGuard: guard,
        onImpression,
      }),
    );
    expect(observers).toHaveLength(1);
    expect(onImpression).toHaveBeenCalledTimes(1);

    // New generated result object -> resets and allows one fresh impression
    const resultB = { title: "Vega Drift" };
    handle2.update(
      makeParams({
        resultIdentity: resultB,
        impressionGuard: guard,
        onImpression,
      }),
    );
    expect(observers).toHaveLength(2);
    observers[1].trigger([{ isIntersecting: true, intersectionRatio: 0.75 }]);
    expect(onImpression).toHaveBeenCalledTimes(2);

    handle2.destroy();
  });

  it("tracks distinct placements separately for the same result and disconnects on destroy", () => {
    const observers = installFakeIntersectionObserver();
    const node = document.createElement("button");
    const guard = createCtaImpressionGuard();
    const onImpression = vi.fn();

    const handle = observeCtaImpression(
      node,
      makeParams({
        resultIdentity: 42,
        placement: "result_actions",
        variant: "near_result_compact",
        impressionGuard: guard,
        onImpression,
      }),
    );
    observers[0].trigger([{ isIntersecting: true, intersectionRatio: 0.6 }]);
    expect(onImpression).toHaveBeenCalledTimes(1);

    handle.update(
      makeParams({
        resultIdentity: 42,
        placement: "benefits_card",
        variant: "benefits_card_compact",
        impressionGuard: guard,
        onImpression,
      }),
    );
    expect(observers).toHaveLength(2);
    expect(observers[1].disconnect).not.toHaveBeenCalled();

    // Unmounting before intersecting disconnects without emitting
    handle.destroy();
    expect(observers[1].disconnect).toHaveBeenCalledTimes(1);
    expect(onImpression).toHaveBeenCalledTimes(1);
  });

  it("never observes when disabled or missing generatorType/resultIdentity", () => {
    const observers = installFakeIntersectionObserver();
    const node = document.createElement("button");

    const h1 = observeCtaImpression(
      node,
      makeParams({ enabled: false, resultIdentity: 1 }),
    );
    const h2 = observeCtaImpression(
      node,
      makeParams({ enabled: true, resultIdentity: null }),
    );
    const h3 = observeCtaImpression(
      node,
      makeParams({ enabled: true, generatorType: "" }),
    );

    expect(observers).toHaveLength(0);
    h1.destroy();
    h2.destroy();
    h3.destroy();
  });
});
