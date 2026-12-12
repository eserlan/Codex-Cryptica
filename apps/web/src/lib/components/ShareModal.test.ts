/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi, beforeEach } from "vitest";
import ShareModal from "./ShareModal.svelte";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/utils/guest-session.js", () => ({
  getGuestViewFromPathname: vi.fn(() => "campaign"),
  normalizeGuestView: vi.fn((view: string | null | undefined) => view ?? null),
}));

const host = vi.hoisted(() => ({
  isHosting: true,
  activePeerId: "peer-123" as string | null,
  startHosting: vi.fn(),
  endSession: vi.fn(),
}));

vi.mock("#lib/cloud-bridge/p2p/host-service.svelte.js", () => ({
  p2pHost: host,
}));

const linkFor = (peerId: string) =>
  `${window.location.origin}/map?shareId=p2p-${peerId}&view=campaign`;

describe("ShareModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/map");
    host.isHosting = true;
    host.activePeerId = "peer-123";
    host.startHosting.mockImplementation(async (onPeerId) => {
      host.isHosting = true;
      host.activePeerId = "peer-456";
      onPeerId?.("peer-456");
      return "peer-456";
    });
    host.endSession.mockImplementation(async () => {
      host.isHosting = false;
      host.activePeerId = null;
    });
  });

  it("shows the existing live session link without restarting hosting", async () => {
    const close = vi.fn();
    render(ShareModal, { close });

    const input = await screen.findByLabelText("Active Live Session");
    expect((input as HTMLInputElement).value).toBe(
      `${window.location.origin}/map?shareId=p2p-peer-123&view=campaign`,
    );

    const { p2pHost } =
      await import("#lib/cloud-bridge/p2p/host-service.svelte.js");
    expect(p2pHost.startHosting).not.toHaveBeenCalled();
  });

  it("stops the session only after the host confirms", async () => {
    render(ShareModal, { close: vi.fn() });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Stop session" }),
    );
    expect(host.endSession).not.toHaveBeenCalled();
    expect(screen.getByText(/this link stops working/)).toBeTruthy();

    // The confirm button is the only "Stop session" button now.
    await fireEvent.click(screen.getByRole("button", { name: "Stop session" }));

    await waitFor(() => expect(host.endSession).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("No active session")).toBeTruthy();
    expect(screen.queryByLabelText("Active Live Session")).toBeNull();
    expect(host.startHosting).not.toHaveBeenCalled();
  });

  it("keeps the session when the host cancels", async () => {
    render(ShareModal, { close: vi.fn() });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Stop session" }),
    );
    // Focus follows the trigger into the confirm and back out on Cancel.
    expect(document.activeElement?.textContent?.trim()).toBe("Stop session");
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Stop session" }),
      ),
    );

    expect(host.endSession).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Active Live Session") as HTMLInputElement).value,
    ).toBe(linkFor("peer-123"));
  });

  it("replaces the link with a new one after confirming", async () => {
    render(ShareModal, { close: vi.fn() });

    await fireEvent.click(
      await screen.findByRole("button", { name: "New link" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Make new link" }),
    );

    await waitFor(() =>
      expect(
        (screen.getByLabelText("Active Live Session") as HTMLInputElement)
          .value,
      ).toBe(linkFor("peer-456")),
    );
    expect(host.endSession).toHaveBeenCalledTimes(1);
    expect(host.startHosting).toHaveBeenCalledTimes(1);
  });

  it("keeps the old link and says so when stopping fails", async () => {
    host.endSession.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(ShareModal, { close: vi.fn() });

    await fireEvent.click(
      await screen.findByRole("button", { name: "New link" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Make new link" }),
    );

    expect(
      await screen.findByText("Failed to stop the live session"),
    ).toBeTruthy();
    expect(host.startHosting).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Active Live Session") as HTMLInputElement).value,
    ).toBe(linkFor("peer-123"));
  });

  it("keeps Stop and New link disabled until the session has started", async () => {
    host.isHosting = false;
    host.activePeerId = null;
    host.startHosting.mockImplementation((onPeerId) => {
      onPeerId?.("peer-789");
      return new Promise(() => {});
    });
    render(ShareModal, { close: vi.fn() });

    await fireEvent.click(
      screen.getByRole("button", { name: /START LIVE SESSION/ }),
    );

    expect(await screen.findByLabelText("Active Live Session")).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Stop session",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "New link" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
