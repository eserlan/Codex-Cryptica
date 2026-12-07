/** @vitest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { resolveImageUrl: vi.fn(), releaseImageUrl: vi.fn() },
}));

import MarkdownEditor from "./MarkdownEditor.svelte";

describe("MarkdownEditor wikilink rendering", () => {
  it("strips [[Target]] and [[Target|Alias]] brackets in read-only mode and links known entities", async () => {
    const onEntityClick = vi.fn();
    render(MarkdownEditor, {
      props: {
        content:
          "Smuggles goods north along [[The Salt Road]] with [[Captain Thorne|Thorne]].",
        editable: false,
        entityIndex: [{ id: "salt-road", text: "the salt road" }],
        onEntityClick,
        testId: "entity-prose",
      },
    });

    const surface = await screen.findByTestId("entity-prose");
    await waitFor(() =>
      expect(surface.textContent).toContain(
        "Smuggles goods north along The Salt Road with Thorne.",
      ),
    );
    expect(surface.textContent).not.toContain("[[");
    expect(surface.textContent).not.toContain("]]");

    const link = surface.querySelector<HTMLElement>(
      '[data-entity-id="salt-road"]',
    );
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe("The Salt Road");
    link?.click();
    expect(onEntityClick).toHaveBeenCalledWith("salt-road");
  });

  it("navigates to the target entity when clicking an aliased [[Target|Alias]] link", async () => {
    const onEntityClick = vi.fn();
    render(MarkdownEditor, {
      props: {
        content:
          "Meet [[Captain Thorne|Thorne]] and `` `[[Captain Thorne|Literal]]` ``.",
        editable: false,
        entityIndex: [{ id: "thorne-1", text: "captain thorne" }],
        onEntityClick,
        testId: "entity-prose-alias",
      },
    });

    const surface = await screen.findByTestId("entity-prose-alias");
    await waitFor(() =>
      expect(surface.textContent).toContain(
        "Meet Thorne and `[[Captain Thorne|Literal]]`.",
      ),
    );

    const aliasLink = surface.querySelector<HTMLElement>(
      '[data-entity-id="thorne-1"]',
    );
    expect(aliasLink).not.toBeNull();
    expect(aliasLink?.textContent).toBe("Thorne");
    aliasLink?.click();
    expect(onEntityClick).toHaveBeenCalledWith("thorne-1");
  });

  it("keeps malformed reserved-fragment links from blocking auto-link detection", async () => {
    render(MarkdownEditor, {
      props: {
        content: 'Visible <a href="#codex-entity-%">Captain Thorne</a> text.',
        editable: false,
        entityIndex: [{ id: "thorne-1", text: "captain thorne" }],
        testId: "malformed-entity-link",
      },
    });

    const surface = await screen.findByTestId("malformed-entity-link");
    await waitFor(() => {
      expect(surface.textContent).toContain("Visible Captain Thorne text.");
      expect(
        surface.querySelector('[data-entity-id="thorne-1"]'),
      ).not.toBeNull();
    });
  });

  it("preserves wikilinks inside quoted fences and indented code blocks in read-only mode", async () => {
    render(MarkdownEditor, {
      props: {
        content:
          "> ```\n> [[QuotedFence]]\n> ```\n\n    [[IndentedCode]]\n\nProse [[Captain Thorne|Thorne]].",
        editable: false,
        entityIndex: [{ id: "thorne-1", text: "captain thorne" }],
        testId: "entity-prose-code-blocks",
      },
    });

    const surface = await screen.findByTestId("entity-prose-code-blocks");
    await waitFor(() => expect(surface.textContent).toContain("Prose Thorne."));
    expect(surface.textContent).toContain("[[QuotedFence]]");
    expect(surface.textContent).toContain("[[IndentedCode]]");
  });

  it("preserves raw [[Target]] syntax in editable mode and inside code spans (negative)", async () => {
    render(MarkdownEditor, {
      props: {
        content: "Edit [[The Salt Road]] and `[[CodeLink]]`.",
        editable: true,
        testId: "entity-prose-edit",
      },
    });

    const surface = await screen.findByTestId("entity-prose-edit");
    await waitFor(() =>
      expect(surface.textContent).toContain("[[The Salt Road]]"),
    );
    expect(surface.textContent).toContain("[[CodeLink]]");
  });
});
