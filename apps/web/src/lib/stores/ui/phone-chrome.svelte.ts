import { getContext, setContext, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

/** Matches PhoneTopBar.svelte and MarketingShell.svelte. Asked of the browser,
 *  not the app's layout store, which public pages do not load. */
const PHONE_QUERY = "(max-width: 767.98px)";
/** Finger travel, in px, before the bars fold away or come back. */
const HIDE_AFTER = 12;
const SHOW_AFTER = 24;
/** This close to the top, the bars are always shown. */
const TOP_ZONE = 8;
/** Scrolling a view must still have left once the bars are gone. */
const MIN_ROOM = 96;
/** Outlasts the fold (PhoneTopBar.svelte), whose own scroll events are ignored. */
export const SETTLE_MS = 400;
/** Covers the momentum after a finger lifts. */
export const INPUT_WINDOW_MS = 1500;

interface PhoneChromeDeps {
  isPhone: () => boolean;
  now: () => number;
  viewportHeight: () => number;
}

/**
 * Folds the top bars of one phone surface away while the reader scrolls down,
 * and brings them back when they scroll up. Each surface (the app shell, the
 * full-screen entry view) has its own instance, shared through context, so any
 * `PhoneTopBar` inside it folds together.
 *
 * Only the reader's own scrolling counts: chat that scrolls itself to the
 * newest message leaves the bars alone.
 */
export class PhoneChrome {
  #hidden = $state(false);
  #bars = new Set<HTMLElement>();
  #scroller: HTMLElement | null = null;
  #anchor = 0;
  #lastTop = 0;
  #lastInputAt = -Infinity;
  #settledAt = -Infinity;
  #deps: PhoneChromeDeps;

  constructor(deps: Partial<PhoneChromeDeps> = {}) {
    this.#deps = {
      isPhone: () => window.matchMedia?.(PHONE_QUERY)?.matches ?? false,
      now: () => performance.now(),
      viewportHeight: () => window.innerHeight,
      ...deps,
    };
  }

  get hidden() {
    return this.#hidden;
  }

  show() {
    this.#set(false);
  }

  /** Marks an element as one of the bars this surface folds away. */
  bar: Attachment<HTMLElement> = (node) => {
    this.#bars.add(node);
    return () => {
      this.#bars.delete(node);
    };
  };

  /** Watches every scroller inside an element, or the page itself when given
   *  the document. Scroll events do not bubble. */
  watch: Attachment<HTMLElement | Document> = (node) => {
    const options = { capture: true, passive: true };
    const onScroll = (event: Event) => {
      const target =
        event.target instanceof Document
          ? event.target.scrollingElement
          : event.target;
      if (target instanceof HTMLElement) this.onScroll(target);
    };
    node.addEventListener("scroll", onScroll, options);
    node.addEventListener("touchmove", this.onInput, options);
    node.addEventListener("wheel", this.onInput, options);
    node.addEventListener("pointerdown", this.onPress, options);
    return () => {
      node.removeEventListener("scroll", onScroll, options);
      node.removeEventListener("touchmove", this.onInput, options);
      node.removeEventListener("wheel", this.onInput, options);
      node.removeEventListener("pointerdown", this.onPress, options);
    };
  };

  onInput = () => {
    this.#lastInputAt = this.#deps.now();
  };

  /** The view changed under hidden bars and no longer scrolls: without this
   *  there would be no way to scroll them back. */
  onPress = () => {
    const el = this.#scroller;
    if (!this.#hidden || !el) return;
    if (!el.isConnected || el.scrollHeight <= el.clientHeight) this.show();
  };

  onScroll(el: HTMLElement) {
    if (!this.#deps.isPhone()) {
      this.show();
      return;
    }
    // Text boxes and short lists scroll too, but they are not the view.
    if (el.clientHeight < this.#deps.viewportHeight() * 0.4) return;

    const room = el.scrollHeight - el.clientHeight;
    // iOS reports positions past both ends while it bounces.
    const top = Math.max(0, Math.min(el.scrollTop, room));

    if (top <= TOP_ZONE) {
      this.show();
      this.#follow(el, top);
      return;
    }

    const now = this.#deps.now();
    if (
      el !== this.#scroller ||
      now < this.#settledAt ||
      now - this.#lastInputAt > INPUT_WINDOW_MS
    ) {
      this.#follow(el, top);
      return;
    }

    const delta = top - this.#lastTop;
    if (delta === 0) return;
    const wasDown = this.#lastTop > this.#anchor;
    if (this.#lastTop !== this.#anchor && delta > 0 !== wasDown) {
      this.#anchor = this.#lastTop;
    }
    this.#lastTop = top;

    const travel = top - this.#anchor;
    if (!this.#hidden && travel >= HIDE_AFTER && this.#canHide(room)) {
      this.#set(true);
    } else if (this.#hidden && travel <= -SHOW_AFTER) {
      this.#set(false);
    }
  }

  #canHide(room: number) {
    let height = 0;
    for (const bar of this.#bars) {
      // Never take away a control someone is on with the keyboard.
      if (bar.querySelector(":focus-visible")) return false;
      height += bar.offsetHeight;
    }
    return room - height >= MIN_ROOM;
  }

  #follow(el: HTMLElement, top: number) {
    this.#scroller = el;
    this.#anchor = top;
    this.#lastTop = top;
  }

  #set(hidden: boolean) {
    // Untracked, or an effect that calls show() would run again on every fold.
    if (untrack(() => this.#hidden) === hidden) return;
    this.#hidden = hidden;
    this.#anchor = this.#lastTop;
    this.#settledAt = this.#deps.now() + SETTLE_MS;
  }
}

const CONTEXT_KEY = Symbol("phone-chrome");

export function providePhoneChrome(chrome = new PhoneChrome()): PhoneChrome {
  return setContext(CONTEXT_KEY, chrome);
}

/** Undefined outside an app surface, where bars simply stay put. */
export function usePhoneChrome(): PhoneChrome | undefined {
  return getContext<PhoneChrome | undefined>(CONTEXT_KEY);
}
