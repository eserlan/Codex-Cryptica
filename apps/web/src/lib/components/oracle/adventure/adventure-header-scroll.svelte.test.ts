/** @vitest-environment jsdom */

import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AdventureHeaderScroll,
  CONTENT_CHANGE_SETTLE_MS,
  HEADER_HIDE_THRESHOLD_PX,
  HEADER_MIN_REMAINING_SCROLL_PX,
  HEADER_NO_TRAP_OVERFLOW_PX,
  HEADER_SHOW_THRESHOLD_PX,
  HEADER_TOP_RESTORE_PX,
  HEADER_TRANSITION_MS,
  PROGRAMMATIC_MAX_MS,
  PROGRAMMATIC_SETTLE_MS,
  RESIZE_SETTLE_MS,
  type AdventureHeaderScrollOptions,
} from "./adventure-header-scroll.svelte.js";

const disposers: Array<() => void> = [];

afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

interface TestHarness {
  controller: AdventureHeaderScroll;
  viewport: HTMLElement;
  collapseWrap: HTMLElement;
  header: HTMLElement;
  options: AdventureHeaderScrollOptions;
  setOptions: (patch: Partial<AdventureHeaderScrollOptions>) => void;
  setMetrics: (metrics: {
    scrollTop?: number;
    scrollHeight?: number;
    clientHeight?: number;
    headerHeight?: number;
  }) => void;
  getScrollTop: () => number;
  scrollToTop: (top: number) => void;
  triggerResizeObserver: () => void;
  advanceTime: (ms: number) => void;
  flushFrame: (advanceMs?: number) => void;
  pendingFrameCount: () => number;
  observerObserve: ReturnType<typeof vi.fn>;
  observerDisconnect: ReturnType<typeof vi.fn>;
  dispose: () => void;
}

function setup({
  reducedMotion = true,
  scrollHeight = 900,
  clientHeight = 500,
  scrollTop = 0,
  headerHeight = 60,
  initialOptions = {},
}: {
  reducedMotion?: boolean;
  scrollHeight?: number;
  clientHeight?: number;
  scrollTop?: number;
  headerHeight?: number;
  initialOptions?: Partial<AdventureHeaderScrollOptions>;
} = {}): TestHarness {
  let nowMs = 1_000;
  let nextFrameId = 1;
  const frames = new Map<number, FrameRequestCallback>();
  let nextTimerId = 1;
  const timers = new Map<number, { cb: () => void; runAt: number }>();
  let resizeCallback: ResizeObserverCallback | null = null;
  const observerObserve = vi.fn();
  const observerDisconnect = vi.fn();

  let currentScrollHeight = scrollHeight;
  let currentBaseClientHeight = clientHeight;
  let currentScrollTop = scrollTop;
  let currentHeaderHeight = headerHeight;

  const viewport = document.createElement("main");
  viewport.tabIndex = -1;
  const collapseWrap = document.createElement("div");
  const header = document.createElement("header");
  const exitBtn = document.createElement("button");
  header.append(exitBtn);
  collapseWrap.append(header);
  document.body.append(collapseWrap, viewport);

  const effectiveClientHeight = () => {
    const heightStr = collapseWrap.style.height;
    if (heightStr.endsWith("px")) {
      const h = Number.parseFloat(heightStr);
      if (Number.isFinite(h)) {
        return currentBaseClientHeight + (currentHeaderHeight - h);
      }
    }
    return currentBaseClientHeight;
  };

  Object.defineProperty(viewport, "scrollHeight", {
    configurable: true,
    get: () => currentScrollHeight,
  });
  Object.defineProperty(viewport, "clientHeight", {
    configurable: true,
    get: effectiveClientHeight,
  });
  Object.defineProperty(viewport, "scrollTop", {
    configurable: true,
    get: () => currentScrollTop,
    set: (value: number) => {
      currentScrollTop = value;
    },
  });
  Object.defineProperty(header, "offsetHeight", {
    configurable: true,
    get: () => currentHeaderHeight,
  });
  header.getBoundingClientRect = () =>
    ({
      height: currentHeaderHeight,
      width: 390,
      top: 0,
      left: 0,
      bottom: currentHeaderHeight,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  const state = $state<{ opts: AdventureHeaderScrollOptions }>({
    opts: {
      enabled: true,
      sessionId: "adv-1",
      forceVisible: false,
      paused: false,
      contentVersion: "0:ready::0::0",
      keyboardVersion: "0:844:0:0",
      ...initialOptions,
    },
  });

  let controller!: AdventureHeaderScroll;
  const dispose = $effect.root(() => {
    controller = new AdventureHeaderScroll(() => state.opts, {
      prefersReducedMotion: () => reducedMotion,
      requestFrame: (cb) => {
        const id = nextFrameId++;
        frames.set(id, cb);
        return id;
      },
      cancelFrame: (id) => {
        frames.delete(id);
      },
      now: () => nowMs,
      setTimer: (cb, ms) => {
        const id = nextTimerId++;
        timers.set(id, { cb, runAt: nowMs + ms });
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: (id) => {
        timers.delete(id as unknown as number);
      },
      createResizeObserver: (cb) => {
        resizeCallback = cb;
        return { observe: observerObserve, disconnect: observerDisconnect };
      },
    });
  });
  disposers.push(dispose);

  controller.viewportElement = viewport;
  controller.collapseWrapElement = collapseWrap;
  controller.headerElement = header;
  flushSync();

  const advanceTime = (ms: number) => {
    nowMs += ms;
    for (const [id, timer] of [...timers.entries()]) {
      if (timer.runAt <= nowMs) {
        timers.delete(id);
        timer.cb();
      }
    }
  };

  return {
    controller,
    viewport,
    collapseWrap,
    header,
    get options() {
      return state.opts;
    },
    setOptions: (patch) => {
      Object.assign(state.opts, patch);
      flushSync();
    },
    setMetrics: (metrics) => {
      if (metrics.scrollHeight !== undefined) {
        currentScrollHeight = metrics.scrollHeight;
      }
      if (metrics.clientHeight !== undefined) {
        currentBaseClientHeight = metrics.clientHeight;
      }
      if (metrics.scrollTop !== undefined) {
        currentScrollTop = metrics.scrollTop;
      }
      if (metrics.headerHeight !== undefined) {
        currentHeaderHeight = metrics.headerHeight;
      }
    },
    getScrollTop: () => currentScrollTop,
    scrollToTop: (top: number) => {
      currentScrollTop = top;
      viewport.dispatchEvent(new Event("scroll"));
    },
    triggerResizeObserver: () => {
      resizeCallback?.([], {} as ResizeObserver);
    },
    advanceTime,
    flushFrame: (advanceMs = 0) => {
      if (advanceMs > 0) nowMs += advanceMs;
      const queued = [...frames.entries()];
      frames.clear();
      for (const [, cb] of queued) {
        cb(nowMs);
      }
    },
    pendingFrameCount: () => frames.size,
    observerObserve,
    observerDisconnect,
    dispose,
  };
}

describe("AdventureHeaderScroll", () => {
  it("hides after deliberate downward scroll past threshold and top guard with exact scroll compensation", () => {
    const h = setup({ headerHeight: 60, scrollHeight: 900, clientHeight: 500 });

    // Below minHideTop (60 + 8 + 8 = 76) stays visible
    h.scrollToTop(30);
    h.scrollToTop(60);
    expect(h.controller.collapsed).toBe(false);

    // Deliberate downward scroll past minHideTop and threshold hides and compensates -60px
    h.scrollToTop(120);
    expect(h.controller.collapsed).toBe(true);
    expect(h.collapseWrap.style.height).toBe("0px");
    expect(h.controller.heightStyle).toBe("0px");
    expect(h.getScrollTop()).toBe(60);
  });

  it("keeps header visible for short transcripts", () => {
    const headerHeight = 60;
    const clientHeight = 500;
    const minOverflow = headerHeight + HEADER_MIN_REMAINING_SCROLL_PX;
    const h = setup({
      headerHeight,
      clientHeight,
      scrollHeight: clientHeight + minOverflow - 1,
    });

    h.scrollToTop(100);
    h.scrollToTop(minOverflow - 1);
    expect(h.controller.collapsed).toBe(false);
    expect(h.collapseWrap.style.height).toBe("");
  });

  it("restores on upward scroll past show threshold and preserves reading position", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    h.scrollToTop(200);
    expect(h.controller.collapsed).toBe(true);
    expect(h.getScrollTop()).toBe(140);

    // Small upward scroll below threshold stays hidden
    h.scrollToTop(140 - (HEADER_SHOW_THRESHOLD_PX - 1));
    expect(h.controller.collapsed).toBe(true);

    // Crossing the show threshold restores and compensates +60px
    h.scrollToTop(140 - HEADER_SHOW_THRESHOLD_PX);
    expect(h.controller.collapsed).toBe(false);
    expect(h.collapseWrap.style.height).toBe("");
    expect(h.getScrollTop()).toBe(140 - HEADER_SHOW_THRESHOLD_PX + 60);
  });

  it("restores at the top without pushing scrollTop down", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    h.scrollToTop(180);
    expect(h.controller.collapsed).toBe(true);

    // Jump straight near the top (< show threshold delta? No, move close via resize/direct)
    h.setMetrics({ scrollTop: HEADER_TOP_RESTORE_PX });
    h.scrollToTop(HEADER_TOP_RESTORE_PX);
    expect(h.controller.collapsed).toBe(false);
    expect(h.getScrollTop()).toBe(HEADER_TOP_RESTORE_PX);
  });

  it("ignores rapid direction jitter and elastic overscroll bounce", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    h.scrollToTop(90);
    expect(h.controller.collapsed).toBe(true);
    expect(h.getScrollTop()).toBe(30);

    // Elastic negative bounce clamps to 0 -> wait, move to mid first
    h.scrollToTop(30);
    h.scrollToTop(50);
    h.scrollToTop(40); // -10 (< 24)
    h.scrollToTop(60); // +20
    h.scrollToTop(45); // -15 (< 24)
    expect(h.controller.collapsed).toBe(true);

    // Elastic overscroll past maxScroll at bottom does not produce false upward bounce
    h.scrollToTop(520); // clamped to maxScroll 440
    h.scrollToTop(440); // clamped delta = 0
    expect(h.controller.collapsed).toBe(true);
    expect(h.getScrollTop()).toBe(440);
  });

  it("clamps scrollTop cleanly at the bottom without double subtraction", () => {
    const h = setup({ headerHeight: 60, scrollHeight: 900, clientHeight: 500 });
    // maxScroll before hide = 400; scroll straight to bottom
    h.scrollToTop(400);
    expect(h.controller.collapsed).toBe(true);
    // maxScroll after hide = 900 - 560 = 340
    expect(h.getScrollTop()).toBe(340);

    // Restore near bottom via focusin; scrollTop grows back to 400 without clamping loss
    h.controller.handleHeaderFocusIn();
    expect(h.controller.collapsed).toBe(false);
    expect(h.getScrollTop()).toBe(400);
  });

  it("animates smoothly with cubic ease-out and handles mid-animation reversal", () => {
    const h = setup({
      reducedMotion: false,
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });

    h.scrollToTop(200);
    expect(h.controller.collapsed).toBe(true);
    expect(h.controller.animating).toBe(true);
    expect(h.pendingFrameCount()).toBe(1);

    // Halfway frame
    h.flushFrame(HEADER_TRANSITION_MS / 2);
    const midHeight = h.controller.heightPx;
    expect(midHeight).not.toBeNull();
    expect(midHeight!).toBeGreaterThan(0);
    expect(midHeight!).toBeLessThan(60);
    expect(h.getScrollTop()).toBeCloseTo(200 - (60 - midHeight!), 4);

    // Reverse mid-animation via focus restore
    h.controller.handleHeaderFocusIn();
    expect(h.controller.collapsed).toBe(false);
    expect(h.controller.animating).toBe(true);

    // Complete expansion
    h.flushFrame(HEADER_TRANSITION_MS);
    expect(h.controller.animating).toBe(false);
    expect(h.controller.heightPx).toBeNull();
    expect(h.collapseWrap.style.height).toBe("");
    expect(h.getScrollTop()).toBeCloseTo(200, 4);
  });

  it("snaps in a single step under reduced motion", () => {
    const h = setup({
      reducedMotion: true,
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);
    expect(h.controller.animating).toBe(false);
    expect(h.pendingFrameCount()).toBe(0);
    expect(h.collapseWrap.style.height).toBe("0px");
    expect(h.getScrollTop()).toBe(90);
  });

  it("ignores programmatic scroll until scrollend, arrival, timeout, or user input", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });

    // Already at target: no suppression armed
    h.controller.markProgrammaticScroll(0, "smooth");
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);

    // Reset visible and test smooth programmatic scroll suppression
    h.controller.reveal({ preserveTop: true });
    h.scrollToTop(0);
    h.controller.markProgrammaticScroll(500, "smooth");
    h.scrollToTop(200);
    expect(h.controller.collapsed).toBe(false);
    // Arrival clears suppression
    h.scrollToTop(500);
    expect(h.controller.collapsed).toBe(false);

    // Now user scrolls up -> restores nothing, scrolls down from 0 -> hides again
    h.scrollToTop(0);
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);

    // Scrollend clears programmatic suppression
    h.controller.reveal({ preserveTop: true });
    h.scrollToTop(0);
    h.controller.markProgrammaticScroll(400, "smooth");
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(false);
    h.viewport.dispatchEvent(new Event("scrollend"));
    h.scrollToTop(250);
    expect(h.controller.collapsed).toBe(true);

    // User input clears programmatic suppression immediately
    h.controller.reveal({ preserveTop: true });
    h.scrollToTop(0);
    h.controller.markProgrammaticScroll(400, "smooth");
    h.viewport.dispatchEvent(new Event("touchstart"));
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);

    // Smooth scrolling remains suppressed after the old settle window while
    // native scroll events are still advancing toward the target.
    h.controller.reveal({ preserveTop: true });
    h.scrollToTop(0);
    h.controller.markProgrammaticScroll(500, "smooth");
    h.advanceTime(PROGRAMMATIC_SETTLE_MS);
    h.scrollToTop(350);
    h.scrollToTop(400);
    expect(h.controller.collapsed).toBe(false);
    // The safety cap eventually releases suppression if scrollend/arrival
    // never fires.
    h.advanceTime(PROGRAMMATIC_MAX_MS - PROGRAMMATIC_SETTLE_MS);
    h.scrollToTop(450);
    h.scrollToTop(500);
    expect(h.controller.collapsed).toBe(true);

    // Max duration safety cap
    h.controller.reveal({ preserveTop: true });
    h.scrollToTop(0);
    h.controller.markProgrammaticScroll(400, "smooth");
    h.advanceTime(PROGRAMMATIC_MAX_MS);
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);
  });

  it("ignores arriving content and keyboard/resize events and restores when unscrollable", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });

    // Content arrival suppresses hide
    h.setOptions({ contentVersion: "1:generating::12::0" });
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(false);
    h.advanceTime(CONTENT_CHANGE_SETTLE_MS);
    h.scrollToTop(250);
    expect(h.controller.collapsed).toBe(true);

    // Content arrival while hidden does not reveal
    h.setOptions({ contentVersion: "2:ready::0::0" });
    h.scrollToTop(100);
    expect(h.controller.collapsed).toBe(true);

    // Keyboard resize suppresses hide/show
    h.setOptions({ keyboardVersion: "1:500:0:344" });
    h.scrollToTop(20);
    expect(h.controller.collapsed).toBe(true);
    h.advanceTime(RESIZE_SETTLE_MS);

    // ResizeObserver clientHeight change suppresses scroll trigger
    h.setMetrics({ clientHeight: 400 });
    h.triggerResizeObserver();
    h.scrollToTop(0);
    expect(h.controller.collapsed).toBe(true);

    // No-trap safety: shrinking overflow below threshold restores header immediately
    h.setMetrics({
      clientHeight: 900 - HEADER_NO_TRAP_OVERFLOW_PX,
      scrollHeight: 900,
    });
    h.triggerResizeObserver();
    expect(h.controller.collapsed).toBe(false);
  });

  it("respects forceVisible, paused, hasOpenOverlay, and moves focus out of collapsing header", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
      initialOptions: {
        hasOpenOverlay: () => overlayOpen,
      },
    });
    let overlayOpen = false;

    const headerButton = h.header.querySelector("button")!;
    headerButton.focus();
    expect(document.activeElement).toBe(headerButton);

    // Hiding moves focus from header to viewport without stealing elsewhere
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);
    expect(document.activeElement).toBe(h.viewport);

    // forceVisible restores and prevents hiding
    h.setOptions({ forceVisible: true });
    expect(h.controller.collapsed).toBe(false);
    h.scrollToTop(300);
    expect(h.controller.collapsed).toBe(false);

    h.setOptions({ forceVisible: false });
    h.scrollToTop(400);
    expect(h.controller.collapsed).toBe(true);

    // paused freezes state
    h.setOptions({ paused: true });
    h.scrollToTop(100);
    expect(h.controller.collapsed).toBe(true);
    h.setOptions({ paused: false });

    // hasOpenOverlay freezes state
    overlayOpen = true;
    h.scrollToTop(50);
    expect(h.controller.collapsed).toBe(true);
    overlayOpen = false;

    // header focus restores immediately
    h.controller.handleHeaderFocusIn();
    expect(h.controller.collapsed).toBe(false);

    // Does not steal focus from non-header element (e.g. composer)
    const composer = document.createElement("textarea");
    document.body.append(composer);
    composer.focus();
    h.scrollToTop(200);
    expect(h.controller.collapsed).toBe(true);
    expect(document.activeElement).toBe(composer);
  });

  it("resets on session switch, disable, and cleans up listeners on dispose", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(true);

    h.setOptions({ sessionId: "adv-2" });
    expect(h.controller.collapsed).toBe(false);
    expect(h.collapseWrap.style.height).toBe("");

    h.scrollToTop(300);
    expect(h.controller.collapsed).toBe(true);

    h.setOptions({ enabled: false });
    expect(h.controller.collapsed).toBe(false);
    h.scrollToTop(400);
    expect(h.controller.collapsed).toBe(false);

    // Re-enable, hide, dispose -> no crash and removes scroll reaction
    h.setOptions({ enabled: true });
    h.scrollToTop(250);
    h.dispose();
    h.scrollToTop(0);
    expect(h.controller.collapsed).toBe(false);
  });

  it("does not clear programmatic suppression on keydown inside form controls", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
    });
    const select = document.createElement("select");
    h.viewport.append(select);
    h.controller.markProgrammaticScroll(400, "smooth");
    select.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(false);

    // Real viewport keydown clears suppression
    h.viewport.dispatchEvent(
      new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
    );
    h.scrollToTop(250);
    expect(h.controller.collapsed).toBe(true);
  });

  it("respects HEADER_HIDE_THRESHOLD_PX before hiding when starting scrolled past minHideTop", () => {
    const h = setup({
      headerHeight: 60,
      scrollHeight: 1200,
      clientHeight: 500,
      scrollTop: 200,
    });
    h.scrollToTop(200 + (HEADER_HIDE_THRESHOLD_PX - 1));
    expect(h.controller.collapsed).toBe(false);
    h.scrollToTop(200 + HEADER_HIDE_THRESHOLD_PX);
    expect(h.controller.collapsed).toBe(true);
  });

  it("does not cancel animation, clear programmatic suppression, or recreate ResizeObserver when unrelated options change", () => {
    const h = setup({
      reducedMotion: false,
      headerHeight: 60,
      scrollHeight: 1000,
      clientHeight: 500,
      initialOptions: { paused: true },
    });
    expect(h.observerObserve).toHaveBeenCalledTimes(1);
    expect(h.observerDisconnect).not.toHaveBeenCalled();

    // Start programmatic suppression and flip paused -> false
    h.controller.markProgrammaticScroll(400, "smooth");
    h.setOptions({ paused: false });
    expect(h.observerObserve).toHaveBeenCalledTimes(1);
    expect(h.observerDisconnect).not.toHaveBeenCalled();
    // Suppression stayed active so arriving programmatic scroll does not hide
    h.scrollToTop(150);
    expect(h.controller.collapsed).toBe(false);

    // Clear suppression, start animated hide, then toggle paused/contentVersion/keyboardVersion mid-animation
    h.viewport.dispatchEvent(new Event("scrollend"));
    h.scrollToTop(250);
    expect(h.controller.animating).toBe(true);
    expect(h.pendingFrameCount()).toBe(1);

    h.setOptions({ paused: true });
    h.setOptions({ paused: false });
    h.setOptions({ contentVersion: "1:generating::10::0" });
    h.setOptions({ keyboardVersion: "1:500:0:344" });

    expect(h.controller.animating).toBe(true);
    expect(h.pendingFrameCount()).toBe(1);
    expect(h.observerObserve).toHaveBeenCalledTimes(1);
    expect(h.observerDisconnect).not.toHaveBeenCalled();

    h.flushFrame(HEADER_TRANSITION_MS);
    expect(h.controller.animating).toBe(false);
    expect(h.collapseWrap.style.height).toBe("0px");
  });
});
