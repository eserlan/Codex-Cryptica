import { describe, expect, it } from "vitest";
import { deriveAdventureHeaderStatus } from "./adventure-header-state.js";

describe("deriveAdventureHeaderStatus", () => {
  it("enforces strict priority readOnly > offline > pendingRoll > generating > error > phase", () => {
    const pendingRoll = {
      id: "roll-1",
      prompt: "Check footing",
      suggestedActions: [],
    } as any;

    expect(
      deriveAdventureHeaderStatus({
        readOnly: true,
        phase: "offline",
        pendingRoll,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "Read-only in this tab",
      desktopLabel: "Read-only in this tab",
      tone: "danger",
      icon: "icon-[lucide--lock]",
      urgent: true,
      busy: false,
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "offline",
        pendingRoll,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "Waiting for connection",
      desktopLabel: "Waiting for connection",
      tone: "danger",
      icon: "icon-[lucide--wifi-off]",
      urgent: true,
      busy: false,
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "generating",
        pendingRoll,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "Roll needed",
      desktopLabel: "generating",
      tone: "primary",
      icon: "icon-[lucide--dices]",
      urgent: true,
      busy: false,
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "generating",
        pendingRoll: null,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "Generating…",
      desktopLabel: "generating",
      tone: "primary",
      icon: "icon-[lucide--loader-2]",
      urgent: false,
      busy: true,
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "error",
        pendingRoll: null,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "Needs attention",
      desktopLabel: "error",
      tone: "danger",
      icon: "icon-[lucide--alert-circle]",
      urgent: true,
      busy: false,
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "ready",
        pendingRoll: null,
        elapsedLabel: "2h",
      }),
    ).toEqual({
      phoneLabel: "ready · 2h",
      desktopLabel: "ready",
      tone: "neutral",
      icon: null,
      urgent: false,
      busy: false,
    });
  });

  it("distinguishes pending roll states with and without a supplied outcome", () => {
    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "awaiting-roll",
        pendingRoll: { id: "r1", prompt: "Jump" } as any,
      }).phoneLabel,
    ).toBe("Roll needed");

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "ready-to-resolve",
        pendingRoll: {
          id: "r1",
          prompt: "Jump",
          suppliedOutcome: { kind: "narrative", value: "Success" },
        } as any,
      }).phoneLabel,
    ).toBe("Resolving roll");
  });

  it("uses safe, actionable copy when the pinned package is unavailable", () => {
    expect(
      deriveAdventureHeaderStatus({
        readOnly: true,
        phase: "package-unavailable",
        pendingRoll: null,
      }),
    ).toEqual({
      phoneLabel: "Package unavailable",
      desktopLabel: "Package unavailable",
      tone: "danger",
      icon: "icon-[lucide--alert-circle]",
      urgent: true,
      busy: false,
    });
  });

  it("keeps the startup wait visible as a busy status", () => {
    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "starting",
        pendingRoll: null,
      }),
    ).toMatchObject({ phoneLabel: "Starting…", busy: true, tone: "primary" });
  });
});
