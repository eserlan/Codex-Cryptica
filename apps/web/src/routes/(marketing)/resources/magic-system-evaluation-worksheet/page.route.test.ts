/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import {
  MAGIC_EVALUATION_DIMENSIONS,
  WORKSHEET_STORAGE_KEY,
  createBlankWorksheetDraft,
} from "#lib/content/resources/magic-system-evaluation-worksheet.js";
import { getEntryByPath } from "#lib/content/discovery/registry.js";
import { getAnswerSummary } from "#lib/content/answers/metadata-registry.js";
import { match as isGeneratorSlug } from "../../../../params/generator_slug";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

import Page from "./+page.svelte";

const AMERICANISMS =
  /\b(?:organiz|recogniz|realiz|specializ|characteriz|apologiz|analyz|color|honor|behavior|rumor|favorite|neighbor|center|theater|catalog(?!ue)|gray|traveled|traveling|canceled|defense|offense|armor)\w*\b/i;

function stubClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

describe("/resources/magic-system-evaluation-worksheet route", () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard",
  );
  const originalExecCommand = document.execCommand;
  const originalPrint = window.print;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    document.head.innerHTML = "";
    localStorage.clear();
    if (originalClipboardDescriptor) {
      Object.defineProperty(
        navigator,
        "clipboard",
        originalClipboardDescriptor,
      );
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }
    document.execCommand = originalExecCommand;
    window.print = originalPrint;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sets title, description, canonical URL, and structured data", () => {
    render(Page);

    expect(document.title).toBe(
      "Magic System Evaluation Worksheet | Codex Cryptica",
    );

    const canonical = document.querySelector('link[rel="canonical"]');
    expect(canonical?.getAttribute("href")).toBe(
      "https://codexcryptica.com/resources/magic-system-evaluation-worksheet",
    );

    const scripts = document.head.querySelectorAll(
      'script[type="application/ld+json"]',
    );
    expect(scripts).toHaveLength(2);
    const [webPage, breadcrumb] = Array.from(scripts).map((script) =>
      JSON.parse(script.textContent ?? "{}"),
    );
    expect(webPage["@type"]).toBe("WebPage");
    expect(webPage.isAccessibleForFree).toBe(true);
    expect(breadcrumb["@type"]).toBe("BreadcrumbList");
  });

  it("registers discovery metadata with distinct evaluate job and no errors", () => {
    const entry = getEntryByPath(
      "/resources/magic-system-evaluation-worksheet",
    );
    expect(entry).toMatchObject({
      id: "resource-magic-system-evaluation-worksheet",
      userJob: "evaluate",
      parentCluster: "worldbuilding",
      indexable: true,
      status: "live",
    });
    expect(entry?.acknowledgedOverlap).toEqual([
      expect.objectContaining({
        with: "answer-create-magic-system",
      }),
    ]);
  });

  it("renders intended design goals, all ten dimensions in order, N/A guidance, and revision priorities", () => {
    const { container, getAllByText, getByRole } = render(Page);

    expect(
      getByRole("heading", { name: "Intended Design Goals", level: 2 }),
    ).toBeTruthy();
    expect(getByRole("button", { name: /^Hard\b/i })).toBeTruthy();
    expect(getByRole("button", { name: /^Soft\b/i })).toBeTruthy();
    expect(getByRole("button", { name: /^Hybrid\b/i })).toBeTruthy();

    expect(
      getAllByText(/no universal pass score/i).length,
    ).toBeGreaterThanOrEqual(1);

    for (const dimension of MAGIC_EVALUATION_DIMENSIONS) {
      const card = container.querySelector(`#dimension-${dimension.id}`);
      expect(card).not.toBeNull();
      expect(card?.textContent).toContain(
        `${dimension.number}. ${dimension.title}`,
      );
      expect(card?.textContent).toContain("Evidence");
      expect(card?.textContent).toContain("Open questions");
      expect(card?.textContent).toContain("Revision actions");
      expect(card?.textContent).toContain("N/A");
    }

    expect(
      getByRole("heading", { name: "Revision Priorities", level: 2 }),
    ).toBeTruthy();
  });

  it("renders the completed original Salt-Wick Oaths worked example in British English", () => {
    const { getByTestId } = render(Page);

    const example = getByTestId("worked-example-section");
    expect(example.textContent).toContain("Salt-Wick Oaths");
    expect(example.textContent).not.toMatch(
      /ash-weaving|harbour cords|harbor cords/i,
    );
    expect(example.textContent).toContain("7. Progression");
    expect(example.textContent).toContain("N/A");
    expect(example.textContent).not.toMatch(AMERICANISMS);
  });

  it("tracks status tally and exports updated Markdown on clipboard success", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    const { getByLabelText, getByRole, getByTestId, getAllByRole, unmount } =
      render(Page);

    const nameInput = getByLabelText("System name or working title");
    await fireEvent.input(nameInput, { target: { value: "Glass Choir" } });

    await fireEvent.click(getByRole("button", { name: /^Soft\b/i }));

    const costGroup = getByRole("group", { name: "Cost fit status" });
    const costNaBtn = Array.from(costGroup.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "N/A",
    );
    expect(costNaBtn).toBeTruthy();
    await fireEvent.click(costNaBtn!);

    const costEvidence = costGroup
      .closest("li")!
      .querySelector<HTMLTextAreaElement>("#dim-cost-evidence")!;
    await fireEvent.input(costEvidence, {
      target: {
        value: "Soft wonder focus; explicit costs intentionally omitted.",
      },
    });

    const summary = getByTestId("worksheet-status-summary");
    expect(summary.textContent).toMatch(/N\/A\s*1/);
    expect(summary.textContent).toMatch(/Unassessed\s*9/);

    // Print mirror shows full typed text rather than a scrollable textarea clip.
    expect(costGroup.closest("li")?.textContent).toContain(
      "Soft wonder focus; explicit costs intentionally omitted.",
    );

    const copyBtn = getByRole("button", { name: "Copy as Markdown" });
    await fireEvent.click(copyBtn);

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain(
      "# Magic System Evaluation Worksheet: Glass Choir",
    );
    expect(copied).toContain(
      "- **Design intent:** [ ] Hard  [x] Soft  [ ] Hybrid",
    );
    expect(copied).toContain(
      "Soft wonder focus; explicit costs intentionally omitted.",
    );
    expect(copied).toContain("[x] N/A");

    expect(
      getAllByRole("status").some((el) =>
        el.textContent?.includes("Worksheet Markdown copied to clipboard."),
      ),
    ).toBe(true);

    // Toggling the same status and intent again returns them to unselected.
    await fireEvent.click(costNaBtn!);
    await fireEvent.click(getByRole("button", { name: /^Soft\b/i }));
    expect(summary.textContent).toMatch(/Unassessed\s*10/);

    // Advance past reset timer, trigger another copy and unmount mid-timer to verify cleanup.
    await vi.advanceTimersByTimeAsync(2500);
    await fireEvent.click(getByRole("button", { name: "Copy as Markdown" }));
    unmount();
    await vi.advanceTimersByTimeAsync(2500);
  });

  it("shows accessible manual-copy fallback when clipboard copy fails", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("permission denied")));
    document.execCommand = vi.fn().mockReturnValue(false);

    const { getByRole, getByTestId, queryByTestId } = render(Page);

    await fireEvent.click(getByRole("button", { name: "Copy as Markdown" }));

    await waitFor(() =>
      expect(getByTestId("worksheet-copy-fallback")).toBeTruthy(),
    );

    expect(getByRole("alert").textContent).toContain(
      "Could not write directly to the clipboard",
    );
    const fallbackTextarea = getByTestId(
      "worksheet-copy-fallback",
    ).querySelector("textarea") as HTMLTextAreaElement;
    expect(fallbackTextarea.readOnly).toBe(true);
    expect(fallbackTextarea.value).toContain(
      "# Magic System Evaluation Worksheet",
    );

    const closeBtn = getByTestId("worksheet-copy-fallback").querySelector(
      "button",
    )!;
    await fireEvent.click(closeBtn);
    expect(queryByTestId("worksheet-copy-fallback")).toBeNull();
  });

  it("supports copying the worked example and shows fallback on failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    const { getByRole, getByTestId } = render(Page);
    await fireEvent.click(
      getByRole("button", { name: "Copy example as Markdown" }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain("Salt-Wick Oaths");

    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    document.execCommand = vi.fn().mockReturnValue(false);

    await fireEvent.click(
      getByRole("button", { name: /Copy example as Markdown|Copied example/i }),
    );
    await waitFor(() =>
      expect(getByTestId("example-copy-fallback")).toBeTruthy(),
    );
  });

  it("triggers window.print and toggles worked-example inclusion in print", async () => {
    const printMock = vi.fn();
    window.print = printMock;

    const { getByLabelText, getByRole, getByTestId } = render(Page);
    await fireEvent.click(getByRole("button", { name: "Print / Save as PDF" }));
    expect(printMock).toHaveBeenCalledTimes(1);

    const exampleSection = getByTestId("worked-example-section");
    expect(exampleSection.className).toContain("print:hidden");

    const toggle = getByLabelText("Include worked example when printing");
    await fireEvent.click(toggle);
    expect(exampleSection.className).not.toContain("print:hidden");
  });

  it("persists local edits across mounts and resets cleanly on Reset worksheet", async () => {
    const saved = createBlankWorksheetDraft();
    saved.goals.systemName = "Cinder Bells";
    saved.dimensions.identity.status = "fit";
    saved.dimensions.identity.evidence = "Cast-iron bell resonance.";
    localStorage.setItem(WORKSHEET_STORAGE_KEY, JSON.stringify(saved));

    const { getByLabelText, getByRole, getByTestId } = render(Page);

    await waitFor(() => {
      const input = getByLabelText(
        "System name or working title",
      ) as HTMLInputElement;
      expect(input.value).toBe("Cinder Bells");
    });

    const summary = getByTestId("worksheet-status-summary");
    expect(summary.textContent).toMatch(/Fit\s*1/);

    const resetBtn = getByRole("button", { name: "Reset worksheet" });
    await fireEvent.click(resetBtn);

    const inputAfterReset = getByLabelText(
      "System name or working title",
    ) as HTMLInputElement;
    expect(inputAfterReset.value).toBe("");
    expect(
      (document.querySelector("#dim-identity-evidence") as HTMLTextAreaElement)
        .value,
    ).toBe("");
    expect(summary.textContent).toMatch(/Unassessed\s*10/);
    expect(localStorage.getItem(WORKSHEET_STORAGE_KEY)).toBeNull();
  });

  it("links only to live existing Codex Cryptica pages and avoids unshipped URLs", () => {
    const { container } = render(Page);

    const hrefs = Array.from(
      container.querySelectorAll<HTMLAnchorElement>("a[href]"),
    ).map((a) => a.getAttribute("href") ?? "");

    expect(hrefs.length).toBeGreaterThanOrEqual(10);

    for (const href of hrefs) {
      expect(href.startsWith("/")).toBe(true);
      expect(href).not.toContain("/answers/how-do-you-evaluate-a-magic-system");
      expect(href).not.toContain("/topics/magic-systems");
      expect(href).not.toContain("/tools/magic-system-evaluator");
      expect(href).not.toContain("/generators/magic-system");

      if (href.startsWith("/answers/")) {
        const slug = href.slice("/answers/".length);
        expect(getAnswerSummary(slug), `missing answer ${slug}`).toBeDefined();
      } else if (href.startsWith("/generators/")) {
        const slug = href.slice("/generators/".length);
        expect(isGeneratorSlug(slug), `missing generator ${slug}`).toBe(true);
      } else {
        expect(
          getEntryByPath(href),
          `missing route entry ${href}`,
        ).toBeDefined();
      }
    }
  });
});
