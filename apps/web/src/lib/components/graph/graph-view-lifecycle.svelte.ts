import { untrack } from "svelte";
import type { GraphViewController } from "./graph-view-controller.svelte";
import type { GraphViewDependencies } from "./graph-view-types";
import {
  createHoverContentLoader,
  type HoverContentLoader,
} from "./hover-content-loader";

type LifecycleDependencies = Pick<
  GraphViewDependencies,
  "graph" | "vault" | "debugStore"
> & {
  preloadGraphCore: () => Promise<unknown>;
  trackGraphOpened: () => void;
};

/** Owns browser observers, visibility inputs and hover loading for one graph mount. */
export class GraphViewLifecycle {
  documentVisible = $state(
    typeof document === "undefined" ? true : !document.hidden,
  );
  containerIntersecting = $state(true);
  private resizeObserver: ResizeObserver | undefined;
  private visibilityObserver: IntersectionObserver | undefined;
  private hoverContentLoader: HoverContentLoader;

  constructor(
    private controller: Pick<
      GraphViewController,
      | "cy"
      | "isSuspended"
      | "hoveredEntityId"
      | "init"
      | "destroy"
      | "setVisibilityInputs"
    >,
    private deps: LifecycleDependencies,
  ) {
    this.hoverContentLoader = createHoverContentLoader((id) =>
      deps.vault.loadEntityContent(id),
    );
  }

  connect(surfaceCovered: () => boolean) {
    $effect(() =>
      this.hoverContentLoader.schedule(this.controller.hoveredEntityId),
    );
    $effect(() => {
      const inputs = {
        documentVisible: this.documentVisible,
        surfaceCovered: surfaceCovered(),
        containerIntersecting: this.containerIntersecting,
      };
      untrack(() => this.controller.setVisibilityInputs(inputs));
    });
  }

  private handleDocumentVisibilityChange = () => {
    this.documentVisible = !document.hidden;
  };

  mount(
    container: HTMLElement,
    graphStyle: Parameters<GraphViewController["init"]>[1],
  ) {
    this.documentVisible = !document.hidden;
    document.addEventListener(
      "visibilitychange",
      this.handleDocumentVisibilityChange,
    );
    // Funnel: reaching the graph is the final onboarding milestone. Guests are
    // visitors, not first-time GMs, so they don't count.
    if (!this.deps.vault.isGuest) {
      this.deps.trackGraphOpened();
    }
    void this.deps.preloadGraphCore().catch((error: unknown) => {
      this.deps.debugStore.log(
        "Graph core preload failed; it will load when opened",
        error,
      );
    });
    void this.deps.graph.init();
    this.controller.init(container, graphStyle);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.controller.cy && !this.controller.isSuspended) {
          this.controller.cy.resize();
        }
      });
      this.resizeObserver.observe(container);
    }
    if (typeof IntersectionObserver !== "undefined") {
      this.visibilityObserver = new IntersectionObserver(([entry]) => {
        this.containerIntersecting = entry?.isIntersecting === true;
      });
      this.visibilityObserver.observe(container);
    }
  }

  destroy() {
    this.hoverContentLoader.cancel();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = undefined;
    document.removeEventListener(
      "visibilitychange",
      this.handleDocumentVisibilityChange,
    );
    this.controller.destroy();
  }
}
