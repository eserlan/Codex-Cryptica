/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { describe, expect, it, vi } from "vitest";
import SoloAdventureShell from "./SoloAdventureShell.svelte";

function activeSnippet() {
  return createRawSnippet(() => ({
    render: () => '<p data-testid="fixture-story">Turn 3 scene text.</p>',
  }));
}

describe("SoloAdventureShell", () => {
  it("renders a calm loading state without workspace chrome", () => {
    render(SoloAdventureShell, { status: "loading" });
    const loading = screen.getByTestId("solo-adventure-loading");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.textContent).toContain("Loading your solo library…");
    expect(screen.queryByTestId("solo-adventure-menu")).toBeNull();
    expect(screen.queryByTestId("adventure-workspace")).toBeNull();
    expect(screen.queryByTestId("oracle-sidebar-panel")).toBeNull();
  });

  it("renders error state with optional retry and Back to Play link", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(SoloAdventureShell, {
      status: "error",
      errorMessage: "Storage is temporarily unavailable.",
      onRetry,
      playHubHref: "/codex/play",
    });

    const alert = screen.getByTestId("solo-adventure-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("Storage is temporarily unavailable.");
    await fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByTestId("solo-back-to-play").getAttribute("href")).toBe(
      "/codex/play",
    );

    await rerender({ status: "error", errorMessage: null, onRetry: undefined });
    expect(screen.getByTestId("solo-adventure-error").textContent).toContain(
      "Unable to open your solo library right now.",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shows an empty library without unavailable menu buttons", () => {
    render(SoloAdventureShell, {
      status: "ready",
      capabilities: {
        continueAdventure: { available: false, onSelect: vi.fn() },
        startNew: { available: false, onSelect: vi.fn() },
      },
    });
    expect(screen.getByTestId("solo-adventure-empty")).toBeTruthy();
    expect(screen.queryByTestId("solo-adventure-menu")).toBeNull();
    expect(screen.queryByRole("button", { name: /continue/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /surprise me/i })).toBeNull();
  });

  it("renders supported menu actions and forwards selections", async () => {
    const onContinue = vi.fn();
    const onStart = vi.fn();
    render(SoloAdventureShell, {
      status: "ready",
      capabilities: {
        continueAdventure: {
          available: true,
          title: "North Pier",
          location: "Gatehouse",
          onSelect: onContinue,
        },
        startNew: { available: true, onSelect: onStart },
        chooseAdventure: { available: false, onSelect: vi.fn() },
      },
    });

    const menu = screen.getByTestId("solo-adventure-menu");
    expect(menu.tagName).toBe("NAV");
    await fireEvent.click(screen.getByTestId("solo-action-continue"));
    await fireEvent.click(screen.getByTestId("solo-action-start-new"));
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onStart).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("solo-action-choose-adventure")).toBeNull();
    expect(screen.queryByTestId("solo-action-surprise-me")).toBeNull();
  });

  it("blocks guest mode even when status is playing and capabilities exist", () => {
    render(SoloAdventureShell, {
      status: "playing",
      isGuest: true,
      guestReturnHref: "/guest/pub-1",
      activeTitle: "Secret Run",
      activeView: activeSnippet(),
      capabilities: {
        continueAdventure: { available: true, onSelect: vi.fn() },
      },
    });

    const notice = screen.getByTestId("solo-adventure-guest-notice");
    expect(notice.textContent).toContain("not available in guest mode");
    expect(screen.getByTestId("solo-guest-return").getAttribute("href")).toBe(
      "/guest/pub-1",
    );
    expect(screen.queryByTestId("fixture-story")).toBeNull();
    expect(screen.queryByTestId("solo-adventure-menu")).toBeNull();
    expect(screen.queryByTestId("solo-guest-exit-local")).toBeNull();
    expect(screen.queryByTestId("solo-guest-export-v1")).toBeNull();
  });

  it("offers guest escape and gates .v1.json export on canExport === true (#6444)", async () => {
    const onExitGuestAndPlay = vi.fn(async () => {});
    const onExportPendingGuest = vi.fn(async () => {});
    const { rerender } = render(SoloAdventureShell, {
      status: "ready",
      isGuest: true,
      guestReturnHref: "/guest/pub-1",
      pendingGuestExport: { title: "The Drowned Quay", canExport: false },
      onExitGuestAndPlay,
      onExportPendingGuest,
    });

    expect(screen.getByTestId("solo-guest-exit-local")).toBeTruthy();
    expect(screen.queryByTestId("solo-guest-export-v1")).toBeNull();
    expect(screen.getByTestId("solo-guest-return")).toBeTruthy();

    await rerender({
      status: "ready",
      isGuest: true,
      guestReturnHref: "/guest/pub-1",
      pendingGuestExport: { title: "The Drowned Quay", canExport: true },
      onExitGuestAndPlay,
      onExportPendingGuest,
    });

    const exportBtn = screen.getByTestId("solo-guest-export-v1");
    await fireEvent.click(exportBtn);
    expect(onExportPendingGuest).toHaveBeenCalledOnce();
    expect(
      (await screen.findByTestId("solo-guest-status")).textContent,
    ).toContain(".v1.json");

    await fireEvent.click(screen.getByTestId("solo-guest-exit-local"));
    expect(onExitGuestAndPlay).toHaveBeenCalledOnce();
  });

  it("renders an inline alert when guest escape fails", async () => {
    const onExitGuestAndPlay = vi
      .fn()
      .mockRejectedValue(new Error("Leave failed"));
    render(SoloAdventureShell, {
      status: "ready",
      isGuest: true,
      guestReturnHref: "/guest/pub-1",
      onExitGuestAndPlay,
    });

    await fireEvent.click(screen.getByTestId("solo-guest-exit-local"));
    const alert = await screen.findByTestId("solo-guest-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(screen.getByTestId("solo-adventure-guest-notice")).toBeTruthy();
  });

  it("exits to the solo library without losing progress, guards double taps, and restores focus", async () => {
    let resolveExit!: () => void;
    const onExitSession = vi.fn(
      () => new Promise<void>((resolve) => (resolveExit = resolve)),
    );
    const { rerender } = render(SoloAdventureShell, {
      status: "playing",
      activeTitle: "The Sunken Watchtower",
      activeView: activeSnippet(),
      onExitSession,
      capabilities: {
        continueAdventure: {
          available: true,
          title: "The Sunken Watchtower",
          location: "West Pier",
          onSelect: vi.fn(),
        },
      },
    });

    expect(screen.getByTestId("fixture-story")).toBeTruthy();
    const exitBtn = screen.getByTestId(
      "solo-exit-to-library",
    ) as HTMLButtonElement;
    await fireEvent.click(exitBtn);
    await fireEvent.click(exitBtn);
    expect(exitBtn.disabled).toBe(true);
    expect(onExitSession).toHaveBeenCalledOnce();

    resolveExit();
    await rerender({
      status: "ready",
      capabilities: {
        continueAdventure: {
          available: true,
          title: "The Sunken Watchtower",
          location: "West Pier",
          onSelect: vi.fn(),
        },
      },
    });
    const continueBtn = screen.getByTestId("solo-action-continue");
    expect(continueBtn.textContent).toContain("The Sunken Watchtower");
    expect(continueBtn.innerHTML).not.toMatch(/\bopacity-(?:90|95)\b/);
    expect(continueBtn.className).toContain("hover:ring-theme-text");
    expect(continueBtn.className).not.toContain("hover:ring-theme-text/");
    expect(continueBtn.className).not.toContain("hover:opacity-95");
    await waitFor(() => expect(document.activeElement).toBe(continueBtn));
  });

  it("keeps the player in the active view and shows an alert when exiting fails", async () => {
    const onExitSession = vi.fn().mockRejectedValue(new Error("disk busy"));
    render(SoloAdventureShell, {
      status: "playing",
      activeTitle: "The Sunken Watchtower",
      activeView: activeSnippet(),
      onExitSession,
    });

    await fireEvent.click(screen.getByTestId("solo-exit-to-library"));
    const alert = await screen.findByTestId("solo-exit-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("progress is still saved");
    expect(screen.getByTestId("fixture-story")).toBeTruthy();
  });

  it("moves focus to the start view heading on open and back to library actions on close or exit (#6153, #6160)", async () => {
    const startSnippet = createRawSnippet(() => ({
      render: () => `<div data-testid="fixture-start-form">Start form</div>`,
    }));
    const capabilities = {
      startNew: { available: true, onSelect: vi.fn() },
    };
    const { rerender } = render(SoloAdventureShell, {
      status: "ready",
      capabilities,
      showStartForm: false,
      startView: startSnippet,
    });

    await rerender({
      status: "ready",
      capabilities,
      showStartForm: true,
      startView: startSnippet,
    });
    const startHeader = await screen.findByTestId("solo-start-header");
    const startHeading = startHeader.querySelector("h1");
    await waitFor(() => expect(document.activeElement).toBe(startHeading));

    await rerender({
      status: "ready",
      capabilities,
      showStartForm: false,
      startView: startSnippet,
    });
    const startAction = await screen.findByTestId("solo-action-start-new");
    await waitFor(() => expect(document.activeElement).toBe(startAction));

    // Transitioning from playing straight to library (e.g. completion Return to library) focuses library action
    await rerender({
      status: "playing",
      capabilities,
      activeView: activeSnippet(),
      showStartForm: false,
      startView: startSnippet,
    });
    await rerender({
      status: "ready",
      capabilities,
      showStartForm: false,
      startView: startSnippet,
    });
    const returnedAction = await screen.findByTestId("solo-action-start-new");
    await waitFor(() => expect(document.activeElement).toBe(returnedAction));
  });
});
