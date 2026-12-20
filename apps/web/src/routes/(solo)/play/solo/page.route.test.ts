/** @vitest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const basePathState = vi.hoisted(() => ({ value: "" }));
vi.mock("#lib/utils/base-path.js", () => ({
  basePath: () => basePathState.value,
}));

const appPageState = vi.hoisted(() => ({
  status: 404,
  error: { message: "Page not found" } as { message?: string } | null,
}));
vi.mock("$app/state", () => ({
  page: appPageState,
}));

const themeMock = vi.hoisted(() => ({
  init: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: themeMock,
}));

import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import SoloLayout from "../../+layout.svelte";
import SoloError from "../../+error.svelte";
import SoloPage from "./+page.svelte";

beforeEach(() => {
  basePathState.value = "";
  appPageState.status = 404;
  appPageState.error = { message: "Page not found" };
  sessionModeStore.isGuestMode = false;
  guestVault.publishId = null;
  themeMock.init.mockClear();
});

describe("(solo)/play/solo route", () => {
  it("renders the dedicated layout, initializes theme, and omits workspace chrome", async () => {
    const child = createRawSnippet(() => ({
      render: () => '<p data-testid="solo-child">Solo body</p>',
    }));
    render(SoloLayout, { children: child });

    expect(screen.getByTestId("solo-adventure-layout")).toBeTruthy();
    expect(screen.getByTestId("solo-child")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Skip to content" })).toBeTruthy();
    expect(screen.queryByTestId("graph-canvas")).toBeNull();
    expect(screen.queryByTestId("oracle-sidebar-panel")).toBeNull();
    expect(screen.queryByTestId("adventure-workspace")).toBeNull();
    await waitFor(() => expect(themeMock.init).toHaveBeenCalledOnce());
  });

  it("renders the empty solo library with basePath-aware Play link", () => {
    basePathState.value = "/codex";
    render(SoloPage);
    expect(screen.getByTestId("solo-adventure-empty")).toBeTruthy();
    expect(screen.getByTestId("solo-back-to-play").getAttribute("href")).toBe(
      "/codex/play",
    );
    expect(screen.queryByTestId("solo-adventure-menu")).toBeNull();
  });

  it("blocks guest sessions and returns to the published guest vault when available", async () => {
    sessionModeStore.isGuestMode = true;
    guestVault.publishId = "pub-42";
    const { rerender } = render(SoloPage);
    expect(screen.getByTestId("solo-adventure-guest-notice")).toBeTruthy();
    expect(screen.getByTestId("solo-guest-return").getAttribute("href")).toBe(
      "/guest/pub-42",
    );

    guestVault.publishId = null;
    await rerender({});
    expect(screen.getByTestId("solo-guest-return").getAttribute("href")).toBe(
      "/play",
    );
  });

  it("renders the dedicated error boundary with basePath-aware links", () => {
    basePathState.value = "/codex";
    appPageState.status = 500;
    appPageState.error = { message: "Could not load adventure." };
    render(SoloError);

    const err = screen.getByTestId("solo-adventure-route-error");
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toContain("500");
    expect(err.textContent).toContain("Could not load adventure.");
    expect(
      screen.getByRole("link", { name: "Solo library" }).getAttribute("href"),
    ).toBe("/codex/play/solo");
    expect(
      screen.getByRole("link", { name: "Back to Play" }).getAttribute("href"),
    ).toBe("/codex/play");
  });
});
