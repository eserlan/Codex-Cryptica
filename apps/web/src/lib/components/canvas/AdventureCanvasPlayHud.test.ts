/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import AdventureCanvasPlayHud from "./AdventureCanvasPlayHud.svelte";

const BEATS = [
  { index: 1, phase: "Rumours", summary: "The watch doubles" },
  { index: 2, phase: "Lockdown", summary: "Gates close at dusk" },
];

function makeClock(overrides: Record<string, unknown> = {}) {
  const step = (overrides.escalationStep as number | undefined) ?? 1;
  return {
    escalationBeats: BEATS,
    escalationStep: step,
    activeBeat: step > 0 ? BEATS[step - 1] : null,
    nextHorizonAct: 2 as 2 | 3 | 4 | null,
    synthesizedBrief: "Burned: Old Mill (location, Act 1)",
    setEscalationStep: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function makeExpansion(overrides: Record<string, unknown> = {}) {
  return {
    isExpanding: false,
    expansionError: null as string | null,
    expandNextAct: vi.fn().mockResolvedValue(true),
    abort: vi.fn(),
    clearExpansionError: vi.fn(),
    ...overrides,
  };
}

const clockLabel = () => screen.getByTestId("escalation-clock-label");
const minus = () =>
  screen.getByRole("button", {
    name: "Step Escalation Clock back",
  }) as HTMLButtonElement;
const plus = () =>
  screen.getByRole("button", {
    name: "Advance Escalation Clock",
  }) as HTMLButtonElement;

describe("AdventureCanvasPlayHud (#6028)", () => {
  it("shows the clock, active beat and steps within bounds", async () => {
    const clock = makeClock();
    render(AdventureCanvasPlayHud, {
      props: { clock, expansion: makeExpansion() },
    });
    expect(clockLabel().textContent).toContain("Escalation 1/2");
    expect(screen.getByTestId("escalation-active-beat").textContent).toContain(
      "Rumours",
    );
    expect(minus().title).toBe("Step Escalation Clock back");

    await fireEvent.click(plus());
    expect(clock.setEscalationStep).toHaveBeenCalledWith(2);
    await fireEvent.click(minus());
    expect(clock.setEscalationStep).toHaveBeenCalledWith(0);
  });

  it("disables the stepper at 0 and at the last beat", () => {
    const { unmount } = render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock({ escalationStep: 0 }),
        expansion: makeExpansion(),
      },
    });
    expect(minus().disabled).toBe(true);
    expect(plus().disabled).toBe(false);
    expect(screen.queryByTestId("escalation-active-beat")).toBeNull();
    unmount();

    render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock({ escalationStep: 2 }),
        expansion: makeExpansion(),
      },
    });
    expect(plus().disabled).toBe(true);
    expect(minus().disabled).toBe(false);
  });

  it("renders nothing without beats or a next act", () => {
    render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock({
          escalationBeats: [],
          escalationStep: 0,
          nextHorizonAct: null,
        }),
        expansion: makeExpansion(),
      },
    });
    expect(screen.queryByTestId("adventure-canvas-play-hud")).toBeNull();
  });

  it("hides the clock but keeps Prep Next Act when there are no beats", () => {
    render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock({ escalationBeats: [], escalationStep: 0 }),
        expansion: makeExpansion(),
      },
    });
    expect(screen.queryByTestId("escalation-clock-label")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Prep Next Act \(Act 2\)/ }),
    ).toBeTruthy();
  });

  it("shows guests no beat spoilers and no controls", () => {
    render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock(),
        expansion: makeExpansion(),
        isGuest: true,
      },
    });
    expect(screen.queryByTestId("adventure-canvas-play-hud")).toBeNull();
    expect(document.body.textContent).not.toContain("Rumours");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("pre-fills the Prep Next Act brief, keeps typed text and closes on success", async () => {
    const expansion = makeExpansion();
    render(AdventureCanvasPlayHud, {
      props: { clock: makeClock(), expansion },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Next Act \(Act 2\)/ }),
    );
    const field = screen.getByLabelText(
      "What happened so far / Party choices",
    ) as HTMLTextAreaElement;
    expect(field.value).toBe("Burned: Old Mill (location, Act 1)");

    await fireEvent.input(field, {
      target: { value: "Allied with smugglers" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Expand Locally" }),
    );
    expect(expansion.expandNextAct).toHaveBeenCalledWith(
      "Allied with smugglers",
      false,
    );
    await waitFor(() =>
      expect(screen.queryByTestId("adventure-next-act-popover")).toBeNull(),
    );
  });

  it("keeps the popover open with the GM's text and an alert on failure", async () => {
    const expansion = makeExpansion({
      expandNextAct: vi.fn().mockResolvedValue(false),
      expansionError: "Failed to save Canvas changes.",
    });
    render(AdventureCanvasPlayHud, {
      props: { clock: makeClock(), expansion },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Next Act/ }),
    );
    const field = screen.getByLabelText(
      "What happened so far / Party choices",
    ) as HTMLTextAreaElement;
    await fireEvent.input(field, { target: { value: "Lost the ledger" } });
    await fireEvent.click(
      screen.getByRole("button", { name: "Expand Locally" }),
    );

    await waitFor(() => expect(expansion.expandNextAct).toHaveBeenCalled());
    expect(screen.getByTestId("adventure-next-act-popover")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Failed to save Canvas changes.",
    );
    expect(field.value).toBe("Lost the ledger");
  });

  it("closes the popover on Escape and on Cancel, restoring focus to the trigger (#6063)", async () => {
    const expansion = makeExpansion();
    render(AdventureCanvasPlayHud, {
      props: { clock: makeClock(), expansion },
    });
    const trigger = screen.getByRole("button", { name: /Prep Next Act/ });
    const open = () => fireEvent.click(trigger);

    await open();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("adventure-next-act-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await open();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("adventure-next-act-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(expansion.abort).not.toHaveBeenCalled();
  });

  it("moves focus to a connected Escalation Clock control when expanding the final act removes the trigger (#6063)", async () => {
    const clock = makeClock({ nextHorizonAct: 2 });
    const rendered = render(AdventureCanvasPlayHud, {
      props: { clock, expansion: makeExpansion() },
    });
    const expansion = makeExpansion({
      expandNextAct: vi.fn(async () => {
        await rendered.rerender({
          clock: makeClock({ nextHorizonAct: null }),
          expansion,
        });
        return true;
      }),
    });
    await rendered.rerender({ clock, expansion });

    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Next Act/ }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Expand Locally" }),
    );

    await waitFor(() =>
      expect(screen.queryByTestId("adventure-next-act-popover")).toBeNull(),
    );
    expect(screen.queryByRole("button", { name: /Prep Next Act/ })).toBeNull();
    expect(document.activeElement?.isConnected).toBe(true);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Advance Escalation Clock" }),
    );
  });

  it("moves focus to returnFocusFallback when expanding the final act with no beats removes the entire HUD (#6063)", async () => {
    const fallback = document.createElement("button");
    fallback.type = "button";
    fallback.textContent = "Canvas control";
    document.body.appendChild(fallback);
    try {
      const clock = makeClock({ escalationBeats: [], nextHorizonAct: 2 });
      const rendered = render(AdventureCanvasPlayHud, {
        props: {
          clock,
          expansion: makeExpansion(),
          returnFocusFallback: fallback,
        },
      });
      const expansion = makeExpansion({
        expandNextAct: vi.fn(async () => {
          await rendered.rerender({
            clock: makeClock({ escalationBeats: [], nextHorizonAct: null }),
            expansion,
            returnFocusFallback: fallback,
          });
          return true;
        }),
      });
      await rendered.rerender({
        clock,
        expansion,
        returnFocusFallback: fallback,
      });

      await fireEvent.click(
        screen.getByRole("button", { name: /Prep Next Act/ }),
      );
      await fireEvent.click(
        screen.getByRole("button", { name: "Expand Locally" }),
      );

      await waitFor(() =>
        expect(screen.queryByTestId("adventure-canvas-play-hud")).toBeNull(),
      );
      expect(document.activeElement).toBe(fallback);
    } finally {
      fallback.remove();
    }
  });

  it("leaves Escape to a modal on top, keeping the brief and any expansion", async () => {
    const expansion = makeExpansion({ isExpanding: true });
    render(AdventureCanvasPlayHud, {
      props: { clock: makeClock(), expansion },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Next Act/ }),
    );
    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    try {
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByTestId("adventure-next-act-popover")).toBeTruthy();
      expect(expansion.abort).not.toHaveBeenCalled();
    } finally {
      modal.remove();
    }
  });

  it("announces the step and its beat in one live region", () => {
    render(AdventureCanvasPlayHud, {
      props: { clock: makeClock(), expansion: makeExpansion() },
    });
    const status = screen.getByTestId("escalation-clock-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.contains(screen.getByTestId("escalation-clock-label"))).toBe(
      true,
    );
  });

  it("locks the stepper while an expansion is running", () => {
    render(AdventureCanvasPlayHud, {
      props: {
        clock: makeClock(),
        expansion: makeExpansion({ isExpanding: true }),
      },
    });
    expect(minus().disabled).toBe(true);
    expect(plus().disabled).toBe(true);
  });
});
