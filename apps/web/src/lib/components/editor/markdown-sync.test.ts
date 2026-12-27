import { describe, expect, it, vi } from "vitest";
import {
  createMarkdownSyncState,
  emitMarkdownUpdate,
  resolveMarkdownSyncAction,
} from "./markdown-sync";

describe("markdown-sync", () => {
  it("initializes an empty sync state", () => {
    expect(createMarkdownSyncState()).toEqual({
      lastAppliedContent: undefined,
      lastAppliedEditable: undefined,
      lastAppliedLookup: undefined,
      lastEmittedMarkdown: undefined,
    });
  });

  it("skips getMarkdown() on echoed keystroke in editable mode", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Hello";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    const onUpdate = vi.fn();
    emitMarkdownUpdate(state, () => "Hello world", onUpdate);

    expect(onUpdate).toHaveBeenCalledWith("Hello world");
    expect(state.lastEmittedMarkdown).toBe("Hello world");

    const syncGetMarkdown = vi.fn(() => "Hello world");
    const action = resolveMarkdownSyncAction(
      state,
      { content: "Hello world", editable: true, entityLookup: lookup },
      syncGetMarkdown,
    );

    expect(action).toBe("none");
    expect(syncGetMarkdown).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();
  });

  it("handles empty-string '' echo without falling back to truthiness", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Some text";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    const onUpdate = vi.fn();
    emitMarkdownUpdate(state, () => "", onUpdate);

    expect(onUpdate).toHaveBeenCalledWith("");
    expect(state.lastEmittedMarkdown).toBe("");

    const syncGetMarkdown = vi.fn(() => "");
    const action = resolveMarkdownSyncAction(
      state,
      { content: "", editable: true, entityLookup: lookup },
      syncGetMarkdown,
    );

    expect(action).toBe("none");
    expect(syncGetMarkdown).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();
  });

  it("consumes the cached echo token once so subsequent external updates compare against live getMarkdown()", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Initial";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    emitMarkdownUpdate(state, () => "Edited", vi.fn());

    const syncGetMarkdown = vi.fn(() => "Edited");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Edited", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("none");
    expect(syncGetMarkdown).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();

    state.lastAppliedContent = "Edited";

    // External update to a new value (or reverted back to "Initial") must query live getMarkdown()
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Initial", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);

    // Even if content switches back to "Edited" later without a new emission, the consumed token is not reused
    state.lastAppliedContent = "Initial";
    syncGetMarkdown.mockReturnValue("Initial");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Edited", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(2);
  });

  it("handles rapid batched edits before $effect flushes", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "a";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    const onUpdate = vi.fn();
    emitMarkdownUpdate(state, () => "ab", onUpdate);
    emitMarkdownUpdate(state, () => "abc", onUpdate);

    const syncGetMarkdown = vi.fn(() => "abc");
    const action = resolveMarkdownSyncAction(
      state,
      { content: "abc", editable: true, entityLookup: lookup },
      syncGetMarkdown,
    );

    expect(action).toBe("none");
    expect(syncGetMarkdown).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();
  });

  it("skips getMarkdown() in editable mode when content is unchanged even if entityLookup changes", () => {
    const state = createMarkdownSyncState();
    const lookup1 = new Map<string, string>([["alpha", "1"]]);
    const lookup2 = new Map<string, string>([["beta", "2"]]);
    state.lastAppliedContent = "Same content";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup1;

    const syncGetMarkdown = vi.fn(() => "Same content");
    const action = resolveMarkdownSyncAction(
      state,
      { content: "Same content", editable: true, entityLookup: lookup2 },
      syncGetMarkdown,
    );

    expect(action).toBe("none");
    expect(syncGetMarkdown).not.toHaveBeenCalled();
  });

  it("applies external content changes, reverts, resets to '', and parent-transformed strings", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Draft";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    // Parent transforms emitted string instead of echoing verbatim
    emitMarkdownUpdate(state, () => "Draft updated", vi.fn());
    const syncGetMarkdown = vi.fn(() => "Draft updated");
    expect(
      resolveMarkdownSyncAction(
        state,
        {
          content: "Draft updated (sanitized)",
          editable: true,
          entityLookup: lookup,
        },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);
    expect(state.lastEmittedMarkdown).toBeUndefined();

    // Parent resets to "" (e.g. composer submit) after an echoed edit
    state.lastAppliedContent = "Draft updated (sanitized)";
    syncGetMarkdown.mockReturnValue("Draft updated (sanitized)");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(2);

    // If editor already matches external content, returns "none" without re-applying
    state.lastAppliedContent = "Other";
    syncGetMarkdown.mockReturnValue("Synced");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Synced", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("none");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(3);
  });

  it("never trusts stale cache across editable true -> false -> true transitions and re-applies readonly lookup changes", () => {
    const state = createMarkdownSyncState();
    const lookup1 = new Map<string, string>([["the salt road", "salt-road"]]);
    const lookup2 = new Map<string, string>([
      ["the salt road", "salt-road"],
      ["thorne", "thorne-1"],
    ]);
    state.lastAppliedContent = "Walk [[The Salt Road]]";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup1;

    emitMarkdownUpdate(state, () => "Walk [[The Salt Road]] today", vi.fn());
    const syncGetMarkdown = vi.fn(() => "Walk The Salt Road today");

    // Switching editable true -> false clears cache and applies readonly
    expect(
      resolveMarkdownSyncAction(
        state,
        {
          content: "Walk [[The Salt Road]] today",
          editable: false,
          entityLookup: lookup1,
        },
        syncGetMarkdown,
      ),
    ).toBe("apply-readonly");
    expect(state.lastEmittedMarkdown).toBeUndefined();
    expect(syncGetMarkdown).not.toHaveBeenCalled();

    state.lastAppliedContent = "Walk [[The Salt Road]] today";
    state.lastAppliedEditable = false;
    state.lastAppliedLookup = lookup1;

    // Unchanged in readonly mode -> none
    expect(
      resolveMarkdownSyncAction(
        state,
        {
          content: "Walk [[The Salt Road]] today",
          editable: false,
          entityLookup: lookup1,
        },
        syncGetMarkdown,
      ),
    ).toBe("none");

    // entityLookup change in readonly mode -> apply-readonly
    expect(
      resolveMarkdownSyncAction(
        state,
        {
          content: "Walk [[The Salt Road]] today",
          editable: false,
          entityLookup: lookup2,
        },
        syncGetMarkdown,
      ),
    ).toBe("apply-readonly");
    state.lastAppliedLookup = lookup2;

    // Switching editable false -> true calls getMarkdown() and restores raw wikilink syntax
    // (even if lastEmittedMarkdown happened to match content)
    state.lastEmittedMarkdown = "Walk [[The Salt Road]] today";
    expect(
      resolveMarkdownSyncAction(
        state,
        {
          content: "Walk [[The Salt Road]] today",
          editable: true,
          entityLookup: lookup2,
        },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);
    expect(state.lastEmittedMarkdown).toBeUndefined();
  });

  it("preserves synchronous setContent re-emission so the follow-up echo skips getMarkdown()", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "old";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    const rawExternal = "  # Heading  ";
    const normalized = "# Heading";
    const syncGetMarkdown = vi.fn(() => "old");

    const action = resolveMarkdownSyncAction(
      state,
      { content: rawExternal, editable: true, entityLookup: lookup },
      syncGetMarkdown,
    );
    expect(action).toBe("apply-editable");
    expect(state.lastEmittedMarkdown).toBeUndefined();

    // Simulate tiptap-markdown setContent synchronously firing onUpdate with normalized markdown
    const onUpdate = vi.fn();
    emitMarkdownUpdate(state, () => normalized, onUpdate);
    expect(onUpdate).toHaveBeenCalledWith(normalized);

    // Caller commits applied props after setContent completes
    state.lastAppliedContent = rawExternal;
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    // Parent echoes normalized markdown back; should hit cache with 0 extra getMarkdown() calls
    const followUpAction = resolveMarkdownSyncAction(
      state,
      { content: normalized, editable: true, entityLookup: lookup },
      syncGetMarkdown,
    );
    expect(followUpAction).toBe("none");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);
  });

  it("supports synchronous flushSync inside onUpdate without leaving stale tokens", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Start";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    const syncGetMarkdown = vi.fn(() => "Next");
    emitMarkdownUpdate(
      state,
      () => "Next",
      (emitted) => {
        // Simulates parent updating prop and flushing effect synchronously during onUpdate
        const action = resolveMarkdownSyncAction(
          state,
          { content: emitted, editable: true, entityLookup: lookup },
          syncGetMarkdown,
        );
        expect(action).toBe("none");
        state.lastAppliedContent = emitted;
      },
    );

    expect(syncGetMarkdown).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();
  });

  it("clears lastEmittedMarkdown when getMarkdown() throws inside emitMarkdownUpdate", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Start";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    // Seed a previous valid emission first
    emitMarkdownUpdate(state, () => "Cached", vi.fn());
    expect(state.lastEmittedMarkdown).toBe("Cached");

    const onUpdate = vi.fn();
    expect(() =>
      emitMarkdownUpdate(
        state,
        () => {
          throw new Error("serializer failed");
        },
        onUpdate,
      ),
    ).toThrow("serializer failed");

    expect(onUpdate).not.toHaveBeenCalled();
    expect(state.lastEmittedMarkdown).toBeUndefined();

    // Subsequent sync to "Cached" must NOT hit stale cache
    const syncGetMarkdown = vi.fn(() => "Live");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Cached", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);
  });

  it("clears lastEmittedMarkdown when onUpdate() throws", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Start";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;

    expect(() =>
      emitMarkdownUpdate(
        state,
        () => "Broken emission",
        () => {
          throw new Error("parent callback failed");
        },
      ),
    ).toThrow("parent callback failed");

    expect(state.lastEmittedMarkdown).toBeUndefined();

    const syncGetMarkdown = vi.fn(() => "Different live doc");
    expect(
      resolveMarkdownSyncAction(
        state,
        { content: "Broken emission", editable: true, entityLookup: lookup },
        syncGetMarkdown,
      ),
    ).toBe("apply-editable");
    expect(syncGetMarkdown).toHaveBeenCalledTimes(1);
  });

  it("clears lastEmittedMarkdown and propagates error when getMarkdown() throws inside resolveMarkdownSyncAction", () => {
    const state = createMarkdownSyncState();
    const lookup = new Map<string, string>();
    state.lastAppliedContent = "Start";
    state.lastAppliedEditable = true;
    state.lastAppliedLookup = lookup;
    state.lastEmittedMarkdown = "Previous";

    expect(() =>
      resolveMarkdownSyncAction(
        state,
        { content: "External", editable: true, entityLookup: lookup },
        () => {
          throw new Error("sync getMarkdown failed");
        },
      ),
    ).toThrow("sync getMarkdown failed");

    expect(state.lastEmittedMarkdown).toBeUndefined();
  });
});
