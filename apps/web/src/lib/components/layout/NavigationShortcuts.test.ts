// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import NavigationShortcuts from "./NavigationShortcuts.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";

vi.mock("$app/env", () => ({
  browser: true,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

const { sessionModeStoreMock, leaveLiveSessionMock } = vi.hoisted(() => ({
  sessionModeStoreMock: {
    isGuestMode: false,
    guestUsername: null as string | null,
  },
  leaveLiveSessionMock: vi.fn(),
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeStoreMock,
}));

vi.mock("./leave-session", () => ({
  leaveLiveSession: leaveLiveSessionMock,
}));

vi.mock("$app/navigation", () => ({
  beforeNavigate: vi.fn(),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    selectedEntityId: null,
    entities: {
      "entity-1": {},
      "entity-2": {},
    },
  },
}));

vi.mock("#lib/stores/navigation/NavigationHistoryStore.svelte.js", () => ({
  navigationHistoryStore: {
    past: [],
    future: [],
    push: vi.fn(),
    back: vi.fn().mockReturnValue(null),
    forward: vi.fn().mockReturnValue(null),
  },
}));

import { navigationHistoryStore } from "#lib/stores/navigation/NavigationHistoryStore.svelte.js";
import { beforeNavigate } from "$app/navigation";

describe("NavigationShortcuts", () => {
  const historyStore = navigationHistoryStore as any;

  beforeEach(() => {
    historyStore.past = [];
    historyStore.future = [];
    historyStore.push.mockClear();
    historyStore.back.mockClear();
    historyStore.forward.mockClear();

    modalUIStore.showSettings = false;
    modalUIStore.showZenMode = false;
    sessionModeStoreMock.isGuestMode = false;
    sessionModeStoreMock.guestUsername = null;
    leaveLiveSessionMock.mockReset();
    vi.mocked(beforeNavigate).mockReset();
  });

  it("should ignore shortcuts when an input is focused", async () => {
    render(NavigationShortcuts);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

    expect(historyStore.back).not.toHaveBeenCalled();

    input.remove();
  });

  it("should allow shortcuts in graph/canvas mode (no modal, no explorer restriction)", async () => {
    render(NavigationShortcuts);

    // Default state: no zen mode, no explorer focus, no modal — nav is allowed everywhere now
    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

    expect(historyStore.back).toHaveBeenCalled();
  });

  it("should ignore shortcuts when a non-zen modal is open", async () => {
    render(NavigationShortcuts);

    modalUIStore.showSettings = true;
    modalUIStore.showZenMode = false;

    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

    expect(historyStore.back).not.toHaveBeenCalled();

    modalUIStore.showSettings = false;
  });

  it("should allow shortcuts when Zen Mode is open", async () => {
    render(NavigationShortcuts);

    modalUIStore.showSettings = true; // A modal is open
    modalUIStore.showZenMode = true; // But zen mode is also open (Zen mode overrides)

    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

    expect(historyStore.back).toHaveBeenCalled();
  });

  it("should allow shortcuts when Explorer Focus is active", async () => {
    render(NavigationShortcuts);

    // Mock layout store property for isEntityExplorerWorkspace
    Object.defineProperty(layoutUIStore, "isEntityExplorerWorkspace", {
      get: () => true,
      configurable: true,
    });
    layoutUIStore.focusedEntityId = "entity-1";

    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

    expect(historyStore.back).toHaveBeenCalled();

    // reset
    Object.defineProperty(layoutUIStore, "isEntityExplorerWorkspace", {
      get: () => false,
      configurable: true,
    });
    layoutUIStore.focusedEntityId = null;
  });

  it("should call tryNavigate on valid shortcut when active", async () => {
    render(NavigationShortcuts);

    modalUIStore.showZenMode = true;

    await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });
    expect(historyStore.back).toHaveBeenCalled();

    await fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
    expect(historyStore.forward).toHaveBeenCalled();
  });

  it("records lastAppPath in modalUIStore when navigating from non-entity route", () => {
    let navigateCallback: (nav: any) => void = () => {};
    vi.mocked(beforeNavigate).mockImplementation((cb: any) => {
      navigateCallback = cb;
    });

    render(NavigationShortcuts);

    navigateCallback({
      from: { url: new URL("https://example.com/table?q=Aldric") },
      to: { url: new URL("https://example.com/vault/v1/entity/e1") },
      type: "link",
    });

    expect(modalUIStore.lastAppPath).toBe("/table?q=Aldric");
  });

  it("does not treat a zero-delta popstate as forward navigation", () => {
    let navigateCallback: (nav: any) => void = () => {};
    vi.mocked(beforeNavigate).mockImplementation((cb: any) => {
      navigateCallback = cb;
    });
    const cancel = vi.fn();

    render(NavigationShortcuts);

    navigateCallback({
      from: null,
      to: { url: new URL("https://example.com/table") },
      type: "popstate",
      delta: 0,
      cancel,
    });

    expect(historyStore.back).not.toHaveBeenCalled();
    expect(historyStore.forward).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each([
    ["a GM", false, null, false],
    ["a published visitor", true, null, false],
    ["a live player", true, "Rin", true],
  ])(
    "guards Shift+ArrowLeft history fallback for %s (#5519)",
    async (_who, guestMode, username, guarded) => {
      sessionModeStoreMock.isGuestMode = guestMode;
      sessionModeStoreMock.guestUsername = username;
      const backSpy = vi
        .spyOn(window.history, "back")
        .mockImplementation(() => {});
      const forwardSpy = vi
        .spyOn(window.history, "forward")
        .mockImplementation(() => {});

      try {
        render(NavigationShortcuts);
        await fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });

        expect(leaveLiveSessionMock).toHaveBeenCalledTimes(guarded ? 1 : 0);
        expect(backSpy).toHaveBeenCalledTimes(guarded ? 0 : 1);

        await fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
        expect(forwardSpy).toHaveBeenCalledTimes(guarded ? 0 : 1);
      } finally {
        backSpy.mockRestore();
        forwardSpy.mockRestore();
      }
    },
  );

  it.each([
    ["a GM", false, null, false],
    ["a published visitor", true, null, false],
    ["a live player", true, "Rin", true],
  ])(
    "guards browser Back popstate fallback for %s (#5519)",
    (_who, guestMode, username, guarded) => {
      sessionModeStoreMock.isGuestMode = guestMode;
      sessionModeStoreMock.guestUsername = username;
      let navigateCallback: (nav: any) => void = () => {};
      vi.mocked(beforeNavigate).mockImplementation((cb: any) => {
        navigateCallback = cb;
      });
      const cancel = vi.fn();

      render(NavigationShortcuts);
      navigateCallback({
        from: null,
        to: { url: new URL("https://example.com/") },
        type: "popstate",
        delta: -1,
        cancel,
      });

      expect(cancel).toHaveBeenCalledTimes(guarded ? 1 : 0);
      expect(leaveLiveSessionMock).toHaveBeenCalledTimes(guarded ? 1 : 0);
    },
  );

  it("allows in-session entity Back popstate for a live player without asking to leave (#5519)", () => {
    sessionModeStoreMock.isGuestMode = true;
    sessionModeStoreMock.guestUsername = "Rin";
    historyStore.back.mockReturnValueOnce("entity-1");
    let navigateCallback: (nav: any) => void = () => {};
    vi.mocked(beforeNavigate).mockImplementation((cb: any) => {
      navigateCallback = cb;
    });
    const cancel = vi.fn();

    render(NavigationShortcuts);
    navigateCallback({
      from: null,
      to: { url: new URL("https://example.com/") },
      type: "popstate",
      delta: -1,
      cancel,
    });

    expect(cancel).toHaveBeenCalledOnce();
    expect(leaveLiveSessionMock).not.toHaveBeenCalled();
  });
});
