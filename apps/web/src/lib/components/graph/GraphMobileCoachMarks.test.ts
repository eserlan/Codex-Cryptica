import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COACH_MARKS } from "#lib/config/help-content.js";
import GraphMobileCoachMarks from "./GraphMobileCoachMarks.svelte";

vi.mock("svelte/transition", () => ({
  fade: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}));

afterEach(() => vi.restoreAllMocks());

describe("GraphMobileCoachMarks", () => {
  it("advances through the marks and dismisses only at the final step", async () => {
    const onDismiss = vi.fn();
    render(GraphMobileCoachMarks, { visible: true, onDismiss });

    for (const mark of COACH_MARKS) {
      expect(screen.getByTestId("mobile-coach-mark").textContent).toContain(
        mark.body,
      );
      expect(onDismiss).not.toHaveBeenCalled();
      await fireEvent.click(screen.getByTestId("coach-mark-next"));
    }

    expect(onDismiss).toHaveBeenCalledOnce();
    expect(screen.getByTestId("coach-mark-next").textContent).toContain(
      "Got it",
    );
  });

  it("supports skipping without advancing to the next mark", async () => {
    const onDismiss = vi.fn();
    render(GraphMobileCoachMarks, { visible: true, onDismiss });

    await fireEvent.click(screen.getByTestId("coach-mark-skip"));

    expect(onDismiss).toHaveBeenCalledOnce();
    expect(screen.getByTestId("mobile-coach-mark").textContent).toContain(
      COACH_MARKS[0].body,
    );
  });

  it("hides during other onboarding and retains its step when shown again", async () => {
    const view = render(GraphMobileCoachMarks, {
      visible: true,
      onDismiss: vi.fn(),
    });
    await fireEvent.click(screen.getByTestId("coach-mark-next"));

    await view.rerender({ visible: false });
    expect(screen.queryByTestId("mobile-coach-mark")).toBeNull();
    await view.rerender({ visible: true });

    expect(screen.getByTestId("mobile-coach-mark").textContent).toContain(
      COACH_MARKS[1].body,
    );
  });

  it("remeasures the target on resize and scroll and removes its listeners", async () => {
    const target = document.createElement("div");
    target.dataset.testid = "phone-activity-bar";
    document.body.append(target);
    const bounds = vi
      .spyOn(target, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(10, 20, 100, 40));
    const remove = vi.spyOn(window, "removeEventListener");
    const view = render(GraphMobileCoachMarks, {
      visible: true,
      onDismiss: vi.fn(),
    });
    const originalStyle = screen
      .getByTestId("mobile-coach-mark-spotlight")
      .getAttribute("style");

    bounds.mockReturnValue(new DOMRect(50, 80, 100, 40));
    await fireEvent.resize(window);
    expect(
      screen.getByTestId("mobile-coach-mark-spotlight").getAttribute("style"),
    ).not.toBe(originalStyle);
    bounds.mockClear();
    await fireEvent.scroll(window);
    expect(bounds).toHaveBeenCalled();

    view.unmount();
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function), true);
    target.remove();
  });

  it("shows the instructions without a spotlight when the target is absent", () => {
    render(GraphMobileCoachMarks, { visible: true, onDismiss: vi.fn() });

    expect(screen.queryByTestId("mobile-coach-mark-spotlight")).toBeNull();
    expect(screen.getByTestId("mobile-coach-mark")).toBeTruthy();
  });
});
