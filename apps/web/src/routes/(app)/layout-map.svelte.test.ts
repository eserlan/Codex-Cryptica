import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/paths", () => ({ resolve: () => "/map" }));
vi.mock("$app/state", () => ({
  page: { url: new URL("http://localhost/world") },
}));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: { isGuestMode: false },
}));
const { loadSession, loadLightbox } = vi.hoisted(() => ({
  loadSession: vi.fn(),
  loadLightbox: vi.fn(),
}));
vi.mock("#lib/stores/map-session.svelte.js", () => ({
  get mapSession() {
    return loadSession();
  },
}));
vi.mock("#lib/components/vtt/VTTSharedImageLightbox.svelte", () => ({
  get default() {
    return loadLightbox();
  },
}));
import { page } from "$app/state";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { initializeLayoutMap } from "./layout-map.svelte.js";

describe("layout lazy map features", () => {
  let dispose: (() => void) | undefined;
  beforeEach(() => {
    vi.resetModules();
    loadSession.mockReset().mockReturnValue({ vttEnabled: true });
    loadLightbox.mockReset().mockReturnValue(() => {});
    sessionModeStore.isGuestMode = false;
    page.url = new URL("http://localhost/world") as typeof page.url;
  });
  afterEach(() => {
    dispose?.();
    vi.restoreAllMocks();
  });
  function initialize() {
    let features!: ReturnType<typeof initializeLayoutMap>;
    dispose = $effect.root(() => {
      features = initializeLayoutMap();
    });
    flushSync();
    return features;
  }
  it.each(["map", "guest"])(
    "loads session and lightbox for %s",
    async (mode) => {
      if (mode === "map")
        page.url = new URL("http://localhost/map/one") as typeof page.url;
      else sessionModeStore.isGuestMode = true;
      const features = initialize();
      await vi.waitFor(() => expect(features.session?.vttEnabled).toBe(true));
      expect(features.Lightbox).toBeTypeOf("function");
    },
  );
  it("leaves map dependencies unloaded on unrelated local routes", async () => {
    const features = initialize();
    await Promise.resolve();
    expect(features.session).toBeNull();
    expect(features.Lightbox).toBeNull();
    expect(loadSession).not.toHaveBeenCalled();
    expect(loadLightbox).not.toHaveBeenCalled();
  });
  it("contains a failed session import while still loading the lightbox", async () => {
    sessionModeStore.isGuestMode = true;
    loadSession.mockImplementation(() => {
      throw new Error("unavailable");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const features = initialize();
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        "Failed to lazy-load map-session store",
        expect.any(Error),
      ),
    );
    expect(features.session).toBeNull();
    expect(features.Lightbox).toBeTypeOf("function");
  });
});
