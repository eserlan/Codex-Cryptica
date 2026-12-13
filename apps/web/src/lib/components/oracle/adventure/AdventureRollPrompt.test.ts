/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import AdventureRollPrompt from "./AdventureRollPrompt.svelte";

function manager(overrides: Record<string, unknown> = {}) {
  return {
    session: {
      pendingRoll: {
        uncertainty: "Can the bridge hold?",
        stakes: "A fall means the crossing is lost.",
        suppliedOutcome: undefined,
      },
    },
    errorMessage: null,
    recordRollOutcome: vi.fn(),
    resolveRoll: vi.fn(),
    rollCodexDice: vi.fn(),
    dismissRoll: vi.fn(),
    ...overrides,
  } as any;
}

describe("AdventureRollPrompt", () => {
  it("renders nothing without a pending roll", () => {
    render(AdventureRollPrompt, {
      props: { manager: manager({ session: { pendingRoll: null } }) },
    });
    expect(screen.queryByText("A roll matters")).toBeNull();
  });

  it("reports a narrative outcome", async () => {
    const m = manager();
    render(AdventureRollPrompt, { props: { manager: m } });

    await fireEvent.input(screen.getByLabelText("Your outcome"), {
      target: { value: "A clean success" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Report outcome" }),
    );

    expect(m.recordRollOutcome).toHaveBeenCalledWith({
      kind: "narrative",
      value: "A clean success",
    });
  });

  it("renders the roll outcome bands as an in-app hover tooltip", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          session: {
            pendingRoll: {
              uncertainty: "Can the bridge hold?",
              stakes: "A fall means the crossing is lost.",
              suppliedOutcome: undefined,
              dice: {
                expression: "1d20",
                bands: [
                  { minimum: 1, maximum: 7, label: "Setback" },
                  { minimum: 8, maximum: 20, label: "Success" },
                ],
              },
            },
          },
        }),
      },
    });

    const trigger = screen.getByRole("button", { name: "Roll outcome bands" });
    expect(trigger.getAttribute("title")).toBeNull();
    expect(trigger.getAttribute("aria-describedby")).toBe(
      "adventure-roll-outcome-bands",
    );
    expect(trigger.className).not.toContain("border");
    expect(trigger.className).toContain("focus-visible:outline-2");
    const tooltip = screen.getByTestId("adventure-roll-outcome-bands");
    expect(tooltip.getAttribute("role")).toBe("tooltip");
    expect(tooltip.className).toContain("group-hover:opacity-100");
    expect(tooltip.className).toContain("group-focus-within:opacity-100");
    expect(screen.getByRole("list")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("list").textContent).toContain("1–7 Setback");
    expect(screen.getByRole("list").textContent).toContain("8–20 Success");
  });

  it("keeps a just-clicked outcome button in the DOM once the outcome is recorded", async () => {
    const m = manager();
    const { rerender } = render(AdventureRollPrompt, {
      props: { manager: m },
    });

    const button = screen.getByRole("button", { name: "Report outcome" });
    button.focus();
    expect(document.activeElement).toBe(button);

    // Simulate the outcome landing right after the click, as the real
    // manager does inside recordRollOutcome.
    await rerender({
      manager: manager({
        session: {
          pendingRoll: {
            uncertainty: "Can the bridge hold?",
            stakes: "A fall means the crossing is lost.",
            suppliedOutcome: { kind: "narrative", value: "A clean success" },
          },
        },
      }),
    });

    // The button must still exist in the DOM (merely hidden/disabled
    // elsewhere), not be torn out — removing a focused element from the DOM
    // mid-click silently exits native fullscreen in Chrome.
    expect(document.body.contains(button)).toBe(true);
    expect(
      screen.getByText("Result recorded. Oracle is resolving it."),
    ).toBeTruthy();
  });

  it("offers a retry when resolution fails after the outcome is recorded", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          session: {
            pendingRoll: {
              uncertainty: "Can the bridge hold?",
              stakes: "A fall means the crossing is lost.",
              suppliedOutcome: { kind: "narrative", value: "A clean success" },
            },
          },
          errorMessage: "Generation failed. Please try again.",
        }),
      },
    });

    expect(
      screen.getByRole("button", { name: "Retry resolution" }),
    ).toBeTruthy();
  });

  it("uses text-theme-text for body copy contrast instead of text-theme-primary", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          session: {
            pendingRoll: {
              setupNarration: "The rope frays against the stone lip.",
              uncertainty: "Can the bridge hold?",
              stakes: "A fall means the crossing is lost.",
              suppliedOutcome: undefined,
            },
          },
        }),
      },
    });

    const setup = screen.getByText("The rope frays against the stone lip.");
    const uncertainty = screen.getByText("Can the bridge hold?");
    const input = screen.getByLabelText("Your outcome");

    expect(setup.className).toContain("text-theme-text");
    expect(setup.className).not.toContain("text-theme-primary");
    expect(uncertainty.className).toContain("text-theme-text");
    expect(uncertainty.className).not.toContain("text-theme-primary");
    expect(input.className).toContain("text-theme-text");
    expect(input.className).not.toContain("text-theme-primary");
  });

  it("shows an ESSER check and rolls it in the app", async () => {
    const m = manager({
      rollEsserCheck: vi.fn(),
      esserActive: true,
      session: {
        pendingRoll: {
          uncertainty: "Will Mara slip past?",
          stakes: "Being caught",
          suppliedOutcome: undefined,
          esserCheck: {
            mode: "opposed",
            attribute: "Agility",
            skill: "Stealth",
            label: "Slip past the guard",
            opponent: { name: "Guard", bonus: 3 },
          },
        },
      },
    });
    render(AdventureRollPrompt, { props: { manager: m } });

    const check = screen.getByTestId("adventure-esser-check");
    expect(check.textContent).toContain("Opposed check: Slip past the guard");
    expect(check.textContent).toContain("Agility + Stealth");
    expect(check.textContent).toContain("vs Guard");
    // No dice button: the app rolls the check, the model never does.
    expect(screen.queryByRole("button", { name: /^Roll 1d/ })).toBeNull();

    // Free-form reporting would bypass the app roll.
    expect(screen.queryByRole("button", { name: "Report outcome" })).toBeNull();
    expect(screen.queryByLabelText("Your outcome")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Roll check" }));
    expect(m.rollEsserCheck).toHaveBeenCalledOnce();
  });

  it("hides ESSER controls once the vault no longer plays ESSER", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          esserActive: false,
          session: {
            pendingRoll: {
              uncertainty: "Will Mara slip past?",
              stakes: "Being caught",
              suppliedOutcome: undefined,
              esserCheck: {
                mode: "standard",
                attribute: "Agility",
                label: "Slip past",
              },
            },
          },
        }),
      },
    });
    expect(screen.queryByTestId("adventure-esser-check")).toBeNull();
    expect(screen.queryByRole("button", { name: "Roll check" })).toBeNull();
    expect(screen.getByRole("button", { name: "Report outcome" })).toBeTruthy();
  });

  it("disables Roll check in a read-only session", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          esserActive: true,
          readOnly: true,
          session: {
            pendingRoll: {
              uncertainty: "Will Mara slip past?",
              stakes: "Being caught",
              suppliedOutcome: undefined,
              esserCheck: {
                mode: "standard",
                attribute: "Agility",
                label: "Slip past",
              },
            },
          },
        }),
      },
    });
    const button = screen.getByRole("button", {
      name: "Roll check",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("shows the recorded ESSER result", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          esserActive: true,
          session: {
            pendingRoll: {
              uncertainty: "Will Mara slip past?",
              stakes: "Being caught",
              suppliedOutcome: {
                kind: "numeric",
                value: 5,
                label: "Slip past: 5 vs 7 (-2), Turned",
                esser: { mode: "opposed" },
              },
            },
          },
        }),
      },
    });
    expect(screen.getByTestId("adventure-esser-result").textContent).toContain(
      "Turned",
    );
  });

  it("offers no ESSER controls for an ordinary roll", () => {
    render(AdventureRollPrompt, { props: { manager: manager() } });
    expect(screen.queryByRole("button", { name: "Roll check" })).toBeNull();
    expect(screen.queryByTestId("adventure-esser-check")).toBeNull();
  });
});
