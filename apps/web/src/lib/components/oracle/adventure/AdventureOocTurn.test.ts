import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import type { AdventureOocExchange } from "@codex/adventure-engine";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import AdventureOocTurn from "./AdventureOocTurn.svelte";

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify },
}));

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

  it("reports lifecycle failures and allows another attempt", async () => {
    notify.mockClear();
    const end = vi.fn().mockRejectedValueOnce(new Error("archive failed"));
    render(AdventureOocTurn, {
      props: {
        exchange: makeExchange({ lifecycleIntent: "finish-arc" }),
        manager: makeManager({ end }),
      },
    });

    await fireEvent.click(screen.getByTestId("adventure-ooc-finish-btn"));

    expect(notify).toHaveBeenCalledWith(
      "Unable to archive this adventure right now. Please try again.",
      "error",
    );
    expect(
      screen.getByTestId("adventure-ooc-finish-btn").hasAttribute("disabled"),
    ).toBe(false);
  });

  it("reports cleanup failure after leaving has already reset the view", async () => {
    notify.mockClear();
    const manager = makeManager();
    manager.close = vi.fn(async () => {
      (manager as any).session = null;
      throw new Error("lease release failed");
    });
    render(AdventureOocTurn, {
      props: {
        exchange: makeExchange({ lifecycleIntent: "finish-arc" }),
        manager,
      },
    });

    await fireEvent.click(screen.getByTestId("adventure-ooc-close-btn"));

    expect(notify).toHaveBeenCalledWith(
      "You have left this adventure, but cleanup did not finish.",
      "error",
    );
  });

  it("reports when archiving succeeded but cleanup failed", async () => {
    notify.mockClear();
    const manager = makeManager();
    manager.end = vi.fn(async () => {
      manager.session!.status = "archived";
      manager.readOnly = true;
      throw new Error("lease release failed");
    });
    render(AdventureOocTurn, {
      props: {
        exchange: makeExchange({ lifecycleIntent: "finish-arc" }),
        manager,
      },
    });

    await fireEvent.click(screen.getByTestId("adventure-ooc-finish-btn"));

    expect(notify).toHaveBeenCalledWith(
      "This adventure was archived, but cleanup did not finish. You can leave the adventure to return to your adventures.",
      "error",
    );
  });
});
