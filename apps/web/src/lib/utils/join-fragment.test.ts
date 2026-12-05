import { describe, expect, it } from "vitest";
import { takeJoinFragment } from "./join-fragment";

function createFakeWindow(hash: string) {
  const location = { hash, pathname: "/join", search: "?source=invite" };
  const state = { entry: "current" };
  const historyCalls: Array<{ state: unknown; title: string; url: string }> =
    [];
  const windowRef = {
    __codexTakeJoinFragment: undefined as (() => string | null) | undefined,
    location,
    history: {
      state: state as unknown,
      replaceState: (nextState: unknown, title: string, url: string) => {
        historyCalls.push({ state: nextState, title, url });
        const nextLocation = new URL(url, "https://codex.test");
        location.hash = nextLocation.hash;
        location.pathname = nextLocation.pathname;
        location.search = nextLocation.search;
      },
    },
  };
  return { windowRef, historyCalls, state };
}

describe("takeJoinFragment", () => {
  it("returns what the head script captured, once", () => {
    let held: string | null = "#a:b";
    const { windowRef, historyCalls } = createFakeWindow("#fallback");
    windowRef.__codexTakeJoinFragment = () => {
      const taken = held;
      held = null;
      return taken;
    };
    expect(takeJoinFragment(windowRef)).toBe("#a:b");
    expect(takeJoinFragment(windowRef)).toBeNull();
    expect(historyCalls).toEqual([]);
  });

  it("falls back to location and clears the address bar", () => {
    const { windowRef, historyCalls, state } = createFakeWindow("#abc:def");
    expect(takeJoinFragment(windowRef)).toBe("#abc:def");
    expect(windowRef.location.hash).toBe("");
    expect(windowRef.location.pathname).toBe("/join");
    expect(takeJoinFragment(windowRef)).toBeNull();
    expect(historyCalls).toEqual([
      { state, title: "", url: "/join?source=invite" },
    ]);
  });

  it("returns null without changing history when no fragment exists", () => {
    const { windowRef, historyCalls } = createFakeWindow("");
    expect(takeJoinFragment(windowRef)).toBeNull();
    expect(historyCalls).toEqual([]);
  });
});
