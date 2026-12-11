/** @vitest-environment jsdom */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { test, expect, vi } from "vitest";
import Page from "./+page.svelte";
import { GET } from "./prompt.txt/+server";

test("the visible and copied instructions match the agent endpoint", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const { container } = render(Page);
  const text = await GET().text();
  expect(container.querySelector("pre")?.textContent).toBe(text);
  await fireEvent.click(
    screen.getByRole("button", { name: "Copy full prompt" }),
  );
  expect(writeText).toHaveBeenCalledWith(text);
});

test("uses the marketing surface and responsive title scale", () => {
  const { container } = render(Page);
  expect(container.querySelector("main")?.getAttribute("style")).toContain(
    "var(--bg-texture-overlay)",
  );
  const heading = container.querySelector("h1");
  for (const size of ["text-3xl", "sm:text-4xl", "lg:text-5xl"]) {
    expect(heading?.classList.contains(size)).toBe(true);
  }
});
