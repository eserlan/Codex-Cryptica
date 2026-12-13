/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import AdventureEsserStrikes from "./AdventureEsserStrikes.svelte";

const entry = (over: Record<string, unknown> = {}) => ({
  id: "t1:esser:0",
  turnId: "t1",
  target: "player",
  action: "strike",
  reason: "Caught mid-step.",
  source: "gm",
  status: "needs-confirmation",
  createdAt: "2026-12-12T00:00:00.000Z",
  ...over,
});

function manager(overrides: Record<string, unknown> = {}) {
  return {
    esserActive: true,
    readOnly: false,
    session: { esserLedger: [entry()] },
    confirmEsserStrike: vi.fn(async () => {}),
    dismissEsserStrike: vi.fn(async () => {}),
    takeEsserRest: vi.fn(async () => {}),
    ...overrides,
  } as any;
}

describe("AdventureEsserStrikes", () => {
  it("renders nothing outside ESSER vaults", () => {
    render(AdventureEsserStrikes, {
      props: { manager: manager({ esserActive: false }) },
    });
    expect(screen.queryByTestId("adventure-esser-strikes")).toBeNull();
  });

  it("asks before applying a suggested Strike, and applies on request", async () => {
    const m = manager();
    render(AdventureEsserStrikes, { props: { manager: m } });
    const text = screen
      .getByTestId("adventure-esser-confirm")
      .textContent?.replace(/\s+/g, " ");
    expect(text).toContain("a Strike on your character: Caught mid-step.");
    expect(m.confirmEsserStrike).not.toHaveBeenCalled();
    await fireEvent.click(
      screen.getByRole("button", { name: "Apply to sheet" }),
    );
    expect(m.confirmEsserStrike).toHaveBeenCalledWith("t1:esser:0");
  });

  it("dismisses a suggestion without touching the sheet", async () => {
    const m = manager();
    render(AdventureEsserStrikes, { props: { manager: m } });
    await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(m.dismissEsserStrike).toHaveBeenCalledWith("t1:esser:0");
    expect(m.confirmEsserStrike).not.toHaveBeenCalled();
  });

  it("offers a rest and locks controls when read-only", async () => {
    const m = manager({ session: { esserLedger: [] } });
    const { unmount } = render(AdventureEsserStrikes, {
      props: { manager: m },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: /Rest: recover 1 Strike/ }),
    );
    expect(m.takeEsserRest).toHaveBeenCalledOnce();
    unmount();

    render(AdventureEsserStrikes, {
      props: { manager: manager({ readOnly: true }) },
    });
    expect(
      (screen.getByRole("button", { name: "Dismiss" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
