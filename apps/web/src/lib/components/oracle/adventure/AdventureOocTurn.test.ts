import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import type { AdventureOocExchange } from "@codex/adventure-engine";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import AdventureOocTurn from "./AdventureOocTurn.svelte";

function makeExchange(
  overrides: Partial<AdventureOocExchange> = {},
): AdventureOocExchange {
  return {
    id: "ooc-1",
    kind: "ooc",
    question: "Are we done here?",
    answer: "Yes, the cistern is open and the compact is ratified.",
    status: "answered",
    classification: "established",
    afterTurnCount: 5,
    createdAt: "2026-11-20T12:00:00.000Z",
    updatedAt: "2026-11-20T12:00:01.000Z",
    ...overrides,
  };
}

function makeManager(
  overrides: Partial<AdventureManager> = {},
): AdventureManager {
  return {
    readOnly: false,
    phase: "idle",
    oocGenerating: false,
    session: { status: "active" } as AdventureManager["session"],
    end: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    retryOocQuestion: vi.fn(async () => {}),
    ...overrides,
  } as unknown as AdventureManager;
}

describe("AdventureOocTurn lifecycle handoff (#5434)", () => {
  it("renders Finish adventure and Choose another story when lifecycleIntent is finish-arc", async () => {
    const manager = makeManager();
    render(AdventureOocTurn, {
      props: {
        exchange: makeExchange({ lifecycleIntent: "finish-arc" }),
        manager,
      },
    });

    expect(screen.getByTestId("adventure-ooc-finish-actions")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("adventure-ooc-finish-btn"));
    expect(manager.end).toHaveBeenCalledTimes(1);

    await fireEvent.click(screen.getByTestId("adventure-ooc-close-btn"));
    expect(manager.close).toHaveBeenCalledTimes(1);
  });

  it("omits lifecycle buttons without finish-arc or when readOnly", () => {
    const { unmount } = render(AdventureOocTurn, {
      props: {
        exchange: makeExchange(),
        manager: makeManager(),
      },
    });
    expect(screen.queryByTestId("adventure-ooc-finish-actions")).toBeNull();
    unmount();

    render(AdventureOocTurn, {
      props: {
        exchange: makeExchange({ lifecycleIntent: "finish-arc" }),
        manager: makeManager({ readOnly: true }),
      },
    });
    expect(screen.queryByTestId("adventure-ooc-finish-actions")).toBeNull();
  });
});
