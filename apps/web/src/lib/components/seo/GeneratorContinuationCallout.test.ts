import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import GeneratorContinuationCallout from "./GeneratorContinuationCallout.svelte";
import { getGeneratorContinuationConfig } from "./generator-continuation";

const originalMatchMedia = window.matchMedia;

function mockMatchMedia(predicate: (query: string) => boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: predicate(query),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("GeneratorContinuationCallout", () => {
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  it("places Add to my Codex and local-first reassurance before the benefits heading for near-result placement", () => {
    const config = getGeneratorContinuationConfig("star-system")!;
    const onSaveToCodex = vi.fn();

    const { container } = render(GeneratorContinuationCallout, {
      props: { config, onSaveToCodex },
    });

    const primaryAction = screen.getByTestId("continuation-primary-action");
    const heading = screen.getByRole("heading", { name: config.headline });
    expect(
      primaryAction.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(container.querySelectorAll("#save-to-codex-btn")).toHaveLength(1);
    expect(
      screen.getByText("No account needed; stored locally in this browser."),
    ).toBeTruthy();
  });

  it("renders a compact mobile benefits summary with an accessible disclosure and no duplicate CTA", async () => {
    mockMatchMedia(() => false);

    const config = getGeneratorContinuationConfig("star-system")!;
    const { container } = render(GeneratorContinuationCallout, {
      props: { config, onSaveToCodex: vi.fn() },
    });

    const details = screen.getByTestId(
      "continuation-details",
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);

    const summaryToggle = screen.getByText("How your local Codex stores this");
    expect(summaryToggle.closest("summary")?.className).toContain(
      "min-h-[44px]",
    );

    await fireEvent.click(summaryToggle);
    expect(details.open).toBe(true);
    expect(screen.getByText(config.summary)).toBeTruthy();
    expect(container.querySelectorAll("#save-to-codex-btn")).toHaveLength(1);
  });

  it("expands the details disclosure by default on desktop viewports", () => {
    mockMatchMedia((query) => query === "(min-width: 768px)");

    const config = getGeneratorContinuationConfig("star-system")!;
    render(GeneratorContinuationCallout, {
      props: { config, onSaveToCodex: vi.fn() },
    });

    const details = screen.getByTestId(
      "continuation-details",
    ) as HTMLDetailsElement;
    expect(details.open).toBe(true);
  });

  it("shows saveError alert and disables CTA while saving", () => {
    const config = getGeneratorContinuationConfig("star-system")!;
    render(GeneratorContinuationCallout, {
      props: {
        config,
        isSaving: true,
        saveError: "Could not stage draft.",
        onSaveToCodex: vi.fn(),
      },
    });

    const btn = screen.getByRole("button", {
      name: config.ctaLabel,
    }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not stage draft.",
    );
  });
});
