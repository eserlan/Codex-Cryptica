import { flushSync, tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdventureStoryScroll } from "./adventure-story-scroll.svelte.js";

const disposers: Array<() => void> = [];
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose());
  document.body.replaceChildren();
});

function setup(scrollHeight = 1000) {
  let version = $state("1");
  const onProgrammaticScroll = vi.fn();
  let scroll!: AdventureStoryScroll;
  disposers.push(
    $effect.root(() => {
      scroll = new AdventureStoryScroll(() => version, onProgrammaticScroll);
    }),
  );
  const element = document.createElement("div");
  document.body.append(element);
  Object.defineProperties(element, {
    scrollHeight: { value: scrollHeight },
    clientHeight: { value: 400 },
    scrollTo: { value: vi.fn() },
  });
  scroll.element = element;
  flushSync();
  const grow = async () => {
    version += "1";
    flushSync();
    await tick();
    await tick();
  };
  return { scroll, element, onProgrammaticScroll, grow };
}

describe("AdventureStoryScroll", () => {
  it("announces its own scroll when new story text arrives", async () => {
    const { onProgrammaticScroll, element, grow } = setup();
    await grow();
    expect(onProgrammaticScroll).toHaveBeenCalledWith(1000, "smooth");
    expect(element.scrollTo).toHaveBeenCalledWith({
      top: 1000,
      behavior: "smooth",
    });
  });

  it("jumps to the latest turn when a long saved story opens", async () => {
    const { element, grow } = setup(5000);
    await grow();
    expect(element.scrollTo).toHaveBeenCalledWith({
      top: 5000,
      behavior: "auto",
    });
  });

  it("returns to the saved place after a panel, and then stays there", async () => {
    const { scroll, element, onProgrammaticScroll, grow } = setup();
    await grow();
    onProgrammaticScroll.mockClear();
    scroll.restore(120);
    expect(element.scrollTop).toBe(120);
    await grow();
    expect(onProgrammaticScroll).not.toHaveBeenCalled();
    // Restoring to the end keeps following.
    scroll.restore(600);
    await grow();
    expect(onProgrammaticScroll).toHaveBeenCalled();
  });

  it("lets go when the player scrolls inside the story, not outside it", async () => {
    const { element, onProgrammaticScroll, grow } = setup();
    const outside = document.createElement("p");
    document.body.append(outside);
    element.scrollTop = 100;
    outside.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    await grow();
    expect(onProgrammaticScroll).toHaveBeenCalled();
    onProgrammaticScroll.mockClear();

    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }),
    );
    await grow();
    expect(onProgrammaticScroll).not.toHaveBeenCalled();
  });

  it("stops listening once its screen is gone", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    setup();
    flushSync();
    disposers.splice(0).forEach((dispose) => dispose());
    expect(remove.mock.calls.map(([type]) => type)).toEqual(
      expect.arrayContaining(["wheel", "touchstart", "pointerdown", "keydown"]),
    );
    remove.mockRestore();
  });
});
