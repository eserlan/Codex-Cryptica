import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({ browser: true }));

type Hooked = { themeStore?: unknown; __CODEX_PERFORMANCE_CAPTURE__?: boolean };
const target = () => window as unknown as Hooked;

describe("window.themeStore test hook (#5429)", () => {
  beforeEach(() => {
    vi.resetModules();
    delete target().themeStore;
    delete target().__CODEX_PERFORMANCE_CAPTURE__;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    delete target().themeStore;
    delete target().__CODEX_PERFORMANCE_CAPTURE__;
  });

  it("is exposed in a production build when the capture flag is set", async () => {
    vi.stubEnv("DEV", false);
    target().__CODEX_PERFORMANCE_CAPTURE__ = true;
    const { themeStore } = await import("./theme.svelte");
    expect(target().themeStore).toBe(themeStore);
  });

  it("is not exposed in a production build without the flag", async () => {
    vi.stubEnv("DEV", false);
    await import("./theme.svelte");
    expect(target().themeStore).toBeUndefined();
  });

  it("is not exposed when the flag is set to anything but true", async () => {
    vi.stubEnv("DEV", false);
    (
      target() as { __CODEX_PERFORMANCE_CAPTURE__?: unknown }
    ).__CODEX_PERFORMANCE_CAPTURE__ = "yes";
    await import("./theme.svelte");
    expect(target().themeStore).toBeUndefined();
  });
});
