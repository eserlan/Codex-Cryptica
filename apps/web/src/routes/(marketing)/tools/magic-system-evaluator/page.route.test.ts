/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import RoutePage from "./+page.svelte";
import { entries } from "#lib/content/discovery/entries/index.js";
import { listGovernedPaths } from "#lib/content/discovery/governed-routes.js";
import { STATIC_SITEMAP_ROUTES } from "#lib/seo/sitemap-routes.js";
import { MAGIC_EVALUATOR_DRAFT_KEY } from "#lib/stores/magic-evaluator.svelte.js";

const nav = vi.hoisted(() => ({
  goto: vi.fn(),
}));

const online = vi.hoisted(() => ({
  current: true,
}));

const clipboard = vi.hoisted(() => ({
  copyContent: vi.fn().mockResolvedValue(true),
}));

const aiCritique = vi.hoisted(() => ({
  fn: vi.fn(),
}));

vi.mock("$app/navigation", () => ({
  goto: nav.goto,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => (p === "" ? "/" : p),
}));

vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: online,
}));

vi.mock("#lib/services/ClipboardService.js", () => ({
  clipboardService: clipboard,
}));

vi.mock("#lib/services/seo/magic-evaluator-ai-service.js", () => ({
  createMagicEvaluatorAiService: () => ({
    critique: aiCritique.fn,
  }),
}));

vi.mock("#lib/services/publishing/turnstile.js", () => ({
  preloadTurnstile: vi.fn().mockResolvedValue(undefined),
}));

describe("/tools/magic-system-evaluator route", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    localStorage.clear();
    nav.goto.mockReset();
    clipboard.copyContent.mockReset();
    clipboard.copyContent.mockResolvedValue(true);
    aiCritique.fn.mockReset();
    online.current = true;
  });

  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("renders SEO metadata, accurate existing links, and no universal percentage score", () => {
    render(RoutePage);

    expect(
      screen.getByRole("heading", { name: "Magic System Evaluator", level: 1 }),
    ).toBeTruthy();
    expect(document.title).toContain("Interactive Magic System Evaluator");
    expect(
      document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe("https://codexcryptica.com/tools/magic-system-evaluator");

    // Verify all 10 canonical dimensions render
    for (const title of [
      "Identity",
      "Consistency",
      "Limits",
      "Cost",
      "Exploits",
      "Access",
      "Progression",
      "World consequences",
      "Narrative purpose",
      "Clarity",
    ]) {
      expect(
        screen.getByRole("heading", { name: title, level: 3 }),
      ).toBeTruthy();
    }

    // No unshipped dead links
    const hrefs = Array.from(document.querySelectorAll("a[href]")).map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toContain("/answers/how-do-you-create-a-magic-system");
    expect(hrefs).not.toContain("/topics/magic-systems");
    expect(hrefs).not.toContain("/resources/magic-system-evaluation-worksheet");
    expect(hrefs).not.toContain("/answers/how-do-you-evaluate-a-magic-system");
    expect(hrefs).not.toContain("/generators/magic-system");

    expect(document.body.textContent).toMatch(
      /never reduced to a universal\s+score or percentage grade/,
    );
  });

  it("supports loading the worked example, reordering priorities, resetting, and undoing offline", async () => {
    online.current = false;
    render(RoutePage);

    await fireEvent.click(
      screen.getByRole("button", { name: "Load worked example" }),
    );

    const nameInput = screen.getByLabelText("System name") as HTMLInputElement;
    expect(nameInput.value).toBe("Copper-Thorn Grafting");

    const list = screen.getByTestId("revision-priority-list");
    expect(list.textContent).toContain("Exploits");
    expect(list.textContent).toContain("Limits");

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Move Limits up in revision priorities",
      }),
    );

    const firstPriorityLink = list.querySelector("li a");
    expect(firstPriorityLink?.textContent?.trim()).toBe("Limits");

    // Draft persisted to localStorage
    expect(localStorage.getItem(MAGIC_EVALUATOR_DRAFT_KEY)).toContain(
      "Copper-Thorn Grafting",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(
      (screen.getByLabelText("System name") as HTMLInputElement).value,
    ).toBe("");

    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      (screen.getByLabelText("System name") as HTMLInputElement).value,
    ).toBe("Copper-Thorn Grafting");
  });

  it("copies Markdown and shows an accessible manual-copy fallback when clipboard fails", async () => {
    clipboard.copyContent.mockResolvedValueOnce(false);
    render(RoutePage);

    await fireEvent.click(
      screen.getByRole("button", { name: "Load worked example" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy as Markdown" }),
    );

    const fallback = await screen.findByTestId("magic-evaluator-copy-fallback");
    expect(fallback).toBeTruthy();
    expect(
      (screen.getByLabelText(/Manual copy fallback/) as HTMLTextAreaElement)
        .value,
    ).toContain("Copper-Thorn Grafting");
  });

  it("stages two linked Vault notes via __codex_pending_import on Save to Vault", async () => {
    render(RoutePage);

    await fireEvent.click(
      screen.getByRole("button", { name: "Load worked example" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Save to Vault" }),
    );

    await waitFor(() => {
      expect(nav.goto).toHaveBeenCalledWith(
        "/?utm_source=tools-magic-system-evaluator&utm_medium=save-to-vault&utm_campaign=seo-funnel",
      );
    });

    const staged = JSON.parse(
      localStorage.getItem("__codex_pending_import") ?? "[]",
    ) as { title: string; parentReference?: string }[];
    expect(staged).toHaveLength(2);
    expect(staged[0].title).toBe("Copper-Thorn Grafting");
    expect(staged[1].parentReference).toBe("Copper-Thorn Grafting");
  });

  it("requires explicit consent before requesting optional AI critique and lets user adopt questions", async () => {
    const critiqueResult = {
      intentCheck: "Clear hybrid boundaries.",
      blindSpots: [
        {
          dimensionId: "access",
          observation: "Back-alley grafts lack social policing details.",
          suggestedQuestion: "How do bailiffs spot unlicensed bone needles?",
        },
      ],
      exploitRisks: [],
      questionsForAuthor: ["What happens during a summer drought?"],
    };
    let resolveCritique!: (result: typeof critiqueResult) => void;
    aiCritique.fn.mockReturnValue(
      new Promise((resolve) => {
        resolveCritique = resolve;
      }),
    );

    render(RoutePage);
    await fireEvent.click(
      screen.getByRole("button", { name: "Load worked example" }),
    );

    const askButton = screen.getByRole("button", {
      name: "Ask AI for a second opinion",
    }) as HTMLButtonElement;
    expect(askButton.disabled).toBe(true);

    const consentCheckbox = screen.getByRole("checkbox");
    await fireEvent.click(consentCheckbox);
    expect(askButton.disabled).toBe(false);

    await fireEvent.click(askButton);
    expect(askButton.disabled).toBe(true);
    expect(askButton.getAttribute("aria-busy")).toBe("true");
    expect(askButton.textContent).toContain("Checking draft...");

    resolveCritique(critiqueResult);

    const critiqueCard = await screen.findByTestId("magic-ai-critique-result");
    expect(critiqueCard.textContent).toContain("Clear hybrid boundaries.");
    expect(askButton.getAttribute("aria-busy")).toBe("false");

    await fireEvent.click(
      screen.getByRole("button", { name: "Add question to Access" }),
    );
    expect(
      (screen.getAllByLabelText("Open questions")[5] as HTMLTextAreaElement)
        .value,
    ).toContain("How do bailiffs spot unlicensed bone needles?");
  });

  it("is registered in discovery governance and static sitemap", () => {
    expect(listGovernedPaths()).toContain("/tools/magic-system-evaluator");
    expect(
      entries.find((e) => e.canonicalPath === "/tools/magic-system-evaluator"),
    ).toBeDefined();
    expect(STATIC_SITEMAP_ROUTES.map((r) => r.path)).toContain(
      "/tools/magic-system-evaluator",
    );
  });

  it("supports Hard/Soft intent switching, N/A rationale, filtering, offline notice, and Markdown/JSON downloads", async () => {
    online.current = false;
    const createObjectURL = vi.fn(() => "blob:magic-test");
    const revokeObjectURL = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      render(RoutePage);

      expect(
        screen.getByText(/You appear to be offline\. Reconnect if you want/i),
      ).toBeTruthy();

      await fireEvent.click(screen.getByRole("radio", { name: /Soft magic/ }));
      await fireEvent.click(
        screen.getByRole("button", { name: /Needs revision \(0\)/ }),
      );
      expect(
        screen.getByText(/No dimensions currently match the "Needs revision"/),
      ).toBeTruthy();

      await fireEvent.click(
        screen.getByRole("button", { name: "Show all ten dimensions" }),
      );

      // Mark Exploits as N/A and check intent-aligned soft-magic note
      const exploitsGroup = screen.getByRole("group", {
        name: "Status for Exploits",
      });
      const naBtn = Array.from(exploitsGroup.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "N/A",
      )!;
      await fireEvent.click(naBtn);
      expect(document.body.textContent).toContain(
        "Intentional N/A choices match soft-magic goals",
      );

      // Download Markdown and JSON
      await fireEvent.click(
        screen.getByRole("button", { name: "Download Markdown" }),
      );
      await fireEvent.click(
        screen.getByRole("button", { name: "Download JSON" }),
      );
      expect(createObjectURL).toHaveBeenCalledTimes(2);
      expect(clickSpy).toHaveBeenCalledTimes(2);
      expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      clickSpy.mockRestore();
    }
  });
});
