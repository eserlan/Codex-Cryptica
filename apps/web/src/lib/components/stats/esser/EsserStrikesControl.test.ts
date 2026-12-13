/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { StatSheetField } from "schema";

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn().mockResolvedValue(true) },
}));

import EsserStrikesControl from "./EsserStrikesControl.svelte";

const strikes = (
  value: number,
  max: number | undefined = 3,
): StatSheetField => ({
  id: "strikes",
  label: "Strikes taken",
  type: "counter",
  value,
  min: 0,
  max,
});

describe("EsserStrikesControl (#5839)", () => {
  it("takes a strike and shows OUT at capacity", async () => {
    const onChange = vi.fn();
    const { rerender } = render(EsserStrikesControl, {
      field: strikes(2),
      onChange,
    });
    expect(screen.queryByTestId("esser-strikes-out")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Take 1 Strike"));
    expect(onChange).toHaveBeenLastCalledWith(3);

    await rerender({ field: strikes(3), onChange });
    expect(screen.getByTestId("esser-strikes-value").textContent).toMatch(
      /3\s*\/\s*3/,
    );
    expect(screen.getByTestId("esser-strikes-out").textContent).toContain(
      "Out",
    );
    expect(screen.getByLabelText("Take 1 Strike")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("recovers one strike and cannot go below zero", async () => {
    const onChange = vi.fn();
    const { unmount } = render(EsserStrikesControl, {
      field: strikes(2),
      onChange,
    });
    await fireEvent.click(screen.getByLabelText("Recover 1 Strike (rest)"));
    expect(onChange).toHaveBeenLastCalledWith(1);
    unmount();

    render(EsserStrikesControl, { field: strikes(0), onChange: vi.fn() });
    expect(screen.getByLabelText("Recover 1 Strike (rest)")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("clears all strikes only after confirmation", async () => {
    const onChange = vi.fn();
    const confirmReset = vi.fn().mockResolvedValue(true);
    render(EsserStrikesControl, { field: strikes(2), onChange, confirmReset });
    await fireEvent.click(
      screen.getByLabelText("End of adventure: clear all Strikes"),
    );
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(0));
    expect(confirmReset).toHaveBeenCalledWith(2);
  });

  it("leaves strikes alone when the reset is cancelled", async () => {
    const onChange = vi.fn();
    const confirmReset = vi.fn().mockResolvedValue(false);
    render(EsserStrikesControl, { field: strikes(2), onChange, confirmReset });
    await fireEvent.click(
      screen.getByLabelText("End of adventure: clear all Strikes"),
    );
    await vi.waitFor(() => expect(confirmReset).toHaveBeenCalled());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not ask to reset when there is nothing to clear", async () => {
    const confirmReset = vi.fn();
    render(EsserStrikesControl, {
      field: strikes(0),
      onChange: vi.fn(),
      confirmReset,
    });
    await fireEvent.click(
      screen.getByLabelText("End of adventure: clear all Strikes"),
    );
    expect(confirmReset).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain(
      "No Strikes to clear.",
    );
  });

  it("shows the value but no buttons when read-only", () => {
    render(EsserStrikesControl, {
      field: strikes(1),
      onChange: vi.fn(),
      readOnly: true,
    });
    expect(screen.getByTestId("esser-strikes-value").textContent).toMatch(
      /1\s*\/\s*3/,
    );
    expect(screen.queryByLabelText("Take 1 Strike")).toBeNull();
    expect(screen.queryByLabelText("Recover 1 Strike (rest)")).toBeNull();
  });

  it("falls back to 3 and says so when the capacity is broken", () => {
    render(EsserStrikesControl, { field: strikes(1, 0), onChange: vi.fn() });
    expect(screen.getByTestId("esser-strikes-value").textContent).toMatch(
      /1\s*\/\s*3/,
    );
    expect(screen.getByTestId("esser-strikes-fallback")).toBeTruthy();
  });
});
