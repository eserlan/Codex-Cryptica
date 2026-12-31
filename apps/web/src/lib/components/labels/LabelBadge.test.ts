/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import LabelBadge from "./LabelBadge.svelte";

describe("LabelBadge", () => {
  it("renders a plain read-only span when onFilter is not provided", () => {
    render(LabelBadge, { props: { label: "merchant" } });

    expect(screen.queryByTestId("label-badge-filter")).toBeNull();
    expect(screen.getByText("merchant").tagName).toBe("SPAN");
  });

  it("renders a native button with aria-pressed and accessible name when onFilter is provided", async () => {
    const onFilter = vi.fn();
    render(LabelBadge, {
      props: { label: "merchant", active: false, activeCount: 0, onFilter },
    });

    const btn = screen.getByTestId("label-badge-filter");
    expect(btn.tagName).toBe("BUTTON");
    expect(btn.getAttribute("type")).toBe("button");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("Filter by label #merchant");
    expect(btn.className).toContain("focus-visible:ring-theme-primary");
    expect(btn.className).not.toContain("focus-visible:ring-theme-on-primary");

    await fireEvent.click(btn);
    expect(onFilter).toHaveBeenCalledTimes(1);
    expect(onFilter.mock.calls[0]?.[0]).toBe("merchant");
  });

  it("reflects active state with Clear filter aria-label when sole active label", () => {
    render(LabelBadge, {
      props: {
        label: "merchant",
        active: true,
        activeCount: 1,
        onFilter: vi.fn(),
      },
    });

    const btn = screen.getByTestId("label-badge-filter");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe(
      "Clear filter for label #merchant",
    );
    expect(btn.className).toContain("focus-visible:ring-theme-on-primary");
    expect(btn.className).not.toContain("focus-visible:ring-theme-primary");
    expect(btn.className).not.toMatch(/\bhover:opacity-/);
    expect(btn.className).toContain("hover:underline");
  });

  it("keeps filter button and remove button as siblings and isolates their clicks", async () => {
    const onFilter = vi.fn();
    const onRemove = vi.fn();
    render(LabelBadge, {
      props: {
        label: "merchant",
        removable: true,
        onFilter,
        onRemove,
      },
    });

    const filterBtn = screen.getByTestId("label-badge-filter");
    const removeBtn = screen.getByLabelText("Remove label merchant");

    expect(filterBtn.contains(removeBtn)).toBe(false);
    expect(removeBtn.contains(filterBtn)).toBe(false);

    await fireEvent.click(filterBtn);
    expect(onFilter).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();

    await fireEvent.click(removeBtn);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onFilter).toHaveBeenCalledTimes(1);
  });
});
