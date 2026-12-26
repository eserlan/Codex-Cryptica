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
      desktopLabel: "Generating…",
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
      desktopLabel: "Generating…",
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
      desktopLabel: "Needs attention",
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
      phoneLabel: "Ready · 2h",
      desktopLabel: "Ready",
      tone: "neutral",
      icon: null,
      urgent: false,
      busy: false,
    });
  });

  it("humanizes every phase label on both desktop and phone fallbacks", () => {
    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "idle",
        pendingRoll: null,
      }),
    ).toMatchObject({ phoneLabel: "Idle", desktopLabel: "Idle" });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "ready",
        pendingRoll: null,
      }),
    ).toMatchObject({ phoneLabel: "Ready", desktopLabel: "Ready" });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "awaiting-roll",
        pendingRoll: { id: "r1", prompt: "Jump" } as any,
      }),
    ).toMatchObject({
      phoneLabel: "Roll needed",
      desktopLabel: "Awaiting roll",
    });

    expect(
      deriveAdventureHeaderStatus({
        readOnly: false,
        phase: "ready-to-resolve",
        pendingRoll: {
          id: "r1",
          prompt: "Jump",
          suppliedOutcome: { kind: "narrative", value: "Success" },
        } as any,
      }),
    ).toMatchObject({
      phoneLabel: "Resolving roll",
      desktopLabel: "Ready to resolve",
    });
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
