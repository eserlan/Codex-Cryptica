/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet, tick } from "svelte";
import { describe, expect, it } from "vitest";
import { PhoneChrome } from "#lib/stores/ui/phone-chrome.svelte.js";
import PhoneTopBar from "./PhoneTopBar.svelte";
import PhoneTopBarHost from "./test-fixtures/PhoneTopBarHost.svelte";

const children = createRawSnippet(() => ({
  render: () => `<button type="button">Create</button>`,
}));

function foldedChrome() {
  const chrome = new PhoneChrome({
    isPhone: () => true,
    now: () => 0,
    viewportHeight: () => 800,
  });
  const el = document.createElement("div");
  Object.defineProperties(el, {
    scrollHeight: { value: 3000 },
    clientHeight: { value: 600 },
    scrollTop: { value: 0, writable: true },
  });
  chrome.onInput();
  for (const top of [0, 100]) {
    el.scrollTop = top;
    chrome.onScroll(el);
  }
  return chrome;
}

describe("PhoneTopBar", () => {
  it("folds with its surface and returns when a control gets focus", async () => {
    const chrome = foldedChrome();
    render(PhoneTopBarHost, { chrome, children });
    const bar = screen.getByTestId("phone-top-bar");
    expect(bar.dataset.folded).toBe("true");

    await fireEvent.focusIn(screen.getByRole("button", { name: "Create" }));
    await tick();
    expect(chrome.hidden).toBe(false);
    expect(bar.dataset.folded).toBe("false");
  });

  it("stays put outside a phone surface", () => {
    render(PhoneTopBar, { children });
    expect(screen.getByTestId("phone-top-bar").dataset.folded).toBe("false");
    expect(screen.getByRole("button", { name: "Create" })).toBeTruthy();
  });
});
