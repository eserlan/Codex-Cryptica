/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import GeneratorUpdateBanner from "./GeneratorUpdateBanner.svelte";

describe("GeneratorUpdateBanner", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("stays hidden on initial mount and emits no fetches", () => {
    const fetchFn = vi.fn();
    render(GeneratorUpdateBanner, {
      props: {
        checkSignal: 0,
        reload: vi.fn(),
        watcherOptions: {
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn,
          browser: true,
          isDev: false,
          navigator: { onLine: true, webdriver: false },
        },
      },
    });

    expect(screen.queryByRole("status")).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("skips the initial checkSignal value, checks on increment, and renders an accessible notice without auto-reloading", async () => {
    let nowMs = 100_000;
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ version: "build-2" }), { status: 200 }),
      );
    const reload = vi.fn();

    const { rerender } = render(GeneratorUpdateBanner, {
      props: {
        checkSignal: 0,
        reload,
        watcherOptions: {
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn,
          browser: true,
          isDev: false,
          navigator: { onLine: true, webdriver: false },
          cooldownMs: 60_000,
          now: () => nowMs,
        },
      },
    });

    expect(fetchFn).not.toHaveBeenCalled();

    // Advance beyond cooldown and simulate generation completion (resultVersion -> 1)
    nowMs += 61_000;
    await rerender({
      checkSignal: 1,
      reload,
    });

    const status = await screen.findByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-atomic")).toBe("true");
    expect(status.textContent).toContain(
      "A newer version is available. Reload when you're ready.",
    );
    expect(reload).not.toHaveBeenCalled();

    const reloadButton = screen.getByRole("button", { name: "Reload" });
    const dismissButton = screen.getByRole("button", {
      name: "Dismiss update notice",
    });
    expect(reloadButton.className).toContain("min-h-11");
    expect(dismissButton.className).toContain("min-h-11");
    expect(dismissButton.className).toContain("min-w-11");

    await fireEvent.click(reloadButton);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("hides the notice for the remainder of the session when Dismiss is clicked", async () => {
    let nowMs = 100_000;
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ version: "build-2" }), { status: 200 }),
      );

    const { rerender } = render(GeneratorUpdateBanner, {
      props: {
        checkSignal: 0,
        reload: vi.fn(),
        watcherOptions: {
          currentVersion: "build-1",
          versionUrl: "/_app/version.json",
          fetchFn,
          browser: true,
          isDev: false,
          navigator: { onLine: true, webdriver: false },
          cooldownMs: 60_000,
          now: () => nowMs,
        },
      },
    });

    nowMs += 61_000;
    await rerender({ checkSignal: 1 });
    await screen.findByRole("status");

    await fireEvent.click(
      screen.getByRole("button", { name: "Dismiss update notice" }),
    );
    expect(screen.queryByRole("status")).toBeNull();

    // Subsequent generation completions must not re-fetch or re-open the banner
    nowMs += 120_000;
    await rerender({ checkSignal: 2 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
