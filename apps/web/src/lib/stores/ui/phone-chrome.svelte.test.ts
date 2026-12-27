import { flushSync } from "svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { INPUT_WINDOW_MS, PhoneChrome, SETTLE_MS } from "./phone-chrome.svelte";

function scroller(scrollHeight = 3000, clientHeight = 600) {
  const el = document.createElement("div");
  document.body.append(el);
  Object.defineProperties(el, {
    scrollHeight: { value: scrollHeight, configurable: true },
    clientHeight: { value: clientHeight, configurable: true },
    scrollTop: { value: 0, writable: true },
  });
  return el;
}

describe("PhoneChrome", () => {
  let now: number;
  let phone: boolean;
  let chrome: PhoneChrome;

  beforeEach(() => {
    document.body.replaceChildren();
    now = 10_000;
    phone = true;
    chrome = new PhoneChrome({
      isPhone: () => phone,
      now: () => now,
      viewportHeight: () => 800,
    });
  });

  function addBar(height = 150) {
    const bar = document.createElement("div");
    Object.defineProperty(bar, "offsetHeight", { value: height });
    document.body.append(bar);
    chrome.bar(bar);
    return bar;
  }

  /** The reader drags the view to each position in turn. */
  function drag(el: HTMLElement, ...tops: number[]) {
    for (const top of tops) {
      now += 16;
      chrome.onInput();
      el.scrollTop = top;
      chrome.onScroll(el);
    }
  }

  function hide(el: HTMLElement) {
    drag(el, 0, 20, 40, 60);
    expect(chrome.hidden).toBe(true);
    now += SETTLE_MS;
  }

  it("folds on the way down and returns on the way up", () => {
    const el = scroller();
    hide(el);
    drag(el, 400, 390);
    expect(chrome.hidden).toBe(true);
    drag(el, 370);
    expect(chrome.hidden).toBe(false);
  });

  it("always shows at the top, even just after folding", () => {
    const el = scroller();
    drag(el, 0, 20, 40);
    expect(chrome.hidden).toBe(true);
    drag(el, 0);
    expect(chrome.hidden).toBe(false);
  });

  it("ignores the scroll events its own fold causes", () => {
    const el = scroller();
    drag(el, 2000, 2050);
    expect(chrome.hidden).toBe(true);
    // The view grew, so the browser pulled the position back.
    drag(el, 1900);
    expect(chrome.hidden).toBe(true);
  });

  it("ignores a view that scrolls itself", () => {
    const el = scroller();
    drag(el, 100);
    now += INPUT_WINDOW_MS + 1;
    el.scrollTop = 1500;
    chrome.onScroll(el);
    expect(chrome.hidden).toBe(false);
  });

  it("stays put when the view would have nothing left to scroll", () => {
    addBar(150);
    const el = scroller(800, 600);
    drag(el, 0, 40, 80, 120);
    expect(chrome.hidden).toBe(false);
  });

  it("ignores small scrollers such as a text box", () => {
    const el = scroller(900, 120);
    drag(el, 0, 40, 80, 120);
    expect(chrome.hidden).toBe(false);
  });

  it("does nothing on a desktop", () => {
    phone = false;
    drag(scroller(), 0, 40, 80, 120);
    expect(chrome.hidden).toBe(false);
  });

  it("returns on a tap once the view no longer scrolls", () => {
    const el = scroller();
    hide(el);
    chrome.onPress();
    expect(chrome.hidden).toBe(true);
    el.remove();
    chrome.onPress();
    expect(chrome.hidden).toBe(false);
  });

  it("does not re-run an effect that shows the bars", () => {
    const stop = $effect.root(() => {
      $effect(() => chrome.show());
    });
    flushSync();
    hide(scroller());
    flushSync();
    expect(chrome.hidden).toBe(true);
    stop();
  });

  it("hears scrolling anywhere inside a watched element, until detached", () => {
    const root = document.createElement("div");
    const el = scroller();
    root.append(el);
    document.body.append(root);
    const detach = chrome.watch(root) as () => void;
    const step = (top: number) => {
      el.dispatchEvent(new Event("touchmove", { bubbles: true }));
      el.scrollTop = top;
      el.dispatchEvent(new Event("scroll"));
    };
    step(10);
    step(40);
    expect(chrome.hidden).toBe(true);
    detach();
    step(0);
    expect(chrome.hidden).toBe(true);
  });

  it("hears the page itself scroll when it watches the document", () => {
    const pageEl = scroller();
    Object.defineProperty(document, "scrollingElement", {
      value: pageEl,
      configurable: true,
    });
    const detach = chrome.watch(document) as () => void;
    const step = (top: number) => {
      document.dispatchEvent(new Event("touchmove"));
      pageEl.scrollTop = top;
      document.dispatchEvent(new Event("scroll"));
    };
    step(10);
    step(40);
    expect(chrome.hidden).toBe(true);
    detach();
    Reflect.deleteProperty(document, "scrollingElement");
  });

  it("stays put by default where the browser cannot tell the screen width", () => {
    const wide = new PhoneChrome({ now: () => now });
    const el = scroller();
    for (const top of [0, 40, 80]) {
      wide.onInput();
      el.scrollTop = top;
      wide.onScroll(el);
    }
    expect(wide.hidden).toBe(false);
  });
});
