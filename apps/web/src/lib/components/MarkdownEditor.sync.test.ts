/** @vitest-environment jsdom */

import type { Editor } from "@tiptap/core";
import { render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

const { getMarkdownSpy, editorRef } = vi.hoisted(() => ({
  getMarkdownSpy: vi.fn(),
  editorRef: { current: null as Editor | null },
}));

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { resolveImageUrl: vi.fn(), releaseImageUrl: vi.fn() },
}));
vi.mock("tiptap-markdown", async (importOriginal) => {
  const actual = await importOriginal<typeof import("tiptap-markdown")>();
  const WrappedMarkdown = actual.Markdown.extend({
    onBeforeCreate() {
      this.parent?.();
      editorRef.current = this.editor;
      const originalGetMarkdown = this.editor.storage.markdown.getMarkdown;
      this.editor.storage.markdown.getMarkdown = () => {
        getMarkdownSpy();
        return originalGetMarkdown();
      };
    },
  });
  return {
    ...actual,
    Markdown: WrappedMarkdown,
  };
});

import MarkdownEditor from "./MarkdownEditor.svelte";

describe("MarkdownEditor sync optimization", () => {
  afterEach(() => {
    getMarkdownSpy.mockReset();
    editorRef.current = null;
  });

  it("calls getMarkdown() once per keystroke echo instead of twice", async () => {
    const onUpdate = vi.fn();
    const { rerender } = render(MarkdownEditor, {
      props: {
        content: "Hello",
        editable: true,
        onUpdate,
        testId: "sync-echo",
      },
    });

    const surface = await screen.findByTestId("sync-echo");
    await waitFor(() => expect(surface.textContent).toContain("Hello"));
    expect(getMarkdownSpy).toHaveBeenCalledTimes(0);

    const ed = editorRef.current;
    expect(ed).not.toBeNull();

    // Simulate user edit inside ProseMirror
    const endPos = ed!.state.doc.content.size - 1;
    ed!.view.dispatch(ed!.state.tr.insertText(" world", endPos));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenLastCalledWith("Hello world");
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);

    // Parent echoes the emitted string back into content
    await rerender({
      content: "Hello world",
      editable: true,
      onUpdate,
      testId: "sync-echo",
    });

    expect(surface.textContent).toContain("Hello world");
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);
  });

  it("skips redundant getMarkdown() when deleting all content to empty string ''", async () => {
    const onUpdate = vi.fn();
    const { rerender } = render(MarkdownEditor, {
      props: {
        content: "Clear me",
        editable: true,
        onUpdate,
        testId: "sync-empty",
      },
    });

    const surface = await screen.findByTestId("sync-empty");
    await waitFor(() => expect(surface.textContent).toContain("Clear me"));

    const ed = editorRef.current!;
    ed.view.dispatch(ed.state.tr.delete(0, ed.state.doc.content.size));

    expect(onUpdate).toHaveBeenLastCalledWith("");
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);

    await rerender({
      content: "",
      editable: true,
      onUpdate,
      testId: "sync-empty",
    });

    expect(surface.textContent).toBe("");
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);
  });

  it("syncs external content changes (entity switch, revert, and '' reset) into ProseMirror DOM", async () => {
    const onUpdate = vi.fn();
    const { rerender } = render(MarkdownEditor, {
      props: {
        content: "Entity A",
        editable: true,
        onUpdate,
        testId: "sync-external",
      },
    });

    const surface = await screen.findByTestId("sync-external");
    await waitFor(() => expect(surface.textContent).toContain("Entity A"));

    // Edit and echo first to verify token consumption does not block later external changes
    const ed = editorRef.current!;
    const endPos = ed.state.doc.content.size - 1;
    ed.view.dispatch(ed.state.tr.insertText(" edited", endPos));
    await rerender({
      content: "Entity A edited",
      editable: true,
      onUpdate,
      testId: "sync-external",
    });
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);

    // Switch to another entity ($effect check + setContent synchronous onUpdate)
    await rerender({
      content: "Entity B",
      editable: true,
      onUpdate,
      testId: "sync-external",
    });
    await waitFor(() => expect(surface.textContent).toContain("Entity B"));
    expect(getMarkdownSpy).toHaveBeenCalledTimes(3);

    // Revert back to original
    await rerender({
      content: "Entity A",
      editable: true,
      onUpdate,
      testId: "sync-external",
    });
    await waitFor(() => expect(surface.textContent).toContain("Entity A"));
    expect(getMarkdownSpy).toHaveBeenCalledTimes(5);

    // Reset to empty string (e.g. composer submit)
    await rerender({
      content: "",
      editable: true,
      onUpdate,
      testId: "sync-external",
    });
    await waitFor(() => expect(surface.textContent).toBe(""));
    expect(getMarkdownSpy).toHaveBeenCalledTimes(7);
  });

  it("clears the echo cache when onUpdate throws so subsequent external updates still sync", async () => {
    const throwingOnUpdate = vi.fn(() => {
      throw new Error("parent save failed");
    });

    const { rerender } = render(MarkdownEditor, {
      props: {
        content: "Start",
        editable: true,
        onUpdate: throwingOnUpdate,
        testId: "sync-error",
      },
    });

    const surface = await screen.findByTestId("sync-error");
    await waitFor(() => expect(surface.textContent).toContain("Start"));

    const ed = editorRef.current!;
    const endPos = ed.state.doc.content.size - 1;
    expect(() => ed.view.dispatch(ed.state.tr.insertText("!", endPos))).toThrow(
      "parent save failed",
    );
    expect(getMarkdownSpy).toHaveBeenCalledTimes(1);

    const safeOnUpdate = vi.fn();
    // Even if parent sends the exact string that threw, cache was cleared so getMarkdown() runs
    await rerender({
      content: "Start!",
      editable: true,
      onUpdate: safeOnUpdate,
      testId: "sync-error",
    });
    expect(getMarkdownSpy).toHaveBeenCalledTimes(2);

    // Subsequent external update updates the rendered DOM cleanly
    await rerender({
      content: "External recovery",
      editable: true,
      onUpdate: safeOnUpdate,
      testId: "sync-error",
    });

    await waitFor(() =>
      expect(surface.textContent).toContain("External recovery"),
    );
    expect(safeOnUpdate).toHaveBeenCalledWith("External recovery");
    expect(getMarkdownSpy).toHaveBeenCalledTimes(4);
  });

  it("restores raw [[The Salt Road]] wikilink syntax across editable true -> false -> true transitions", async () => {
    const onUpdate = vi.fn();
    const entityIndex = [{ id: "salt-road", text: "the salt road" }];
    const { rerender } = render(MarkdownEditor, {
      props: {
        content: "Walk [[The Salt Road]].",
        editable: true,
        entityIndex,
        onUpdate,
        testId: "sync-wikilink-toggle",
      },
    });

    const surface = await screen.findByTestId("sync-wikilink-toggle");
    await waitFor(() =>
      expect(surface.textContent).toContain("Walk [[The Salt Road]]."),
    );

    // Switch to read-only: brackets stripped, entity linked
    await rerender({
      content: "Walk [[The Salt Road]].",
      editable: false,
      entityIndex,
      onUpdate,
      testId: "sync-wikilink-toggle",
    });
    await waitFor(() =>
      expect(surface.textContent).toContain("Walk The Salt Road."),
    );
    expect(surface.textContent).not.toContain("[[");

    // Switch back to editable: must query getMarkdown() and restore raw syntax
    await rerender({
      content: "Walk [[The Salt Road]].",
      editable: true,
      entityIndex,
      onUpdate,
      testId: "sync-wikilink-toggle",
    });
    await waitFor(() =>
      expect(surface.textContent).toContain("Walk [[The Salt Road]]."),
    );
    expect(getMarkdownSpy).toHaveBeenCalled();
  });
});
