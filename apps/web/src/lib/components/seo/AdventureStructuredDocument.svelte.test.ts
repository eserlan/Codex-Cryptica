/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdventureStructuredDocument from "./AdventureStructuredDocument.svelte";
import { ADVENTURE_SPOILER_COPY } from "./adventure-module-sections";

const SAMPLE_ADVENTURE_MD = [
  "## Initial Situation",
  "**Cold Open:** Salt spray whips across Ash Pier.",
  "",
  "## Primary Objective & Pressure",
  "Seal the floodgate before midnight.",
  "",
  "## Adventure Hooks",
  "- **Sinking Berth**: Your boat is trapped in the inner basin.",
  "",
  "## GM Briefing",
  "**GM Note:** Pell cut the chains.",
  "",
  "**Hidden Truth:** Pell sold the cipher to erase debt.",
  "",
  "**Villain Motive:** Keep the Admiralty away from the ledger.",
  "",
  "**Midpoint Turn:** The outer sluice collapses at hour four.",
  "",
  "## Key Locations",
  "- **Ash Pier**: Flooded timber wharf.",
  "",
  "## Important NPCs & Factions",
  "- **Harbourmaster Pell**: Port commander.",
  "  - **Secret:** Forged the salvage charter himself.",
  "  - **Leverage:** Owes sixty sovereigns to the Dock Guild.",
  "- **Captain Marrow**: Tide-runner.",
  "  - **Secret & Leverage:** Holds the stolen Tide-Key. | Leverage: Needs naval clearance.",
  "",
  "## Threats & Antagonists",
  "- **Rising Tide**: Floods lower cellars.",
  "- **Lock-Wardens**: Armed dock patrol.",
  "",
  "## Clues, Secrets & Discoveries",
  "| Discovery | Found At | Opens |",
  "| --- | --- | --- |",
  "| Brass Tide-Key | Ash Pier | Tide Vault |",
  "",
  "- **Brass Tide-Key**: Found at Ash Pier.",
  "",
  "### Escalation & Act Beats",
  "- **Act I**: Bells toll.",
  "- **Act II**: Sluice collapses.",
  "- **Act III**: Vault showdown.",
  "",
  "### Climax Crucible",
  "Confront Pell inside the drowning vault.",
].join("\n");

function mockMatchMedia(mobile: boolean) {
  let isMobile = mobile;
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation(() => ({
      get matches() {
        return isMobile;
      },
      addEventListener: (_event: string, fn: () => void) => {
        listeners.add(fn);
      },
      removeEventListener: (_event: string, fn: () => void) => {
        listeners.delete(fn);
      },
    })),
  );
  return {
    setMobile(next: boolean) {
      isMobile = next;
      for (const fn of listeners) fn();
    },
  };
}

describe("AdventureStructuredDocument", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders GM Briefing open by default with honest visual-only copy and syncs NPC secret hiding", async () => {
    mockMatchMedia(false);
    const onCopySection = vi.fn();

    const { container } = render(AdventureStructuredDocument, {
      props: {
        markdown: SAMPLE_ADVENTURE_MD,
        resultKey: 1,
        onCopySection,
      },
    });

    const card = screen.getByTestId("adventure-gm-briefing-card");
    expect(card.textContent).toContain(ADVENTURE_SPOILER_COPY.toggleHelp);
    expect(card.textContent).toContain("Pell sold the cipher to erase debt.");
    expect(container.textContent).toContain(
      "Forged the salvage charter himself.",
    );
    expect(container.textContent).toContain("Holds the stolen Tide-Key.");

    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.toggleHide }),
    );

    expect(screen.getByTestId("gm-briefing-shielded")).toBeTruthy();
    expect(card.textContent).not.toContain("Pell sold the cipher");
    expect(container.textContent).not.toContain(
      "Forged the salvage charter himself.",
    );
    expect(container.textContent).not.toContain("Holds the stolen Tide-Key.");
    expect(container.textContent).toContain("Owes sixty sovereigns");
    expect(container.textContent).toContain("Needs naval clearance.");
    // Clues and climax stay visible
    expect(container.textContent).toContain("Brass Tide-Key");
    expect(container.textContent).toContain(
      "Confront Pell inside the drowning vault.",
    );

    // Copy MD always returns full unredacted markdown even while hidden
    await fireEvent.click(
      screen.getByRole("button", {
        name: /Copy Important NPCs & Factions as Markdown/i,
      }),
    );
    expect(onCopySection).toHaveBeenCalledWith(
      "important-npcs",
      expect.stringContaining("Forged the salvage charter himself."),
    );

    // Show restores briefing and NPC secrets
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.toggleShow }),
    );
    expect(card.textContent).toContain("Pell sold the cipher to erase debt.");
    expect(container.textContent).toContain(
      "Forged the salvage charter himself.",
    );
  });

  it("starts collapsible accordions open on desktop and collapsed on mobile, preserving manual overrides across resizes", async () => {
    const media = mockMatchMedia(true);

    const { rerender } = render(AdventureStructuredDocument, {
      props: {
        markdown: SAMPLE_ADVENTURE_MD,
        resultKey: 1,
      },
    });

    // Always-open sections stay visible on mobile
    expect(screen.getByTestId("adventure-section-key-locations")).toBeTruthy();
    expect(screen.getByTestId("adventure-section-important-npcs")).toBeTruthy();

    // Collapsible sections start collapsed on mobile (< 1024px)
    const threatsArticle = screen.getByTestId("adventure-collapsible-threats");
    const threatsBtn = within(threatsArticle).getByRole("button", {
      name: /Threats & Antagonists/i,
    });
    expect(threatsBtn.getAttribute("aria-expanded")).toBe("false");
    expect(
      within(threatsArticle)
        .getByTestId("section-item-count")
        .textContent?.trim(),
    ).toBe("2");
    expect(threatsArticle.textContent).not.toContain("Floods lower cellars.");

    // Clues counts 1 (deduped) and Climax (prose-only) omits count badge
    const cluesArticle = screen.getByTestId(
      "adventure-collapsible-clues-discoveries",
    );
    expect(
      within(cluesArticle)
        .getByTestId("section-item-count")
        .textContent?.trim(),
    ).toBe("1");
    const climaxArticle = screen.getByTestId(
      "adventure-collapsible-climax-crucible",
    );
    expect(
      within(climaxArticle).queryByTestId("section-item-count"),
    ).toBeNull();

    // Manually open Threats on mobile
    await fireEvent.click(threatsBtn);
    expect(threatsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(threatsArticle.textContent).toContain("Floods lower cellars.");

    // Resize to desktop, then back to mobile -> manual open override survives!
    media.setMobile(false);
    await Promise.resolve();
    const escalationBtn = within(
      screen.getByTestId("adventure-collapsible-escalation-beats"),
    ).getByRole("button", { name: /Escalation & Act Beats/i });
    expect(escalationBtn.getAttribute("aria-expanded")).toBe("true");

    media.setMobile(true);
    await Promise.resolve();
    expect(threatsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(escalationBtn.getAttribute("aria-expanded")).toBe("false");

    // New resultKey resets manual override back to viewport default
    await rerender({
      markdown: SAMPLE_ADVENTURE_MD,
      resultKey: 2,
    });
    expect(threatsBtn.getAttribute("aria-expanded")).toBe("false");
  });
});
