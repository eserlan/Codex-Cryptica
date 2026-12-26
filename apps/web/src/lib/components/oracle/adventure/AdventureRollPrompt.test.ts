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

    const reportButton = screen.getByRole("button", {
      name: "Report outcome",
    }) as HTMLButtonElement;
    expect(reportButton.disabled).toBe(true);

    await fireEvent.input(screen.getByLabelText("Your outcome"), {
      target: { value: "   " },
    });
    expect(reportButton.disabled).toBe(true);

    await fireEvent.input(screen.getByLabelText("Your outcome"), {
      target: { value: "A clean success" },
    });
    expect(reportButton.disabled).toBe(false);
    await fireEvent.click(reportButton);

    expect(m.recordRollOutcome).toHaveBeenCalledWith({
      kind: "narrative",
      value: "A clean success",
    });
  });

  it.each([
    ["14", { kind: "numeric", value: 14, label: "Rolled 14" }],
    ["14, but barely", { kind: "narrative", value: "14, but barely" }],
  ])("records %j typed from physical dice", async (typed, expected) => {
    const m = manager();
    m.session.pendingRoll.dice = {
      expression: "1d20",
      bands: [{ minimum: 10, label: "Success" }],
    };
    render(AdventureRollPrompt, { props: { manager: m } });
    await fireEvent.input(screen.getByLabelText("Your outcome"), {
      target: { value: typed },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Report outcome" }),
    );
    expect(m.recordRollOutcome).toHaveBeenCalledWith(expected);
  });

  it("renders inline outcomeBands without a hover tooltip and promotes digital Roll as primary", () => {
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
                  { maximum: 6, label: "Setback" },
                  { minimum: 7, maximum: 9, label: "Cost" },
                  { minimum: 10, label: "Success" },
                ],
              },
            },
          },
        }),
      },
    });

    expect(
      screen.queryByRole("button", { name: "Roll outcome bands" }),
    ).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();

    const mechanics = screen.getByTestId("adventure-roll-mechanics");
    const list = screen.getByTestId("adventure-roll-outcome-bands");
    expect(mechanics.contains(list)).toBe(true);
    expect(list.className).not.toContain("invisible");
    expect(list.className).not.toContain("opacity-0");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(list.textContent).toContain("≤6 Setback");
    expect(list.textContent).toContain("7–9 Cost");
    expect(list.textContent).toContain("10+ Success");

    const rollButton = screen.getByRole("button", { name: "Roll 1d20" });
    expect(rollButton.className).toContain("bg-theme-primary");
    expect(rollButton.className).toContain("text-theme-on-primary");

    const disclosure = screen.getByTestId(
      "adventure-physical-dice-disclosure",
    ) as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.textContent).toContain("Use physical dice");
  });

  it("keeps a just-clicked outcome button in the DOM once the outcome is recorded", async () => {
    const m = manager({
      session: {
        pendingRoll: {
          uncertainty: "Can the bridge hold?",
          stakes: "A fall means the crossing is lost.",
          suppliedOutcome: undefined,
          dice: {
            expression: "1d20",
            bands: [{ minimum: 10, label: "Success" }],
          },
        },
      },
    });
    const { rerender } = render(AdventureRollPrompt, {
      props: { manager: m },
    });

    const button = screen.getByRole("button", { name: "Roll 1d20" });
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
            dice: {
              expression: "1d20",
              bands: [{ minimum: 10, label: "Success" }],
            },
            suppliedOutcome: { kind: "numeric", value: 14 },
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

  it("shows an ESSER opposed check with player and opponent bonuses, zero DCs, and primary Roll check button", async () => {
    const m = manager({
      rollEsserCheck: vi.fn(),
      previewEsserCheck: vi.fn(() => ({
        ok: true,
        bonus: 4,
        attributeLabel: "Agility",
        skillLabel: "Stealth",
      })),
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
    expect(check.textContent).toContain("Agility + Stealth (+4)");
    expect(check.textContent).toContain("vs Guard (+3)");
    expect(check.textContent).not.toMatch(/\bDC\b/);
    // No dice button: the app rolls the check, the model never does.
    expect(screen.queryByRole("button", { name: /^Roll 1d/ })).toBeNull();

    // Free-form reporting would bypass the app roll.
    expect(screen.queryByRole("button", { name: "Report outcome" })).toBeNull();
    expect(screen.queryByLabelText("Your outcome")).toBeNull();

    const rollCheckButton = screen.getByRole("button", { name: "Roll check" });
    expect(rollCheckButton.className).toContain("bg-theme-primary");
    expect(rollCheckButton.className).toContain("text-theme-on-primary");

    await fireEvent.click(rollCheckButton);
    expect(m.rollEsserCheck).toHaveBeenCalledOnce();
  });

  it("shows standard ESSER check bonus and fixed tiers without rendering any target DC", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          esserActive: true,
          previewEsserCheck: () => ({
            ok: true,
            bonus: 2,
            attributeLabel: "Mind",
            skillLabel: "Untrained",
          }),
          session: {
            pendingRoll: {
              uncertainty: "Can Mara decode the lock?",
              stakes: "The alarm trips",
              suppliedOutcome: undefined,
              esserCheck: {
                mode: "standard",
                attribute: "Mind",
                label: "Decode the lock",
              },
            },
          },
        }),
      },
    });

    const check = screen.getByTestId("adventure-esser-check");
    expect(check.textContent).toContain("Check: Decode the lock");
    expect(check.textContent).toContain("Mind (+2)");
    expect(check.textContent).toContain("10+ Cost · 15+ Full · 20+ Epic");
    expect(check.textContent).not.toMatch(/\bDC\b/);
  });

  it("falls back cleanly to attribute and skill when ESSER preview is unavailable", () => {
    render(AdventureRollPrompt, {
      props: {
        manager: manager({
          esserActive: true,
          previewEsserCheck: () => ({
            ok: false,
            reason: "The player character has no ESSER sheet.",
          }),
          session: {
            pendingRoll: {
              uncertainty: "Can Mara leap the gap?",
              stakes: "A hard landing",
              suppliedOutcome: undefined,
              esserCheck: {
                mode: "standard",
                attribute: "Agility",
                skill: "Stealth",
                label: "Silent leap",
              },
            },
          },
        }),
      },
    });

    const check = screen.getByTestId("adventure-esser-check");
    expect(check.textContent).toContain("Agility + Stealth");
    expect(check.textContent).toContain("10+ Cost · 15+ Full · 20+ Epic");
    expect(check.textContent).not.toMatch(/\bDC\b/);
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
