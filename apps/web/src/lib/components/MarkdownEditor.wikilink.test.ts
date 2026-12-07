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
