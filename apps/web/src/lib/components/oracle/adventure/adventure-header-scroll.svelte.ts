import { untrack } from "svelte";

/** Scroll-header tuning thresholds (CSS pixels / milliseconds). */
export const HEADER_HIDE_THRESHOLD_PX = 36;
export const HEADER_SHOW_THRESHOLD_PX = 24;
export const HEADER_TOP_RESTORE_PX = 8;
export const HEADER_MIN_REMAINING_SCROLL_PX = 96;
const HEADER_MIN_OVERFLOW_FLOOR_PX = 120;
export const HEADER_NO_TRAP_OVERFLOW_PX = 48;
export const HEADER_TRANSITION_MS = 180;
export const PROGRAMMATIC_SETTLE_MS = 350;
const PROGRAMMATIC_AUTO_SETTLE_MS = 80;
export const PROGRAMMATIC_MAX_MS = 800;
export const CONTENT_CHANGE_SETTLE_MS = 150;
export const RESIZE_SETTLE_MS = 250;

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

export interface AdventureHeaderScrollOptions {
  enabled: boolean;
  sessionId: string | null;
  forceVisible: boolean;
  paused: boolean;
  hasOpenOverlay?: () => boolean;
  contentVersion: string;
  keyboardVersion: string;
}

export interface AdventureHeaderScrollDeps {
  prefersReducedMotion?: () => boolean;
  requestFrame?: (cb: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  now?: () => number;
  setTimer?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  createResizeObserver?: (
    cb: ResizeObserverCallback,
  ) => Pick<ResizeObserver, "observe" | "disconnect"> | null;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function defaultPrefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return Boolean(
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
}

function defaultRequestFrame(cb: FrameRequestCallback): number {
  return window.requestAnimationFrame(cb);
}

function defaultCancelFrame(id: number): void {
  window.cancelAnimationFrame(id);
}

function defaultCreateResizeObserver(
  cb: ResizeObserverCallback,
): Pick<ResizeObserver, "observe" | "disconnect"> | null {
  if (typeof ResizeObserver === "undefined") return null;
  return new ResizeObserver(cb);
}

/**
 * Collapses the phone adventure header row on deliberate downward transcript
 * scrolling while preserving reading position via synchronized scrollTop
 * compensation and keeping the location strip pinned above the transcript.
 */
export class AdventureHeaderScroll {
  hidden = $state(false);
  animating = $state(false);
  heightPx = $state<number | null>(null);
  viewportElement = $state<HTMLElement | undefined>(undefined);
  collapseWrapElement = $state<HTMLElement | undefined>(undefined);
  headerElement = $state<HTMLElement | undefined>(undefined);

  private readonly enabled = $derived.by(() => this.getOptions().enabled);
  private readonly sessionId = $derived.by(() => this.getOptions().sessionId);
  private readonly forceVisible = $derived.by(
    () => this.getOptions().forceVisible,
  );
  private readonly contentVersion = $derived.by(
    () => this.getOptions().contentVersion,
  );
  private readonly keyboardVersion = $derived.by(
    () => this.getOptions().keyboardVersion,
  );

  private readonly prefersReducedMotion: () => boolean;
  private readonly requestFrame: (cb: FrameRequestCallback) => number;
  private readonly cancelFrame: (id: number) => void;
  private readonly now: () => number;
  private readonly setTimer: (
    cb: () => void,
    ms: number,
  ) => ReturnType<typeof setTimeout>;
  private readonly clearTimer: (id: ReturnType<typeof setTimeout>) => void;
  private readonly createResizeObserver: (
    cb: ResizeObserverCallback,
  ) => Pick<ResizeObserver, "observe" | "disconnect"> | null;

  private lastScrollTop = 0;
  private lastClientHeight = 0;
  private lastKnownHeaderHeight = 0;
  private downAccum = 0;
  private upAccum = 0;
  private programmaticActive = false;
  private programmaticTarget: number | null = null;
  private programmaticMaxUntil = 0;
  private programmaticTimer: ReturnType<typeof setTimeout> | null = null;
  private contentSuppressUntil = 0;
  private resizeSuppressUntil = 0;
  private rafId: number | null = null;
  private prevSessionId: string | null | undefined = undefined;
  private lastContentVersion: string | null = null;
  private lastKeyboardVersion: string | null = null;

  constructor(
    private readonly getOptions: () => AdventureHeaderScrollOptions,
    deps: AdventureHeaderScrollDeps = {},
  ) {
    this.prefersReducedMotion =
      deps.prefersReducedMotion ?? defaultPrefersReducedMotion;
    this.requestFrame = deps.requestFrame ?? defaultRequestFrame;
    this.cancelFrame = deps.cancelFrame ?? defaultCancelFrame;
    this.now = deps.now ?? (() => Date.now());
    this.setTimer =
      deps.setTimer ?? ((cb, ms) => globalThis.setTimeout(cb, ms));
    this.clearTimer = deps.clearTimer ?? ((id) => globalThis.clearTimeout(id));
    this.createResizeObserver =
      deps.createResizeObserver ?? defaultCreateResizeObserver;

    $effect(() => {
      const enabled = this.enabled;
      const el = this.viewportElement;
      if (!enabled || !el) return;

      this.syncViewportBaseline(el);
      const onScroll = () => this.handleScroll();
      const onScrollEnd = () => this.handleScrollEnd();
      const onUserInput = () => this.handleUserInput();
      const onKeydown = (event: KeyboardEvent) => this.handleKeydown(event);

      el.addEventListener("scroll", onScroll, { passive: true });
      el.addEventListener("scrollend", onScrollEnd, { passive: true });
      el.addEventListener("wheel", onUserInput, { passive: true });
      el.addEventListener("touchstart", onUserInput, { passive: true });
      el.addEventListener("pointerdown", onUserInput, { passive: true });
      el.addEventListener("keydown", onKeydown);

      const observer = this.createResizeObserver(() => {
        if (el.clientHeight !== this.lastClientHeight) {
          this.handleExternalResize();
        }
      });
      observer?.observe(el);

      return () => {
        el.removeEventListener("scroll", onScroll);
        el.removeEventListener("scrollend", onScrollEnd);
        el.removeEventListener("wheel", onUserInput);
        el.removeEventListener("touchstart", onUserInput);
        el.removeEventListener("pointerdown", onUserInput);
        el.removeEventListener("keydown", onKeydown);
        observer?.disconnect();
        this.cancelAnimation();
        this.clearProgrammaticScroll();
      };
    });

    $effect(() => {
      const enabled = this.enabled;
      const sessionId = this.sessionId;
      const sessionChanged =
        this.prevSessionId !== undefined && this.prevSessionId !== sessionId;
      this.prevSessionId = sessionId;
      if (!enabled || sessionChanged) {
        untrack(() => this.resetState());
      }
    });

    $effect(() => {
      const enabled = this.enabled;
      const forceVisible = this.forceVisible;
      if (!enabled || !forceVisible) return;
      untrack(() => {
        this.resetAccumulators();
        if (this.hidden) {
          this.setHidden(false, { preserveTop: this.isNearTop() });
        }
      });
    });

    $effect(() => {
      const enabled = this.enabled;
      const contentVersion = this.contentVersion;
      const previous = this.lastContentVersion;
      this.lastContentVersion = contentVersion;
      if (!enabled || previous === null || previous === contentVersion) return;
      untrack(() => {
        this.resetAccumulators();
        this.contentSuppressUntil = this.now() + CONTENT_CHANGE_SETTLE_MS;
      });
    });

    $effect(() => {
      const enabled = this.enabled;
      const keyboardVersion = this.keyboardVersion;
      const previous = this.lastKeyboardVersion;
      this.lastKeyboardVersion = keyboardVersion;
      if (!enabled || previous === null || previous === keyboardVersion) return;
      untrack(() => this.handleExternalResize());
    });
  }

  get collapsed(): boolean {
    return this.enabled && this.hidden;
  }

  get heightStyle(): string | undefined {
    return this.enabled && this.heightPx !== null
      ? `${this.heightPx}px`
      : undefined;
  }

  markProgrammaticScroll = (
    targetTop?: number,
    behavior: ScrollBehavior = "smooth",
  ): void => {
    const el = this.viewportElement;
    if (!el || !this.enabled) return;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const currentTop = clamp(el.scrollTop, 0, maxScroll);
    const clampedTarget =
      targetTop === undefined ? maxScroll : clamp(targetTop, 0, maxScroll);
    if (Math.abs(currentTop - clampedTarget) <= 1) return;

    this.programmaticActive = true;
    this.programmaticTarget = clampedTarget;
    this.programmaticMaxUntil = this.now() + PROGRAMMATIC_MAX_MS;
    this.resetAccumulators();
    if (this.programmaticTimer !== null) {
      this.clearTimer(this.programmaticTimer);
    }
    const settleMs =
      behavior === "auto"
        ? PROGRAMMATIC_AUTO_SETTLE_MS
        : PROGRAMMATIC_SETTLE_MS;
    this.programmaticTimer = this.setTimer(() => {
      this.clearProgrammaticScroll();
    }, settleMs);
  };

  handleHeaderFocusIn = (): void => {
    if (!this.enabled) return;
    this.resetAccumulators();
    if (this.hidden) {
      this.setHidden(false, { preserveTop: this.isNearTop() });
    }
  };

  reveal = (options?: { preserveTop?: boolean }): void => {
    if (!this.enabled) return;
    this.resetAccumulators();
    if (this.hidden || this.heightPx !== null) {
      this.setHidden(false, {
        preserveTop: options?.preserveTop ?? this.isNearTop(),
      });
    }
  };

  private resetAccumulators(): void {
    this.downAccum = 0;
    this.upAccum = 0;
  }

  private clearProgrammaticScroll(): void {
    this.programmaticActive = false;
    this.programmaticTarget = null;
    this.programmaticMaxUntil = 0;
    if (this.programmaticTimer !== null) {
      this.clearTimer(this.programmaticTimer);
      this.programmaticTimer = null;
    }
  }

  private cancelAnimation(): void {
    if (this.rafId !== null) {
      this.cancelFrame(this.rafId);
      this.rafId = null;
    }
    this.animating = false;
  }

  private syncViewportBaseline(el: HTMLElement): void {
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    this.lastClientHeight = el.clientHeight;
    this.lastScrollTop = clamp(el.scrollTop, 0, maxScroll);
  }

  private resetState(): void {
    this.cancelAnimation();
    this.clearProgrammaticScroll();
    this.hidden = false;
    this.heightPx = null;
    this.resetAccumulators();
    this.contentSuppressUntil = 0;
    this.resizeSuppressUntil = 0;
    if (this.collapseWrapElement) {
      this.collapseWrapElement.style.height = "";
    }
    if (this.viewportElement) {
      this.syncViewportBaseline(this.viewportElement);
    }
  }

  private isNearTop(): boolean {
    const el = this.viewportElement;
    if (!el) return true;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    return clamp(el.scrollTop, 0, maxScroll) <= HEADER_TOP_RESTORE_PX;
  }

  private measureHeaderHeight(): number {
    const header = this.headerElement;
    if (header) {
      const rectHeight = header.getBoundingClientRect().height;
      const measured = rectHeight > 0 ? rectHeight : header.offsetHeight;
      if (measured > 0) {
        const rounded = Math.round(measured);
        this.lastKnownHeaderHeight = rounded;
        return rounded;
      }
    }
    return this.lastKnownHeaderHeight;
  }

  private handleUserInput(): void {
    this.clearProgrammaticScroll();
    this.contentSuppressUntil = 0;
    const el = this.viewportElement;
    if (el && el.clientHeight === this.lastClientHeight) {
      this.resizeSuppressUntil = 0;
    }
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (!SCROLL_KEYS.has(event.key)) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("input, textarea, select, [contenteditable]")
    ) {
      return;
    }
    this.handleUserInput();
  }

  private handleScrollEnd(): void {
    if (!this.programmaticActive) return;
    this.clearProgrammaticScroll();
    if (this.viewportElement) {
      const maxScroll = Math.max(
        0,
        this.viewportElement.scrollHeight - this.viewportElement.clientHeight,
      );
      this.lastScrollTop = clamp(this.viewportElement.scrollTop, 0, maxScroll);
    }
  }

  private handleExternalResize(): void {
    const el = this.viewportElement;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    this.lastClientHeight = el.clientHeight;
    this.lastScrollTop = clamp(el.scrollTop, 0, maxScroll);
    this.resetAccumulators();
    this.resizeSuppressUntil = this.now() + RESIZE_SETTLE_MS;
    if (this.hidden && maxScroll <= HEADER_NO_TRAP_OVERFLOW_PX) {
      this.setHidden(false, { preserveTop: true });
    }
  }

  private handleScroll(): void {
    const el = this.viewportElement;
    if (!this.enabled || !el) return;

    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const top = clamp(el.scrollTop, 0, maxScroll);

    if (el.clientHeight !== this.lastClientHeight) {
      this.handleExternalResize();
      return;
    }

    if (this.consumeSuppression(top)) return;

    if (this.forceVisible) {
      this.lastScrollTop = top;
      this.resetAccumulators();
      if (this.hidden) {
        this.setHidden(false, { preserveTop: this.isNearTop() });
      }
      return;
    }

    const options = this.getOptions();
    if (options.paused || options.hasOpenOverlay?.()) {
      this.lastScrollTop = top;
      this.resetAccumulators();
      return;
    }

    const delta = top - this.lastScrollTop;
    this.lastScrollTop = top;

    if (top <= HEADER_TOP_RESTORE_PX) {
      this.resetAccumulators();
      if (this.hidden) {
        this.setHidden(false, { preserveTop: true });
      }
      return;
    }

    this.applyScrollDelta(delta, top, maxScroll);
  }

  private consumeSuppression(top: number): boolean {
    const now = this.now();
    if (this.programmaticActive) {
      this.lastScrollTop = top;
      const arrived =
        this.programmaticTarget !== null &&
        Math.abs(top - this.programmaticTarget) <= 2;
      if (arrived || now >= this.programmaticMaxUntil) {
        this.clearProgrammaticScroll();
      }
      return true;
    }
    if (now < this.contentSuppressUntil || now < this.resizeSuppressUntil) {
      this.lastScrollTop = top;
      return true;
    }
    return false;
  }

  private shouldHide(top: number, maxScroll: number): boolean {
    if (this.hidden) return false;
    const headerH = this.measureHeaderHeight();
    const minOverflow = Math.max(
      HEADER_MIN_OVERFLOW_FLOOR_PX,
      headerH + HEADER_MIN_REMAINING_SCROLL_PX,
    );
    const minHideTop = Math.max(
      HEADER_HIDE_THRESHOLD_PX,
      headerH + HEADER_TOP_RESTORE_PX + 8,
    );
    return (
      maxScroll >= minOverflow &&
      top >= minHideTop &&
      this.downAccum >= HEADER_HIDE_THRESHOLD_PX
    );
  }

  private applyScrollDelta(
    delta: number,
    top: number,
    maxScroll: number,
  ): void {
    if (delta === 0) return;
    if (delta > 0) {
      this.downAccum += delta;
      this.upAccum = 0;
      if (this.shouldHide(top, maxScroll)) {
        this.resetAccumulators();
        this.setHidden(true, { preserveTop: false });
      }
      return;
    }
    this.upAccum += -delta;
    this.downAccum = 0;
    if (this.hidden && this.upAccum >= HEADER_SHOW_THRESHOLD_PX) {
      this.resetAccumulators();
      this.setHidden(false, { preserveTop: false });
    }
  }

  private releaseHeaderFocus(): void {
    if (
      this.headerElement &&
      typeof document !== "undefined" &&
      document.activeElement instanceof Node &&
      this.headerElement.contains(document.activeElement)
    ) {
      this.viewportElement?.focus({ preventScroll: true });
    }
  }

  private animateHeight(
    startHeight: number,
    targetHeight: number,
    nextHidden: boolean,
    preserveTop: boolean,
  ): void {
    this.animating = true;
    const startTime = this.now();
    let prevHeight = startHeight;

    const tick = () => {
      const t = clamp((this.now() - startTime) / HEADER_TRANSITION_MS, 0, 1);
      const eased = 1 - (1 - t) ** 3;
      const frameHeight =
        t >= 1
          ? targetHeight
          : Math.round(startHeight + (targetHeight - startHeight) * eased);
      const deltaH = frameHeight - prevHeight;
      prevHeight = frameHeight;

      if (t >= 1) {
        this.rafId = null;
        this.animating = false;
        this.applyHeightStep(nextHidden ? 0 : null, deltaH, preserveTop);
        return;
      }

      if (deltaH !== 0) {
        this.applyHeightStep(frameHeight, deltaH, preserveTop);
      }
      this.rafId = this.requestFrame(tick);
    };

    this.rafId = this.requestFrame(tick);
  }

  private setHidden(
    nextHidden: boolean,
    { preserveTop }: { preserveTop: boolean },
  ): void {
    this.cancelAnimation();
    this.hidden = nextHidden;

    if (nextHidden) this.releaseHeaderFocus();

    const fullHeight = this.measureHeaderHeight();
    const startHeight = this.heightPx ?? (nextHidden ? fullHeight : 0);
    const targetHeight = nextHidden ? 0 : fullHeight;

    if (
      this.prefersReducedMotion() ||
      fullHeight <= 0 ||
      startHeight === targetHeight
    ) {
      this.animating = false;
      this.applyHeightStep(
        nextHidden ? 0 : null,
        targetHeight - startHeight,
        preserveTop,
      );
      return;
    }

    this.animateHeight(startHeight, targetHeight, nextHidden, preserveTop);
  }

  private applyHeightStep(
    nextHeight: number | null,
    deltaH: number,
    preserveTop: boolean,
  ): void {
    const el = this.viewportElement;
    const scrollBefore = el ? el.scrollTop : 0;

    this.heightPx = nextHeight;
    if (this.collapseWrapElement) {
      this.collapseWrapElement.style.height =
        nextHeight === null ? "" : `${nextHeight}px`;
    }

    if (!el) return;
    // Flush layout before computing maxScrollAfter so scrollTop clamping uses
    // the updated viewport height immediately.
    const clientHeightAfter = el.clientHeight;
    this.lastClientHeight = clientHeightAfter;
    const maxScrollAfter = Math.max(0, el.scrollHeight - clientHeightAfter);

    if (!preserveTop && deltaH !== 0) {
      const target = clamp(scrollBefore + deltaH, 0, maxScrollAfter);
      if (el.scrollTop !== target) {
        el.scrollTop = target;
      }
    }
    this.lastScrollTop = clamp(el.scrollTop, 0, maxScrollAfter);
  }
}
