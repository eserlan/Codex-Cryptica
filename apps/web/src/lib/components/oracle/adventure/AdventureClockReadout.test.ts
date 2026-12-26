/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import {
  compileAdventureJsonV1Sync,
  projectPlayerClock,
  type AdventureSession,
  type PlayerClockProjection,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import AdventureClockReadout from "./AdventureClockReadout.svelte";
import AdventureHorizonBadge from "./AdventureHorizonBadge.svelte";
import { derivePinnedPackageMeta } from "./adventure-package-meta.js";

describe("AdventureClockReadout", () => {
  it("renders nothing when clock is null", () => {
    const { container } = render(AdventureClockReadout, {
      props: { clock: null },
    });
    expect(screen.queryByTestId("adventure-clock-readout")).toBeNull();
    expect(container.textContent?.trim()).toBe("");
  });

  it("renders an accessible segmented meter for event clocks and hides movedBy in compact mode", () => {
    const clock: PlayerClockProjection = {
      mode: "events",
      steps: 4,
      currentStep: 2,
      movedBy: "a bell cracks",
    };

    const { rerender } = render(AdventureClockReadout, {
      props: { clock, compact: false },
    });

    const meter = screen.getByRole("meter", { name: "Event clock" });
    expect(meter.getAttribute("aria-valuemin")).toBe("0");
    expect(meter.getAttribute("aria-valuemax")).toBe("4");
    expect(meter.getAttribute("aria-valuenow")).toBe("2");
    expect(meter.getAttribute("aria-valuetext")).toBe("2 of 4 steps");
    expect(
      screen.getByTestId("adventure-clock-segments").children,
    ).toHaveLength(4);
    expect(screen.getByTestId("adventure-clock-value").textContent).toContain(
      "2/4 steps",
    );
    expect(screen.getByTestId("adventure-clock-trigger").textContent).toContain(
      "Advances when a bell cracks",
    );

    rerender({ clock: { ...clock, currentStep: 9 }, compact: true });
    expect(meter.getAttribute("aria-valuenow")).toBe("4");
    expect(screen.queryByTestId("adventure-clock-trigger")).toBeNull();
    expect(
      screen.getByTestId("adventure-clock-value").textContent?.trim(),
    ).toBe("4/4");
  });

  it("renders timed budget with units, local tag, delay hint, and reached marks without GM-only fields", () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Timed Siege",
      summary: "Hold the pier.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Fog settles.",
        "",
        "## Primary Objective & Pressure",
        "Hold the causeway.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Starts at | West Gate |",
        "| Climax at | SECRET_CLIMAX_SANCTUM |",
        "| Length | 4 watches (2 hours each) |",
        "| Steps | 3 (at 1, 2, 3 watches) |",
        "| Long delay | 1 watch |",
        "| Midpoint turn | -1 watch |",
        "",
        "## Key Locations",
        "- **West Gate**: Stone arch.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const session: AdventureSession = {
      ...initialSession({
        vaultId: "vault-1",
        title: "Timed Siege",
        premise: "Hold the causeway.",
        playerCharacter: {
          kind: "provisional",
          name: "Rowan",
          description: "Warden",
        },
        now: "2026-12-20T05:00:00.000Z",
        idGenerator: () => "sess-1",
      }),
      worldTime: { version: 1, elapsedMinutes: 180, events: [] },
    };

    const projected = projectPlayerClock(session, compiled.package);
    expect(projected).not.toBeNull();

    const { container } = render(AdventureClockReadout, {
      props: {
        clock: projected
          ? {
              ...projected,
              ...(projected.mode === "time" ? { local: true } : {}),
            }
          : null,
      },
    });

    expect(screen.getByTestId("adventure-clock-value").textContent).toContain(
      "3h elapsed · 1.5/4 watches (2.5 left)",
    );
    expect(screen.getByTestId("adventure-clock-local").textContent).toContain(
      "Local clock",
    );
    expect(screen.getByTestId("adventure-clock-delay").textContent).toContain(
      "Delay +1 watches",
    );
    expect(screen.getByTestId("adventure-clock-marks").textContent).toContain(
      "1 mark reached",
    );

    const text = container.textContent ?? "";
    expect(text).not.toContain("SECRET_CLIMAX_SANCTUM");
    expect(text).not.toContain("Midpoint");
    expect(text).not.toContain("midpointCost");
    expect(text).not.toContain("2 watches");
    expect(text).not.toContain("3 watches");
  });

  it("renders elapsed time and raw budget for non-deterministic unitLasts", () => {
    const clock: PlayerClockProjection = {
      mode: "time",
      elapsedMinutes: 90,
      elapsedLabel: "1h 30m",
      unit: "tides",
      length: 3,
      unitLasts: "a tide",
      hasTravelTimes: false,
    };

    render(AdventureClockReadout, { props: { clock } });

    expect(screen.getByTestId("adventure-clock-value").textContent).toContain(
      "1h 30m elapsed · 3 tides budget",
    );
    expect(screen.getByText("(a tide each)")).toBeTruthy();
  });
});

describe("AdventureHorizonBadge and derivePinnedPackageMeta", () => {
  it("renders full and compact Horizon copy with accessible label", () => {
    const { rerender } = render(AdventureHorizonBadge, {
      props: { compact: false },
    });
    const badge = screen.getByTestId("adventure-horizon-badge");
    expect(badge.textContent?.trim()).toBe(
      "Act I prepped · AI improvising beyond Act I",
    );
    expect(badge.getAttribute("aria-label")).toBe(
      "Act I prepped · AI improvising beyond Act I",
    );

    rerender({ compact: true });
    expect(badge.textContent?.trim()).toBe("Act I prepped");
    expect(badge.getAttribute("title")).toBe(
      "Act I prepped · AI improvising beyond Act I",
    );
    expect(badge.getAttribute("aria-label")).toBe(
      "Act I prepped · AI improvising beyond Act I",
    );
  });

  it("extracts clockSpec and unexpanded Horizon flag safely", () => {
    expect(derivePinnedPackageMeta(null)).toEqual({
      clockSpec: null,
      isUnexpandedHorizon: false,
    });

    const compiled = compileAdventureJsonV1Sync({
      title: "Drowned Spire",
      summary: "Flooded clocktower.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Rain lashes the spire.",
        "",
        "## Primary Objective & Pressure",
        "Seal the spire.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Events |",
        "| Steps | 3 |",
        "| Trigger | a floodgate fails |",
        "",
        "## Key Locations",
        "- **Dock**: Timber pier.",
        "- **[Horizon — Act 2] Spire Nave**: Sunken nave.",
        "  - **Hook:** Bells chime below.",
        "  - **Stakes:** Secret flood stakes.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const meta = derivePinnedPackageMeta(compiled.package);
    expect(meta.isUnexpandedHorizon).toBe(true);
    expect(meta.clockSpec).toEqual({
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a floodgate fails",
    });
  });
});
