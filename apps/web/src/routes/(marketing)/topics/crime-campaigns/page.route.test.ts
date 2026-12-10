/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

import Page from "./+page.svelte";

describe("/topics/crime-campaigns", () => {
  afterEach(() => {
    publicThemeStore.clear();
    document.head.innerHTML = "";
  });

  it("renders one heading, a canonical URL and modern theme on entry", async () => {
    publicThemeStore.setTheme("fantasy");
    const { container } = render(Page);
    await tick();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent?.trim()).toBe("Crime & Urban Sandbox Campaigns");
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://codexcryptica.com/topics/crime-campaigns");
    expect(publicThemeStore.themeId).toBe("modern");
    expect(document.head.innerHTML).toContain('__codexApplyTheme("modern")');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "").not.toContain("noindex");
  });
});
