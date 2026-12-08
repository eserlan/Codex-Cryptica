/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OracleDiagnosticsButton from "./OracleDiagnosticsButton.svelte";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

describe("OracleDiagnosticsButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationStore.notify = vi.fn();
  });

  it("is hidden in Guest / published Vault mode even when enabled is true", () => {
    render(OracleDiagnosticsButton, {
      props: {
        isGuest: true,
        enabled: true,
        turnCount: 3,
        onGetSnapshot: () => '{"turns":[]}',
      },
    });

    expect(screen.queryByTestId("copy-oracle-diagnostics")).toBeNull();
  });

  it("is hidden when diagnostics are not enabled", () => {
    render(OracleDiagnosticsButton, {
      props: {
        isGuest: false,
        enabled: false,
        turnCount: 3,
        onGetSnapshot: () => '{"turns":[]}',
      },
    });

    expect(screen.queryByTestId("copy-oracle-diagnostics")).toBeNull();
  });

  it("notifies the user without copying when clicked with no captured turns", async () => {
    const onGetSnapshot = vi.fn(() => '{"turns":[]}');
    const copyToClipboard = vi.fn().mockResolvedValue(undefined);
    render(OracleDiagnosticsButton, {
      props: {
        isGuest: false,
        turnCount: 0,
        onGetSnapshot,
        copyToClipboard,
      },
    });

    const btn = screen.getByTestId(
      "copy-oracle-diagnostics",
    ) as HTMLButtonElement;
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    expect(btn.title).toContain("Send an Oracle message first");

    await fireEvent.click(btn);

    expect(notificationStore.notify).toHaveBeenCalledWith(
      "Send an Oracle message first to capture session diagnostics",
      "info",
    );
    expect(onGetSnapshot).not.toHaveBeenCalled();
    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it("copies formatted JSON to the clipboard and shows Copied confirmation", async () => {
    const payload = JSON.stringify({ _readme: "test", turns: [{}] });
    const copyToClipboard = vi.fn().mockResolvedValue(undefined);

    render(OracleDiagnosticsButton, {
      props: {
        isGuest: false,
        turnCount: 1,
        onGetSnapshot: () => payload,
        copyToClipboard,
      },
    });

    const btn = screen.getByTestId("copy-oracle-diagnostics");
    await fireEvent.click(btn);

    await waitFor(() => {
      expect(copyToClipboard).toHaveBeenCalledWith(payload);
      expect(btn.textContent).toContain("Copied");
    });
  });

  it("surfaces an error notification when clipboard write fails without throwing", async () => {
    const copyToClipboard = vi
      .fn()
      .mockRejectedValue(new Error("Permission denied"));

    render(OracleDiagnosticsButton, {
      props: {
        isGuest: false,
        turnCount: 2,
        onGetSnapshot: () => '{"turns":[]}',
        copyToClipboard,
      },
    });

    const btn = screen.getByTestId("copy-oracle-diagnostics");
    await fireEvent.click(btn);

    await waitFor(() => {
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("Permission denied"),
        "error",
      );
    });
  });
});
