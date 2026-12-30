/** @vitest-environment jsdom */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { test, expect, vi } from "vitest";
import Page from "./+page.svelte";
import { GET } from "./prompt.txt/+server";
import importPage from "#lib/components/settings/ImportSourcePicker.svelte?raw";

const dropAreaTitle = "Codex and CIF files";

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

test("names the drop area the Import page shows", () => {
  const { container } = render(Page);
  expect(container.querySelector("ol")?.textContent).toContain(dropAreaTitle);
  expect(importPage).toContain(dropAreaTitle);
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

vi.mock("#lib/utils/base-path.js", () => ({ basePath: vi.fn(() => "") }));
import { basePath } from "#lib/utils/base-path.js";

test.each(["", "/codex"])("local links respect base %s", (base) => {
  vi.mocked(basePath).mockReturnValueOnce(base);
  const { container } = render(Page);
  const link = container.querySelector<HTMLAnchorElement>("blockquote a");
  expect(link?.textContent).toBe(link?.href);
  expect(
    Array.from(container.querySelectorAll("a"), (a) => a.getAttribute("href")),
  ).toEqual([
    base + "/",
    base + "/migrations",
    base + "/adventure-import",
    base + "/cif-import/prompt.txt",
    base + "/schemas/cif/1.1/manifest.schema.json",
    base + "/schemas/cif/1.1/examples/companion.cif.json",
    base + "/schemas/cif/1.0/manifest.schema.json",
  ]);
});
