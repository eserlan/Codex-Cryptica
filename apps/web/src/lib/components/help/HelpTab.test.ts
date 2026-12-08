/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.hoisted(() => vi.fn());
const helpState = vi.hoisted(() => ({
  articlesError: false,
  searchResults: [] as {
    id: string;
    title: string;
    labels: string[];
    content: string;
  }[],
  expandedId: null as string | null,
}));
const sessionModeState = vi.hoisted(() => ({
  isGuestMode: false,
  guestUsername: null as string | null,
}));
const parseMock = vi.hoisted(() => vi.fn());
vi.mock("$app/env", () => ({ browser: true }));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeState,
}));
vi.mock("#lib/stores/ui/feedback-dialog.svelte.js", () => ({
  feedbackDialog: { open },
}));
vi.mock("#lib/stores/help.svelte.js", () => ({
  helpStore: {
    get articlesError() {
      return helpState.articlesError;
    },
    searchQuery: "",
    get searchResults() {
      return helpState.searchResults;
    },
    get expandedId() {
      return helpState.expandedId;
    },
    setSearchQuery: vi.fn(),
    openHelpWindow: vi.fn(),
    startTour: vi.fn(),
    ensureIndex: vi.fn(),
    toggleArticle: vi.fn(),
    copyShareLink: vi.fn(),
  },
}));
vi.mock("#lib/services/parser.js", () => ({
  parserService: { parse: parseMock },
}));
vi.mock("#lib/utils/markdown.js", () => ({ renderMarkdown: (s: string) => s }));

import HelpTab from "./HelpTab.svelte";

describe("HelpTab", () => {
  beforeEach(() => {
    helpState.articlesError = false;
    helpState.searchResults = [];
    helpState.expandedId = null;
    sessionModeState.isGuestMode = false;
    sessionModeState.guestUsername = null;
    parseMock.mockReset();
  });

  it("offers reload recovery when the article index chunk fails", async () => {
    helpState.articlesError = true;
    const reloadPage = vi.fn();
    render(HelpTab, { props: { reloadPage } });
    await fireEvent.click(
      screen.getByRole("button", { name: "Reload page to retry" }),
    );
    expect(reloadPage).toHaveBeenCalledOnce();
    helpState.articlesError = false;
  });

  it("offers Report a problem once, for the help area", async () => {
    open.mockClear();
    render(HelpTab, { props: {} });
    expect(
      screen.getAllByRole("button", { name: "Report a problem" }),
    ).toHaveLength(1);
    await fireEvent.click(
      screen.getByRole("button", { name: "Report a problem" }),
    );
    expect(open).toHaveBeenCalledWith({ area: "help" });
  });

  it.each([
    ["a GM", false, null, false],
    ["a published visitor", true, null, false],
    ["a live player", true, "Rin", true],
  ])(
    "opens ordinary help article links in a new tab only for %s (#5519)",
    async (_who, guestMode, username, opensInNewTab) => {
      sessionModeState.isGuestMode = guestMode;
      sessionModeState.guestUsername = username;
      helpState.searchResults = [
        {
          id: "guide-1",
          title: "Finding your way",
          labels: ["guide"],
          content: "See [Explore](/explore) or [Top](#top).",
        },
      ];
      helpState.expandedId = "guide-1";
      parseMock.mockResolvedValue(
        '<p>See <a href="/explore">Explore</a> or <a href="#top">Top</a>.</p>',
      );

      render(HelpTab, { props: {} });

      const exploreLink = await waitFor(() =>
        screen.getByRole("link", { name: "Explore" }),
      );
      const hashLink = screen.getByRole("link", { name: "Top" });

      if (opensInNewTab) {
        expect(exploreLink.getAttribute("target")).toBe("_blank");
        expect(exploreLink.getAttribute("rel")).toContain("noopener");
        expect(exploreLink.getAttribute("rel")).toContain("noreferrer");
      } else {
        expect(exploreLink.getAttribute("target")).toBeNull();
      }
      expect(hashLink.getAttribute("target")).toBeNull();
    },
  );
});
