import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  helpAssistant: { isOpen: false },
  toggleCif: vi.fn(),
}));

vi.mock("./help-runtime", () => ({
  helpAssistant: mocks.helpAssistant,
  toggleCif: mocks.toggleCif,
}));

import { helpUIState } from "./help-ui-state.svelte";
import { openCifLazy, toggleCifLazy } from "./help-lazy-actions";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.helpAssistant.isOpen = false;
  helpUIState.isOpen = false;
  helpUIState.popoutConnected = false;
});

describe("help-ui-state lazy wrappers", () => {
  it("initialises reactive flags to closed/disconnected", () => {
    expect(helpUIState.isOpen).toBe(false);
    expect(helpUIState.popoutConnected).toBe(false);
  });

  it("delegates toggleCifLazy to help-runtime.toggleCif", async () => {
    await toggleCifLazy();
    expect(mocks.toggleCif).toHaveBeenCalledOnce();
  });

  it("opens Cif via openCifLazy only when it is currently closed", async () => {
    await openCifLazy();
    expect(mocks.toggleCif).toHaveBeenCalledOnce();

    mocks.toggleCif.mockClear();
    mocks.helpAssistant.isOpen = true;
    await openCifLazy();
    expect(mocks.toggleCif).not.toHaveBeenCalled();
  });

  it("propagates errors when toggleCif throws", async () => {
    mocks.toggleCif.mockImplementationOnce(() => {
      throw new Error("toggle failed");
    });
    await expect(toggleCifLazy()).rejects.toThrow("toggle failed");
  });
});
