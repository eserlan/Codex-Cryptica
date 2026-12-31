/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LabelFilter from "./LabelFilter.svelte";

const vaultMock = vi.hoisted(() => ({
  labelIndex: [] as string[],
  labelCounts: {} as Record<string, number>,
}));

vi.mock("svelte/transition", () => ({
  fade: () => ({ duration: 0 }),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: vaultMock,
}));

describe("LabelFilter", () => {
  beforeEach(() => {
    vaultMock.labelIndex = Array.from(
      { length: 12 },
      (_, i) => `label-${i + 1}`,
    );
    vaultMock.labelCounts = Object.fromEntries(
      vaultMock.labelIndex.map((label, i) => [label, i + 1]),
    );
  });

  it("portals the open backdrop and panel to document.body above OrbitControls", async () => {
    const { container } = render(LabelFilter, {
      activeLabels: new Set(["label-1"]),
      onToggle: vi.fn(),
      onClear: vi.fn(),
      filterMode: "OR",
      onToggleMode: vi.fn(),
    });

    const trigger = screen.getByTestId("label-filter-trigger");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");

    await fireEvent.click(trigger);

    const panel = screen.getByTestId("label-filter-panel");
    const backdrop = document.body.querySelector(
      "[data-testid='label-filter-backdrop']",
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.parentElement).toBe(document.body);
    expect(backdrop?.parentElement).toBe(document.body);
    expect(container.contains(panel)).toBe(false);
    expect(backdrop?.className).toContain("z-[110]");
    expect(panel.className).toContain("z-[115]");
  });

  it("applies scroll containment and flex shrinking rules so Clear All stays pinned", async () => {
    const onClear = vi.fn();
    render(LabelFilter, {
      activeLabels: new Set(["label-1", "label-2"]),
      onToggle: vi.fn(),
      onClear,
      filterMode: "AND",
      onToggleMode: vi.fn(),
    });

    await fireEvent.click(screen.getByTestId("label-filter-trigger"));

    const panel = screen.getByTestId("label-filter-panel");
    const list = screen.getByTestId("label-filter-list");
    const clearBtn = screen.getByTestId("label-filter-clear");

    expect(panel.className).toContain("overflow-hidden");
    expect(panel.className).toContain("min-h-0");
    expect(list.className).toContain("min-h-0");
    expect(list.className).toContain("flex-1");
    expect(list.className).toContain("overflow-y-auto");
    expect(list.className).toContain("overscroll-contain");
    expect(list.className).toContain("touch-pan-y");
    expect(clearBtn).toBeTruthy();

    await fireEvent.click(clearBtn);
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("supports search filtering, toggling labels, and switching logic mode", async () => {
    const onToggle = vi.fn();
    const onToggleMode = vi.fn();
    render(LabelFilter, {
      activeLabels: new Set(["label-1", "label-2"]),
      onToggle,
      onClear: vi.fn(),
      filterMode: "OR",
      onToggleMode,
    });

    await fireEvent.click(screen.getByTestId("label-filter-trigger"));

    const search = screen.getByPlaceholderText("Search labels...");
    await fireEvent.input(search, { target: { value: "label-12" } });

    const option = screen.getByRole("option", { name: /label-12/i });
    expect(option).toBeTruthy();
    expect(screen.queryByRole("option", { name: /label-3/i })).toBeNull();

    await fireEvent.click(option);
    expect(onToggle).toHaveBeenCalledWith("label-12");

    const modeBtn = screen.getByRole("button", { name: /AND\s*\/\s*OR/i });
    await fireEvent.click(modeBtn);
    expect(onToggleMode).toHaveBeenCalledOnce();
  });

  it("closes on Escape, stops propagation, and restores focus to the trigger", async () => {
    const parentKeydown = vi.fn();
    document.addEventListener("keydown", parentKeydown);
    try {
      render(LabelFilter, {
        activeLabels: new Set<string>(),
        onToggle: vi.fn(),
        onClear: vi.fn(),
      });

      const trigger = screen.getByTestId("label-filter-trigger");
      await fireEvent.click(trigger);

      const panel = screen.getByTestId("label-filter-panel");
      await fireEvent.keyDown(panel, { key: "Escape" });

      expect(screen.queryByTestId("label-filter-panel")).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(parentKeydown).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", parentKeydown);
    }
  });

  it("closes on outside pointerdown but stays open on inside touchmove/pointerdown without preventing default scroll", async () => {
    render(LabelFilter, {
      activeLabels: new Set<string>(),
      onToggle: vi.fn(),
      onClear: vi.fn(),
    });

    await fireEvent.click(screen.getByTestId("label-filter-trigger"));
    const panel = screen.getByTestId("label-filter-panel");

    const touchEvent = new Event("touchmove", {
      bubbles: true,
      cancelable: true,
    });
    panel.dispatchEvent(touchEvent);
    expect(touchEvent.defaultPrevented).toBe(false);
    expect(screen.queryByTestId("label-filter-panel")).toBeTruthy();

    await fireEvent.pointerDown(panel);
    expect(screen.queryByTestId("label-filter-panel")).toBeTruthy();

    await fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("label-filter-panel")).toBeNull();
  });
});
