import { describe, expect, it, vi } from "vitest";

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn() },
}));

import { resolveSheetFieldControl } from "./field-controls";
import TovLuckControl from "./TovLuckControl.svelte";
import TovDoomControl from "./TovDoomControl.svelte";
import EsserStrikesControl from "./esser/EsserStrikesControl.svelte";

describe("resolveSheetFieldControl (#5839)", () => {
  it("maps ToV Luck and Doom to their controls with surface test ids", () => {
    expect(
      resolveSheetFieldControl(
        "builtin-tov-character",
        { id: "luck", type: "counter" },
        "token",
      ),
    ).toEqual({
      component: TovLuckControl,
      testIdPrefix: "token-tov-luck",
      pinOnToken: true,
    });
    expect(
      resolveSheetFieldControl(
        "builtin-tov-monster",
        { id: "doom", type: "counter" },
        "stat-sheet",
      )?.component,
    ).toBe(TovDoomControl);
  });

  it("maps ESSER strikes on both ESSER sheets", () => {
    for (const templateId of ["builtin-esser-character", "builtin-esser-npc"]) {
      expect(
        resolveSheetFieldControl(
          templateId,
          { id: "strikes", type: "counter" },
          "stat-sheet",
        ),
      ).toEqual({
        component: EsserStrikesControl,
        testIdPrefix: "stat-sheet-esser-strikes",
        pinOnToken: true,
      });
    }
  });

  it("returns null for ordinary fields and other systems' sheets", () => {
    expect(
      resolveSheetFieldControl(
        "builtin-dnd-character",
        { id: "strikes", type: "counter" },
        "token",
      ),
    ).toBeNull();
    expect(
      resolveSheetFieldControl(
        "builtin-esser-character",
        { id: "might", type: "number" },
        "token",
      ),
    ).toBeNull();
    expect(
      resolveSheetFieldControl(null, { id: "luck", type: "counter" }, "token"),
    ).toBeNull();
  });
});
