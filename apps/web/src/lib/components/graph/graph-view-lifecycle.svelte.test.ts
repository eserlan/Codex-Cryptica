import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { GraphViewLifecycle } from "./graph-view-lifecycle.svelte";
import { HOVER_CONTENT_LOAD_DELAY_MS } from "./hover-content-loader";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const controller = $state({
    cy: { resize: vi.fn() },
    isSuspended: false,
    hoveredEntityId: null as string | null,
    init: vi.fn(),
    destroy: vi.fn(),
    setVisibilityInputs: vi.fn(),
  });
  const deps: any = {
    graph: { init: vi.fn() },
    vault: { isGuest: false, loadEntityContent: vi.fn() },
    debugStore: { log: vi.fn() },
    preloadGraphCore: vi.fn().mockResolvedValue(undefined),
    trackGraphOpened: vi.fn(),
  };
  const lifecycle = new GraphViewLifecycle(controller as any, deps);
  const container = document.createElement("div");
  return { controller, deps, lifecycle, container };
}

describe("GraphViewLifecycle", () => {
  it("initialises the graph, preloads its core and tracks the owner milestone", () => {
    const { controller, deps, lifecycle, container } = setup();
    const styles: any = [{ selector: "node" }];
    lifecycle.mount(container, styles);
    expect(deps.graph.init).toHaveBeenCalledOnce();
    expect(controller.init).toHaveBeenCalledWith(container, styles);
    expect(deps.preloadGraphCore).toHaveBeenCalledOnce();
    expect(deps.trackGraphOpened).toHaveBeenCalledOnce();
    lifecycle.destroy();
    expect(controller.destroy).toHaveBeenCalledOnce();
  });

  it("does not count guests as onboarding completions and recovers from preload failure", async () => {
    const { controller, deps, lifecycle, container } = setup();
    deps.vault.isGuest = true;
    const error = new Error("unavailable");
    deps.preloadGraphCore.mockRejectedValue(error);
    lifecycle.mount(container, []);
    await Promise.resolve();
    expect(deps.trackGraphOpened).not.toHaveBeenCalled();
    expect(deps.debugStore.log).toHaveBeenCalledWith(
      "Graph core preload failed; it will load when opened",
      error,
    );
    expect(controller.init).toHaveBeenCalled();
    lifecycle.destroy();
  });

  it("observes resize and intersection, respects suspension and disconnects on teardown", () => {
    let resize!: ResizeObserverCallback;
    let intersect!: IntersectionObserverCallback;
    const resizeObserver = { observe: vi.fn(), disconnect: vi.fn() };
    const intersectionObserver = { observe: vi.fn(), disconnect: vi.fn() };
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          resize = callback;
          return resizeObserver;
        }
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersect = callback;
          return intersectionObserver;
        }
      },
    );
    const { controller, lifecycle, container } = setup();
    lifecycle.mount(container, []);
    expect(resizeObserver.observe).toHaveBeenCalledWith(container);
    expect(intersectionObserver.observe).toHaveBeenCalledWith(container);

    resize([], resizeObserver as any);
    expect(controller.cy.resize).toHaveBeenCalledOnce();
    controller.isSuspended = true;
    resize([], resizeObserver as any);
    expect(controller.cy.resize).toHaveBeenCalledOnce();
    intersect([{ isIntersecting: false } as any], intersectionObserver as any);
    expect(lifecycle.containerIntersecting).toBe(false);
    intersect([{ isIntersecting: true } as any], intersectionObserver as any);
    expect(lifecycle.containerIntersecting).toBe(true);
    intersect([], intersectionObserver as any);
    expect(lifecycle.containerIntersecting).toBe(false);

    lifecycle.destroy();
    expect(resizeObserver.disconnect).toHaveBeenCalledOnce();
    expect(intersectionObserver.disconnect).toHaveBeenCalledOnce();
  });

  it("works without observer APIs and removes its document visibility listener", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.stubGlobal("IntersectionObserver", undefined);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const { lifecycle, container } = setup();
    lifecycle.mount(container, []);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lifecycle.documentVisible).toBe(false);
    lifecycle.destroy();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lifecycle.documentVisible).toBe(false);
  });

  it("reacts to visibility and hover changes and cancels pending hover loads on destruction", () => {
    vi.useFakeTimers();
    const { controller, deps, lifecycle } = setup();
    let covered = $state(false);
    const stop = $effect.root(() => lifecycle.connect(() => covered));
    flushSync();
    expect(controller.setVisibilityInputs).toHaveBeenLastCalledWith({
      documentVisible: !document.hidden,
      containerIntersecting: true,
      surfaceCovered: false,
    });
    covered = true;
    lifecycle.containerIntersecting = false;
    flushSync();
    expect(controller.setVisibilityInputs).toHaveBeenLastCalledWith({
      documentVisible: !document.hidden,
      containerIntersecting: false,
      surfaceCovered: true,
    });

    controller.hoveredEntityId = "a";
    flushSync();
    vi.advanceTimersByTime(HOVER_CONTENT_LOAD_DELAY_MS - 1);
    expect(deps.vault.loadEntityContent).not.toHaveBeenCalled();
    controller.hoveredEntityId = "b";
    flushSync();
    vi.advanceTimersByTime(HOVER_CONTENT_LOAD_DELAY_MS);
    expect(deps.vault.loadEntityContent).toHaveBeenCalledExactlyOnceWith("b");
    controller.hoveredEntityId = "c";
    flushSync();
    lifecycle.destroy();
    stop();
    vi.runAllTimers();
    expect(deps.vault.loadEntityContent).toHaveBeenCalledOnce();
  });
});
