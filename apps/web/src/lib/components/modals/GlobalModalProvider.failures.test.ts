/** @vitest-environment jsdom */
import { render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

const chunks = vi.hoisted(() => {
  const state = { failing: new Set<string>(), reads: [] as string[] };
  const stub = async (name: string) => {
    const mod = await import("./__tests__/ModalStub.svelte");
    return {
      get default() {
        state.reads.push(name);
        if (state.failing.has(name)) throw new Error(`${name} chunk failed`);
        return mod.default;
      },
    };
  };
  return { state, stub };
});

vi.mock("#lib/components/layout/MobileMenu.svelte", () =>
  chunks.stub("MobileMenu"),
);
vi.mock("#lib/components/zen/ZenImageLightbox.svelte", () =>
  chunks.stub("ZenImageLightbox"),
);
vi.mock("#lib/components/debug/DebugConsole.svelte", () =>
  chunks.stub("DebugConsole"),
);
vi.mock("#lib/config/help-assistant.js", () => ({
  isHelpAssistantEnabled: () => false,
}));

import GlobalModalProvider from "./GlobalModalProvider.svelte";

const reads = (name: string) =>
  chunks.state.reads.filter((read) => read === name).length;

describe("GlobalModalProvider when a dialog can't be downloaded", () => {
  beforeEach(() => {
    chunks.state.failing.clear();
    chunks.state.reads.length = 0;
    notificationStore.clearNotification();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("closes the mobile menu and says so", async () => {
    chunks.state.failing.add("MobileMenu");
    let open = true;
    render(GlobalModalProvider, {
      get isMobileMenuOpen() {
        return open;
      },
      set isMobileMenuOpen(value: boolean) {
        open = value;
      },
    });
    await waitFor(() => expect(open).toBe(false));
    expect(notificationStore.notification?.message).toContain(
      "Couldn't open the menu.",
    );
  });

  it("closes the image viewer and downloads it again on the next try", async () => {
    chunks.state.failing.add("ZenImageLightbox");
    render(GlobalModalProvider, { isMobileMenuOpen: false });
    modalUIStore.openLightbox("blob:a", "A");
    await waitFor(() =>
      expect(notificationStore.notification?.message).toContain(
        "Couldn't open the image.",
      ),
    );
    expect(modalUIStore.lightbox.show).toBe(false);

    chunks.state.failing.clear();
    modalUIStore.openLightbox("blob:a", "A");
    await waitFor(() => expect(reads("ZenImageLightbox")).toBe(2));
    expect(modalUIStore.lightbox.show).toBe(true);
    expect((await screen.findAllByTestId("modal-stub")).length).toBe(2);
    modalUIStore.closeLightbox();
  });

  it("only logs a failure of something nobody opened", async () => {
    chunks.state.failing.add("DebugConsole");
    render(GlobalModalProvider, { isMobileMenuOpen: false });
    await waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining("DebugConsole"),
        expect.any(Error),
      ),
    );
    expect(notificationStore.notification).toBeNull();
  });
});
