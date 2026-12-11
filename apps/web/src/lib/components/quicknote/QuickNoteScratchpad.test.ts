/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no Web Animations API, which Svelte's transitions drive.
vi.mock("svelte/transition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("svelte/transition")>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}));

// jsdom has no pointer capture either, which the resize handle relies on.
if (typeof Element !== "undefined") {
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
}

// The journal and note-list views have their own tests; this file is about
// which one the panel shows.
vi.mock("./SessionJournalView.svelte", () => {
  return {
    default: (anchor: any) => {
      const el = document.createElement("div");
      el.setAttribute("data-testid", "journal-view-stub");
      anchor.before(el);
    },
  };
});
vi.mock("./NoteHistory.svelte", () => ({
  default: (anchor: any) => {
    const el = document.createElement("div");
    el.setAttribute("data-testid", "note-history-stub");
    anchor.before(el);
  },
}));

import QuickNoteScratchpad from "./QuickNoteScratchpad.svelte";
import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

function memoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

let storage: StorageLike;

describe("QuickNoteScratchpad tabs", () => {
  beforeEach(() => {
    storage = memoryStorage();
    quickNoteStore.currentNote = {
      id: 1,
      vaultId: "vault-1",
      content: "A draft",
      status: "active",
      createdAt: 1,
    } as any;
    quickNoteStore.activeTab = "notes";
    quickNoteStore.isOpen = true;
    quickNoteStore.isElevating = false;
  });

  afterEach(() => {
    quickNoteStore.isOpen = false;
    quickNoteStore.activeTab = "notes";
    quickNoteStore.currentNote = null;
    quickNoteStore.isElevating = false;
  });

  it("renders the journal view when the store's tab is journal", () => {
    quickNoteStore.activeTab = "journal";
    render(QuickNoteScratchpad, { props: { storage } });

    expect(screen.getByTestId("quicknote-journal-panel")).toBeTruthy();
    expect(screen.queryByTestId("note-history-stub")).toBeNull();
  });

  it("writes tab clicks back to the store", async () => {
    render(QuickNoteScratchpad, { props: { storage } });
    expect(screen.getByTestId("note-history-stub")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("quicknote-tab-journal"));
    expect(quickNoteStore.activeTab).toBe("journal");
    expect(screen.getByTestId("quicknote-journal-panel")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("quicknote-tab-notes"));
    expect(quickNoteStore.activeTab).toBe("notes");
  });

  it("still shows the notes tab by default and leaves the journal hidden (FR-023)", () => {
    render(QuickNoteScratchpad, { props: { storage } });

    expect(screen.getByTestId("note-history-stub")).toBeTruthy();
    expect(screen.queryByTestId("quicknote-journal-panel")).toBeNull();
  });

  it("gives the quick note editor an accessible name", () => {
    render(QuickNoteScratchpad, { props: { storage } });

    expect(
      screen.getByRole("textbox", { name: "Quick note content" }),
    ).toBeTruthy();
  });

  it("announces when a quick note is being made into an entity", async () => {
    render(QuickNoteScratchpad, { props: { storage } });

    const makeEntityButton = screen.getByRole("button", {
      name: "Make Entity",
    }) as HTMLButtonElement;
    expect(makeEntityButton.getAttribute("aria-busy")).toBe("false");
    expect(makeEntityButton.disabled).toBe(false);

    quickNoteStore.isElevating = true;
    await tick();

    const busyButton = screen.getByRole("button", {
      name: "Making...",
    }) as HTMLButtonElement;
    expect(busyButton.getAttribute("aria-busy")).toBe("true");
    expect(busyButton.disabled).toBe(true);
    expect(busyButton.querySelector("span")?.className).toContain(
      "icon-[lucide--loader-2]",
    );
  });
});

describe("QuickNoteScratchpad — resizing (#3490)", () => {
  beforeEach(() => {
    storage = memoryStorage();
    quickNoteStore.currentNote = null;
    quickNoteStore.activeTab = "notes";
    quickNoteStore.isOpen = true;
  });

  afterEach(() => {
    quickNoteStore.isOpen = false;
  });

  it("grows the card, centred, when the resize handle is dragged outward", async () => {
    render(QuickNoteScratchpad, { props: { storage } });

    const card = screen.getByTestId("quicknote-scratchpad");
    const startWidth = parseInt(card.style.width, 10);
    const startHeight = parseInt(card.style.height, 10);

    const handle = screen.getByTestId("quicknote-scratchpad-resize-handle");
    await fireEvent.pointerDown(handle, {
      button: 0,
      clientX: 500,
      clientY: 400,
      pointerId: 1,
    });
    await fireEvent.pointerMove(handle, {
      clientX: 540,
      clientY: 430,
      pointerId: 1,
    });
    await fireEvent.pointerUp(handle, { pointerId: 1 });

    // Growing by `delta` on one corner widens/heightens by `2 * delta`, so
    // the card stays centred instead of only growing toward that corner.
    expect(parseInt(card.style.width, 10)).toBe(startWidth + 80);
    expect(parseInt(card.style.height, 10)).toBe(startHeight + 60);

    const saved = JSON.parse(
      storage.getItem("codex_quicknote_scratchpad_size") || "{}",
    );
    expect(saved.width).toBe(startWidth + 80);
    expect(saved.height).toBe(startHeight + 60);
  });

  it("restores a previously saved size on reopen", () => {
    storage.setItem(
      "codex_quicknote_scratchpad_size",
      JSON.stringify({ x: 100, y: 100, width: 900, height: 600 }),
    );

    render(QuickNoteScratchpad, { props: { storage } });

    const card = screen.getByTestId("quicknote-scratchpad");
    expect(card.style.width).toBe("900px");
    expect(card.style.height).toBe("600px");
  });

  it("does not write to storage on a resize-handle click without movement (negative)", async () => {
    render(QuickNoteScratchpad, { props: { storage } });

    const setItemSpy = vi.spyOn(storage, "setItem");

    const handle = screen.getByTestId("quicknote-scratchpad-resize-handle");
    await fireEvent.pointerDown(handle, {
      button: 0,
      clientX: 500,
      clientY: 400,
      pointerId: 1,
    });
    await fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });

  it("resizes with arrow keys and persists the keyboard-selected size", async () => {
    render(QuickNoteScratchpad, { props: { storage } });

    const card = screen.getByTestId("quicknote-scratchpad");
    const startWidth = parseInt(card.style.width, 10);
    const startHeight = parseInt(card.style.height, 10);
    const handle = screen.getByTestId("quicknote-scratchpad-resize-handle");
    handle.focus();

    await fireEvent.keyDown(handle, { key: "ArrowRight" });
    await fireEvent.keyDown(handle, { key: "ArrowDown" });

    expect(parseInt(card.style.width, 10)).toBe(startWidth + 24);
    expect(parseInt(card.style.height, 10)).toBe(startHeight + 24);

    const saved = JSON.parse(
      storage.getItem("codex_quicknote_scratchpad_size") || "{}",
    );
    expect(saved.width).toBe(startWidth + 24);
    expect(saved.height).toBe(startHeight + 24);
  });
});
