import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import type { Thread } from "solo-session-engine";
import FrontPageOpenThreads from "./FrontPageOpenThreads.svelte";

function makeThread(
  id: string,
  title: string,
  kind: Thread["kind"] = "quest",
): Thread {
  return {
    id,
    title,
    kind,
    status: "open",
    note: "",
    closingNote: "",
    entityIds: [],
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

describe("FrontPageOpenThreads", () => {
  it("renders open threads and a link to /play", () => {
    const threads = [
      makeThread("t-1", "Find the sunken bell", "quest"),
      makeThread("t-2", "Who poisoned the steward?", "mystery"),
    ];

    render(FrontPageOpenThreads, {
      props: {
        threadsStore: { open: threads },
      },
    });

    expect(screen.getByTestId("front-page-open-threads")).toBeTruthy();
    expect(screen.getByText("Open Threads")).toBeTruthy();
    expect(screen.getByText("Find the sunken bell")).toBeTruthy();
    expect(screen.getByText("Who poisoned the steward?")).toBeTruthy();
    expect(screen.getByText("quest")).toBeTruthy();
    expect(screen.getByText("mystery")).toBeTruthy();

    const playLink = screen.getByRole("link", { name: /manage in play/i });
    expect(playLink.getAttribute("href")).toBe("/play");
    expect(screen.queryByTestId("front-page-open-threads-overflow")).toBeNull();
  });

  it("caps visible threads at 5 and shows overflow count", () => {
    const threads = [
      makeThread("t-1", "Thread One"),
      makeThread("t-2", "Thread Two"),
      makeThread("t-3", "Thread Three"),
      makeThread("t-4", "Thread Four"),
      makeThread("t-5", "Thread Five"),
      makeThread("t-6", "Thread Six"),
      makeThread("t-7", "Thread Seven"),
    ];

    render(FrontPageOpenThreads, {
      props: {
        threadsStore: { open: threads },
      },
    });

    expect(screen.getByText("Thread One")).toBeTruthy();
    expect(screen.getByText("Thread Five")).toBeTruthy();
    expect(screen.queryByText("Thread Six")).toBeNull();
    expect(screen.queryByText("Thread Seven")).toBeNull();

    const overflow = screen.getByTestId("front-page-open-threads-overflow");
    expect(overflow.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "+2 more open threads in Play",
    );
  });

  it("uses singular grammar when exactly 1 thread overflows", () => {
    const threads = Array.from({ length: 6 }, (_, i) =>
      makeThread(`t-${i + 1}`, `Thread ${i + 1}`),
    );

    render(FrontPageOpenThreads, {
      props: {
        threadsStore: { open: threads },
      },
    });

    const overflow = screen.getByTestId("front-page-open-threads-overflow");
    expect(overflow.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "+1 more open thread in Play",
    );
  });

  it("is hidden when there are no open threads", () => {
    render(FrontPageOpenThreads, {
      props: {
        threadsStore: { open: [] },
      },
    });

    expect(screen.queryByTestId("front-page-open-threads")).toBeNull();
  });

  it("is hidden in guest mode even when open threads exist", () => {
    render(FrontPageOpenThreads, {
      props: {
        isGuest: true,
        threadsStore: { open: [makeThread("t-1", "Secret plot")] },
      },
    });

    expect(screen.queryByTestId("front-page-open-threads")).toBeNull();
  });

  it("is hidden in empty vaults even when open threads exist", () => {
    render(FrontPageOpenThreads, {
      props: {
        isEmpty: true,
        threadsStore: { open: [makeThread("t-1", "Lingering hook")] },
      },
    });

    expect(screen.queryByTestId("front-page-open-threads")).toBeNull();
  });
});
